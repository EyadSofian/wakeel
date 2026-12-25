import { useSyncExternalStore } from "react";

/** Whether the window is narrower than `width`. Follows it as it turns or is resized. */
export function useBelow(width: number): boolean {
  const query = `(max-width: ${width - 1}px)`;
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** A phone's width (ADR-141): the same limit as `styles/phone.css`. */
export const usePhone = () => useBelow(768);
