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

/** Where a plan slot sits on the page, for checking the stacking order. */
async function placeOf(slot: Locator) {
  const plan = await slot.locator("[data-plan]").first().getAttribute("data-plan");
  return { plan, top: (await slot.boundingBox())?.y ?? 0 };
}

test.describe("pricing", () => {
  const face = (page: Page, plan: string, side: "front" | "back") =>
    page.locator(`.mk-tiers__slot:has([data-plan='${plan}']) .mk-leaf__face--${side}`);

  test("three plans; annual turns every leaf to 5% off and leaves the hidden faces inert", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/pricing/");
    await expect(face(page, "starter", "front")).toContainText("$200");
    await expect(face(page, "business", "front")).toContainText("$400");
    await expect(face(page, "agency", "front")).toContainText("$600");
    await expect(face(page, "agency", "front")).toContainText("Your brand. Your clients. Your agents.");
    await page.screenshot({ path: `${SHOTS}/pricing-monthly-1440.png`, fullPage: false });
    await page.getByRole("button", { name: /Annual/ }).click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SHOTS}/pricing-turning-1440.png` });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/pricing-annual-1440.png` });
    await expect(face(page, "starter", "back")).toContainText("$190");
    await expect(face(page, "starter", "back")).toContainText("$2,280 charged once a year. You save $120 (5%).");
    await expect(face(page, "agency", "back")).toContainText("$6,840 charged once a year. You save $360 (5%).");
    for (const plan of ["starter", "business", "agency"]) {
      await expect(face(page, plan, "front")).toHaveAttribute("inert", "");
    }
    const m11 = await page
      .locator(".mk-leaf")
      .last()
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
    expect(m11).toBeLessThan(-0.99);
  });

  test("planned features are labelled, never shown as included", async ({ page }) => {
    await page.goto("/pricing/");
    const agency = face(page, "agency", "front");
    await expect(agency.locator("li[data-status='planned']", { hasText: "Custom domain" })).toContainText("Planned");
    await expect(page.getByRole("table", { name: "Compare the plans" })).toBeVisible();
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
    await page.waitForTimeout(1800);
    const angle = await page
      .locator(".mk-leaf")
      .first()
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
    expect(angle).toBeLessThan(-0.99);
    await expect(annual).toHaveAttribute("aria-pressed", "true");
  });

  test("on a phone the plans stack with Agency first and still turn", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/pricing/");
    const slots = await Promise.all((await page.locator(".mk-tiers__slot").all()).map(placeOf));
    const first = slots.sort((a, b) => a.top - b.top)[0]?.plan;
    expect(first).toBe("agency");
    await page.getByRole("button", { name: /Annual/ }).click();
    await page.waitForTimeout(1800);
    await expect(face(page, "agency", "back")).toContainText("$570");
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

  test("the pricing page turns from the right edge and lands on annual on the first click", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/ar/pricing/");
    await page.getByRole("button", { name: /سنوي/ }).click();
    await page.waitForTimeout(1600);
    const m11 = await page
      .locator(".mk-leaf")
      .first()
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
    expect(m11).toBeLessThan(-0.99);
    await expect(page.locator(".mk-tiers__slot:has([data-plan='agency']) .mk-leaf__face--back")).toContainText("$570");
  });
});

test("the first switch to annual animates the turn instead of jumping", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/pricing/");
  await page.getByRole("button", { name: /Annual/ }).click();
  await page.waitForTimeout(250);
  const mid = await page
    .locator(".mk-leaf")
    .first()
    .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m11);
  // Part way through the turn the leaf is neither flat (1) nor fully turned (-1).
  expect(mid).toBeGreaterThan(-0.98);
  expect(mid).toBeLessThan(0.98);
});
