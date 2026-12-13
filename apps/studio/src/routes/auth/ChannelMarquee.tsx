import { ChatCircleDots, Pause, Play } from "@phosphor-icons/react";
import { type CSSProperties, useId, useState } from "react";
import { useT } from "../../i18n";
import { CHANNEL_ROW, type ChannelItem } from "./channels";

/**
 * ADR-098: the channels a Wakeelk agent answers on, as their marks, passing along the foot of the
 * brand panel in a seamless loop. The row is drawn twice side by side and the track slides by one
 * row's width, so the second copy lands exactly where the first began. The copy is hidden from
 * assistive technology; the first row is a list with a name per mark.
 *
 * It stops while the pointer is over it or focus is inside it, and the button keeps it stopped
 * (WCAG 2.2.2: anything that moves for more than five seconds can be paused). With reduced motion
 * nothing moves: one row rests in place, the copy and the button are not shown.
 */
export function ChannelMarquee({ order }: { order: number }) {
  const t = useT();
  const labelId = useId();
  const [paused, setPaused] = useState(false);
  return (
    <section className="wk-marquee" aria-labelledby={labelId} style={{ "--wk-order": order } as CSSProperties}>
      <div className="wk-marquee__head">
        <h3 id={labelId} className="wk-marquee__label" dir="auto">
          {t("auth.show.connects")}
        </h3>
        <button
          type="button"
          className="wk-marquee__toggle"
          aria-pressed={paused}
          aria-label={t("auth.show.pauseLogos")}
          title={t("auth.show.pauseLogos")}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? <Play weight="fill" aria-hidden="true" /> : <Pause weight="fill" aria-hidden="true" />}
        </button>
      </div>
      <div className="wk-marquee__viewport">
        <div className="wk-marquee__track" data-paused={paused || undefined}>
          <Row items={CHANNEL_ROW} webChat={t("auth.show.webChat")} />
          <Row items={CHANNEL_ROW} webChat={t("auth.show.webChat")} copy />
        </div>
      </div>
    </section>
  );
}

function Row({ items, webChat, copy = false }: { items: readonly ChannelItem[]; webChat: string; copy?: boolean }) {
  return (
    <ul className="wk-marquee__row" aria-hidden={copy || undefined}>
      {items.map((item) =>
        item.kind === "mark" ? (
          <li key={item.mark.id} className="wk-marquee__item">
            <svg className="wk-marquee__mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={item.mark.path} />
            </svg>
            <span lang="en" dir="ltr">
              {item.mark.name}
            </span>
          </li>
        ) : (
          <li key="web-chat" className="wk-marquee__item">
            <ChatCircleDots className="wk-marquee__mark" weight="fill" aria-hidden="true" />
            <span dir="auto">{webChat}</span>
          </li>
        ),
      )}
    </ul>
  );
}
