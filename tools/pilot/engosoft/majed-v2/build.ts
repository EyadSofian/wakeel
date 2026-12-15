/**
 * Builds Majed (v2 agent) from the private Botpress export and instructions.
 *
 *   pnpm tsx tools/pilot/engosoft/majed-v2/build.ts --kb kb_… [--reasoning low] [--check-links]
 *                                                   [--webhooks <file>]   (a test agent: n8n sinks)
 *
 * Reads (git-ignored):
 *   docs/pilot/engosoft/private/migration/sources/majed-bpz/{cloud_files.json,files/*}
 *   docs/pilot/engosoft/private/majed-v2/instructions.md
 *   docs/pilot/engosoft/private/majed-v2/webhooks.json   { saveNotes, calendar, quizEmail }
 * Writes docs/pilot/engosoft/private/majed-v2/out/:
 *   majed.agent.json   the agent document (AgentSpec), for PUT /v1/workspaces/<ws>/bots/<bot>/agent, then POST …/agent/publish
 *   kb/*.md            the knowledge files to upload (the courses file cleaned, see catalogue.ts)
 *   links.md           with --check-links: every engosoft.com link and its HTTP status
 *                      (run with NODE_USE_ENV_PROXY=1 behind a proxy)
 * Page corrections approved by a person go in majed-v2/overrides.json (see applyOverrides).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Catalogue, catalogueLinks, parseCatalogue, renderIndex, renderKnowledgeFile } from "./catalogue";
import { buildMajedSpec, type MajedWebhooks } from "./spec";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
export const PRIVATE = join(ROOT, "docs/pilot/engosoft/private");
const EXPORT = join(PRIVATE, "migration/sources/majed-bpz");
const OUT = join(PRIVATE, "majed-v2/out");

/**
 * Records left out of the agent: the live prompt says Engosoft does not offer marketing courses,
 * while the courses file still holds a "Digital Marketing" record with no page. Keeping both would
 * let a search contradict the rule.
 */
export const EXCLUDED = ["Digital Marketing"];

/** The four KB files of the export, by their Botpress title. */
export function exportFiles(dir = EXPORT): Record<string, string> {
  const listing = JSON.parse(readFileSync(join(dir, "cloud_files.json"), "utf8")) as {
    id: string;
    tags: { title: string };
  }[];
  return Object.fromEntries(listing.map((f) => [f.tags.title, readFileSync(join(dir, "files", f.id), "utf8")]));
}

/**
 * Page corrections a person approved, kept privately next to the instructions
 * (`majed-v2/overrides.json`: `{ "pages": { "<record or page name>": "<url>" | null } }`).
 * `null` takes the page away, so the agent sends the shop instead of a page that answers an error.
 * The courses file itself stays as Engosoft wrote it.
 */
export interface Overrides {
  pages?: Record<string, string | null>;
}

export function applyOverrides(c: Catalogue, o: Overrides): Catalogue {
  const pages = o.pages ?? {};
  const entries = c.entries.map((e) => {
    if (!(e.name in pages)) return e;
    const url = pages[e.name];
    const { page: _old, ...rest } = e;
    return url ? { ...rest, page: url } : rest;
  });
  const extraPages = c.extraPages.flatMap((p) => {
    if (!(p.name in pages)) return [p];
    const url = pages[p.name];
    return url ? [{ ...p, url }] : [];
  });
  return { ...c, entries, extraPages };
}

export function loadCatalogue(files = exportFiles(), excluded = EXCLUDED): Catalogue {
  const courses = files["EngoSoft_Courses_KB.md"];
  if (!courses) throw new Error("EngoSoft_Courses_KB.md is not in the export");
  const c = parseCatalogue(courses);
  const kept = { ...c, entries: c.entries.filter((e) => !excluded.includes(e.name)) };
  const file = join(PRIVATE, "majed-v2/overrides.json");
  return existsSync(file) ? applyOverrides(kept, JSON.parse(readFileSync(file, "utf8")) as Overrides) : kept;
}

/** The live bot's n8n webhook addresses, from the private folder. */
export function loadWebhooks(file = join(PRIVATE, "majed-v2/webhooks.json")): MajedWebhooks {
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<MajedWebhooks>;
  for (const key of ["saveNotes", "calendar", "quizEmail"] as const)
    if (!raw[key]?.startsWith("https://")) throw new Error(`webhooks.json needs an https "${key}" address`);
  return raw as MajedWebhooks;
}

async function linkStatus(url: string): Promise<number> {
  try {
    const res = await fetch(url, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (link check)" } });
    return res.status;
  } catch {
    return 0;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      kb: { type: "string" },
      reasoning: { type: "string", default: "low" },
      "check-links": { type: "boolean", default: false },
      // A test agent in production must not e-mail people or fill calendars: point its three tools
      // at a sink with a second private file of the same shape.
      webhooks: { type: "string" },
    },
  });
  if (!values.kb) throw new Error("Pass --kb <knowledge base id> (the KB the files in out/kb are uploaded to)");
  const files = exportFiles();
  const catalogue = loadCatalogue(files);
  const instructions = readFileSync(join(PRIVATE, "majed-v2/instructions.md"), "utf8");
  const spec = buildMajedSpec({
    kbId: values.kb,
    webhooks: loadWebhooks(values.webhooks ? resolve(values.webhooks) : undefined),
    instructions,
    catalogueIndex: renderIndex(catalogue),
    reasoning: values.reasoning as "low",
  });

  mkdirSync(join(OUT, "kb"), { recursive: true });
  writeFileSync(join(OUT, "majed.agent.json"), `${JSON.stringify(spec, null, 2)}\n`);
  writeFileSync(join(OUT, "kb/engosoft-courses.md"), renderKnowledgeFile(catalogue));
  // Bios and company facts go in as they are; the sales playbook does not (its scripts contradict
  // the live prompt: Gulf greetings, handoff on a bare buy intent). Its rules are in the instructions.
  for (const name of ["engosoft_company_kb.md", "engosoft_instructors_kb_clean.md"]) {
    const text = files[name];
    if (!text) throw new Error(`${name} is not in the export`);
    writeFileSync(join(OUT, "kb", name), text);
  }

  console.log(
    `majed.agent.json: ${spec.instructions.length} instruction characters, ${spec.tools.length} tools, model ${spec.model.id} (${spec.model.reasoning})`,
  );
  console.log(
    `catalogue: ${catalogue.entries.length} records, ${catalogue.extraPages.length} extra pages, ${catalogue.rules.length} packages`,
  );

  if (values["check-links"]) {
    const rows: string[] = ["| Status | Link |", "|---|---|"];
    let bad = 0;
    for (const url of [...catalogueLinks(catalogue)].filter((u) => u.includes("engosoft.com")).sort()) {
      const status = await linkStatus(url);
      if (status !== 200) bad++;
      rows.push(`| ${status} | ${url} |`);
      await new Promise((r) => setTimeout(r, 400));
    }
    writeFileSync(join(OUT, "links.md"), `${rows.join("\n")}\n`);
    console.log(`links.md: ${bad} engosoft.com links did not answer 200`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
