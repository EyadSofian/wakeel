import { Button, formatStat, Skeleton } from "@wakeel/ui";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useLocale } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import "../../styles/settings.css";

/** A block of a settings page (ADR-143): a tray with what it is, its content on a panel, and a foot. */
export function SetCard({
  title,
  about,
  icon,
  mark,
  actions,
  foot,
  flush = false,
  busy,
  children,
}: {
  title: string;
  about?: ReactNode;
  icon?: ReactNode;
  /** A company's logo instead of an icon. */
  mark?: ReactNode;
  actions?: ReactNode;
  foot?: ReactNode;
  /** No padding: a table or a list that runs to the edges. */
  flush?: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="wk-set wk-draws" aria-labelledby={id} aria-busy={busy}>
      <header className="wk-set__head">
        {mark ??
          (icon ? (
            <span className="wk-set__icon" aria-hidden="true">
              {icon}
            </span>
          ) : null)}
        <div className="wk-set__words">
          <h2 id={id} className="wk-hub__title">
            {title}
          </h2>
          {about ? <p className="wk-hub__about">{about}</p> : null}
        </div>
        {actions}
      </header>
      <div className={flush ? "wk-set__body wk-set__body--flush" : "wk-set__body"}>{children}</div>
      {foot ? <footer className="wk-set__foot">{foot}</footer> : null}
    </section>
  );
}

/** Something to copy (an ID, a command) in a box of its own. Always written left to right. */
export function CopyBox({ text }: { text: string }) {
  const s = useSettingsT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="wk-copy">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long line scrolls, and the keyboard must reach it (WCAG 2.1.1) */}
      <code dir="ltr" tabIndex={0}>
        {text}
      </code>
      <Button
        size="compact"
        icon={copied ? <Check /> : <Copy />}
        onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}
      >
        {s(copied ? "settings.copied" : "settings.copy")}
      </Button>
    </div>
  );
}

/** A page's numbers in one row, each with the line icon and the words of what it counts. */
export function Tally({
  items,
  loading,
}: {
  items: { id: string; icon: ReactNode; label: string; value: number }[];
  loading: boolean;
}) {
  const { locale } = useLocale();
  return (
    <dl className="wk-tally" aria-busy={loading}>
      {items.map((i) => (
        <div key={i.id} className="wk-draws">
          <dt>
            {i.icon}
            {i.label}
          </dt>
          <dd>{loading ? <Skeleton className="h-7 w-9" /> : formatStat(i.value, locale)}</dd>
        </div>
      ))}
    </dl>
  );
}
