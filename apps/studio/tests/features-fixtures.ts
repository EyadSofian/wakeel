import type { Page } from "@playwright/test";
import { BOT, json, problem, SHOT_TIME, SPEC, WS } from "./agents-fixtures";

/**
 * Mocks for the screens of p32-4 (ADR-098): an agent's versions, and the rest as they land. They
 * are registered after `mockAgents`, so they win for their own paths and pass everything else on.
 * Arabic and mixed text is the default data.
 */

export type FeatureState = "default" | "empty" | "loading" | "error";

const ago = (minutes: number) => new Date(SHOT_TIME.getTime() - minutes * 60_000).toISOString();
const author = { id: "usr_01m7a256m0a13warwhczsjhx9a", name: "Eyad Sofian" };

const V3 = "ver_01m9es2j2qzp9vvvrfg07epa31";
const V2 = "ver_01m9es2j2qzp9vvvrfg07epa32";
const V1 = "ver_01m9es2j2qzp9vvvrfg07epa33";

export const VERSIONS = [
  {
    id: V3,
    number: 3,
    label: "عروض رمضان",
    notes: "أضفنا أداة فتح التذاكر، وغيّرنا التحية، وصار الرد بلهجة العميل.",
    definitionHash: "c3",
    createdBy: author,
    createdAt: ago(90),
    live: true,
  },
  {
    id: V2,
    number: 2,
    label: "Shorter replies",
    notes: "Replies stay under three sentences unless the customer asks for detail.",
    definitionHash: "c2",
    createdBy: { id: "usr_01m7a256m0a13warwhczsjhx9b", name: "مي عبد الله" },
    createdAt: ago(60 * 26),
    live: false,
  },
  {
    id: V1,
    number: 1,
    label: "First",
    notes: "",
    definitionHash: "c1",
    createdBy: null,
    createdAt: ago(60 * 72),
    live: false,
  },
];

const [ordersTool] = SPEC.tools;
const DEFINITIONS: Record<string, unknown> = {
  [V3]: SPEC,
  [V2]: {
    ...SPEC,
    greeting: "أهلاً بك، بماذا أخدمك؟",
    instructions: `${SPEC.instructions}\n- اجعل ردك في ثلاث جمل على الأكثر.`,
    tools: [ordersTool],
    starters: ["متى يصل طلبي؟"],
  },
  [V1]: { ...SPEC, tools: [ordersTool], subagents: [], starters: [] },
};

/** `GET/POST …/bots/:botId/versions…`; `empty` has none, `loading` never answers, `error` is a 500. */
export async function mockVersions(page: Page, state: FeatureState) {
  const base = `/v1/workspaces/${WS}/bots/${BOT}/versions`;
  await page.route(`**${base}**`, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === base && method === "GET") {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      const cursor = Number(url.searchParams.get("cursor") ?? Number.POSITIVE_INFINITY);
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const below = (state === "empty" ? [] : VERSIONS).filter((v) => v.number < cursor);
      return json(route, 200, { data: below.slice(0, limit), nextCursor: null });
    }
    const id = url.pathname.slice(base.length + 1).split("/")[0] ?? "";
    const version = VERSIONS.find((v) => v.id === id);
    if (!version) return json(route, 404, { ...problem, status: 404, code: "not_found", title: "Not found" });
    if (url.pathname.endsWith("/rollback")) return json(route, 200, { ...version, live: true });
    if (url.pathname.endsWith("/restore")) return json(route, 200, { removedWorkflows: [], rev: 8 });
    return json(route, 200, { ...version, definition: DEFINITIONS[id] });
  });
}
