import { ENDONYM, LOCALES, useLocale } from "../i18n";

/**
 * English and Arabic.
 *
 * Each option is written in its own language — a language menu never translates its own options,
 * because somebody who cannot read the current one still has to find theirs. Switching sets `lang`
 * and `dir` on the document, so the whole shell mirrors without a second stylesheet.
 */
export function LanguageSwitcher() {
  const { locale, setLocale } = useLocale();

  return (
    // A fieldset rather than role="group": the semantic element carries the grouping without
    // an ARIA attribute, and its legend names the group for a screen reader.
    <fieldset className="bo-nav">
      <legend className="sr-only">{ENDONYM[locale]}</legend>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          className="bo-nav-link"
          lang={l}
          aria-current={l === locale ? "true" : undefined}
          onClick={() => setLocale(l)}
        >
          {ENDONYM[l]}
        </button>
      ))}
    </fieldset>
  );
}
