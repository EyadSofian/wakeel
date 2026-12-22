import { readFileSync } from "node:fs";
import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { createSecureContext, TLSSocket } from "node:tls";
import { mintCapabilityToken } from "@wakeel/contracts";
import { createLogger } from "@wakeel/telemetry";
import { FakeClock } from "@wakeel/testing";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createEgressServer } from "../src/server";
import { CAPABILITY_KEY, PUBLIC_TLS, TestResolver, TLS_CERT, TOKEN, WORKSPACE } from "./harness";

/**
 * `POST /v1/mail` (ADR-130 §5) against a small local SMTP server. The dialer sends the public test
 * address to that server and every other address to a canary, as in the fetch suites.
 */
const key = readFileSync(new URL("./fixtures/secure-test.key", import.meta.url), "utf8");
const context = createSecureContext({ cert: TLS_CERT, key });
const PASSWORD = "fixture-mail-password";

type Mode = "ok" | "no-starttls" | "refuse" | "cut-after-body" | "silent";
interface Session {
  commands: string[];
  data: string;
  clearAuth: boolean;
}

let mode: Mode;
let sessions: Session[];
let canary: number;
let servers: Server[];
let sockets: Socket[];
let clock: FakeClock;
let resolver: TestResolver;
let url: string;
let logs: string;

function smtp(raw: Socket, implicitTls: boolean) {
  const session: Session = { commands: [], data: "", clearAuth: false };
  sessions.push(session);
  if (mode === "silent") return;
  let socket: Socket = raw;
  let secure = false;
  let body = false;
  let buffer = "";
  const say = (line: string) => socket.write(`${line}\r\n`);
  const onData = (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (;;) {
      if (body) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        session.data = buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        body = false;
        if (mode === "cut-after-body") return void socket.destroy();
        say("250 queued");
        continue;
      }
      const at = buffer.indexOf("\r\n");
      if (at < 0) return;
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      session.commands.push(line.startsWith("AUTH") ? "AUTH" : line);
      if (/^EHLO/.test(line)) {
        say("250-secure.test");
        if (!secure && mode !== "no-starttls") say("250-STARTTLS");
        say("250 AUTH PLAIN");
      } else if (line === "STARTTLS" && mode === "no-starttls") say("502 not here");
      else if (line === "STARTTLS") {
        say("220 go");
        raw.off("data", onData);
        upgrade();
        return;
      } else if (/^AUTH PLAIN /.test(line)) {
        if (!secure) session.clearAuth = true;
        const [, , pass] = Buffer.from(line.slice(11), "base64").toString("utf8").split("\0");
        say(pass === PASSWORD ? "235 ok" : "535 5.7.8 wrong");
      } else if (/^RCPT/.test(line)) say(mode === "refuse" ? "550 no such user" : "250 ok");
      else if (line === "DATA") {
        body = true;
        say("354 go on");
      } else if (line === "QUIT") {
        say("221 bye");
        socket.end();
      } else say("250 ok");
    }
  };
  const upgrade = () => {
    const tls = new TLSSocket(raw, { isServer: true, secureContext: context });
    tls.on("error", () => undefined);
    tls.on("data", onData);
    socket = tls;
    secure = true;
  };
  if (implicitTls) {
    upgrade();
    (socket as TLSSocket).once("secure", () => say("220 secure.test"));
  } else {
    raw.on("data", onData);
    say("220 secure.test");
  }
}

const listen = (server: Pick<Server, "listen" | "address" | "once">) =>
  new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });

beforeEach(async () => {
  mode = "ok";
  sessions = [];
  sockets = [];
  canary = 0;
  logs = "";
  clock = new FakeClock();
  resolver = new TestResolver();
  resolver.set("secure.test", [PUBLIC_TLS]);
  const accept = (implicit: boolean) =>
    createServer((s) => {
      sockets.push(s);
      s.on("error", () => undefined);
      smtp(s, implicit);
    });
  const starttls = accept(false);
  const implicit = accept(true);
  const trap = createServer((s) => {
    canary++;
    s.destroy();
  });
  const [p587, p465, pTrap] = await Promise.all([listen(starttls), listen(implicit), listen(trap)]);
  const egress = createEgressServer({
    token: TOKEN,
    capabilityKey: CAPABILITY_KEY,
    resolver,
    clock,
    rate: { perMinute: 60, burst: 20 },
    logger: createLogger({
      service: "egress",
      level: "info",
      destination: {
        write: (line: string) => {
          logs += line;
        },
      },
    } as never),
    tls: { ca: [TLS_CERT] },
    dial: (address, port) => ({
      host: "127.0.0.1",
      port: address === PUBLIC_TLS ? (port === 465 ? p465 : p587) : pTrap,
    }),
  });
  url = `http://127.0.0.1:${await listen(egress)}`;
  servers = [starttls, implicit, trap, egress as unknown as Server];
});

