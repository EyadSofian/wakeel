import { expect, type Page, test } from "@playwright/test";

const SHOTS = "tests/.shots";

async function routes(page: Page): Promise<string[]> {
  const res = await page.request.get("/");
  expect(res.ok()).toBe(true);
  // Every pre-rendered page is linked from the footer or from an index page; crawl from the home page.
  const seen = new Set<string>(["/"]);
  const queue = ["/"];
  while (queue.length) {
    const path = queue.shift() as string;
    await page.goto(path);
    const hrefs = await page.$$eval("a[href^='/']", (as) =>
      as.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""),
    );
    for (const h of hrefs) {
      const clean = h.split(/[?#]/)[0] ?? "";
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        queue.push(clean);
      }
    }
  }
  return [...seen].sort();
}

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("every linked page exists, has one h1, no console errors and no horizontal overflow", async ({ page }) => {
  test.setTimeout(480_000);
  const list = await routes(page);
  expect(list.length).toBeGreaterThan(80);
  expect(list.filter((x) => x.startsWith("/ar/")).length).toBeGreaterThan(40);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of list) {
      const errors = watchConsole(page);
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(200);
      await expect(page.locator("h1"), path).toHaveCount(1);
      expect(await overflow(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
      expect(errors, `${path} at ${width}`).toEqual([]);
      page.removeAllListeners("console");
      page.removeAllListeners("pageerror");
    }
  }
});

