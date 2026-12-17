import { ar } from "./messages/ar";
import { en } from "./messages/en";

/** Both catalogues as plain records, for tests that check a screen's copy exists in each. */
export const catalogue = (): { en: Record<string, string>; ar: Record<string, string> } => ({ en, ar });
