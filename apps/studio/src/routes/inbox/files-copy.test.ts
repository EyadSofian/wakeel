import { catalogueIssues } from "@wakeel/web/i18n-check";
import { expect, test } from "vitest";
import { inboxFilesAr } from "../../i18n/messages/ar/inbox-files";
import { inboxFilesEn } from "../../i18n/messages/inbox-files";

test("Arabic translates every key, keeps placeholders, and nothing shouts", () => {
  expect(catalogueIssues(inboxFilesEn, inboxFilesAr, { capitals: ["ID", "MB"] })).toEqual([]);
});
