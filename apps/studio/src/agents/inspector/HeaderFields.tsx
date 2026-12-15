import type { ToolHeaderValue } from "@wakeel/contracts/browser";
import { Button, Field, Input, Select } from "@wakeel/ui";
import { useT } from "../../i18n";

/**
 * The headers of a tool that calls out (HTTP and MCP, ADR-109 §5). A value is written text, the name
 * of a secret (set in the agent's secrets and never shown here), or the signed-in end user's
 * credential that the host app sends (ADR-107 §2).
 */

type Source = "text" | "secret" | "credential";
const sourceOf = (value: ToolHeaderValue): Source =>
  typeof value === "string" ? "text" : "endUser" in value ? "credential" : "secret";
const emptyOf = (source: Source): ToolHeaderValue =>
  source === "text" ? "" : source === "secret" ? { secret: "" } : { endUser: "credential" };

export function HeaderFields({
  headers: current,
  onChange,
}: {
  headers: Record<string, ToolHeaderValue>;
  onChange: (headers: Record<string, ToolHeaderValue>) => void;
}) {
  const t = useT();
  const headers = Object.entries(current);
  const writeHeaders = (rows: [string, ToolHeaderValue][]) => onChange(Object.fromEntries(rows.filter(([k]) => k)));
  return (
    <div className="flex flex-col gap-3">
      <span className="text-body font-medium text-primary">{t("inspector.http.headers")}</span>
      {headers.map(([name, value], i) => {
        const source = sourceOf(value);
        const set = (next: ToolHeaderValue) => writeHeaders(headers.map((h, j) => (j === i ? [h[0], next] : h)));
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place; a name is not a stable key while it is typed.
          <div key={i} className="flex flex-col gap-3 rounded-sm border border-hairline p-4">
            <Field label={t("inspector.http.headerName")}>
              {(c) => (
                <Input
                  {...c}
                  value={name}
                  onChange={(e) => writeHeaders(headers.map((h, j) => (j === i ? [e.target.value, h[1]] : h)))}
                  dir="ltr"
                />
              )}
            </Field>
            <Field label={t("inspector.http.source")}>
              {(c) => (
                <Select {...c} value={source} onChange={(e) => set(emptyOf(e.target.value as Source))}>
                  <option value="text">{t("inspector.http.source.text")}</option>
                  <option value="secret">{t("inspector.http.source.secret")}</option>
                  <option value="credential">{t("inspector.http.source.credential")}</option>
                </Select>
              )}
            </Field>
            {typeof value === "string" ? (
              <Field label={t("inspector.http.headerValue")}>
                {(c) => (
                  <Input
                    {...c}
                    placeholder={t("inspector.http.valuePlaceholder")}
                    value={value}
                    onChange={(e) => set(e.target.value)}
                    dir="ltr"
                  />
                )}
              </Field>
            ) : "endUser" in value ? (
              <Field label={t("inspector.http.prefix")}>
                {(c) => (
                  <Input
                    {...c}
                    placeholder={t("inspector.http.prefixPlaceholder")}
                    value={value.prefix ?? ""}
                    onChange={(e) =>
                      set(
                        e.target.value ? { endUser: "credential", prefix: e.target.value } : { endUser: "credential" },
                      )
                    }
                    dir="ltr"
                  />
                )}
              </Field>
            ) : (
              <Field label={t("inspector.http.secretName")}>
                {(c) => (
                  <Input
                    {...c}
                    placeholder={t("inspector.http.secretPlaceholder")}
                    value={value.secret}
                    onChange={(e) => set({ secret: e.target.value })}
                    dir="ltr"
                  />
                )}
              </Field>
            )}
            {source === "credential" ? (
              <p className="text-small text-tertiary">{t("inspector.http.credentialNote")}</p>
            ) : null}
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
  );
}
