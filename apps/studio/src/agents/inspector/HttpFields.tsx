import type { HttpToolSpec, ToolSpec } from "@wakeel/contracts/browser";
import { Field, Input, Select } from "@wakeel/ui";
import { Globe } from "lucide-react";
import type { z } from "zod";
import { useT } from "../../i18n";
import { HeaderFields } from "./HeaderFields";
import { EXAMPLE_URL, Section, useIssue } from "./parts";

/** Seconds a slow endpoint may wait (ADR-109 §1); 10 is every tool's default. */
const WAITS = [10, 30, 60, 120, 180] as const;

/**
 * An HTTP tool's request: method, address, headers (a value plain or from a secret) and how long
 * it may wait.
 */

export function HttpFields({
  index,
  tool,
  set,
}: {
  index: number;
  tool: z.input<typeof HttpToolSpec>;
  set: (p: Partial<ToolSpec>) => void;
}) {
  const t = useT();
  const urlIssue = useIssue(`tools.${index}.url`);
  const waitIssue = useIssue(`tools.${index}.timeoutMs`);
  const wait = Math.round((tool.timeoutMs ?? 10_000) / 1000);
  // A stored wait that is not one of the choices (an older spec) stays selectable as it is.
  const waits = (WAITS as readonly number[]).includes(wait) ? WAITS : [...WAITS, wait].sort((a, b) => a - b);
  return (
    <Section title={t("inspector.http.title")} icon={Globe}>
      <div className="flex flex-col gap-5">
        <Field label={t("inspector.http.method")}>
          {(c) => (
            <Select
              {...c}
              value={tool.method}
              onChange={(e) => set({ method: e.target.value as "GET" } as Partial<ToolSpec>)}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </Select>
          )}
        </Field>
        <div>
          <Field label={t("inspector.http.address")} help={t("inspector.http.addressHelp")} error={urlIssue}>
            {(c) => (
              <Input
                {...c}
                value={tool.url}
                onChange={(e) => set({ url: e.target.value } as Partial<ToolSpec>)}
                dir="ltr"
                placeholder={EXAMPLE_URL}
              />
            )}
          </Field>
        </div>
      </div>
      <HeaderFields headers={tool.headers ?? {}} onChange={(headers) => set({ headers } as Partial<ToolSpec>)} />
      <Field
        label={t("inspector.http.wait")}
        help={t("inspector.http.waitHelp")}
        error={waitIssue ? t("inspector.mcp.waitTooLong") : undefined}
      >
        {(c) => (
          <Select
            {...c}
            value={String(wait)}
            onChange={(e) => set({ timeoutMs: Number(e.target.value) * 1000 } as Partial<ToolSpec>)}
          >
            {waits.map((s) => (
              <option key={s} value={s}>
                {t("inspector.mcp.seconds", { seconds: s })}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </Section>
  );
}
