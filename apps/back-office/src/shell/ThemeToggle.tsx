import { useEffect, useState } from "react";
import { useT } from "../i18n";

/**
 * Light and dark, sharing the Studio's contract.
 *
 * The same `data-theme` attribute and the same `wakeel-studio-theme` storage key, because both
 * applications are served from one origin and a person who chose dark in the Studio should not
 * find the Back Office bright. That shared contract — not shared code — is what keeps them in
 * step; the component itself is small enough that duplicating it costs less than making the
 * Studio import from a new place mid-flight.
 */

const STORAGE_KEY = "wakeel-studio-theme";
type Theme = "light" | "dark";

function effectiveTheme(): Theme {
  const pinned = document.documentElement.dataset["theme"];
  if (pinned === "light" || pinned === "dark") return pinned;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThemeToggle() {
  const t = useT();
  const [theme, setTheme] = useState<Theme>(effectiveTheme);

  // Follows the system while nothing is pinned, so an unset preference still tracks the OS.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setTheme(effectiveTheme());
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const next: Theme = theme === "light" ? "dark" : "light";

  return (
    <button
      type="button"
      className="bo-nav-link"
      aria-pressed={theme === "dark"}
      onClick={() => {
        document.documentElement.dataset["theme"] = next;
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Storage can be disabled; the page still switches for this visit.
        }
        setTheme(next);
      }}
    >
      {t("app.theme")}
    </button>
  );
}
