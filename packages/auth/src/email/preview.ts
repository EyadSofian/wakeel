/**
 * Writes every account email to disk as HTML and text, so they can be opened, screenshotted and
 * read rather than reasoned about.
 *
 * Run it against whatever origin is serving the brand assets:
 *
 *   node --import tsx packages/auth/src/email/preview.ts <out-dir> [origin]
 *
 * It is a development tool; nothing here is imported by the running service.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EmailLocale } from "./layout";
import { passwordResetEmail, verificationEmail } from "./templates";

const out = process.argv[2];
const origin = process.argv[3] ?? "https://wakeelk.org";
if (out === undefined) {
  process.stderr.write("usage: preview.ts <out-dir> [origin]\n");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const logoUrl = new URL("/brand/wakeelk-mark-160.png", origin).toString();
const link = new URL("/reset-password?token=example-token-not-a-real-one", origin).toString();
const names: Record<EmailLocale, string> = { en: "Sara", ar: "سارة" };

const built: string[] = [];
for (const locale of ["en", "ar"] as const) {
  for (const [kind, make] of [
    ["verification", verificationEmail],
    ["password-reset", passwordResetEmail],
  ] as const) {
    const message = make({ to: "preview@example.test", name: names[locale], url: link, locale, logoUrl });
    const base = `${kind}-${locale}`;
    writeFileSync(join(out, `${base}.html`), message.html, "utf8");
    writeFileSync(join(out, `${base}.txt`), `Subject: ${message.subject}\n\n${message.text}`, "utf8");
    built.push(`${base}  subject="${message.subject}"  html=${message.html.length}b  text=${message.text.length}b`);
  }
}

// The same messages with no mark, which is what a client with images off effectively shows.
for (const locale of ["en", "ar"] as const) {
  const message = verificationEmail({ to: "preview@example.test", name: names[locale], url: link, locale });
  writeFileSync(join(out, `verification-${locale}-nologo.html`), message.html, "utf8");
}

process.stdout.write(`${built.join("\n")}\nwritten to ${out}\n`);
