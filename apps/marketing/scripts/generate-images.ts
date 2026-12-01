/**
 * Opt-in, build-time photo generation (owner brief §7). Never runs on visitor requests or in CI.
 *
 *   tsx scripts/generate-images.ts                dry run: prints what would be generated
 *   tsx scripts/generate-images.ts --run --max 6  generates missing images, at most --max calls
 *
 * Needs OPENAI_API_KEY and OPENAI_IMAGE_MODEL in the environment (never in a file in the repository,
 * never a VITE_ variable). Existing files are kept, so re-running costs nothing. Each image is reviewed
 * by a person before it is listed in src/content/photos.ts.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

interface PromptEntry {
  id: string;
  size: string;
  alt: string;
  prompt: string;
}

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = join(root, "public", "photos");
const args = process.argv.slice(2);
const run = args.includes("--run");
const maxIndex = args.indexOf("--max");
const max = maxIndex >= 0 ? Number(args[maxIndex + 1]) : 6;
const HARD_CAP = 8;

const entries = JSON.parse(await readFile(join(root, "scripts", "image-prompts.json"), "utf8")) as PromptEntry[];
const todo = entries.filter((e) => !existsSync(join(outDir, `${e.id}.webp`)));
const limit = Math.min(max, HARD_CAP);

process.stdout.write(`${todo.length} missing of ${entries.length}; this run makes at most ${limit} calls.\n`);
for (const e of todo.slice(0, limit)) process.stdout.write(`  - ${e.id} (${e.size})\n`);
if (!run) {
  process.stdout.write("Dry run. Pass --run to generate.\n");
  process.exit(0);
}

const key = process.env["OPENAI_API_KEY"];
const model = process.env["OPENAI_IMAGE_MODEL"];
if (!key || !model) {
  process.stderr.write("Set OPENAI_API_KEY and OPENAI_IMAGE_MODEL in the environment.\n");
  process.exit(1);
}

await mkdir(outDir, { recursive: true });

async function generate(e: PromptEntry): Promise<Buffer> {
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        prompt: e.prompt,
        size: e.size,
        quality: "high",
        n: 1,
        output_format: "webp",
        output_compression: 82,
      }),
    });
    if (res.ok) {
      const body = (await res.json()) as { data?: { b64_json?: string }[] };
      const b64 = body.data?.[0]?.b64_json;
      if (!b64) throw new Error(`${e.id}: no image in the response`);
      return Buffer.from(b64, "base64");
    }
    // Only the status and the provider's error message: never the request headers.
    lastError = `${res.status} ${(await res.text()).slice(0, 300)}`;
    if (res.status < 500 && res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw new Error(`${e.id}: ${lastError}`);
}

const results = await Promise.allSettled(
  todo.slice(0, limit).map(async (e) => {
    const img = await generate(e);
    await writeFile(join(outDir, `${e.id}.webp`), img);
    return `${e.id}: ${Math.round(img.length / 1024)} KB`;
  }),
);
for (const r of results) {
  process.stdout.write(r.status === "fulfilled" ? `ok    ${r.value}\n` : `error ${String(r.reason)}\n`);
}
if (results.some((r) => r.status === "rejected")) process.exit(1);
