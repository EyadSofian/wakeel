import {
  type AccountMenuEntry,
  FrameAccountMenu,
  FrameUtilities,
  LanguageSwitch,
  ThemeSwitch,
  useTheme,
} from "@wakeel/ui";
import type { ReactNode } from "react";
import { ENDONYM, isLocale, LOCALES, type Locale, SHORT_NAME } from "./i18n/locales";

export interface AppUtilitiesProps {
  /** Each app's own words for the controls, from its catalogue. */
  labels: { controls: string; toLight: string; toDark: string; language: string; menu: string };
  /** Each app's icon set; the controls are the same. */
  icons: { sun: ReactNode; moon: ReactNode };
  locale: Locale;
  onLocaleChange: (next: Locale) => void;
  /** The person's menu; left out while the session is still loading. */
  account?: {
    name: string;
    email: string;
    entries: readonly AccountMenuEntry[];
    signOut: { label: string; icon: ReactNode; onSelect: () => void };
  };
}

const LANGUAGE_OPTIONS = LOCALES.map((l) => ({ value: l, short: SHORT_NAME[l], name: ENDONYM[l], lang: l }));

/**
 * The controls at the top end of every page in both apps (ADR-101, ADR-102 §3): the theme as one
 * icon button, the language as a two-way switch, and the person's avatar opening their menu. The
 * apps differ only in their words, their icons and their menu entries.
 */
export function AppUtilities({ labels, icons, locale, onLocaleChange, account }: AppUtilitiesProps) {
  const [theme, toggleTheme] = useTheme();
  return (
    <FrameUtilities label={labels.controls}>
      <ThemeSwitch
        theme={theme}
        onToggle={toggleTheme}
        labels={{ toLight: labels.toLight, toDark: labels.toDark }}
        sun={icons.sun}
        moon={icons.moon}
      />
      <LanguageSwitch
        label={labels.language}
        value={locale}
        options={LANGUAGE_OPTIONS}
        onChange={(next) => {
          if (isLocale(next)) onLocaleChange(next);
        }}
      />
      {account === undefined ? null : (
        <FrameAccountMenu
          label={labels.menu}
          name={account.name}
          email={account.email}
          entries={account.entries}
          signOut={account.signOut}
        />
      )}
    </FrameUtilities>
  );
}
