import type { IntegrationProvider } from "@wakeel/contracts/browser";
import { Database, Mail } from "lucide-react";
import { APP_PATHS } from "./app-paths";

const PLAIN = { email: Mail, database: Database };

/**
 * An app's own logo in its own colour on the logo tile (ADR-140), the same tile a channel's logo
 * sits on. A mailbox and a database belong to no brand, so they wear a plain icon in ink.
 * Decorative: the name is always written next to it.
 */
export function AppMark({ provider, size = "md" }: { provider: IntegrationProvider; size?: "md" | "lg" }) {
  if (provider === "email" || provider === "database") {
    const Plain = PLAIN[provider];
    return (
      <span className={`wk-mark wk-mark--${size}`} aria-hidden="true">
        <Plain strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <span className={`wk-mark wk-mark--${size}`} data-app={provider} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor" focusable="false" aria-hidden="true">
        <path d={APP_PATHS[provider]} />
      </svg>
    </span>
  );
}
