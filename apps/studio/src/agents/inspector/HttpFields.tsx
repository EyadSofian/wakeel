import type { HttpToolSpec, ToolSpec } from "@wakeel/contracts/browser";
import { Field, Input, Select } from "@wakeel/ui";
import { Globe } from "lucide-react";
import type { z } from "zod";
import { useT } from "../../i18n";
import { HeaderFields } from "./HeaderFields";
import { EXAMPLE_URL, Section, useIssue } from "./parts";

/** An HTTP tool's request: method, address and headers, a header's value plain or from a secret. */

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
    </Section>
  );
}
