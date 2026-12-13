// Code examples: a cURL call and the signature check in each language.
import { curlExample, SIGNATURE_CHECKS } from "@wakeel/bridge/snippets";
import { tabClasses } from "@wakeel/ui";
import { useState } from "react";
import { useT } from "../../../i18n";
import { CodeBlock } from "../parts";
import { Section } from "./shared";

/** Code, not copy: the same in every locale. */
const CURL_LABEL = "cURL";

export function Examples() {
  const t = useT();
  const [language, setLanguage] = useState<(typeof SIGNATURE_CHECKS)[number]["id"]>("node");
  const check = SIGNATURE_CHECKS.find((s) => s.id === language) ?? SIGNATURE_CHECKS[0];
  return (
    <Section title={t("connections.examples.title")} description={t("connections.examples.description")}>
      <CodeBlock label={CURL_LABEL} code={curlExample({ apiBaseUrl: window.location.origin })} />
      <div className="flex flex-col gap-4">
        <div
          role="tablist"
          aria-label={t("connections.examples.signatureTabs")}
          className="flex gap-6 border-b border-hairline"
        >
          {SIGNATURE_CHECKS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === language}
              className={tabClasses(s.id === language)}
              onClick={() => setLanguage(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <CodeBlock label={t("connections.examples.signatureIn", { language: check.label })} code={check.code} />
      </div>
    </Section>
  );
}
