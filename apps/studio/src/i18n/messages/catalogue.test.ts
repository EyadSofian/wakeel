import { catalogueIssues } from "@wakeel/web/i18n-check";
import { describe, expect, test } from "vitest";
import { agencyEn } from "./agency";
import { aiCardsEn } from "./ai-cards";
import { ar } from "./ar";
import { agencyAr } from "./ar/agency";
import { aiCardsAr } from "./ar/ai-cards";
import { cardItemsAr } from "./ar/card-items";
import { integrationsAr } from "./ar/integrations";
import { tablesAr } from "./ar/tables";
import { cardItemsEn } from "./card-items";
import { en } from "./en";
import { integrationsEn } from "./integrations";
import { tablesEn } from "./tables";

/**
 * The Studio's two catalogues stay in step (ADR-066 WP3). The locale rules themselves (detection,
 * storage, interpolation) are tested with their code in @wakeel/web.
 */
describe("the Studio's catalogues", () => {
  test("Arabic translates every English key, keeps its placeholders, adds nothing, and nothing shouts", () => {
    // The brand lockup is the one deliberate bilingual exception (ADR-066); the capitals are names
    // of protocols, file formats and kinds of business system, not shouted labels. The HTTP header placeholders are example
    // values a builder types as they are, in any language (ADR-107 §2).
    expect(
      catalogueIssues(
        { ...en, ...integrationsEn, ...cardItemsEn, ...aiCardsEn, ...agencyEn, ...tablesEn },
        { ...ar, ...integrationsAr, ...cardItemsAr, ...aiCardsAr, ...agencyAr, ...tablesAr },
        {
          notArabic: [
            // Provider names, the same in every language.
            "aiCards.image.openai",
            "aiCards.image.google",
            "brand.name",
            "brand.nameAr",
            "inspector.http.prefixPlaceholder",
            "inspector.http.secretPlaceholder",
          ],
          capitals: ["API", "HTTP", "MCP", "URL", "CSV", "JSON", "OCR", "PDF", "HTML", "CRM", "ERP"],
        },
      ),
    ).toEqual([]);
  });
});
