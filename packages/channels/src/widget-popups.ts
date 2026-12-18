import { MAX_WIDGET_POPUPS, WidgetPopup } from "@wakeel/contracts";

/**
 * ADR-123 §2: the web chat's popups. The schema lives in `@wakeel/contracts` (ADR-124 §1) so the API
 * writes and the Studio edits exactly what the widget reads here.
 */
export { MAX_WIDGET_POPUPS, WidgetPopup };

/** The channel's popups, each checked on its own: one bad entry is dropped, not the whole list. */
export function widgetPopups(value: unknown): WidgetPopup[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_WIDGET_POPUPS).flatMap((p) => {
    const parsed = WidgetPopup.safeParse(p);
    return parsed.success ? [parsed.data] : [];
  });
}
