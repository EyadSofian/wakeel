import { createContext, type ReactNode, useContext } from "react";

/**
 * The app's own controls at the top end of the content (ADR-101): the theme, the language and the
 * person's menu. They used to sit in a box at the foot of the column; now every page's header (the
 * dashboard header, or the context bar on Build and Test) draws them in the same corner, top right
 * in English and top left in Arabic.
 *
 * The frame provides them once; a header reads them here, so no page passes them along. Nothing in
 * here fetches data: the app builds the controls and hands them over.
 */
const Utilities = createContext<ReactNode>(null);

export function FrameUtilitiesProvider({ value, children }: { value: ReactNode; children: ReactNode }) {
  return <Utilities.Provider value={value}>{children}</Utilities.Provider>;
}

/** The controls the frame provided, or null outside a frame that has them. */
export function useFrameUtilities(): ReactNode {
  return useContext(Utilities);
}

/** The group the controls sit in, in the order the app gives them. */
export function FrameUtilities({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of buttons and menus, not a form fieldset
    <div className="wk-utilities" role="group" aria-label={label}>
      {children}
    </div>
  );
}

/**
 * The theme as one icon button. It shows the theme it switches to (a moon on a light page), and
 * the two icons trade places when pressed: the outgoing one turns away as the incoming one turns
 * in (`--motion-swap-*`). With reduced motion they only cross-fade.
 */
export function ThemeSwitch({
  theme,
  onToggle,
  labels,
  sun,
  moon,
}: {
  theme: "light" | "dark";
  onToggle: () => void;
  labels: { toLight: string; toDark: string };
  /** The app's own icons (each app has its icon set). */
  sun: ReactNode;
  moon: ReactNode;
}) {
  const label = theme === "light" ? labels.toDark : labels.toLight;
  return (
    <button
      type="button"
      className="wk-utility wk-theme-switch"
      data-theme-now={theme}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <span className="wk-theme-switch__icon wk-theme-switch__icon--moon" aria-hidden="true">
        {moon}
      </span>
      <span className="wk-theme-switch__icon wk-theme-switch__icon--sun" aria-hidden="true">
        {sun}
      </span>
    </button>
  );
}

/**
 * The language as a two-way segmented control ("EN | ع"). Each segment is written in its own
 * language and names it in full for assistive technology and as its tooltip.
 */
export function LanguageSwitch({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; short: string; name: string; lang: string }[];
  onChange: (value: string) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a two-button switch, not a form fieldset
    <div className="wk-lang-switch" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="wk-lang-switch__option"
          aria-pressed={option.value === value}
          aria-label={option.name}
          title={option.name}
          lang={option.lang}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
        >
          {option.short}
        </button>
      ))}
    </div>
  );
}
