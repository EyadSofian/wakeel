import { readFileSync } from "node:fs";
import { isShowablePage, PageMeta } from "@wakeel/contracts";
import { parseHTML } from "linkedom";
import { describe, expect, test } from "vitest";
import { extractPageMeta, parseHtml } from "../src/index";

/** ADR-093 §1: what a page says about itself, from real-shaped Arabic and English pages (no customer data). */

const fixture = (name: string) => readFileSync(new URL(`./fixtures/pages/${name}`, import.meta.url), "utf8");
const meta = (html: string, url?: string) => extractPageMeta(parseHTML(html).document as never, url);

describe("extractPageMeta", () => {
  test("an Arabic course page: og tags, canonical, JSON-LD @graph course, offer and start date", () => {
    const page = meta(fixture("course-ar.html"), "https://academy.example.com/ar/courses/facility-management");
    expect(page).toEqual({
      url: "https://academy.example.com/ar/courses/facility-management?utm_source=menu",
      title: "دبلومة إدارة المرافق المعتمدة",
      description: "برنامج تدريبي معتمد في إدارة المرافق يؤهلك لاختبار الشهادة الدولية.",
      image: "https://academy.example.com/web/image/course/41/cover_1200.webp",
      imageAlt: "متدربون في قاعة محاضرات",
      kind: "course",
      price: { amount: "12500", currency: "EGP" },
      startDate: "2027-01-15",
      siteName: "أكاديمية النخبة للتدريب",
    });
    expect(isShowablePage(page)).toBe(true);
  });

  test("an English product page: JSON-LD array, numeric low price, https picture over an http one", () => {
    const page = meta(fixture("product-en.html"), "https://nilenet.example/shop/router-500");
    expect(page).toMatchObject({
      url: "https://nilenet.example/shop/router-500",
      title: "Ultra Fiber 500 Home Router",
      description: "Wi-Fi 6 router for fibre lines up to 500 Mbps, with four gigabit ports.",
      // twitter:image is http and is dropped, never upgraded; the JSON-LD picture is https.
      image: "https://cdn.nilenet.example/img/router-500-large.jpg",
      kind: "product",
      price: { amount: "3499", currency: "EGP" },
      siteName: "nilenet.example",
    });
  });

  test("no tags: the first content picture, skipping logos, icons, pixels, data URIs and chrome", () => {
    const page = meta(fixture("body-image.html"), "https://alreef.example/branches/nasr-city");
    expect(page).toMatchObject({
      url: "https://alreef.example/branches/nasr-city",
      title: "فرع مدينة نصر",
      image: "https://alreef.example/media/branches/nasr-city-front.jpg",
      imageAlt: "واجهة فرع مدينة نصر",
      kind: "page",
    });
  });

  test("a picture only over http is no picture: the page is not showable", () => {
    const page = meta(
      `<html><head><title>Offer</title><meta property="og:image" content="http://shop.example/a.jpg"></head><body></body></html>`,
      "https://shop.example/offer",
    );
    expect(page?.image).toBeUndefined();
    expect(isShowablePage(page)).toBe(false);
  });

  test("relative addresses need a page address; an uploaded file keeps only absolute https ones", () => {
    const html = `<html><head><title>T</title><meta property="og:image" content="/a.jpg"><meta property="og:url" content="/t"></head></html>`;
    expect(meta(html)).toEqual({ title: "T", kind: "page" });
    const absolute = `<html><head><title>T</title><meta property="og:image" content="https://cdn.example/a.jpg"></head></html>`;
    expect(meta(absolute)).toEqual({ title: "T", image: "https://cdn.example/a.jpg", kind: "page" });
  });

  test("javascript:, data: and over-long addresses are never kept", () => {
    const long = `https://x.example/${"a".repeat(2100)}.jpg`;
    const html = `<html><head><title>T</title>
      <link rel="canonical" href="javascript:alert(1)">
      <meta property="og:image" content="${long}">
      <meta property="twitter:image" content="data:image/png;base64,AAAA"></head></html>`;
    const page = meta(html, "https://x.example/p");
    expect(page).toEqual({ url: "https://x.example/p", title: "T", kind: "page", siteName: "x.example" });
  });

  test("a business on every page is not every page's entity; on its own page it is a place", () => {
    const ld = `<script type="application/ld+json">{"@type":"Restaurant","name":"الريف","url":"https://alreef.example/branches/zayed","image":"https://alreef.example/logo.jpg"}</script>`;
    const other = meta(`<html><head><title>المنيو</title>${ld}</head></html>`, "https://alreef.example/menu");
    expect(other).toMatchObject({ title: "المنيو", kind: "page" });
    expect(other?.image).toBeUndefined();
    const own = meta(`<html><head>${ld}</head></html>`, "https://alreef.example/branches/zayed/");
    expect(own).toMatchObject({ title: "الريف", kind: "place", image: "https://alreef.example/logo.jpg" });
  });

  test("an event's date; an invalid date or a price in words is left out", () => {
    const ld = (body: string) =>
      `<html><head><title>Open day</title><script type="application/ld+json">${body}</script></head></html>`;
    expect(
      meta(ld(`{"@type":"EducationEvent","name":"Open day","startDate":"2027-02-30","offers":{"price":"Call us"}}`)),
    ).toEqual({ title: "Open day", kind: "event" });
    expect(meta(ld(`{"@type":"BusinessEvent","name":"Expo","startDate":"2027-03-02"}`))).toMatchObject({
      startDate: "2027-03-02",
      kind: "event",
    });
  });

  test("long descriptions are cut at a word and the result always passes the contract", () => {
    const words = Array.from({ length: 120 }, (_, i) => `كلمة${i}`).join(" ");
    const page = meta(`<html><head><title>T</title><meta name="description" content="${words}"></head></html>`);
    expect([...(page?.description ?? "")].length).toBeLessThanOrEqual(300);
    expect(page?.description?.endsWith("…")).toBe(true);
    expect(PageMeta.safeParse(page).success).toBe(true);
  });

  test("a page that says nothing about itself has no metadata", () => {
    expect(meta("<html><body><p>مرحبا</p></body></html>")).toBeUndefined();
  });

  test("a site-name prefix is cut too, but a title that only contains the name is kept", () => {
    expect(
      meta(`<html><head><title>Nile Net | Plans</title><meta property="og:site_name" content="Nile Net"></head></html>`)
        ?.title,
    ).toBe("Plans");
    expect(
      meta(`<html><head><title>Nile Net Plans</title><meta property="og:site_name" content="Nile Net"></head></html>`)
        ?.title,
    ).toBe("Nile Net Plans");
  });
});

describe("parseHtml keeps the page metadata", () => {
  test("read before Readability removes the head and the pictures", () => {
    const doc = parseHtml(fixture("course-ar.html"), {
      url: "https://academy.example.com/ar/courses/facility-management",
    });
    expect(doc.page?.image).toBe("https://academy.example.com/web/image/course/41/cover_1200.webp");
    expect(doc.page?.price).toEqual({ amount: "12500", currency: "EGP" });
    expect(doc.markdown).toContain("تخطيط الصيانة");
  });
});
