import {
  Bot,
  CalendarClock,
  Check,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Flag,
  Globe,
  Handshake,
  Inbox,
  ListChecks,
  Pause,
  Play,
  Search,
  Tag,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type FilmChannel, type FilmCopy, homeFilm, type Tint } from "../../../content/home-film";
import { dirOf, useLocale } from "../../../i18n";
import { film as F } from "../../../motion";
import { type FilmPlayer, filmPlayer, STILL } from "./play";
import "./film.css";

const FILE_ICON = { pdf: FileText, sheet: FileSpreadsheet, doc: FileText, site: Globe } as const;
const CARD_ICON = { places: Users, price: Tag, deal: Handshake } as const;
const RAIL_ICON = [Bot, Inbox, Handshake, ListChecks] as const;
const S = F.shots;

function Mark() {
  return <img src="/brand/wakeelk-mark.png" alt="" width={60} height={36} />;
}

function Channel({ id }: { id: FilmChannel }) {
  return id === "web" ? (
    <Globe className="fm-channel" strokeWidth={2} />
  ) : (
    <img className="fm-channel" src={`/logos/${id}.svg`} alt="" width={28} height={28} />
  );
}

function Avatar({ text, tint }: { text: string; tint: Tint }) {
  return (
    <span className="fm-avatar" data-tint={tint}>
      {text}
    </span>
  );
}

/**
 * What a card carries besides its words: its shadow while it is in the air, and its own lower edge, cut to
 * the card's shape. Along that edge runs the light when it lands (`at`), and what it has learned (children).
 */
function Edge({ at = [], children }: { at?: readonly number[]; children?: ReactNode }) {
  return (
    <>
      <i className="fm-air" />
      <span className="fm-edge">
        {children}
        {at.map((x) => (
          <i key={x} className="fm-glint" data-sweep={x} />
        ))}
      </span>
    </>
  );
}

