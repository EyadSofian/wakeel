/**
 * The safe way to put this repository's code on Railway, and to check that it stayed there.
 *
 * Two things have silently replaced a deployed build in this project, and both are invisible from
 * the outside unless you look:
 *
 *  1. Changing a variable without `--skip-deploys`. The api and the Studio have a GitHub repository
 *     as their source, so Railway answers a variable change by rebuilding from that repository's
 *     default branch — `main` — and the uploaded build is gone. Deployment `a4d7f9ba` was built
 *     that way from `main@d39839c6` while the auth release was live, and every /v1/auth route
 *     returned 404 afterwards. `/health/ready` stayed green throughout.
 *  2. Another CLI session deploying from its own, older checkout. Nothing in Railway prevents this
 *     and nothing here can; it shows up as a deployment whose `cliAgentSessionId` is not yours.
 *
 * So: set variables staged, upload, then verify from outside that what answers is what was sent.
 * `verify` is the part that matters and is worth running on its own, at any time.
 *
 *   node --import tsx tools/release.ts verify <base-url>
 *   node --import tsx tools/release.ts deploy <service> <base-url>
 */
import { execFileSync, spawnSync } from "node:child_process";

/*
 * The Railway CLI, resolved rather than named.
 *
 * On Windows the thing on PATH is railway.cmd, a shell shim, and spawning without a shell cannot
 * run it: the deploy failed with ENOENT on a machine where `railway` works fine in a terminal.
 * Finding it first keeps the call shell-free, so nothing here goes through a command line that
 * could reinterpret an argument.
 */
function railwayBin(): string {
  if (process.platform !== "win32") return "railway";
  const where = spawnSync("where", ["railway"], { encoding: "utf8" });
  const found = (where.stdout ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.endsWith(".cmd") || l.endsWith(".exe"));
  return found[0] ?? "railway.cmd";
}

const RAILWAY = railwayBin();

interface Check {
  name: string;
  path: string;
  /** Status codes that mean the route exists and behaved. */
  expect: number[];
  /** Why this one is in the list, printed when it fails. */
  why: string;
}

/**
 * The routes that distinguish the auth release from what came before it.
 *
 * A missing `/v1/auth/providers` is the clearest single signal of source drift: it exists only on
 * the auth branch, needs no session, and answers 404 on anything older. The rest are here because
 * each one was 404 during the incident and none of them showed up in a health check.
 */
const API_CHECKS: Check[] = [
  { name: "health", path: "/health/ready", expect: [200], why: "the service is not serving at all" },
  {
    name: "providers",
    path: "/v1/auth/providers",
    expect: [200],
    why: "this route exists only on the auth build; a 404 means older code is deployed",
  },
  {
    name: "mfa",
    path: "/v1/auth/mfa",
    expect: [401],
    why: "two-factor is part of this release; 404 means it is missing, 401 is the correct refusal",
  },
  {
    name: "oauth callback",
    path: "/v1/auth/callback/google",
    expect: [302],
    why: "the OAuth callback must exist before any provider credential is switched on",
  },
  { name: "session", path: "/v1/auth/session", expect: [401], why: "sign-in is broken" },
];

const WIN_SHIM = RAILWAY.endsWith(".cmd");
/*
 * A .cmd shim has to go through a shell, and the path to it contains a space on a normal Windows
 * install ("C:\\Users\\Firstname Lastname\\..."), which the shell splits into a command and a
 * stray argument. Quoting the command is the whole fix; the arguments stay separate values and are
 * never concatenated into the command line.
 */
const COMMAND = WIN_SHIM ? `"${RAILWAY}"` : RAILWAY;
const run = (args: string[]): string =>
  execFileSync(COMMAND, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], shell: WIN_SHIM });

interface Answer {
  status: number;
  /** False when the body is HTML, which on the Studio origin means the SPA answered, not the api. */
  fromApi: boolean;
}

/**
 * Asks for one path and reports whether the api answered it.
 *
 * The Studio serves a single-page app and falls back to index.html for anything it does not
 * recognise, so /health/ready on that origin returns 200 and a page. A check that only reads the
 * status code passes on that, which makes the check worse than no check: it reports health for a
 * service it never reached. Only JSON counts as the api answering.
 */
