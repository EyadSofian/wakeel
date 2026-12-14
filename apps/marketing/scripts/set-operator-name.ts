/**
 * Sets `legalIdentity.operatorLegalName` in src/content/commercial.ts from a prompt.
 *
 *   pnpm --filter @wakeel/marketing exec tsx scripts/set-operator-name.ts
 *
 * The name is typed here rather than passed as an argument, so it does not land in shell history,
 * a CI log, a process list or a chat transcript. Nothing is written anywhere but the one source
 * file, and the script prints the name back once so the owner can check the spelling before it is
 * committed.
 *
 * This value is **public**. It appears in the terms of service and the privacy policy, because a
 * reader of a contract has to be able to see who they are contracting with, and the merchant of record's
 * review requires the sole proprietor's name in the terms. It is not a secret and does not belong
 * in an environment variable: an environment variable would mean the published terms differ between
 * a local build and production, which is the one thing a contract may not do.
 *
 * Nothing else about the operator is published by this script. An address goes in
 * `legalIdentity.businessAddress` only if the merchant of record (Polar) asks for one, and no identity document, tax number
 * or registration number belongs in this repository at all.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const FILE = resolve(import.meta.dirname, "../src/content/commercial.ts");
/** The exact declaration this script owns. Matches an unset field or a previously set one. */
const FIELD = /(operatorLegalName: )(null|"(?:[^"\\]|\\.)*")( as string \| null)/;

/** A name goes into a contract, so refuse the shapes that are obviously not one. */
function reject(name: string): string | null {
  if (name.length === 0) return "Nothing was entered.";
  if (name.length < 3) return "That is too short to be a legal name.";
  if (name.length > 120) return "That is longer than 120 characters.";
  if (/[<>{}\\]/.test(name)) return "A legal name does not contain < > { } or a backslash.";
  if (/^(tbd|todo|xxx|test|placeholder|n\/?a|name)$/i.test(name)) return `"${name}" is a placeholder, not a name.`;
  if (!/\p{L}/u.test(name)) return "That contains no letters.";
  return null;
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) {
    console.error("Run this in a terminal. It will not read a name from a pipe or a file.");
    process.exit(1);
  }

  const source = readFileSync(FILE, "utf8");
  if (!FIELD.test(source)) {
    console.error(`Could not find the operatorLegalName declaration in ${FILE}.`);
    console.error("It may have been renamed. Fix it by hand rather than letting this script guess.");
    process.exit(1);
  }

  console.log("\nWakeelk — operator legal name\n");
  console.log("This name is PUBLISHED. It will appear in:");
  console.log("  • the terms of service, at wakeelk.org/legal/terms/");
  console.log("  • the privacy policy, at wakeelk.org/legal/privacy/");
  console.log("The merchant of record's review (Polar) needs the sole proprietor's name in the terms.\n");
  console.log("Enter it exactly as it must appear in a contract. Nothing else about you is published.\n");

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const name = (await rl.question("Full legal name: ")).trim();
    const problem = reject(name);
    if (problem !== null) {
      console.error(`\n${problem} Nothing was changed.`);
      process.exit(1);
    }

    console.log(
      `\nThe terms will read: "It is operated by ${name}, an individual trading on their own account in Egypt."\n`,
    );
    const ok = (await rl.question("Is that spelt correctly, and may it be published? (yes/no) ")).trim().toLowerCase();
    if (ok !== "yes" && ok !== "y") {
      console.log("Nothing was changed.");
      process.exit(1);
    }

    // JSON.stringify gives correct escaping for quotes and backslashes in a TS string literal.
    const written = source.replace(FIELD, `$1${JSON.stringify(name)}$3`);
    if (written === source) {
      console.error("The replacement did not apply. Nothing was changed.");
      process.exit(1);
    }
    writeFileSync(FILE, written);

    console.log(`\nSet in ${FILE}.\n`);
    console.log("Next, and in this order:");
    console.log("  1. pnpm --filter @wakeel/marketing test       # the legal gate tests");
    console.log("  2. pnpm --filter @wakeel/marketing build:production");
    console.log("     The open-decisions list should no longer mention the legal name.");
    console.log("  3. Review the rendered terms and privacy pages.");
    console.log("  4. Commit this file. The name is public legal information, so it belongs in the repository.");
    console.log("\nThe policies are still DRAFTS. They become effective only when legalStatus has");
    console.log("ownerApprovedText, legalReviewed and effectiveFrom all set as well.\n");
  } finally {
    rl.close();
  }
}

await main();
