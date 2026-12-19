import { describe, expect, test } from "vitest";
import { isSmallTalk } from "../src/small-talk";

/**
 * ADR-073. The first four "asks for something" rows are production messages the fast model answered
 * without looking anything up on 2026-12-01: it invented a track's courses, ignored an unknown course,
 * and promised prices it never showed.
 */
describe("isSmallTalk", () => {
  test.each([
    "ايه الكورسات اللي في مسار الكهرباء؟",
    "عندكم كورس جراحة القلب المفتوح؟",
    "السلام عليكم، أنا من مصر. بكام كورس البريمافيرا؟",
    "إيه الكورسات اللي في مسار BIM؟",
    // A yes to "shall I show the prices?" needs the lookup.
    "تمام",
    "ماشي",
    "ok",
    "اوك ورني",
    // Discovery answers lead to a recommendation.
    "ميكانيكا",
    "أنا من مصر",
    "مهندس مدني خبرة ٥ سنين",
    "Revit",
    "hi, how much is PMP?",
    "",
    "   ",
    "اسمي أحمد وعايز كورس ريفيت",
  ])("asks for something: %s", (message) => {
    expect(isSmallTalk(message)).toBe(false);
  });

  test.each([
    "السلام عليكم",
    "السلام عليكم ورحمة الله وبركاته",
    "السلام عليكم 🌹",
    "أهلاً",
    "اهلا وسهلا!",
    "مرحبا",
    "هلا والله",
    "صباح الخير",
    "ازيك عامل ايه",
    "كيفك",
    "شكراً جزيلاً",
    "شكرا شكرا",
    "متشكر جدا يا ماجد",
    "تسلم",
    "يعطيك العافية",
    "جزاك الله خير",
    "مع السلامة",
    "Hi",
    "hello!",
    "Thanks",
    "thank you",
    "good morning",
    "اسمي أحمد",
    "انا اسمي محمد علي",
    "My name is Sara",
  ])("small talk: %s", (message) => {
    expect(isSmallTalk(message)).toBe(true);
  });
});
