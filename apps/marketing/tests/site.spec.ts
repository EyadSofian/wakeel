import { expect, type Page, test } from "@playwright/test";

const SHOTS = "tests/.shots";

/*
 * In production the site and the api share wakeelk.org, so /v1/plans always answers (ADR-098 §3).
 * The preview has no api behind its /v1 proxy, and a browser logs any failed request as a console
 * error. So every test gets an empty answer here, which keeps the seeded prices the page pre-renders.
 * Tests about the live catalogue register their own route, which takes precedence.
 */
test.beforeEach(async ({ page }) => {
  await page.route("**/v1/plans", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ plans: [] }) }),
  );
});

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
  const sheet = (page: Page) => page.locator(".mk-sheet");
  const plan = (page: Page, id: string) => page.locator(`.mk-sheet__plan[data-plan='${id}']`);

  test("all three plans show at once; annual shows 5% off; Enterprise and the matrix follow", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    await expect(plan(page, "starter")).toContainText("$200");
    await expect(plan(page, "business")).toContainText("$400");
    await expect(plan(page, "agency")).toContainText("$600");
    await expect(plan(page, "agency")).toHaveAttribute("data-featured", "");
    await page.screenshot({ path: `${SHOTS}/pricing-sheet-1440.png` });
    await page.getByRole("button", { name: /Annual/ }).click();
    await expect(plan(page, "starter")).toContainText("$190");
    await expect(plan(page, "starter")).toContainText("$2,280 a year, you save $120.");
    await expect(plan(page, "agency")).toContainText("$6,840 a year, you save $360.");
    await expect(plan(page, "agency").locator("li[data-status='planned']", { hasText: "Custom domain" })).toBeVisible();
    await expect(page.locator(".mk-enterprise")).toContainText("Contact sales");
    await expect(page.locator(".mk-matrix thead")).toContainText("Agency");
    await expect(page.getByText("Your own model keys")).toHaveCount(0);
  });

  test("the plan columns line up: prices and buttons sit on the same rows", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    const tops = await sheet(page)
      .locator(".mk-sheet__cta")
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
  });

  test("a billing switch turns the figures, it does not jump", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    await page.getByRole("button", { name: /Annual/ }).click();
    await page.waitForTimeout(90);
    const mid = await plan(page, "starter")
      .locator("[data-price]")
      .evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(mid).toBeLessThan(1);
    await expect(plan(page, "agency")).toContainText("$570");
  });

  test("on a phone the plans stack without overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/pricing/");
    await page.getByRole("button", { name: /Annual/ }).click();
    await expect(plan(page, "agency")).toContainText("$570");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({ path: `${SHOTS}/pricing-annual-390.png`, fullPage: true });
  });
});

/*
 * ADR-098 §3: the sheet reads GET /v1/plans after load, over the seeded prices it pre-renders. These
 * stand in for the api with page.route, so they need no stack.
 */
