import { checkJsonSchema } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { buildAgent, chatModel } from "../pilot/engosoft/build-agent";
import { CERTIFICATE_CARDS_SOURCE, certificateCards, showCertificatesExit } from "../pilot/engosoft/certificate-cards";

/** Certificate cards come from the catalogue; the model only picks codes and names the exam. */

const cmrp = {
  code: "861",
  nameAr: "دورة التحضير لشهادة أخصائي الصيانة والموثوقية المعتمد (CMRP)",
  duration: "32 ساعة تدريبية معتمدة",
  modes: "مسجّل، أونلاين",
  url: "https://engosoft.com/shop/cmrp-certification-preparation-course-2099",
};
const leed = {
  code: "189",
  nameAr: "تصميم المباني المستدامة LEED GA",
  duration: "",
  modes: "مسجّل",
  url: "https://example.org/not-engosoft",
};

describe("certificateCards", () => {
  test("several courses become a carousel in the chosen order, with the table's facts and picture", () => {
    const out = certificateCards(
      [leed, cmrp],
      [
        { code: "861", exam: "CMRP" },
        { code: "189", exam: "LEED GA" },
      ],
    );
    expect(out.shown).toEqual(["861", "189"]);
    expect(out.messages).toEqual([
      {
        type: "carousel",
        items: [
          {
            title: cmrp.nameAr,
            subtitle: "يؤهلك لاختبار: CMRP\nالمدة: 32 ساعة تدريبية معتمدة\nمتاحة: مسجّل، أونلاين",
            imageUrl: "https://engosoft.com/web/image/product.template/2099/image_512",
            actions: [{ type: "url", label: "صفحة الدورة", value: cmrp.url }],
          },
          {
            // No duration in the table: no duration line. Not an engosoft.com page: no picture.
            title: leed.nameAr,
            subtitle: "يؤهلك لاختبار: LEED GA\nمتاحة: مسجّل",
            actions: [{ type: "url", label: "صفحة الدورة", value: leed.url }],
          },
        ],
      },
    ]);
  });

  test("one course is one card; an unknown code is said plainly and gets no card", () => {
    const out = certificateCards([cmrp], [{ code: "861" }, { code: "999", exam: "PMP" }]);
    expect(out.messages[0]).toMatchObject({
      type: "card",
      title: cmrp.nameAr,
      subtitle: "المدة: 32 ساعة تدريبية معتمدة\nمتاحة: مسجّل، أونلاين",
    });
    expect(out.messages[1]).toMatchObject({ type: "text", text: expect.stringContaining("999") });
    expect(out.shown).toEqual(["861"]);
  });

  test("repeats are dropped, at most five cards, and nothing chosen says so", () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ ...cmrp, code: String(i) }));
    const many = certificateCards(rows, [{ code: "0" }, { code: "0" }, ...rows.map((r) => ({ code: r.code }))]);
    expect(many.shown).toEqual(["0", "1", "2", "3", "4"]);
    expect(certificateCards([], []).messages).toEqual([
      expect.objectContaining({ type: "text", text: expect.stringContaining("لم تصلني") }),
    ]);
  });

  test("the sandbox source embeds both functions and reads the exit's courses", () => {
    expect(CERTIFICATE_CARDS_SOURCE).toContain("const courseImageUrl = ");
    expect(CERTIFICATE_CARDS_SOURCE).toContain("const certificateCards = ");
    expect(CERTIFICATE_CARDS_SOURCE).toContain("data.courses");
    expect(CERTIFICATE_CARDS_SOURCE).toContain("where: { code: { in: codes } }");
  });
});

describe("the bot", () => {
  test("the exit's schema uses only keywords the platform accepts", () => {
    // The Studio refused maxItems when the exit was added to the live bot on 2026-11-30.
    expect(checkJsonSchema(showCertificatesExit("exit_x").schema)).toEqual([]);
  });

  test("the chat answers on terra, greets on luna, and never on Sol, whatever flags are missing", () => {
    const bot = buildAgent({
      kbId: "kb_01m7a256m0a13warwhczsjhx9k",
      tableId: "tbl_01m7a256m0a13warwhczsjhx9t",
      instructions: "x",
      customerInstructions: "y",
      mcpTools: [],
    });
    expect(bot.definition.manifest.settings.models).toEqual({
      default: "openai:gpt-6.1-terra",
      utility: "openai:gpt-6-luna",
    });
    const majed = bot.definition.workflows[0]?.nodes.find((n) => n.name === "Majed");
    expect(majed).toMatchObject({ reasoning: "auto", fastModel: "openai:gpt-6-luna" });
    const build = (model: string) => () =>
      buildAgent({ kbId: "kb_x", tableId: "tbl_x", instructions: "x", customerInstructions: "y", mcpTools: [], model });
    expect(build("openai:gpt-6.1-sol")).toThrow(/not used for chat replies/);
    expect(() => chatModel("gpt-6.1-sol")).toThrow();
    expect(chatModel("openai:gpt-6.1-terra")).toBe("openai:gpt-6.1-terra");
  });

  test("Majed can leave through showCertificates into the certificate cards node", () => {
    const bot = buildAgent({
      kbId: "kb_01m7a256m0a13warwhczsjhx9k",
      tableId: "tbl_01m7a256m0a13warwhczsjhx9t",
      instructions: "x",
      customerInstructions: "y",
      mcpTools: [],
    });
    const wf = bot.definition.workflows[0];
    const majed = wf?.nodes.find((n) => n.name === "Majed");
    const exit = majed && "exits" in majed ? majed.exits.find((e) => e.name === "showCertificates") : undefined;
    expect(exit).toBeDefined();
    const node = wf?.nodes.find((n) => n.name === "Show certificates");
    expect(wf?.edges).toContainEqual(
      expect.objectContaining({ from: { nodeId: majed?.id, port: `exit:${exit?.id}` }, to: { nodeId: node?.id } }),
    );
  });
});
