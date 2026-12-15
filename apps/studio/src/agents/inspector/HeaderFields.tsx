import type { ToolHeaderValue } from "@wakeel/contracts/browser";
import { Button, Input } from "@wakeel/ui";
import { useT } from "../../i18n";

/**
 * The headers of a tool that calls out (HTTP and MCP, ADR-109 §5): each a written value or the name
 * of a secret, whose value is set in the agent's secrets and never shown here.
 */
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
                    headers.map((h, j) => (j === i ? [h[0], secret ? { secret: e.target.value } : e.target.value] : h)),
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
  );
}
