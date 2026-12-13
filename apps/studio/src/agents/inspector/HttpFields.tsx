import type { HttpToolSpec, ToolSpec } from "@wakeel/contracts/browser";
import { Button, Field, Input, Select } from "@wakeel/ui";
import { Globe } from "lucide-react";
import type { z } from "zod";
import { useT } from "../../i18n";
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
  const headers = Object.entries(tool.headers ?? {});
  const writeHeaders = (rows: [string, string | { secret: string }][]) =>
    set({ headers: Object.fromEntries(rows.filter(([k]) => k)) } as Partial<ToolSpec>);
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
      <div className="flex flex-col gap-3">
        <span className="text-body font-medium text-primary">{t("inspector.http.headers")}</span>
        {headers.map(([name, value], i) => {
          const secret = typeof value === "object";
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place; a name is not a stable key while it is typed.
            <div key={i} className="flex flex-col gap-3 rounded-sm border border-hairline p-4">
              <div className="grid grid-cols-2 gap-3">
                <Input
                  aria-label={t("inspector.http.headerName")}
                  value={name}
                  onChange={(e) => writeHeaders(headers.map((h, j) => (j === i ? [e.target.value, h[1]] : h)))}
                  dir="ltr"
                />
                <Input
                  aria-label={secret ? t("inspector.http.secretName") : t("inspector.http.headerValue")}
                  placeholder={secret ? "CRM_TOKEN" : t("inspector.http.valuePlaceholder")}
                  value={secret ? value.secret : value}
                  onChange={(e) =>
                    writeHeaders(
                      headers.map((h, j) =>
                        j === i ? [h[0], secret ? { secret: e.target.value } : e.target.value] : h,
                      ),
                    )
                  }
                  dir="ltr"
                />
              </div>
              <label className="flex items-center gap-2 text-small text-secondary">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={secret}
                  onChange={(e) =>
                    writeHeaders(headers.map((h, j) => (j === i ? [h[0], e.target.checked ? { secret: "" } : ""] : h)))
                  }
                />
                {t("inspector.http.fromSecret")}
              </label>
            </div>
          );
        })}
        <div>
          <Button size="compact" onClick={() => writeHeaders([...headers, ["Authorization", { secret: "" }]])}>
            {t("inspector.http.addHeader")}
          </Button>
        </div>
        <p className="text-small text-tertiary">{t("inspector.http.secretNote")}</p>
      </div>
    </Section>
  );
}