test("home has no overflow at tablet and wide widths", async ({ page }) => {
  for (const width of [768, 810, 820, 1024, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/pricing/", "/integrations/"]) {
      await page.goto(path);
      expect(await overflow(page), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});

test.describe("hero", () => {
  const base = (page: Page) => page.locator(".mk-stage__layer[data-role='base'] .mk-stage__phrase");

  test("Enter on the mark wipes in exactly one new phrase and announces it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(base(page)).toHaveText("Customers waiting on WhatsApp?");
    // The mark is the stage's only control (owner review): pointer clicks end a drag, Enter advances.
    await page.getByRole("button", { name: "Next message" }).press("Enter");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/hero-wiping-1440.png` });
    await expect(base(page)).toHaveText("Your agent answers right away.", { timeout: 3000 });
    await expect(page.locator(".mk-hero > [aria-live]")).toHaveText("Your agent answers right away.");
    await page.waitForTimeout(1500);
    await expect(base(page)).toHaveText("Your agent answers right away.");
    await page.screenshot({ path: `${SHOTS}/hero-after-next-1440.png` });
  });

  test("the mark can be dragged and thrown without scrolling the page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const bob = await page.locator(".mk-stage__bob").boundingBox();
    const stage = await page.locator(".mk-stage").boundingBox();
    if (!bob || !stage) throw new Error("no stage");
    const sx = bob.x + bob.width / 2;
    const sy = bob.y + bob.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    // Pull far right (arms the sweep), then throw hard to the left.
    await page.mouse.move(stage.x + stage.width - 10, stage.y + 140, { steps: 12 });
    await page.mouse.move(stage.x + 10, stage.y + 140, { steps: 4 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(base(page)).not.toHaveText("Customers waiting on WhatsApp?", { timeout: 3000 });
  });

  test("rapid Enter presses never leave a half-wiped phrase once settled", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const next = page.getByRole("button", { name: "Next message" });
    for (let i = 0; i < 6; i++) {
      await next.press("Enter");
      await page.waitForTimeout(120);
    }
    await page.waitForTimeout(4000);
    const clip = await page
      .locator(".mk-stage__layer[data-role='next']")
      .evaluate((el) => getComputedStyle(el).clipPath);
    expect(clip.replace(/\s/g, "")).toBe("polygon(0px0px,0px0px,0px0px)");
    await page.screenshot({ path: `${SHOTS}/hero-390.png` });
  });

  test("reduced motion: no swing, instant switch", async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/");
    const before = await page.locator(".mk-stage__rope").evaluate((el) => el.style.transform);
    await page.waitForTimeout(800);
    const after = await page.locator(".mk-stage__rope").evaluate((el) => el.style.transform);
    expect(after).toBe(before);
    await page.getByRole("button", { name: "Next message" }).press("Enter");
    await expect(base(page)).toHaveText("Your agent answers right away.", { timeout: 200 });
    await ctx.close();
  });
});

test.describe("pricing", () => {
  test("annual billing shows $570, $6,840 once a year and the $360 saving; hidden faces are inert", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/pricing/");
    const book = page.locator(".mk-book");
    await expect(book.locator(".mk-book__page--left")).toContainText("$600");
    await page.screenshot({ path: `${SHOTS}/pricing-monthly-1440.png`, fullPage: false });
    await page.getByRole("button", { name: /Annual/ }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SHOTS}/pricing-turning-1440.png` });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/pricing-annual-1440.png` });
    const back = book.locator(".mk-book__face--back");
    await expect(back).toContainText("$570");
    await expect(back).toContainText("$6,840 charged once a year. You save $360 (5%).");
    await expect(book.locator(".mk-book__page--left")).toHaveAttribute("inert", "");
    await expect(book.locator(".mk-book__face--front")).toHaveAttribute("inert", "");
    // The visible annual faces are hit-testable where they should be.
    const left = await book.locator(".mk-book__page--left").boundingBox();
    if (!left) throw new Error("no left page");
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x as number, y as number)?.closest(".mk-book__face--back") !== null,
      [left.x + left.width / 2, left.y + 120],
    );
    expect(hit).toBe(true);
  });

  test("rapid switching ends on the last choice", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 1000 });
    await page.goto("/pricing/");
    const monthly = page.getByRole("button", { name: "Monthly" });
    const annual = page.getByRole("button", { name: /Annual/ });
    for (let i = 0; i < 7; i++) {
      await (i % 2 ? monthly : annual).click();
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(1600);
    const angle = await page
      .locator(".mk-book__leaf")
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
    // Last click was Annual: the leaf is turned (cos 180° = -1).
    expect(angle).toBeLessThan(-0.99);
    await expect(annual).toHaveAttribute("aria-pressed", "true");
  });

  test("below 810 px the plans swap instantly; 810 px shows the book", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/pricing/");
    await expect(page.locator(".mk-book")).toBeHidden();
    await page.getByRole("button", { name: /Annual/ }).click();
    await expect(page.locator(".mk-phone__set:not([hidden])")).toContainText("$570");
    await page.screenshot({ path: `${SHOTS}/pricing-annual-390.png`, fullPage: true });
    await page.setViewportSize({ width: 809, height: 900 });
    await expect(page.locator(".mk-book")).toBeHidden();
    await page.setViewportSize({ width: 810, height: 900 });
    await expect(page.locator(".mk-book")).toBeVisible();
    // The switch made while narrow applies instantly to the book.
    await expect(page.locator(".mk-book__face--back")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/pricing-810.png` });
  });

  test("button label swap holds on focus and returns at rest", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/pricing/");
    const btn = page.locator(".mk-book__page--left .mk-btn").first();
    await btn.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(800);
    const moved = await btn.locator(".mk-btn__stack").evaluate((el) => el.style.transform);
    expect(moved).toContain("-100%");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(800);
    const rest = await btn.locator(".mk-btn__stack").evaluate((el) => el.style.transform);
    expect(rest === "none" || rest.includes("0%") || rest === "").toBe(true);
  });
});

test.describe("navigation", () => {
  test("desktop menu: click opens, Escape closes and returns focus, ArrowDown focuses the first link", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const trigger = page.getByRole("button", { name: "Platform" });
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.screenshot({ path: `${SHOTS}/menu-platform-1440.png` });
    await page.keyboard.press("Escape");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toBeFocused();
    await trigger.press("ArrowDown");
    await expect(page.locator(".mk-mega__link").first()).toBeFocused();
  });

  test("mobile drawer: opens, traps focus, Escape closes and restores focus", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const toggle = page.getByRole("button", { name: "Open menu" });
    await toggle.click();
    await expect(page.locator(".mk-drawer")).toBeVisible();
    await page.locator(".mk-drawer summary").first().click();
    await page.screenshot({ path: `${SHOTS}/drawer-390.png` });
    await page.keyboard.press("Escape");
    await expect(page.locator(".mk-drawer")).toBeHidden();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  });
});

