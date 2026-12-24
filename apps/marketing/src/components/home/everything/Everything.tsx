import {
  AlarmClock,
  Blocks,
  BookOpen,
  Bot,
  Braces,
  CalendarPlus,
  ChartNoAxesColumn,
  Check,
  CircleCheckBig,
  ClipboardCheck,
  Cpu,
  FileText,
  FlaskConical,
  Globe,
  Hand,
  Handshake,
  History,
  Inbox,
  KeyRound,
  Languages,
  Link2,
  ListTree,
  Mail,
  MessageCircleReply,
  Quote,
  ScrollText,
  ShieldCheck,
  StickyNote,
  Table2,
  UsersRound,
  Webhook,
} from "lucide-react";
import type { ReactNode } from "react";
import { type BigTile, type CellIcon, cells, everything } from "../../../content/home-everything";
import { homeFilm } from "../../../content/home-film";
import { integration, logoFor } from "../../../content/integrations";
import { useLocale } from "../../../i18n";
import "./everything.css";

const ICON = {
  globe: Globe,
  takeover: Hand,
  approve: CircleCheckBig,
  team: UsersRound,
  file: FileText,
  link: Link2,
  table: Table2,
  search: Languages,
  quote: Quote,
  test: FlaskConical,
  versions: History,
  runs: ListTree,
  evals: ClipboardCheck,
  mail: Mail,
  calendar: CalendarPlus,
  mcp: Blocks,
  api: Braces,
  webhook: Webhook,
  note: StickyNote,
  snooze: AlarmClock,
  followup: MessageCircleReply,
  roles: KeyRound,
  audit: ScrollText,
  usage: ChartNoAxesColumn,
  model: Cpu,
  sandbox: ShieldCheck,
} as const;

function Glyph({ of }: { of: CellIcon }) {
  if ("logo" in of) return <img src={logoFor(integration(of.logo)) ?? undefined} alt="" width={30} height={30} />;
  const Icon = ICON[of.icon];
  return <Icon size={30} strokeWidth={1.6} aria-hidden="true" data-tint={of.tint} />;
}

const TILE_ICON: Record<BigTile, typeof Bot> = {
  agents: Bot,
  inbox: Inbox,
  deals: Handshake,
  knowledge: BookOpen,
};

/** One big tile: a small working picture of the product area, then its icon and name. */
function Tile({ id, name, children }: { id: BigTile; name: string; children: ReactNode }) {
  const Icon = TILE_ICON[id];
  return (
    <li className="ev-tile" data-tile={id}>
      <div className="ev-tile__card">
        <div className="ev-tile__scene" aria-hidden="true">
          {children}
        </div>
        <p className="ev-tile__name">
          <span>
            <Icon strokeWidth={1.75} aria-hidden="true" />
          </span>
          {name}
        </p>
      </div>
    </li>
  );
}

/**
 * The whole product as one wall: small cells for each ability around four big tiles. The wall runs past the
 * window's edges and fades there, as if it went on.
 */
export function Everything() {
  const l = useLocale();
  const c = everything[l];
  const f = homeFilm[l];
  return (
    <section className="mk-section ev" aria-labelledby="everything-title">
      <div className="mk-container">
        <div className="mk-headline">
          <h2 id="everything-title" className="mk-display-hero">
            {c.title}
          </h2>
          <p className="mk-lead mk-muted">{c.lead}</p>
        </div>
      </div>
      <ul className="ev__wall" data-reveal-skip="">
        <Tile id="agents" name={c.tiles.agents}>
          <div className="ev-prompt">
            <p>{c.prompt}</p>
            <span className="ev-prompt__foot">
              <span className="ev-prompt__files">
                {f.drop.files.slice(0, 3).map((x) => (
                  <i key={x.name} data-tint={x.tint}>
                    <FileText />
                  </i>
                ))}
              </span>
              <b>{c.build}</b>
            </span>
          </div>
        </Tile>
        <Tile id="inbox" name={c.tiles.inbox}>
          <div className="ev-list">
            {f.inbox.rows.slice(0, 3).map((r) => (
              <p key={r.text}>
                {r.channel === "web" ? (
                  <Globe />
                ) : (
                  <img src={`/logos/${r.channel}.svg`} alt="" width={20} height={20} />
                )}
                <span>{r.text}</span>
                <i data-tint={r.tint}>{r.initials}</i>
              </p>
            ))}
          </div>
        </Tile>
        <Tile id="deals" name={c.tiles.deals}>
          <div className="ev-board">
            {f.deal.columns.slice(0, 2).map((col) => (
              <div key={col.name} data-tint={col.tint}>
                <b>{col.name}</b>
                {col.cards.map((d) => (
                  <p key={d.name}>
                    <span>{d.name}</span>
                    <strong>{d.value}</strong>
                  </p>
                ))}
              </div>
            ))}
            <p className="ev-board__card">
              <span>{f.deal.card.name}</span>
              <strong>{f.deal.card.value}</strong>
            </p>
          </div>
        </Tile>
        <Tile id="knowledge" name={c.tiles.knowledge}>
          <div className="ev-files">
            {f.drop.files.slice(0, 3).map((x) => (
              <p key={x.name}>
                <i data-tint={x.tint}>
                  <FileText />
                </i>
                <span>{x.name}</span>
                <Check strokeWidth={3} />
              </p>
            ))}
          </div>
        </Tile>
        {cells(l).map((x) => (
          <li key={x.name} className="ev-cell">
            <span className="ev-cell__card">
              <Glyph of={x.icon} />
              {x.name}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
