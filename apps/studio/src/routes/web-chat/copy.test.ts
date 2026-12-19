import { catalogueIssues } from "@wakeel/web/i18n-check";
import { describe, expect, test } from "vitest";
import { webChatAr } from "../../i18n/messages/ar/web-chat";
import { webChatEn } from "../../i18n/messages/web-chat";

describe("the Web chat page's copy", () => {
  test("Arabic translates every key, keeps placeholders, and nothing shouts", () => {
    expect(
      catalogueIssues(webChatEn, webChatAr, { capitals: ["API", "HTTP", "URL", "JSON", "HTML", "AI", "CSS"] }),
    ).toEqual([]);
  });
});
