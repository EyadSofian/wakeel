/**
 * Fixed-window message limits per visitor address (ADR-061): a minute window and a day window.
 * In memory: one demo server process, and a restart forgiving everyone is acceptable for a test page.
 */
export interface Limiter {
  /** True if the address may send one more message now; counts it when it may. */
  take(address: string): boolean;
}

export function createLimiter(options: { perMinute: number; perDay: number; now: () => number }): Limiter {
  const windows = new Map<string, { minute: number; minuteCount: number; day: number; dayCount: number }>();
  return {
    take(address) {
      const t = options.now();
      const minute = Math.floor(t / 60_000);
      const day = Math.floor(t / 86_400_000);
      const w = windows.get(address) ?? { minute, minuteCount: 0, day, dayCount: 0 };
      if (w.minute !== minute) Object.assign(w, { minute, minuteCount: 0 });
      if (w.day !== day) Object.assign(w, { day, dayCount: 0 });
      if (w.minuteCount >= options.perMinute || w.dayCount >= options.perDay) {
        windows.set(address, w);
        return false;
      }
      w.minuteCount++;
      w.dayCount++;
      windows.set(address, w);
      // Keep memory bounded: drop addresses whose day is over.
      if (windows.size > 10_000) for (const [k, v] of windows) if (v.day !== day) windows.delete(k);
      return true;
    },
  };
}
