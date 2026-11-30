import { ChevronDown, Globe } from "lucide-react";
import { ENDONYM, isLocale, LOCALES, useLocale } from "../../i18n";

/**
 * Language choice (ADR-066 WP3). A native `<select>`: keyboard behaviour, the platform's own
 * picker on a phone and screen-reader support come for free, and it adds nothing to the bundle.
 *
 * Each language is written in its own script, never translated into the current one, so a reader
 * who cannot read the current interface can still find their language.
 */
export function LanguageSwitcher({ label }: { label: string }) {
  const { locale, setLocale } = useLocale();
  return (
    <span className="relative inline-flex items-center">
      <Globe
        className="pointer-events-none absolute start-4 size-icon text-tertiary"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <select
        aria-label={label}
        value={locale}
        onChange={(e) => {
          if (isLocale(e.target.value)) setLocale(e.target.value);
        }}
        className="h-control-lg appearance-none rounded-sm border border-hairline bg-surface ps-11 pe-10 text-body font-medium text-primary transition-colors hover:border-strong"
      >
        {LOCALES.map((option) => (
          <option key={option} value={option} lang={option}>
            {ENDONYM[option]}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute end-4 size-icon text-tertiary"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </span>
  );
}
