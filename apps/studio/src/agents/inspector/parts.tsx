import type { AgentSpecInput } from "@wakeel/contracts/browser";
import { TypeTile } from "@wakeel/ui";
import { type LucideIcon, NotebookPen } from "lucide-react";
import type { ReactNode } from "react";
import { useAgent } from "../store";

/** What the inspector's field groups share: the edit callback, the issue lookup and the card. */

export type Edit = (change: (current: AgentSpecInput) => AgentSpecInput) => void;

export type InspectorTab = "configuration" | "conversation" | "inputs";

/** A code tool's language and an example address: names and code, the same in every locale. */
export const CODE_LANGUAGE = "JavaScript";
export const EXAMPLE_URL = "https://api.example.com/orders/{order_id}";

export function useIssue(path: string): string | undefined {
  return useAgent((s) => s.issues.find((i) => i.path === path || i.path.startsWith(`${path}.`))?.message);
}

/**
 * One group of fields as a card on the inspector's canvas (ADR-092): an ink tile and a title, then
 * the fields. The inspector reads as a stack of cards, like the dashboard, not one long form.
 */
export function Section({
  title,
  icon: Glyph = NotebookPen,
  actions,
  children,
}: {
  title?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="wk-insp-card">
      {title ? (
        <header className="wk-insp-card__head">
          <TypeTile icon={<Glyph />} tone="ink" size="sm" />
          <h3 className="flex-1 text-body font-semibold text-primary">{title}</h3>
          {actions}
        </header>
      ) : null}
      {children}
    </section>
  );
}
