import { type PageKind, PageMeta } from "@wakeel/contracts";

/**
 * ADR-093 §1: what a page says about itself, for the cards an agent shows next to its replies:
 * Open Graph and Twitter tags, the canonical address, schema.org JSON-LD (Course, Product and its
 * Offer, Event, LocalBusiness, Service) and, as a last resort, the first picture in the page body
 * that looks like content rather than a logo or an icon.
 *
 * Reads the document as parsed and changes nothing in it, so it runs before Readability. JSON-LD is
 * read with `JSON.parse`; nothing in the page is executed. Every address is resolved against the
 * page's own and kept only when it is absolute; pictures only over `https`.
 */

/** The DOM surface this module reads; linkedom's document provides it. */
interface Doc {
  querySelector(selector: string): El | null;
  querySelectorAll(selector: string): Iterable<El>;
}
interface El {
  getAttribute(name: string): string | null;
  textContent: string | null;
  tagName: string;
  parentElement: El | null;
  closest?(selector: string): El | null;
}

const MAX_URL = 2048;
const MAX_DESCRIPTION = 300;
/** Declared sizes below these are icons, badges or tracking pixels, not a page's picture. */
const MIN_WIDTH = 200;
const MIN_HEIGHT = 120;
/** File names, classes, ids and alt texts of pictures that are chrome, not content. */
const NOT_CONTENT =
  /logo|icon|sprite|avatar|spinner|loader|loading|placeholder|blank|pixel|spacer|badge|flag|emoji|favicon/i;

export function extractPageMeta(document: Doc, pageUrl?: string): PageMeta | undefined {
  const base = absolute(pageUrl);
  const meta = (key: string) => {
    for (const el of document.querySelectorAll(`meta[property="${key}"], meta[name="${key}"]`)) {
      const value = clean(el.getAttribute("content"));
      if (value) return value;
    }
    return undefined;
  };
  const ld = jsonLd(document);

  const siteName = meta("og:site_name") ?? (base ? hostOf(base) : undefined);
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? undefined;
  const url = pageAddress(canonical, base) ?? pageAddress(meta("og:url"), base) ?? (base ? base.toString() : undefined);
  const entity = pickEntity(ld, url ? new URL(url) : base);

  const rawTitle =
    meta("og:title") ??
    str(entity?.node["name"]) ??
    meta("twitter:title") ??
    clean(document.querySelector("title")?.textContent);
  const h1 = clean(document.querySelector("h1")?.textContent);
  const title = rawTitle ? cut(withoutSiteSuffix(rawTitle, siteName, base, h1), 300) : undefined;

  const description = cut(
    meta("og:description") ?? meta("description") ?? str(entity?.node["description"]) ?? meta("twitter:description"),
    MAX_DESCRIPTION,
  );

  const fromTags = [
    meta("og:image:secure_url"),
    meta("og:image"),
    meta("og:image:url"),
    meta("twitter:image"),
    meta("twitter:image:src"),
    ...imagesOf(entity?.node["image"]),
  ]
    .map((u) => picture(u, base))
    .find(Boolean);
  const body = fromTags ? undefined : firstContentImage(document, base);
  const image = fromTags ?? body?.url;
  const imageAlt = cut(fromTags ? meta("og:image:alt") : body?.alt, 300);

  const offer = offerOf(entity?.node);
  const priceAmount = offer?.amount ?? meta("product:price:amount") ?? meta("og:price:amount");
  const priceCurrency = offer?.currency ?? meta("product:price:currency") ?? meta("og:price:currency");
  const startDate = isoDate(entity?.node["startDate"]) ?? isoDate(instanceStart(entity?.node));

  const parsed = PageMeta.safeParse({
    ...(url ? { url } : {}),
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(image ? { image } : {}),
    ...(image && imageAlt ? { imageAlt } : {}),
    kind: entity?.kind ?? "page",
    ...(priceAmount && validAmount(priceAmount)
      ? {
          price: {
            amount: priceAmount.trim(),
            ...(priceCurrency && /^[A-Za-z]{3}$/.test(priceCurrency.trim())
              ? { currency: priceCurrency.trim().toUpperCase() }
              : {}),
          },
        }
      : {}),
    ...(startDate ? { startDate } : {}),
    ...(siteName ? { siteName: cut(siteName, 120) } : {}),
  });
  if (!parsed.success) return undefined;
  const page = parsed.data;
  // A page that says nothing about itself is not stored.
  return page.title || page.image || page.description ? page : undefined;
}

// ---------------------------------------------------------------- addresses

function absolute(raw: string | undefined, base?: URL): URL | undefined {
  if (!raw) return undefined;
  const value = raw.trim();
  if (!value || value.length > MAX_URL || /^(data|javascript|blob|about):/i.test(value)) return undefined;
  try {
    const u = base ? new URL(value, base) : new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    u.hash = "";
    return u.toString().length <= MAX_URL ? u : undefined;
  } catch {
    return undefined;
  }
}

