/**
 * Original illustrations in HTML and CSS, in the visitor's language. Node previews follow the Studio's
 * own node design (category colours, icon tiles, outputs); examples are labelled illustrative.
 */
import {
  BookOpen,
  Code,
  Database,
  GitBranch,
  MessageCircle,
  MessageSquare,
  Search,
  Sparkles,
  Users,
  Workflow,
} from "lucide-react";
import { integration } from "../../content/integrations";
import { useStrings } from "../../content/localized";
import { BrandLogo } from "../integrations/BrandLogo";
import { Illustrative } from "../Sections";
import "./home.css";

const ic = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

export function StandardNodePreview() {
  const n = useStrings().build.nodes;
  return (
    <div className="mk-node" data-cat="logic" aria-hidden="true">
      <div className="mk-node__head">
        <span className="mk-node__tile">
          <Workflow {...ic} />
        </span>
        <span>
          <strong>{n.greeting}</strong>
          <small>{n.greetingMeta}</small>
        </span>
      </div>
      <div className="mk-node__cards">
        <div className="mk-node__card">
          <MessageSquare {...ic} /> {n.say}
        </div>
        <div className="mk-node__card">
          <MessageCircle {...ic} /> {n.ask}
        </div>
        <div className="mk-node__card mk-node__card--branch">
          <GitBranch {...ic} /> {n.condition}
        </div>
      </div>
      <div className="mk-node__outs">
        <span>yes</span>
        <span>no</span>
      </div>
    </div>
  );
}

export function AutonomousNodePreview() {
  const n = useStrings().build.nodes;
  return (
    <div className="mk-node" data-cat="ai" aria-hidden="true">
      <div className="mk-node__head">
        <span className="mk-node__tile">
          <Sparkles {...ic} />
        </span>
        <span>
          <strong>{n.assistant}</strong>
          <small>{n.assistantMeta}</small>
        </span>
      </div>
      <p className="mk-node__instructions">{n.instructions}</p>
      <p className="mk-node__label">{n.tools}</p>
      <div className="mk-node__chips">
        <span>
          <Search {...ic} /> searchKnowledge
        </span>
        <span>
          <Database {...ic} /> findOrder
        </span>
      </div>
      <p className="mk-node__label">{n.exits}</p>
      <div className="mk-node__outs">
        <span>resolved</span>
        <span>needs_person</span>
      </div>
    </div>
  );
}

export function KnowledgeDemo() {
  const k = useStrings().knowledge;
  return (
    <div className="mk-panel mk-kb">
      <div className="mk-panel__head">
        <p className="mk-title">{k.demoTitle}</p>
        <Illustrative />
      </div>
      <div className="mk-kb__q" dir="auto">
        {k.question}
      </div>
      <ol className="mk-kb__passages">
        {k.passages.map(([src, text]) => (
          <li key={src}>
            <span className="mk-kb__source" dir="auto">
              {src}
            </span>
            <span dir="auto">{text}</span>
          </li>
        ))}
      </ol>
      <div className="mk-kb__a" dir="auto">
        {k.answer}
        <span className="mk-kb__cite">{k.sourcesLabel}</span>
      </div>
    </div>
  );
}

const FLOW_LOGOS: readonly (readonly string[])[] = [
  ["whatsapp", "instagram", "messenger", "telegram"],
  ["chatwoot", "respond-io", "zendesk"],
  [],
  ["openai", "anthropic", "google-gemini"],
  ["shopify", "hubspot", "odoo", "google-sheets"],
];

/** Channels → inbox → Bridge API → agent → systems, with the brands' own marks. */
export function ConnectFlow() {
  const c = useStrings().connect;
  return (
    <figure className="mk-flowmap" aria-labelledby="connect-flow-caption">
      <ol className="mk-flowmap__steps">
        {c.steps.map(([title, sub], i) => (
          <li key={title} className="mk-flowmap__step" data-core={i === 2 || i === 3 ? "" : undefined}>
            <span className="mk-flowmap__title">{title}</span>
            <span className="mk-flowmap__sub">{sub}</span>
            <span className="mk-flowmap__logos">
              {i === 2 ? (
                <span className="mk-logo mk-logo--lg mk-flowmap__mark">
                  <img src="/brand/wakeelk-mark.png" alt="" width={1000} height={600} loading="lazy" />
                </span>
              ) : null}
              {(FLOW_LOGOS[i] ?? []).map((id) => (
                <BrandLogo key={id} integration={integration(id)} />
              ))}
            </span>
          </li>
        ))}
      </ol>
      <figcaption id="connect-flow-caption" className="mk-small mk-muted">
        {c.caption}
      </figcaption>
    </figure>
  );
}

const FLOW_ICONS = [MessageCircle, BookOpen, Database, Code, Users];

export function LeadFlow() {
  const c = useStrings().connect;
  return (
    <div className="mk-panel">
      <div className="mk-panel__head">
        <h3 className="mk-title">{c.flowTitle}</h3>
        <Illustrative />
      </div>
      <ol className="mk-flow">
        {c.flow.map(([who, text], i) => {
          const I = FLOW_ICONS[i] ?? MessageCircle;
          return (
            <li key={text} className="mk-flow__step">
              <span className="mk-icon-tile">
                <I {...ic} />
              </span>
              <span>
                <span className="mk-flow__who">{who}</span>
                <span className="mk-flow__text">{text}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function HandoffTimeline() {
  const h = useStrings().handoff;
  return (
    <ol className="mk-timeline">
      {h.steps.map(([title, body], i) => (
        <li key={title} className="mk-timeline__item">
          <span className="mk-timeline__dot" aria-hidden="true">
            {i + 1}
          </span>
          <h3 className="mk-title">{title}</h3>
          <p className="mk-muted">{body}</p>
        </li>
      ))}
    </ol>
  );
}
