import { type FormEvent, useEffect, useId, useState } from "react";
import { Button } from "../components/Button";
import { PhotoFigure, SectionHead } from "../components/Sections";
import { SUPPORT_EMAIL } from "../content/commercial";
import { pages } from "../content/pages";
import { useT } from "../i18n";

const TOPIC_KEYS = ["demo", "starter", "business", "agency", "enterprise", "integration", "other"] as const;
type Topic = (typeof TOPIC_KEYS)[number];
const isTopic = (t: string | null): t is Topic => t !== null && (TOPIC_KEYS as readonly string[]).includes(t);

/**
 * The form posts to our own api (POST /v1/public/contact), which sends the message from our mail
 * service to our inbox. Nothing goes through a third-party form service. The page says "sent" only
 * after the api has answered 202, and says so plainly when it has not.
 */
export function ContactPage() {
  const c = useT(pages).contact;
  const [topic, setTopic] = useState<Topic>("demo");
  const [status, setStatus] = useState<{ kind: "idle" | "error" | "sending" | "sent"; text: string }>({
    kind: "idle",
    text: "",
  });
  const ids = { name: useId(), email: useId(), company: useId(), topic: useId(), message: useId(), status: useId() };

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("topic");
    if (isTopic(t)) setTopic(t);
  }, []);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status.kind === "sending") return;
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const company = String(form.get("company") ?? "").trim();
    const message = String(form.get("message") ?? "").trim();
    const website = String(form.get("website") ?? "");
    if (!name || !email || !message) {
      setStatus({ kind: "error", text: c.errRequired });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus({ kind: "error", text: c.errEmail });
      return;
    }
    setStatus({ kind: "sending", text: c.sending });
    try {
      const res = await fetch("/v1/public/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, company, topic, message, website }),
      });
      if (res.status === 202) {
        formEl.reset();
        setStatus({ kind: "sent", text: c.sent });
      } else if (res.status === 429) {
        setStatus({ kind: "error", text: c.errRate(SUPPORT_EMAIL) });
      } else {
        setStatus({ kind: "error", text: c.errSend(SUPPORT_EMAIL) });
      }
    } catch {
      setStatus({ kind: "error", text: c.errSend(SUPPORT_EMAIL) });
    }
  };

  return (
    <section className="mk-page-hero mk-section--tint">
      <div className="mk-container mk-split">
        <div className="mk-split__copy">
          <SectionHead level={1} kicker={c.kicker} title={c.title} lead={c.lead} />
          <div className="mk-prose">
            <p>
              {c.prefer}{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr">
                {SUPPORT_EMAIL}
              </a>
            </p>
            <p className="mk-small mk-muted">{c.privacy}</p>
          </div>
          <PhotoFigure id="concept-handoff" />
        </div>
        <form className="mk-panel mk-form" onSubmit={submit} noValidate aria-describedby={ids.status}>
          {/* Honeypot: people never see or reach it; a bot that fills it is dropped by the api. */}
          <div className="mk-sr-only" aria-hidden="true">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <div className="mk-field">
            <label htmlFor={ids.name}>{c.name}</label>
            <input id={ids.name} name="name" autoComplete="name" required dir="auto" />
          </div>
          <div className="mk-field">
            <label htmlFor={ids.email}>{c.email}</label>
            <input id={ids.email} name="email" type="email" autoComplete="email" required dir="ltr" />
          </div>
          <div className="mk-field">
            <label htmlFor={ids.company}>
              {c.company} <span className="mk-muted">{c.optional}</span>
            </label>
            <input id={ids.company} name="company" autoComplete="organization" dir="auto" />
          </div>
          <div className="mk-field">
            <label htmlFor={ids.topic}>{c.topic}</label>
            <select id={ids.topic} name="topic" value={topic} onChange={(e) => setTopic(e.target.value as Topic)}>
              {TOPIC_KEYS.map((t) => (
                <option key={t} value={t}>
                  {c.topics[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="mk-field">
            <label htmlFor={ids.message}>{c.message}</label>
            <textarea id={ids.message} name="message" rows={6} required dir="auto" />
          </div>
          <p
            id={ids.status}
            className="mk-form__status"
            data-kind={status.kind}
            role={status.kind === "error" ? "alert" : "status"}
          >
            {status.text}
          </p>
          <div>
            <Button type="submit" onClick={() => {}} size="large">
              {c.submit}
            </Button>
          </div>
          <p className="mk-small mk-muted">{c.note}</p>
        </form>
      </div>
    </section>
  );
}