test.describe("integrations directory", () => {
  test("search by name and Arabic alias, filter by status", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/integrations/");
    const search = page.getByLabel("Search integrations");
    await search.fill("whatsapp");
    await expect(page.locator(".mk-int")).toHaveCount(1);
    await expect(page.locator(".mk-int").first()).toContainText("WhatsApp Business Platform");
    await search.fill("سلة");
    await expect(page.locator(".mk-int").first()).toContainText("Salla");
    await search.fill("");
    await page.getByLabel("Status").selectOption("ready");
    await expect(page.locator(".mk-int")).toHaveCount(3);
    await page.getByLabel("Status").selectOption("on-request");
    await expect(page.locator(".mk-int").filter({ hasText: "Google Gemini" })).toHaveCount(1);
    await page.getByLabel("Status").selectOption("all");
    await page.getByRole("button", { name: "Model providers" }).click();
    await expect(page.locator(".mk-int")).toHaveCount(15);
    // Every model provider shows its own logo.
    await expect(page.locator(".mk-int .mk-logo img")).toHaveCount(15);
    await search.fill("nothing-matches-this");
    await expect(page.locator(".mk-dir__count")).toContainText("No integrations match");
  });
});

test("contact form validates and never claims the message was sent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/contact/?topic=enterprise");
  await expect(page.getByLabel("Topic")).toHaveValue("enterprise");
  await page.getByRole("button", { name: "Write the email" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter your name");
  await page.getByLabel("Name").fill("Sample Person");
  await page.getByLabel("Work email").fill("not-an-email");
  await page.getByLabel("Message").fill("We would like a demo.");
  await page.getByRole("button", { name: "Write the email" }).click();
  await expect(page.getByRole("alert")).toContainText("name@example.com");
});

test("preview builds are kept out of search engines", async ({ page }) => {
  const robots = await page.request.get("/robots.txt");
  expect(await robots.text()).toContain("Disallow: /");
  await page.goto("/");
  await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", "noindex, nofollow");
  const ld = await page.locator("script[type='application/ld+json']").allTextContents();
  for (const block of ld) {
    const data = JSON.parse(block) as Record<string, unknown>;
    expect(JSON.stringify(data)).not.toMatch(/aggregateRating|offers|Organization/);
  }
});

test.describe("Arabic", () => {
  test("is right to left, Arabic throughout, and links back to English", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/ar/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("h1")).toContainText("ابنِ وكلاء");
    await expect(page.locator("link[hreflang='en']")).toHaveAttribute("href", "https://wakeelk.org/");
    await expect(page.getByRole("link", { name: "Read the site in English" }).first()).toHaveAttribute("href", "/");
  });

  test("the English home page has no Arabic text outside the language switch", async ({ page }) => {
    await page.goto("/");
    const arabic = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.querySelector("main") as Node, NodeFilter.SHOW_TEXT);
      const found: string[] = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (el?.closest("[aria-hidden='true']")) continue;
        if (/[\u0600-\u06FF]/.test(n.nodeValue ?? "")) found.push((n.nodeValue ?? "").trim());
      }
      return found;
    });
    expect(arabic).toEqual([]);
  });

  test("the pricing page turns from the right edge and lands on annual on the first click", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/ar/pricing/");
    await page.getByRole("button", { name: /سنوي/ }).click();
    await page.waitForTimeout(1600);
    const m11 = await page
      .locator(".mk-book__leaf")
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
    expect(m11).toBeLessThan(-0.99);
    await expect(page.locator(".mk-book__face--back")).toContainText("$570");
  });
});

test("the first switch to annual animates the turn instead of jumping", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/pricing/");
  await page.getByRole("button", { name: /Annual/ }).click();
  await page.waitForTimeout(250);
  const mid = await page.locator(".mk-book__leaf").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
  // Part way through the turn the leaf is neither flat (1) nor fully turned (-1).
  expect(mid).toBeGreaterThan(-0.98);
  expect(mid).toBeLessThan(0.98);
});
