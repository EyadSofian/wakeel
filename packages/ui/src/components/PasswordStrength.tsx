import { type CSSProperties, useId, useState } from "react";
import { assessPassword, type PasswordBand } from "../password-strength";

/**
 * A thin bar under a password field, and the real rule behind an info control.
 *
 * Two things it is careful about.
 *
 * **It never contradicts the server.** The only rule the API enforces is length, so the tooltip
 * states that length and nothing else. A meter that implies a symbol is required, when the API
 * would happily accept a passphrase without one, is a lie about the product — and the form's own
 * validation uses `meetsMinimum`, never the band.
 *
 * **The value never leaves the field.** It is read to compute a band and is not stored, echoed
 * into an attribute, or put anywhere a screen reader or an autofill heuristic would find it. The
 * live region announces the band, never the password.
 */

export interface PasswordStrengthProps {
  value: string;
  /** `PASSWORD_MIN_LENGTH` from the contracts, passed in so this package stays presentational. */
  minimum: number;
  maximum: number;
  labels: {
    /** Accessible name for the bar, e.g. "Password strength". */
    meter: string;
    /** The info control's accessible name, e.g. "What makes a valid password?". */
    requirements: string;
    /** One sentence stating the server's rule, with {min} and {max} already filled. */
    rule: string;
    /** A line of advice. Advice, not a requirement — say so in the copy. */
    advice: string;
    /** The rule in a few words, shown before anything is typed. Takes {min} and {max}. */
    hint: string;
    tooShort: string;
    weak: string;
    fair: string;
    good: string;
    strong: string;
  };
}

export function PasswordStrength({ value, minimum, maximum, labels }: PasswordStrengthProps) {
  const { band, fill } = assessPassword(value, minimum);
  const [open, setOpen] = useState(false);
  const tipId = useId();

  const bandLabel: Record<Exclude<PasswordBand, "empty">, string> = {
    tooShort: labels.tooShort,
    weak: labels.weak,
    fair: labels.fair,
    good: labels.good,
    strong: labels.strong,
  };
  const text = band === "empty" ? "" : bandLabel[band];

  return (
    <div className="wk-pw">
      <div className="wk-pw-row">
        {/*
          Nothing typed yet: say the rule rather than show an empty bar beside a lone icon. The row
          keeps its height either way, so the fields below never move.
        */}
        {band === "empty" ? (
          <span className="wk-pw-hint" dir="auto">
            {labels.hint.replace("{min}", String(minimum)).replace("{max}", String(maximum))}
          </span>
        ) : null}
        {/*
          A track and a fill with the meter role, not the native element: a native meter cannot
          animate its value, and the bar should grow and change colour as the password improves
          (Eyad, 2026-12-13). The value and its word are the meter's accessible value.
        */}
        {band === "empty" ? null : (
          // biome-ignore lint/a11y/useSemanticElements: <meter> cannot transition its fill
          <span
            className="wk-pw-meter"
            role="meter"
            data-band={band}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(fill * 100)}
            aria-label={labels.meter}
            aria-valuetext={text}
          >
            <span className="wk-pw-fill" style={{ "--wk-fill": fill } as CSSProperties} />
          </span>
        )}
        {/* The meter already carries this word in aria-valuetext; on screen it is the same word. */}
        {band === "empty" ? null : (
          <span className="wk-pw-band" data-band={band} aria-hidden="true" dir="auto">
            {text}
          </span>
        )}

        {/*
          Hover and focus both open it, and Escape closes it: a tooltip only a mouse can reach is
          not available to the person most likely to want it.
        */}
        <button
          type="button"
          className="wk-pw-info"
          aria-label={labels.requirements}
          aria-expanded={open}
          aria-describedby={open ? tipId : undefined}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
            <title>{labels.requirements}</title>
            <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 7.25v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="4.9" r="0.85" fill="currentColor" />
          </svg>
        </button>
      </div>

      {open ? (
        <div className="wk-pw-tip" id={tipId} role="tooltip" dir="auto">
          <p className="wk-pw-tip-rule">
            {labels.rule.replace("{min}", String(minimum)).replace("{max}", String(maximum))}
          </p>
          <p className="wk-pw-tip-advice">{labels.advice}</p>
        </div>
      ) : null}
    </div>
  );
}