function Busy({ text, at }: { text: string; at: number }) {
  return (
    <span className="fm-busy" data-show={at}>
      <Mark />
      <span className="fm-shimmer" data-shimmer={at}>
        {text}
      </span>
      <span className="fm-dots">
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

function Shot({ id, children }: { id: keyof typeof S; children: ReactNode }) {
  return (
    <div className="fm-shot" data-shot={id}>
      <span className="fm-light" />
      <div className="fm-cam">{children}</div>
    </div>
  );
}

function Rail({ c, on }: { c: FilmCopy; on: number }) {
  return (
    <div className="fm-rail">
      {c.inbox.rail.map((name, i) => {
        const Icon = RAIL_ICON[i] ?? Bot;
        return (
          <span key={name} data-on={i === on || undefined}>
            <Icon strokeWidth={1.75} />
            {name}
          </span>
        );
      })}
    </div>
  );
}

function AppTop({ c, title }: { c: FilmCopy; title: string }) {
  return (
    <div className="fm-top">
      <span className="fm-top__store">
        <Mark />
        {c.store}
        <ChevronDown />
      </span>
      <span className="fm-top__title">{title}</span>
      <span className="fm-top__search">
        <Search />
        {c.inbox.search}
      </span>
    </div>
  );
}

function Drop({ c }: { c: FilmCopy["drop"] }) {
  return (
    <Shot id="drop">
      <div className="fm-floor" />
      <div className="fm-zone">
        <div className="fm-zone__top">
          <b>{c.title}</b>
          <span className="fm-zone__state">
            <span className="fm-zone__hint" data-hide={S.drop.busy - 0.1}>
              {c.zone}
            </span>
            <Busy text={c.busy} at={S.drop.busy} />
          </span>
        </div>
        <div className="fm-files">
          {c.files.map((f, i) => {
            const Icon = FILE_ICON[f.kind];
            const [at, x, y, turn] = S.drop.files[i] ?? S.drop.files[0];
            const learn = S.drop.learn[i] ?? 0;
            return (
              <div key={f.name} className="fm-slot">
                <div className="fm-file fm-card" data-throw={`${at},${x},${y},${turn}`}>
                  <span className="fm-file__icon" data-tint={f.tint}>
                    <Icon strokeWidth={1.75} />
                  </span>
                  <span className="fm-file__text">
                    <b>{f.name}</b>
                    <span className="fm-file__note">
                      <span data-hide={learn + S.drop.fill}>{f.note}</span>
                      <span className="fm-file__done" data-pop={learn + S.drop.fill + 0.12}>
                        <Check strokeWidth={3} />
                        {c.learned}
                      </span>
                    </span>
                  </span>
                  <Edge at={[at + F.throw.time * 0.45]}>
                    <i className="fm-learnt" data-tint={f.tint} data-fill={`${learn},${S.drop.fill}`} />
                  </Edge>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Shot>
  );
}

function Ready({ c }: { c: FilmCopy["ready"] }) {
  return (
    <Shot id="ready">
      <div className="fm-floor" />
      <div className="fm-ready">
        <div className="fm-agent fm-card" data-land={S.ready.card}>
          <span className="fm-agent__tile">
            <Mark />
          </span>
          <span className="fm-agent__text">
            <span className="fm-agent__name">
              <b>{c.name}</b>
              <span className="fm-chip" data-tint="turquoise">
                {c.state}
              </span>
            </span>
            <span className="fm-soft">{c.line}</span>
          </span>
          <Edge at={[S.ready.card + 0.25]} />
        </div>
        <div className="fm-ready__row">
          {c.channels.map((x, i) => {
            const at = S.ready.channels[i] ?? 0;
            return (
              <div key={x.id} className="fm-tile fm-card" data-land={at}>
                <Channel id={x.id} />
                <b>{x.name}</b>
                <span className="fm-tile__on" data-pop={at + 0.45}>
                  <Check strokeWidth={3} />
                </span>
                <Edge at={[at + 0.2]} />
              </div>
            );
          })}
        </div>
      </div>
    </Shot>
  );
}

function InboxShot({ c }: { c: FilmCopy }) {
  const x = c.inbox;
  return (
    <Shot id="inbox">
      <div className="fm-app">
        <Rail c={c} on={1} />
        <div className="fm-main">
          <AppTop c={c} title={x.rail[1]} />
          <div className="fm-tabs">
            {x.tabs.map((name, i) => (
              <span key={name} data-on={i === 0 || undefined}>
                {name}
              </span>
            ))}
          </div>
          <div className="fm-row fm-row--head">
            {x.heads.map((name) => (
              <span key={name}>{name}</span>
            ))}
          </div>
          <div className="fm-group">
            <b>{x.group}</b>
            <span>{x.rows.length.toLocaleString(c === homeFilm.ar ? "ar-EG" : "en")}</span>
            <span className="fm-by" data-pop={S.inbox.sorted}>
              <Mark />
              {x.sorted}
            </span>
          </div>
          <div className="fm-rows">
            {x.rows.map((r, i) => (
              <div key={r.text} className="fm-swap" data-swap={`${S.inbox.swap},${i},${r.rank}`} data-place={r.rank}>
                <div className="fm-row fm-slab" data-land={S.inbox.rows[i]}>
                  <span className="fm-row__text">
                    <Channel id={r.channel} />
                    <b>{r.text}</b>
                    {r.rank === 0 ? <Busy text={x.busy} at={S.inbox.busy} /> : null}
                  </span>
                  <span className="fm-row__who">
                    <Avatar text={r.initials} tint={r.tint} />
                    {r.who}
                  </span>
                  <span>
                    <span className="fm-chip" data-tint={r.tint}>
                      {r.label}
                    </span>
                  </span>
                  <span className="fm-row__flag" data-flag={r.flag}>
                    <Flag strokeWidth={0} />
                    {r.urgency}
                  </span>
                  <Edge at={r.rank === 0 ? [S.inbox.busy] : []} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Shot>
  );
}

function Act({ c }: { c: FilmCopy }) {
  const x = c.act;
  return (
    <Shot id="act">
      <div className="fm-chat">
        <div className="fm-tabs">
          {x.tabs.map((name, i) => (
            <span key={name} data-on={i === 0 || undefined}>
              {name}
            </span>
          ))}
        </div>
        <div className="fm-say" data-land={S.act.message}>
          <Avatar text={x.initials} tint="orange" />
          <div>
            <p className="fm-say__who">
              <b>{x.who}</b>
              <Channel id="whatsapp" />
              <span className="fm-soft">{x.time}</span>
            </p>
            <p>{x.ask}</p>
          </div>
        </div>
        <div className="fm-say" data-land={S.act.agent}>
          <span className="fm-say__tile">
            <Mark />
          </span>
          <div>
            <p className="fm-say__who">
              <b>{x.agent}</b>
              <span className="fm-chip" data-tint="turquoise">
                {x.badge}
              </span>
            </p>
            <div className="fm-answer">
              <p className="fm-answer__busy" data-hide={S.act.done - 0.1}>
                <span className="fm-shimmer" data-shimmer={S.act.agent}>
                  {x.busy}
                </span>
                <span className="fm-dots">
                  <i />
                  <i />
                  <i />
                </span>
              </p>
              <p data-show={S.act.done}>{x.done}</p>
            </div>
            <div className="fm-results">
              {x.cards.map((r, i) => {
                const Icon = CARD_ICON[r.icon];
                const at = S.act.cards[i] ?? 0;
                return (
                  <div key={r.title} className="fm-result fm-card" data-land={at}>
                    <span className="fm-file__icon" data-tint={r.tint}>
                      <Icon strokeWidth={1.75} />
                    </span>
                    <b>{r.title}</b>
                    <span className="fm-result__note" data-tint={r.tint}>
                      <Check strokeWidth={3} />
                      {r.note}
                    </span>
                    <Edge at={[at + 0.2]} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </Shot>
  );
}

function DealCard({ x }: { x: { name: string; who: string; value: string } }) {
  return (
    <>
      <b>{x.name}</b>
      <span className="fm-deal__foot">
        <span className="fm-soft">{x.who}</span>
        <span className="fm-deal__value">{x.value}</span>
      </span>
    </>
  );
}

function Deal({ c }: { c: FilmCopy }) {
  const x = c.deal;
  return (
    <Shot id="deal">
      <div className="fm-app">
        <Rail c={c} on={2} />
        <div className="fm-main">
          <AppTop c={c} title={x.title} />
          <div className="fm-board">
            {x.columns.map((col, i) => (
              <div key={col.name} className="fm-column" data-tint={col.tint}>
                <p className="fm-column__name">
                  <i />
                  <b>{col.name}</b>
                </p>
                {i < 2 ? <span className="fm-space" /> : null}
                {col.cards.map((d) => (
                  <div key={d.name} className="fm-deal">
                    <DealCard x={d} />
                  </div>
                ))}
              </div>
            ))}
            <div className="fm-carry" data-move={S.deal.move}>
              <div className="fm-deal fm-card" data-land={S.deal.card}>
                <DealCard x={x.card} />
                <Edge at={[S.deal.card + 0.2, S.deal.move + F.swap.time * 0.85]} />
              </div>
              <span className="fm-by" data-pop={S.deal.by}>
                <Mark />
                {x.by}
              </span>
            </div>
          </div>
        </div>
      </div>
    </Shot>
  );
}

function Task({ c }: { c: FilmCopy }) {
  const x = c.task;
  const row = (r: { name: string; who: string; initials: string; when: string }, tint: Tint) => (
    <>
      <span className="fm-row__text">
        <span className="fm-tick" />
        <b>{r.name}</b>
      </span>
      <span className="fm-row__who">
        <Avatar text={r.initials} tint={tint} />
        {r.who}
      </span>
      <span className="fm-row__when">
        <CalendarClock strokeWidth={1.75} />
        {r.when}
      </span>
    </>
  );
  return (
    <Shot id="task">
      <div className="fm-app">
        <Rail c={c} on={3} />
        <div className="fm-main">
          <AppTop c={c} title={x.title} />
          <div className="fm-row fm-row--task fm-row--head">
            {x.heads.map((name) => (
              <span key={name}>{name}</span>
            ))}
          </div>
          <div className="fm-fresh">
            <div className="fm-row fm-row--task fm-card" data-land={S.task.card}>
              {row(x.fresh, "blue")}
              <Edge at={[S.task.card + 0.25]} />
            </div>
            <span className="fm-by" data-pop={S.task.by}>
              <Mark />
              {x.by}
            </span>
          </div>
          {x.rows.map((r, i) => (
            <div key={r.name} className="fm-row fm-row--task fm-slab" data-land={S.task.rows[i]}>
              {row(r, r.tint)}
              <Edge />
            </div>
          ))}
        </div>
      </div>
    </Shot>
  );
}

/**
 * The hero film: product pictures built from page elements and moved by one clock (play.ts), so it is sharp
 * at any size, speaks the edition's language and weighs nothing. It waits while out of view, can be paused,
 * and stands still on a finished answer for readers who asked for less motion.
 */
export function HeroFilm() {
  const l = useLocale();
  const c = homeFilm[l];
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<FilmPlayer | null>(null);
  const [playing, setPlaying] = useState(true);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const p = filmPlayer(el, dirOf(l) === "rtl");
    player.current = p;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) setPlaying(false);
    p.seek(still ? STILL : 0);
    const seek = (e: Event) => p.seek((e as CustomEvent<number>).detail);
    el.addEventListener("film:seek", seek);
    const o = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { threshold: 0.15 });
    o.observe(el);
    return () => {
      el.removeEventListener("film:seek", seek);
      o.disconnect();
      p.stop();
    };
  }, [l]);

  useEffect(() => {
    if (playing && seen) player.current?.play();
    else player.current?.pause();
  }, [playing, seen]);

  return (
    <div className="fm">
      <div ref={stage} className="fm__stage" role="img" aria-label={c.label}>
        <div className="fm__world" aria-hidden="true">
          <Drop c={c.drop} />
          <Ready c={c.ready} />
          <InboxShot c={c} />
          <Act c={c} />
          <Deal c={c} />
          <Task c={c} />
        </div>
      </div>
      <button
        type="button"
        className="fm__toggle"
        aria-label={playing ? c.pause : c.play}
        onClick={() => setPlaying((p) => !p)}
      >
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
    </div>
  );
}
