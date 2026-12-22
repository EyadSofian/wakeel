import { connect, type Socket } from "node:net";
import { AppError } from "@wakeel/contracts";
import MailComposer from "nodemailer/lib/mail-composer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import { type FetchDeps, pinHost } from "./fetch";
import type { MailRequest, MailResult } from "./protocol";

/** What the service logs about a message. Never an address, a subject, a username or a password. */
export interface MailLog {
  host: string;
  port: number;
  /** Which range refused the server, when one did. */
  range?: string;
}

/** The whole exchange: connect, TLS, sign in and hand over. */
export const MAIL_TIMEOUT_MS = 20_000;

/**
 * Sends one message through a customer's mail server (ADR-130 §5). The server is resolved and checked
 * once by the same policy as every fetch, and the socket goes to that address. TLS is always on and
 * the certificate must match the name: port 465 starts with it, port 587 refuses to continue without
 * STARTTLS, so a password never crosses the network in clear.
 *
 * Throws `fetch_blocked`, `fetch_failed`, `rate_limited`, `mail_login_rejected` or `mail_rejected`
 * when nothing was sent, and `connector_write_uncertain` when the server may have taken the message.
 */
export async function performMail(req: MailRequest, deps: FetchDeps, log: MailLog): Promise<MailResult> {
  const take = deps.limiter.take(req.workspaceId);
  if (!take.ok) throw new AppError("rate_limited", { retryAfter: take.retryAfterSeconds });

  const { server, message } = req;
  const controller = new AbortController();
  const timer = deps.clock.setTimeout(() => controller.abort(), MAIL_TIMEOUT_MS);
  let socket: Socket | undefined;
  let smtp: SMTPConnection | undefined;
  /** True from the moment the server is offered the message: after that a broken line proves nothing. */
  let offered = false;
  const drop = () => socket?.destroy();
  controller.signal.addEventListener("abort", drop, { once: true });
  const failed = (text: string, cause?: unknown) =>
    new AppError("fetch_failed", { host: server.host, message: text }, { cause });
  try {
    const body = message ? await compose(message) : undefined;
    const address = await pinHost(server.host, server.host, deps.resolver, controller.signal, log);
    socket = await open(deps.dial(address, server.port), controller.signal);
    const session = new SMTPConnection({
      connection: socket,
      host: server.host,
      port: server.port,
      secure: server.port === 465,
      requireTLS: true,
      tls: { servername: server.host, minVersion: "TLSv1.2", ...(deps.tls?.ca ? { ca: deps.tls.ca } : {}) },
    });
    smtp = session;
    // The library reports a lost connection as an event or to the pending call; either ends the wait.
    const step = <T>(run: (done: (error?: Error | null, value?: T) => void) => void) =>
      new Promise<T | undefined>((resolve, reject) => {
        session.once("error", reject);
        session.once("end", () => reject(new Error("The connection was closed.")));
        run((error, value) => (error ? reject(error) : resolve(value)));
      });
    await step<void>((done) => session.connect(done));
    // Checked here too, so no change in the library can put a password on an open line.
    if (!session.secure) throw failed("the secure connection could not be set up");
    await step((done) => session.login({ user: server.username, pass: server.password }, done));
    if (!message || !body) return { accepted: 0, rejected: 0 };
    offered = true;
    const info = await step<{ accepted: string[]; rejected: string[] }>((done) =>
      session.send({ from: message.from.email, to: message.to }, body, done as never),
    );
    return { accepted: info?.accepted.length ?? 0, rejected: info?.rejected.length ?? 0 };
  } catch (error) {
    if (error instanceof AppError) throw error;
    const { code, responseCode } = error as { code?: string; responseCode?: number };
    if (code === "EAUTH") throw new AppError("mail_login_rejected", {}, { cause: error });
    if (code === "ETLS") throw failed("the secure connection could not be set up", error);
    // An answer from the server is a clear no, whenever it comes.
    if (typeof responseCode === "number" && responseCode >= 400)
      throw new AppError("mail_rejected", {}, { detail: `The mail server answered ${responseCode}.`, cause: error });
    if (offered) throw new AppError("connector_write_uncertain", {}, { cause: error });
    if (controller.signal.aborted) throw failed(`it did not answer within ${MAIL_TIMEOUT_MS / 1000} s`, error);
    throw failed(code === "ESOCKET" ? "the secure connection could not be set up" : "the connection failed", error);
  } finally {
    deps.clock.clearTimeout(timer);
    controller.signal.removeEventListener("abort", drop);
    smtp?.on("error", () => undefined);
    smtp?.quit();
    socket?.destroySoon();
  }
}

/** Builds the message from the request alone, never from a file or an address named inside it. */
function compose(message: NonNullable<MailRequest["message"]>): Promise<Buffer> {
  const { attachment } = message;
  return new MailComposer({
    from: { address: message.from.email, name: message.from.name ?? "" },
    to: message.to.map((address) => ({ address, name: "" })),
    subject: message.subject,
    text: message.text,
    html: message.html,
    disableFileAccess: true,
    disableUrlAccess: true,
    ...(attachment
      ? {
          attachments: [
            {
              filename: attachment.fileName,
              contentType: attachment.contentType,
              content: Buffer.from(attachment.content, "base64"),
            },
          ],
        }
      : {}),
    ...(message.invite ? { icalEvent: { method: "REQUEST", content: message.invite } } : {}),
  })
    .compile()
    .build();
}

function open(to: { host: string; port: number }, signal: AbortSignal): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ ...to, signal });
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
  });
}