async function probe(base: string, path: string): Promise<Answer> {
  try {
    const res = await fetch(new URL(path, base), { redirect: "manual" });
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, fromApi: type.includes("json") || res.status === 302 };
  } catch {
    return { status: 0, fromApi: false };
  }
}

/** Reads the revision the running service reports, or undefined when it cannot say. */
/** Where the last-read revision came from: Railway built it ("git"), or a build was uploaded. */
let lastSource = "unknown";

async function liveRevision(base: string): Promise<string | undefined> {
  try {
    const res = await fetch(new URL("/health/version", base));
    if (!res.ok) return undefined;
    if (!(res.headers.get("content-type") ?? "").includes("json")) return undefined;
    const body = (await res.json()) as { revision?: string; source?: string };
    if (body.source !== undefined) lastSource = body.source;
    return body.revision;
  } catch {
    return undefined;
  }
}

async function verify(base: string, expectedRevision?: string): Promise<boolean> {
  let ok = true;
  process.stdout.write(`Verifying ${base}\n`);

  const revision = await liveRevision(base);
  if (revision === undefined) {
    process.stdout.write("  !  /health/version did not answer: this build predates revision reporting\n");
  } else {
    process.stdout.write(`  .  live revision ${revision} (source: ${lastSource})\n`);
    if (expectedRevision !== undefined && revision !== expectedRevision && revision !== "unknown") {
      process.stdout.write(`  X  expected ${expectedRevision}; something else is deployed\n`);
      ok = false;
    }
  }

  for (const check of API_CHECKS) {
    const answer = await probe(base, check.path);
    const good = answer.fromApi && check.expect.includes(answer.status);
    if (!good) ok = false;
    const reached = answer.fromApi ? "" : " (a page, not the api: this origin never reached it)";
    process.stdout.write(
      `  ${good ? "." : "X"}  ${check.name.padEnd(16)} ${check.path.padEnd(28)} ${answer.status}${reached} (expected ${check.expect.join(" or ")})${good ? "" : `\n       ${check.why}`}\n`,
    );
  }

  process.stdout.write(ok ? "\nPASS: the auth build is the one serving.\n" : "\nFAIL: this is not the auth build.\n");
  return ok;
}

/** The deployment currently serving a service, which is what a rollback goes back to. */
function currentDeployment(service: string): string {
  try {
    const out = run(["status", "--json"]);
    const parsed = JSON.parse(out) as { services?: { edges?: { node?: { name?: string; id?: string } }[] } };
    const found = parsed.services?.edges?.find((e) => e.node?.name === service);
    return found?.node?.id ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);

  if (command === "verify") {
    const base = rest[0];
    if (base === undefined) throw new Error("usage: release.ts verify <base-url>");
    process.exitCode = (await verify(base, rest[1])) ? 0 : 1;
    return;
  }

  if (command === "deploy") {
    const [service, base] = rest;
    if (service === undefined || base === undefined) {
      throw new Error("usage: release.ts deploy <service> <base-url>");
    }
    const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();
    if (dirty !== "") throw new Error("working tree is not clean; commit before releasing");

    process.stdout.write(`Releasing ${service} at ${revision}\n`);
    process.stdout.write(`Rollback reference (service ${service}): ${currentDeployment(service)}\n`);

    // Staged, so Railway does not answer by rebuilding the repository's default branch.
    process.stdout.write("Recording the revision (staged, no rebuild)\n");
    run(["variables", "-s", service, "--skip-deploys", "--set", `WAKEEL_REVISION=${revision}`]);

    process.stdout.write("Uploading this working tree\n");
    execFileSync(COMMAND, ["up", "-s", service, "--ci"], { stdio: "inherit", shell: WIN_SHIM });

    process.stdout.write("\nWaiting for the new build to answer\n");
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 6000));
      if ((await liveRevision(base)) === revision) break;
    }
    process.exitCode = (await verify(base, revision)) ? 0 : 1;
    return;
  }

  throw new Error("usage: release.ts <verify|deploy> …");
}

await main();
