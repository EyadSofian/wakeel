import type { Page } from "@playwright/test";

/** Frames in a row the canvas must hold still before a shot. */
const STILL_FRAMES = 10;

/**
 * Waits until every agent canvas on the page has settled: its viewport transform, its size and
 * every card's position the same for ten animation frames in a row. The Build screen fits the
 * agent after the cards are measured and again when the column folds, so a shot taken between two
 * fits caught the cards a pixel apart from the last run. A page without a canvas returns at once.
 */
export async function settleCanvas(page: Page): Promise<void> {
  if ((await page.locator(".react-flow__viewport").count()) === 0) return;
  await page.waitForFunction(
    (needed) => {
      const w = window as typeof window & { __wkCanvas?: { last: string; still: number } };
      const flows = [...document.querySelectorAll<HTMLElement>(".react-flow")];
      const now = flows
        .map((flow) => {
          const box = flow.getBoundingClientRect();
          const viewport = flow.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform ?? "";
          const nodes = [...flow.querySelectorAll<HTMLElement>(".react-flow__node")]
            .map((n) => `${n.dataset["id"]}:${n.style.transform}:${n.offsetWidth}x${n.offsetHeight}`)
            .join(",");
          return `${box.width}x${box.height}|${viewport}|${nodes}`;
        })
        .join(";");
      const state = w.__wkCanvas ?? { last: "", still: 0 };
      state.still = now === state.last && now !== "" ? state.still + 1 : 0;
      state.last = now;
      w.__wkCanvas = state;
      return state.still >= needed;
    },
    STILL_FRAMES,
    { polling: "raf", timeout: 10_000 },
  );
}

/** What the page's own origin reads as in a shot's code samples. */
export const SHOT_ORIGIN = "https://studio.wakeelk.test";

/**
 * Code samples print the page's origin (the connection's curl example uses `location.origin`), so
 * a shot taken on another preview port differed from its baseline in that one line. The origin is
 * written as one fixed value in code text before the shot; nothing else on the page changes.
 */
export async function steadyOrigin(page: Page): Promise<void> {
  await page.evaluate((fixed) => {
    const origin = window.location.origin;
    for (const el of document.querySelectorAll("pre, code")) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.textContent?.includes(origin)) node.textContent = node.textContent.replaceAll(origin, fixed);
      }
    }
  }, SHOT_ORIGIN);
}

/** Everything a shot waits for or holds steady before it is taken. */
export async function readyForShot(page: Page): Promise<void> {
  await settleCanvas(page);
  await steadyOrigin(page);
}