/** A link to the page: http or https (opening a link is not mixed content). */
const pageAddress = (raw: string | undefined, base: URL | undefined) => absolute(raw, base)?.toString();

/** A picture: https only. An http picture is dropped, never upgraded: the host may not serve it. */
function picture(raw: string | undefined, base: URL | undefined): string | undefined {
  const u = absolute(raw, base);
  return u && u.protocol === "https:" ? u.toString() : undefined;
}

const hostOf = (u: URL) => u.hostname.replace(/^www\./, "");

// ---------------------------------------------------------------- text

function clean(value: string | null | undefined): string | undefined {
  const v = value?.replace(/\s+/g, " ").trim();
  return v ? v : undefined;
}

/** Cuts at a word boundary, with an ellipsis, when longer than `max` characters. */
function cut(value: string | undefined, max: number): string | undefined {
  const v = clean(value);
  if (!v) return undefined;
  const chars = [...v];
  if (chars.length <= max) return v;
  const head = chars.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}

const SEPARATORS = [" | ", " - ", " – ", " — ", " :: ", " · "];

/** "CFM Course | Engosoft" → "CFM Course", when the suffix (or prefix) is the site's own name. */
function withoutSiteSuffix(title: string, siteName: string | undefined, base: URL | undefined, h1?: string): string {
  // The page's own heading is the most reliable split, whatever language the site's name is in.
  if (h1 && h1 !== title) {
    for (const sep of SEPARATORS) {
      const parts = title.split(sep).map((p) => p.trim());
      if (parts.length > 1 && (parts[0] === h1 || parts.at(-1) === h1)) return h1;
    }
  }
  const names = [siteName, base ? hostOf(base) : undefined, base ? hostOf(base).split(".")[0] : undefined]
    .filter((n): n is string => Boolean(n))
    .map((n) => n.toLowerCase());
  if (names.length === 0) return title;
  for (const sep of SEPARATORS) {
    const at = title.lastIndexOf(sep);
    if (at > 0) {
      const tail = title
        .slice(at + sep.length)
        .trim()
        .toLowerCase();
      if (names.some((n) => tail === n || tail.includes(n) || n.includes(tail))) return title.slice(0, at).trim();
    }
    const first = title.indexOf(sep);
    if (first > 0) {
      const head = title.slice(0, first).trim().toLowerCase();
      if (names.some((n) => head === n)) return title.slice(first + sep.length).trim();
    }
  }
  return title;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? clean(v) : undefined);

// ---------------------------------------------------------------- JSON-LD

type Node = Record<string, unknown>;

function jsonLd(document: Doc): Node[] {
  const out: Node[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 4 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const x of v.slice(0, 50)) walk(x, depth + 1);
      return;
    }
    const node = v as Node;
    out.push(node);
    if (node["@graph"]) walk(node["@graph"], depth + 1);
    // A WebPage often carries the real thing as its main entity.
    if (node["mainEntity"]) walk(node["mainEntity"], depth + 1);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const text = script.textContent ?? "";
    if (!text.trim() || text.length > 500_000) continue;
    try {
      walk(JSON.parse(text), 0);
    } catch {
      // A broken block is skipped; the rest of the page still counts.
    }
  }
  return out;
}

const LOCAL_BUSINESS =
  /^(LocalBusiness|Store|Restaurant|CafeOrCoffeeShop|Hotel|LodgingBusiness|MedicalBusiness|MedicalClinic|Dentist|Pharmacy|AutoDealer|AutoRepair|FinancialService|BankOrCreditUnion|ProfessionalService|HealthAndBeautyBusiness|SportsActivityLocation|Library|ShoppingCenter|RealEstateAgent|TravelAgency)$/;

