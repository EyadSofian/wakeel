/**
 * ADR-123 §2: the web chat's popups. The schema and the reader live in `@wakeel/contracts` (ADR-124
 * §1) so the API writes, the Studio edits and its preview draws exactly what the widget reads.
 */
export { MAX_WIDGET_POPUPS, WidgetPopup, widgetPopups } from "@wakeel/contracts";