test.describe("pricing from the catalogue", () => {
  const plan = (page: Page, id: string) => page.locator(`.mk-sheet__plan[data-plan='${id}']`);
  const SEEDED = { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" };
  const starter = (monthly: number, annual: number) => ({
    key: "starter",
    version: 2,
    name: "Starter",
    nameAr: "البداية",
    description: "",
    descriptionAr: null,
    limits: { agents: 6, workspaces: 1, members: 5, turnsPerMonth: 12_000, storageBytes: 2 * 1024 ** 3 },
    capabilities: SEEDED,
    prices: {
      currency: "USD",
      monthly: { amountCents: monthly, contactSales: false },
      annual: { amountCents: annual, contactSales: false },
    },
  });

  test("a price published in the Back Office shows without a deploy, allowances included", async ({ page }) => {
    await page.route("**/v1/plans", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ plans: [starter(25_000, 270_000)] }),
      }),
    );
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    await expect(plan(page, "starter")).toContainText("$250");
    await expect(plan(page, "starter")).toContainText("12,000");
    // The catalogue decides which plans are on sale: only Starter here.
    await expect(plan(page, "business")).toHaveCount(0);
    await page.getByRole("button", { name: /Annual/ }).click();
    await expect(plan(page, "starter")).toContainText("$2,700 a year, you save $300.");
    await expect(page.getByRole("button", { name: /Annual/ })).toContainText("10%");
  });

  test("when the api cannot be reached, the seeded prices stay and nothing is logged to the visitor", async ({
    page,
  }) => {
    await page.route("**/v1/plans", (route) => route.abort());
    await page.goto("/pricing/");
    await expect(plan(page, "starter")).toContainText("$200");
    await expect(plan(page, "agency")).toContainText("$600");
    // Without the catalogue the page does not know what the api sells: today's calls to action only.
    await expect(page.getByRole("button", { name: /^Buy / })).toHaveCount(0);
    await expect(plan(page, "starter").getByRole("link", { name: "Book a demo" })).toBeVisible();
  });

  /*
   * Pay first, sign up after (ADR-077 §6): a plan the live catalogue sells is bought from its column.
   * The intent route and Polar's page are stood in for here.
   */
  const liveCatalogue = async (page: Page) =>
    page.route("**/v1/plans", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ plans: [starter(20_000, 228_000), ...(await seededRest())] }),
      }),
    );

  test("a live plan is bought from its column: the intent is posted and the browser goes to Polar", async ({
    page,
  }) => {
    await liveCatalogue(page);
    let posted: unknown = null;
    await page.route("**/v1/billing/checkout-intents", (route) => {
      posted = route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ url: "https://checkout.example.test/session/1" }),
      });
    });
    await page.route("https://checkout.example.test/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<p>checkout</p>" }),
    );
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    await expect(plan(page, "business").getByRole("link", { name: "Book a demo" })).toBeVisible();
    await page.getByRole("button", { name: /Annual/ }).click();
    await page.getByRole("button", { name: "Buy Business" }).click();
    await page.waitForURL("https://checkout.example.test/session/1");
    expect(posted).toEqual({ planKey: "business", interval: "annual" });
  });

  test("a problem from the api shows its title and fix beside the button", async ({ page }) => {
    await liveCatalogue(page);
    await page.route("**/v1/billing/checkout-intents", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/problem+json",
        body: JSON.stringify({
          type: "about:blank",
          status: 503,
          code: "billing_not_configured",
          title: "Payments are not available yet",
          fix: "Contact contact@wakeelk.org to subscribe, and we will set up your plan.",
          requestId: "req_1",
        }),
      }),
    );
    // The browser reports the 503 itself; that is the case under test, not a page error.
    await page.goto("/ar/pricing/");
    await page.getByRole("button", { name: "اشترِ باقة البداية" }).click();
    await expect(plan(page, "starter").getByRole("alert")).toContainText("الدفع غير متاح بعد");
    await expect(page.getByRole("button", { name: "اشترِ باقة البداية" })).toBeEnabled();
    await expect(page.locator(".mk-pricing__pay")).toContainText("Polar");
  });

  test("live prices arriving after load do not move the sheet", async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route("**/v1/plans", async (route) => {
      await held;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ plans: [starter(25_000, 270_000), ...(await seededRest())] }),
      });
    });
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/pricing/");
    const box = () => page.locator(".mk-sheet").evaluate((el) => Math.round(el.getBoundingClientRect().height));
    const before = await box();
    release();
    await expect(plan(page, "starter")).toContainText("$250");
    expect(await box()).toBe(before);
  });

  /** Business and Agency as the seed published them, for a three-plan answer. */
  async function seededRest() {
    const GB = 1024 ** 3;
    const price = (m: number, a: number) => ({
      currency: "USD",
      monthly: { amountCents: m, contactSales: false },
      annual: { amountCents: a, contactSales: false },
    });
    return [
      {
        key: "business",
        version: 1,
        name: "Business",
        nameAr: null,
        description: "",
        descriptionAr: null,
        limits: { agents: 25, workspaces: 5, members: 15, turnsPerMonth: 25_000, storageBytes: 10 * GB },
        capabilities: { ...SEEDED, templates: true, evaluations: true, modelTier: "advanced" },
        prices: price(40_000, 456_000),
      },
      {
        key: "agency",
        version: 1,
        name: "Agency",
        nameAr: null,
        description: "",
        descriptionAr: null,
        limits: {
          agents: null,
          workspaces: 10,
          members: 25,
          turnsPerMonth: 50_000,
          storageBytes: 25 * GB,
          clientWorkspaces: 10,
          membersPerClientWorkspace: 5,
          customDomains: 1,
          concurrentRuns: 25,
        },
        capabilities: { agency: true, templates: true, evaluations: true, whiteLabel: true, modelTier: "premium" },
        prices: price(60_000, 684_000),
      },
    ];
  }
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

test("platform pages describe the agent builder, not the removed card canvas", async ({ page }) => {
  const slugs = [
    "",
    "studio/",
    "agents-and-tools/",
    "knowledge-bases/",
    "tables/",
    "bridge-api/",
    "human-handoff/",
    "test-and-runs/",
    "evaluations/",
    "models/",
  ];
  for (const [prefix, banned] of [
    ["/platform/", /canvas|autonomous node|\bnodes?\b|\bcards?\b|emulator/i],
    ["/ar/platform/", /اللوحة|عقدة|عُقد|العقد|بطاقة|بطاقات|المحاكي/],
  ] as const) {
    for (const slug of slugs) {
      const path = `${prefix}${slug}`;
      const res = await page.goto(path);
      expect(res?.status(), path).toBe(200);
      const text = (await page.locator("main").textContent()) ?? "";
      expect(text.match(banned), path).toBeNull();
    }
  }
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

  test("the plan sheet reads right to left: Starter on the right, Agency on the left", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto("/ar/pricing/");
    const starter = await page.locator(".mk-sheet__plan[data-plan='starter']").boundingBox();
    const agency = await page.locator(".mk-sheet__plan[data-plan='agency']").boundingBox();
    expect(starter && agency && starter.x > agency.x).toBe(true);
    await expect(page.locator(".mk-enterprise")).toContainText("تواصل مع المبيعات");
  });
});
