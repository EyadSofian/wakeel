/**
 * Everything the Studio needs to speak Arabic, in one chunk that `catalogues.ts` loads on demand:
 * the interface catalogue and the Arabic twin of the api's errors. An English session never
 * downloads it (ADR-102 §2 first-load budget).
 */
export { ar } from "./messages/ar";
export { ERRORS_AR } from "./messages/ar/errors";
