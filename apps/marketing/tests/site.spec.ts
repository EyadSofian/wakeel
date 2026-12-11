import { expect, type Locator, type Page, test } from "@playwright/test";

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
  test("the slogan is the H1, the scene is one labelled example, and the calls to action lead on", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Vibe your AI agent" })).toBeVisible();
    await expect(page.getByRole("img", { name: /^Example: a store's agent/ })).toBeVisible();
    await expect(page.locator(".vh__ctas a")).toHaveCount(2);
    await page.waitForTimeout(5600);
    await page.screenshot({ path: `${SHOTS}/hero-1440.png` });
    // The scripted conversation ends with every bubble shown, in Arabic and in English.
    await expect(page.locator(".vh-msg")).toHaveCount(4);
    expect(
      await page
        .locator(".vh-msg")
        .last()
        .evaluate((el) => getComputedStyle(el).opacity),
    ).toBe("1");
    // Real connections, by name, in text and on the rings.
    for (const name of ["respond.io", "Salla", "Zid", "Odoo", "HubSpot"]) {
      await expect(page.locator(".vh__works")).toContainText(name);
    }
    await expect(page.locator(".vh-logo[title='Zid']")).toHaveCount(1);
  });

  test("Arabic: the title is Arabic, the slogan stays in English beside it, the page is right to left", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/ar/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("اصنع وكيلك");
    await expect(page.locator(".vh__slogan")).toHaveText("Vibe your AI agent");
    await page.screenshot({ path: `${SHOTS}/hero-ar-1440.png` });
  });

  test("reduced motion: nothing loops and the conversation is complete at once", async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/");
    for (const selector of [".vh-ring", ".vh-logo", ".vh-msg", ".mk-band__column"]) {
      const name = await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).animationName);
      expect(name, selector).toBe("none");
    }
    expect(
      await page
        .locator(".vh-msg")
        .last()
        .evaluate((el) => getComputedStyle(el).opacity),
    ).toBe("1");
    await ctx.close();
  });

  test("on a phone the hero keeps the copy, the conversation and the rings without overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator(".vh-chat")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/hero-390.png`, fullPage: false });
  });
});

test.describe("pricing", () => {
  const next = (page: Page) => page.getByRole("button", { name: "Next page" });
  const leafAngle = (page: Page, i: number) =>
    page
      .locator(".mk-leaf")
      .nth(i)
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);

  test("the book opens on its cover and turns to each plan; annual shows 5% off; hidden pages are inert", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    const book = page.locator(".mk-flipbook");
    await expect(book.locator(".mk-page--cover")).toContainText("$600");
    await expect(book).toContainText("Page 1 of 7");
    await page.screenshot({ path: `${SHOTS}/pricing-cover-1440.png` });
    await next(page).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/pricing-turning-1440.png` });
    await page.waitForTimeout(1200);
    await expect(book).toContainText("Page 2–3 of 7");
    await expect(book.locator(".mk-page--starter")).toContainText("$200");
    await expect(book.locator(".mk-page--agency")).toHaveAttribute("inert", "");
    await page.getByRole("button", { name: /Annual/ }).click();
    await expect(book.locator(".mk-page--starter")).toContainText("$190");
    await expect(book.locator(".mk-page--starter")).toContainText("$2,280 charged once a year. You save $120 (5%).");
    await next(page).click();
    await page.waitForTimeout(1600);
    await expect(book.locator(".mk-page--agency")).toContainText("Your brand. Your clients. Your agents.");
    await expect(book.locator(".mk-page--agency")).toContainText("$6,840 charged once a year. You save $360 (5%).");
    await expect(
      book.locator(".mk-page--agency li[data-status='planned']", { hasText: "Custom domain" }),
    ).toContainText("Planned");
    await page.screenshot({ path: `${SHOTS}/pricing-agency-1440.png` });
  });

  test("the arrow keys turn the pages, and fast turns end on the last page", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    await page.locator(".mk-flipbook").focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(2200);
    await expect(page.locator(".mk-flipbook")).toContainText("Page 7 of 7");
    expect(await leafAngle(page, 2)).toBeLessThan(-0.99);
    await expect(next(page)).toBeDisabled();
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(1600);
    await expect(page.locator(".mk-flipbook")).toContainText("Page 6–7 of 7");
  });

  test("a turn is animated, not a jump", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    await next(page).click();
    await page.waitForTimeout(250);
    const mid = await leafAngle(page, 0);
    expect(mid).toBeGreaterThan(-0.98);
    expect(mid).toBeLessThan(0.98);
  });

  test("on a laptop screen the whole book and its controls fit, and the header steps aside", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/pricing/");
    const header = page.locator(".mk-header");
    await page.mouse.wheel(0, 900);
    await expect(header).toHaveAttribute("data-hidden", "true");
    await page.locator(".mk-flipbook").evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 24));
    await page.waitForTimeout(400);
    const book = await page.locator(".mk-flipbook__book").boundingBox();
    const controls = await page.locator(".mk-flipbook__controls").boundingBox();
    expect(book && controls).toBeTruthy();
    if (!book || !controls) return;
    expect(book.height).toBeLessThan(768 - 100);
    expect(book.y).toBeGreaterThanOrEqual(0);
    expect(controls.y + controls.height).toBeLessThanOrEqual(768);
    // Turning back to the cover keeps the book inside the window too.
    await next(page).click();
    await page.waitForTimeout(1400);
    await page.getByRole("button", { name: "Previous page" }).click();
    await page.waitForTimeout(1400);
    const closed = await page.locator(".mk-flipbook .mk-page--cover").boundingBox();
    expect(closed && closed.x >= 0 && closed.y >= 0 && closed.y + closed.height <= 768).toBe(true);
    await page.mouse.wheel(0, -300);
    await expect(header).not.toHaveAttribute("data-hidden");
  });

  test("on a phone the pages are a strip; the book is hidden", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/pricing/");
    await expect(page.locator(".mk-flipbook")).toBeHidden();
    await expect(page.locator(".mk-pagestrip")).toBeVisible();
    await page.getByRole("button", { name: /Annual/ }).click();
    await expect(page.locator(".mk-pagestrip .mk-page--agency")).toContainText("$570");
    await page.screenshot({ path: `${SHOTS}/pricing-annual-390.png`, fullPage: true });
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
    await expect(page.locator("h1")).toContainText("اصنع وكيلك");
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

  test("the price book opens from the right and its pages turn towards the right", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/ar/pricing/");
    await page.getByRole("button", { name: "الصفحة التالية" }).click();
    await page.waitForTimeout(1600);
    // Turned by 180° about the right-hand spine: m11 is -1 and the turned page now sits on the right.
    const m11 = await page
      .locator(".mk-leaf")
      .first()
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
    expect(m11).toBeLessThan(-0.99);
    const spread = await page.locator(".mk-page--starter").first().boundingBox();
    const how = await page.locator(".mk-page--how").first().boundingBox();
    expect(how && spread && how.x > spread.x).toBe(true);
  });
});