afterEach(async () => {
  expect(canary).toBe(0);
  for (const s of sockets) s.destroy();
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

const server = { host: "secure.test", port: 587, username: "bot@example.test", password: PASSWORD };
const message = {
  from: { email: "bot@example.test", name: "ماجد" },
  to: ["karim@example.test"],
  subject: "نتيجة الاختبار",
  text: "النتيجة 2/3",
  html: "<p>النتيجة 2/3</p>",
};
async function mail(body: Record<string, unknown>, authorization = `Bearer ${TOKEN}`) {
  const res = await fetch(`${url}/v1/mail`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization },
    body: JSON.stringify({ workspaceId: WORKSPACE, ...body }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /v1/mail", () => {
  test.each([587, 465])("sends one message over TLS on port %i", async (port) => {
    const reply = await mail({
      server: { ...server, port },
      message: {
        ...message,
        attachment: { fileName: "نتيجة.doc", contentType: "application/msword", content: "aGVsbG8=" },
        invite: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
      },
    });
    expect(reply).toEqual({ status: 200, json: { accepted: 1, rejected: 0 } });
    const [s] = sessions as [Session];
    expect(s.clearAuth).toBe(false);
    expect(s.commands).toContain("RCPT TO:<karim@example.test>");
    expect(s.data).toMatch(/method=REQUEST/i);
    expect(s.data).toContain("aGVsbG8=");
    expect(logs).not.toMatch(/fixture-mail-password|karim|bot@example/);
  });

  test("checks a sign-in without sending", async () => {
    expect(await mail({ server })).toMatchObject({ status: 200 });
    expect(sessions[0]?.commands.some((c) => c.startsWith("MAIL"))).toBe(false);
  });

  test("a wrong password is named, and never logged", async () => {
    const reply = await mail({ server: { ...server, password: "wrong-fixture" }, message });
    expect(reply.json["code"]).toBe("mail_login_rejected");
    expect(JSON.stringify(reply.json) + logs).not.toContain("wrong-fixture");
  });

  test("a server without STARTTLS never receives the password", async () => {
    mode = "no-starttls";
    expect((await mail({ server, message })).json["code"]).toBe("fetch_failed");
    expect(sessions[0]?.commands).not.toContain("AUTH");
  });

  test("a certificate for another name is refused", async () => {
    resolver.set("other.test", [PUBLIC_TLS]);
    expect((await mail({ server: { ...server, host: "other.test" }, message })).json["code"]).toBe("fetch_failed");
    expect(sessions[0]?.commands).not.toContain("AUTH");
  });

  test("a refused recipient was not sent; a cut after the body is uncertain", async () => {
    mode = "refuse";
    expect((await mail({ server, message })).json["code"]).toBe("mail_rejected");
    mode = "cut-after-body";
    expect((await mail({ server, message })).json["code"]).toBe("connector_write_uncertain");
  });

  test("a silent server is given up on", async () => {
    mode = "silent";
    const pending = mail({ server, message });
    while (sessions.length === 0) await new Promise((r) => setImmediate(r));
    clock.advance(20_000);
    expect((await pending).status).toBeGreaterThanOrEqual(400);
  });

  test.each([["127.0.0.1"], ["10.0.0.5"], ["169.254.169.254"], ["::1"]])(
    "a name that resolves to %s is blocked",
    async (address) => {
      resolver.set("mail.internal.test", [address]);
      resolver.set("mixed.test", [PUBLIC_TLS, address]);
      for (const host of ["mail.internal.test", "mixed.test"])
        expect((await mail({ server: { ...server, host }, message })).json["code"]).toBe("fetch_blocked");
      expect(sessions).toHaveLength(0);
    },
  );

  test.each([
    ["an address as host", { server: { ...server, host: "127.0.0.1" }, message }],
    ["localhost", { server: { ...server, host: "localhost" }, message }],
    ["port 25", { server: { ...server, port: 25 }, message }],
    ["a second header in the subject", { server, message: { ...message, subject: "x\r\nBcc: a@b.test" } }],
    ["a second address in one", { server, message: { ...message, to: ["a@b.test, c@d.test"] } }],
    [
      "a header in the sender's name",
      { server, message: { ...message, from: { ...message.from, name: "x\nBcc: y" } } },
    ],
    ["an unknown field", { server, message: { ...message, bcc: ["a@b.test"] } }],
  ])("%s is refused before anything is dialled", async (_name, body) => {
    expect((await mail(body)).json["code"]).toBe("validation_failed");
    expect(sessions).toHaveLength(0);
  });

  test("tenant code cannot send mail, and neither can a stranger", async () => {
    const exp = Math.floor(clock.now() / 1000) + 60;
    const token = await mintCapabilityToken(CAPABILITY_KEY, { ws: WORKSPACE, exec: "exec_1", exp });
    expect((await mail({ server, message }, `Capability ${token}`)).status).toBe(403);
    expect((await mail({ server, message }, "Bearer nope")).status).toBe(401);
    expect(sessions).toHaveLength(0);
  });

  test("mail shares the workspace's rate limit", async () => {
    const codes = await Promise.all(Array.from({ length: 22 }, () => mail({ server }))).then((r) =>
      r.map((x) => x.status),
    );
    expect(codes.filter((c) => c === 429).length).toBeGreaterThan(0);
  });
});