function kindOf(node: Node): PageKind | undefined {
  const raw = node["@type"];
  const types = (Array.isArray(raw) ? raw : [raw]).filter((t): t is string => typeof t === "string");
  for (const t of types) {
    const name = t.replace(/^https?:\/\/schema\.org\//, "");
    if (name === "Course" || name === "CourseInstance") return "course";
    if (name === "Product" || name === "ProductGroup" || name === "IndividualProduct") return "product";
    if (/Event$/.test(name)) return "event";
    if (name === "Service") return "service";
    if (LOCAL_BUSINESS.test(name)) return "place";
  }
  return undefined;
}

/**
 * The page's main thing: the first Course, Product, Event, Service or place, in that preference.
 * Site plugins put the business on every page; a place counts only on its own page (a branch page),
 * so its name and logo never become every page's card.
 */
function pickEntity(nodes: Node[], page: URL | undefined): { kind: PageKind; node: Node } | undefined {
  const order: PageKind[] = ["course", "product", "event", "service", "place"];
  const typed = nodes.flatMap((node) => {
    const kind = kindOf(node);
    if (kind === "place" && !samePage(node, page)) return [];
    return kind ? [{ kind, node }] : [];
  });
  for (const kind of order) {
    const hit = typed.find((t) => t.kind === kind);
    if (hit) return hit;
  }
  return undefined;
}

function samePage(node: Node, page: URL | undefined): boolean {
  if (!page) return false;
  const own = typeof node["url"] === "string" ? node["url"] : typeof node["@id"] === "string" ? node["@id"] : undefined;
  const u = absolute(own, page);
  const path = (x: URL) => x.pathname.replace(/\/+$/, "");
  return Boolean(u && u.hostname === page.hostname && path(u) === path(page) && path(page) !== "");
}

function imagesOf(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.slice(0, 5).flatMap(imagesOf);
  if (v && typeof v === "object") {
    const o = v as Node;
    return [o["contentUrl"], o["url"]].filter((x): x is string => typeof x === "string");
  }
  return [];
}

function offerOf(node: Node | undefined): { amount?: string; currency?: string } | undefined {
  if (!node) return undefined;
  const raw = node["offers"] ?? (node["hasCourseInstance"] as Node | undefined)?.["offers"];
  const offers = (Array.isArray(raw) ? raw : [raw]).filter((o): o is Node => Boolean(o) && typeof o === "object");
  for (const o of offers) {
    const spec = o["priceSpecification"] as Node | undefined;
    const amount = o["price"] ?? o["lowPrice"] ?? spec?.["price"];
    const currency = o["priceCurrency"] ?? spec?.["priceCurrency"];
    const value = typeof amount === "number" ? String(amount) : str(amount);
    if (value) return { amount: value, ...(typeof currency === "string" ? { currency } : {}) };
  }
  return undefined;
}

function instanceStart(node: Node | undefined): unknown {
  const raw = node?.["hasCourseInstance"];
  const list = (Array.isArray(raw) ? raw : [raw]).filter((o): o is Node => Boolean(o) && typeof o === "object");
  return list.map((i) => i["startDate"]).find((d) => typeof d === "string");
}

function isoDate(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return undefined;
  const [, y, mo, d] = m;
  const date = new Date(`${y}-${mo}-${d}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${y}-${mo}-${d}`
    ? undefined
    : `${y}-${mo}-${d}`;
}

/** "1500", "1,500.00", "0" (free). Not "Call us" or "from 1500". */
const validAmount = (v: string) => /^\d[\d,.\s]*$/.test(v.trim()) && v.trim().length <= 40;

// ---------------------------------------------------------------- the body's first picture

function firstContentImage(document: Doc, base: URL | undefined): { url: string; alt?: string } | undefined {
  let seen = 0;
  for (const img of document.querySelectorAll("img")) {
    if (++seen > 200) break;
    if (insideChrome(img)) continue;
    // Lazy-loading pages put a placeholder in `src` and the real picture in `data-src`.
    const src = [
      img.getAttribute("data-src"),
      img.getAttribute("data-lazy-src"),
      img.getAttribute("src"),
      firstSrcsetUrl(img.getAttribute("srcset") ?? img.getAttribute("data-srcset")),
    ].find((s) => s?.trim() && !/^data:/i.test(s.trim()));
    if (!src || /\.svg(\?|$)/i.test(src)) continue;
    const width = Number.parseInt(img.getAttribute("width") ?? "", 10);
    const height = Number.parseInt(img.getAttribute("height") ?? "", 10);
    if ((Number.isFinite(width) && width < MIN_WIDTH) || (Number.isFinite(height) && height < MIN_HEIGHT)) continue;
    const alt = clean(img.getAttribute("alt"));
    const labels = [src, img.getAttribute("class"), img.getAttribute("id"), alt].filter(Boolean).join(" ");
    if (NOT_CONTENT.test(labels)) continue;
    const url = picture(src, base);
    if (url) return { url, ...(alt ? { alt } : {}) };
  }
  return undefined;
}

function insideChrome(el: El): boolean {
  let at: El | null = el.parentElement;
  for (let depth = 0; at && depth < 30; depth++, at = at.parentElement) {
    const tag = at.tagName.toLowerCase();
    if (tag === "header" || tag === "nav" || tag === "footer" || tag === "aside") return true;
    const role = at.getAttribute("role");
    if (role === "banner" || role === "navigation" || role === "contentinfo") return true;
  }
  return false;
}

function firstSrcsetUrl(srcset: string | null): string | undefined {
  return srcset?.split(",")[0]?.trim().split(/\s+/)[0] || undefined;
}
