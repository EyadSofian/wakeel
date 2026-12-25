import type { EmailService } from "@wakeel/auth";
import { AppError, ContactRequest } from "@wakeel/contracts";
import type { FastifyInstance } from "fastify";

/**
 * What the public contact route needs. It is separate from `StudioDeps` on purpose: the visitor has
 * no account, no session and no workspace, so nothing here may reach tenant data.
 */
export interface PublicContactDeps {
  email: EmailService;
  /** Where messages are delivered, for example contact@wakeelk.org. Always one of ours. */
  to: string;
  /** Origins the site is served from. A request from anywhere else is refused. */
  allowedOrigins: readonly string[];
  /**
   * Counts a request against `key` and says whether it is still inside the allowance. Injected so
   * the api shares a limit across replicas in production and tests use a plain counter.
   */
  allow: (key: string) => Promise<boolean>;
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TOPIC_LABELS: Record<ContactRequest["topic"], string> = {
  demo: "Book a demo",
  standard: "Standard plan",
  enterprise: "Enterprise",
  integration: "Integration",
  other: "Something else",
};

/**
 * POST /v1/public/contact: a message from the site's contact form, delivered by our own email
 * service to our own inbox. Nothing is forwarded to a third-party form service.
 *
 * It is unauthenticated, so it defends itself: only our own site's origin may call it, a hidden
 * field catches bots, every address and IP has a small allowance, and the visitor's text is never
 * put into a header (the subject uses a fixed topic label) and is escaped in the HTML body.
 */
export async function publicContactRoutes(app: FastifyInstance, deps: PublicContactDeps) {
  app.post("/v1/public/contact", async (request, reply) => {
    const origin = request.headers.origin;
    if (origin === undefined || !deps.allowedOrigins.includes(origin)) throw new AppError("forbidden");

    const body = ContactRequest.parse(request.body);
    // A bot that filled the hidden field gets the same answer as a person, so it learns nothing.
    if (body.website !== "") return reply.code(202).send();

    const withinIp = await deps.allow(`ip:${request.ip}`);
    const withinAddress = await deps.allow(`email:${body.email.toLowerCase()}`);
    if (!withinIp || !withinAddress) throw new AppError("rate_limited", { retryAfter: 600 });

    const company = body.company === "" ? "not given" : body.company;
    const text = `${body.message}\n\n— ${body.name}\nEmail: ${body.email}\nCompany: ${company}\nTopic: ${TOPIC_LABELS[body.topic]}`;
    const html = `<p>${escapeHtml(body.message).replace(/\n/g, "<br>")}</p><hr><p>${escapeHtml(body.name)}<br>${escapeHtml(body.email)}<br>Company: ${escapeHtml(company)}<br>Topic: ${TOPIC_LABELS[body.topic]}</p>`;

    await deps.email.send({
      to: deps.to,
      subject: `Website: ${TOPIC_LABELS[body.topic]}`,
      html,
      text,
      replyTo: body.email,
    });
    return reply.code(202).send();
  });
}
