import { Dropdown, type DropdownOption, WakeelkIcon } from "@wakeel/ui";
import { DIRECTION, ENDONYM, LOCALES, type Locale, useLocale } from "../../i18n";

/**
 * Language choice (ADR-066 WP3, VR-04). Uses the shared `Dropdown`, so the auth screen does not
 * carry a one-off select.
 *
 * Each language is written in its own script and never translated into the current one, so a
 * reader who cannot read the current interface can still find their own.
 */
const OPTIONS: readonly DropdownOption<Locale>[] = LOCALES.map((locale) => ({
  value: locale,
  label: ENDONYM[locale],
  lang: locale,
}));

export function LanguageSwitcher({ label }: { label: string }) {
  const { locale, setLocale } = useLocale();
  return (
    <Dropdown
      value={locale}
      options={OPTIONS}
      onChange={setLocale}
      label={label}
      dir={DIRECTION[locale]}
      size="large"
      quiet
      icon={<WakeelkIcon name="globe" className="wk-dropdown-icon size-icon" />}
    />
  );
}
