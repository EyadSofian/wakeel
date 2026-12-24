import { Check, FileText, LockKeyhole, X } from "lucide-react";
import type { CSSProperties } from "react";
import { type EngineId, homeScenes } from "../../../content/home-scenes";
import { localePath, useLocale } from "../../../i18n";
import { Button } from "../../Button";
import "./engine.css";

function Picture({ id }: { id: EngineId }) {
  const d = homeScenes[useLocale()].engine.demo;
  switch (id) {
    case "sources":
      return (
        <div className="eg-source">
          <p>{d.answer}</p>
          <span>
            <FileText size={16} aria-hidden="true" />
            {d.source}
          </span>
        </div>
      );
    case "approval":
      return (
        <div className="eg-approve">
          <p>{d.act}</p>
          <div>
            <span data-main="">
              <b>{d.approve}</b>
              <b>
                <Check size={16} strokeWidth={2.5} aria-hidden="true" /> {d.approved}
              </b>
            </span>
            <span>{d.reject}</span>
          </div>
        </div>
      );
    case "isolation":
      return (
        <div className="eg-rooms">
          {d.workspaces.map((w, i) => (
            <span key={w} style={{ "--i": i } as CSSProperties}>
              <LockKeyhole size={18} aria-hidden="true" />
              {w}
            </span>
          ))}
        </div>
      );
    case "models":
      return (
        <div className="eg-models">
          <i />
          {["anthropic", "openai"].map((x, i) => (
            <span key={x}>
              <img src={`/logos/${x}.svg`} alt="" width={22} height={22} loading="lazy" />
              {d.models[i]}
            </span>
          ))}
        </div>
      );
    case "sandbox":
      return (
        <div className="eg-gate">
          <span>
            <Check size={16} strokeWidth={2.5} aria-hidden="true" />
            {d.allowed}
          </span>
          <span data-off="">
            <X size={16} strokeWidth={2.5} aria-hidden="true" />
            {d.blocked}
          </span>
        </div>
      );
    case "redaction":
      return (
        <div className="eg-log" dir="ltr">
          <span>{d.secret}</span>
          <span className="eg-log__mask">
            {Array.from({ length: 12 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: identical, fixed dots.
              <i key={i} style={{ "--i": i } as CSSProperties} />
            ))}
          </span>
        </div>
      );
  }
}

/** The controls a careful buyer looks for, each with a small moving picture, on the page's one dark block. */
export function Engine() {
  const l = useLocale();
  const c = homeScenes[l].engine;
  return (
    <section className="eg" aria-labelledby="engine-title">
      <div className="mk-container">
        <div className="mk-headline">
          <h2 id="engine-title" className="mk-display-hero">
            {c.title}
          </h2>
          <p className="mk-lead">{c.lead}</p>
        </div>
        <div className="eg__grid">
          {c.cells.map((x) => (
            <article key={x.id} className="eg__cell">
              <div className="eg__picture" aria-hidden="true">
                <Picture id={x.id} />
              </div>
              <h3 className="mk-title">{x.title}</h3>
              <p>{x.body}</p>
            </article>
          ))}
        </div>
        <p className="eg__more">
          <Button href={localePath(l, "/security/")} size="large">
            {c.link}
          </Button>
        </p>
      </div>
    </section>
  );
}
