import { useSyncExternalStore } from "react";
import { WakeelkIcon } from "./WakeelkIcon";

/*
 * Shared by the Studio and the Back Office.
 *
 * Both are served from one origin, so they must agree on where the choice is kept or a person who
 * picks dark in one finds the other bright. They had a copy each for a while, which is two places
 * to keep that agreement true; this is one.
 *
 * The key still says "studio" because it is the key already in people's browsers, and renaming it
 * would silently reset everyone's theme.
 */
const STORAGE_KEY = "wakeel-studio-theme";
export type Theme = "light" | "dark";

function effectiveTheme(): Theme {
  if (typeof document === "undefined") return "light";
  // Light is the standard theme; dark only when chosen (index.html pins it before first paint).
  return document.documentElement.dataset["theme"] === "dark" ? "dark" : "light";
}

/**
 * The page's theme and a toggle that remembers the choice. Every control that switches the theme
 * (this button, the Studio's account menu, the Back Office column) reads the same attribute, so
 * they never disagree about which theme is on.
 */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => observer.disconnect();
    },
    effectiveTheme,
    () => "light" as const,
  );
  const toggle = () => {
    const next = theme === "light" ? "dark" : "light";
    document.documentElement.dataset["theme"] = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Browsers with disabled storage can still switch themes for this page.
    }
  };
  return [theme, toggle];
}

/** Already-translated labels. Optional, so the shell's existing call sites are unchanged. */
export interface ThemeToggleLabels {
  toLight: string;
  toDark: string;
}

/** Uses the data-theme contract; each app's boot script applies a saved theme before first paint. */
export function ThemeToggle({
  labels,
  size = "default",
  quiet = false,
}: {
  labels?: ThemeToggleLabels;
  size?: "default" | "large";
  /** Drops the border and resting fill: a toolbar control, not a form row (ADR-066 V4). */
  quiet?: boolean;
} = {}) {
  const [theme, toggle] = useTheme();

  const next = theme === "light" ? "dark" : "light";
  const label = labels === undefined ? `Switch to ${next} theme` : next === "light" ? labels.toLight : labels.toDark;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`wk-press wk-quiet-control flex ${size === "large" ? "size-control-lg" : "size-control"} items-center justify-center rounded-sm text-secondary transition-colors hover:text-primary ${quiet ? "" : "border border-hairline bg-surface hover:border-strong hover:bg-subtle"}`}
      onClick={toggle}
    >
      {theme === "light" ? (
        <WakeelkIcon name="moon" className="size-icon" />
      ) : (
        <WakeelkIcon name="sun" className="size-icon" />
      )}
    </button>
  );
}
