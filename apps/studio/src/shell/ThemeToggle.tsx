import { WakeelkIcon } from "@wakeel/ui";
import { useEffect, useState } from "react";

const STORAGE_KEY = "wakeel-studio-theme";
type Theme = "light" | "dark";

function effectiveTheme(): Theme {
  if (typeof document === "undefined") return "light";
  const pinned = document.documentElement.dataset["theme"];
  if (pinned === "light" || pinned === "dark") return pinned;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Already-translated labels. Optional, so the shell's existing call sites are unchanged. */
export interface ThemeToggleLabels {
  toLight: string;
  toDark: string;
}

/** Uses the existing data-theme contract; the inline boot script applies a saved theme before paint. */
export function ThemeToggle({
  labels,
  size = "default",
}: {
  labels?: ThemeToggleLabels;
  size?: "default" | "large";
} = {}) {
  const [theme, setTheme] = useState<Theme>(effectiveTheme);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setTheme(effectiveTheme());
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const next = theme === "light" ? "dark" : "light";
  const label = labels === undefined ? `Switch to ${next} theme` : next === "light" ? labels.toLight : labels.toDark;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`wk-press flex ${size === "large" ? "size-control-lg" : "size-control"} items-center justify-center rounded-sm border border-hairline bg-surface text-secondary transition-colors hover:border-strong hover:bg-subtle hover:text-primary`}
      onClick={() => {
        document.documentElement.dataset["theme"] = next;
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Browsers with disabled storage can still switch themes for this page.
        }
        setTheme(next);
      }}
    >
      {theme === "light" ? (
        <WakeelkIcon name="moon" className="size-icon" />
      ) : (
        <WakeelkIcon name="sun" className="size-icon" />
      )}
    </button>
  );
}
