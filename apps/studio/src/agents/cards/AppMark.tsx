import { Boxes } from "lucide-react";

/** The Odoo connection mark uses a shared icon and its provider's tile colour. */
export function AppMark({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <span className={`wk-app-mark wk-app-mark--${size}`} aria-hidden="true">
      <Boxes />
    </span>
  );
}
