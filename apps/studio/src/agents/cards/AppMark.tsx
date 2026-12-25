import type { IntegrationProvider } from "@wakeel/contracts/browser";
import { Boxes, BriefcaseBusiness, Database, Mail, Sheet } from "lucide-react";

const marks = { odoo: Boxes, google_sheets: Sheet, zoho_crm: BriefcaseBusiness, email: Mail, database: Database };

/** Each tile pairs a shared icon with the provider's colour. */
export function AppMark({ provider, size = "md" }: { provider: IntegrationProvider; size?: "md" | "lg" }) {
  const Mark = marks[provider];
  return (
    <span className={`wk-app-mark wk-app-mark--${size}`} data-provider={provider} aria-hidden="true">
      <Mark />
    </span>
  );
}
