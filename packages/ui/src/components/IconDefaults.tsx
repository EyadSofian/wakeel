import { LucideProvider } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The one icon set's defaults (design system §2.3, ADR-104): Lucide at stroke 1.75. An icon's own
 * `strokeWidth` still wins. Size comes from the icon's class or its container; an app that wants
 * icons to follow the text around them sets `svg.lucide` to 1em in its base layer.
 */
export function IconDefaults({ children }: { children: ReactNode }) {
  return <LucideProvider strokeWidth={1.75}>{children}</LucideProvider>;
}
