import type { McpPinnedTool, McpToolSpec, ToolSpec } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Field, Input, Select, Skeleton } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { ListChecks, Plug } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { type MessageKey, useProblemText, useT } from "../../i18n";
import { useLoadMcpTools } from "../api";
import { type McpRow, type McpRowState, mcpRows, pinMcpTool, setMcpTimeout, unpinMcpTool } from "../mcp-model";
import { useAgent } from "../store";
import { HeaderFields } from "./HeaderFields";
import { Section, useIssue } from "./parts";

/**
 * An MCP server tool (ADR-109 §4): the server's address and headers, then its tools as a checklist.
 * "Load tools" asks the API (which goes through egress) for the server's list; ticking a tool
 * allows it and pins what the model reads about it. The spec changes only through these ticks.
 */

const EXAMPLE_MCP_URL = "https://api.example.com/mcp";
/** A server's description, shortened for the list (the agent reads it whole). */
const DESCRIPTION_CHARS = 180;
const shorten = (text: string) =>
  text.length > DESCRIPTION_CHARS ? `${text.slice(0, DESCRIPTION_CHARS).trimEnd()}…` : text;
const RESULT_SIZES = [2_000, 6_000, 12_000, 24_000] as const;
/** Seconds a slow tool may wait (ADR-109 §1); none means the server's own limit. */
const WAITS = [30, 60, 120, 180] as const;

const STATE_BADGE: Partial<Record<McpRowState, { key: MessageKey; tone?: "warning" | "error" }>> = {
  changed: { key: "inspector.mcp.state.changed", tone: "warning" },
  unpinned: { key: "inspector.mcp.state.unpinned", tone: "warning" },
  removed: { key: "inspector.mcp.state.removed", tone: "error" },
};

export function McpFields({
  workspaceId,
  botId,
  index,
  tool,
  set,
}: {
  workspaceId: string;
  botId: string;
  index: number;
  tool: z.input<typeof McpToolSpec>;
  set: (p: Partial<ToolSpec>) => void;
}) {
  const t = useT();
  const say = useProblemText();
  const urlIssue = useIssue(`tools.${index}.url`);
  const allowIssue = useIssue(`tools.${index}.allow`);
  const load = useLoadMcpTools(workspaceId, botId);
  const [listed, setListed] = useState<McpPinnedTool[] | undefined>(undefined);
  const selection = { allow: tool.allow ?? [], pinned: tool.pinned ?? [] };
  const rows = mcpRows(selection, listed);

  const issues = useAgent((s) => s.issues);
  const waitIssue = (name: string) => {
    const j = selection.pinned.findIndex((p) => p.name === name);
    return issues.find((i) => i.path === `tools.${index}.pinned.${j}.timeoutMs`)?.message;
  };
  const loadTools = () =>
    load.mutate(
      {
        url: tool.url,
        headers: tool.headers ?? {},
        ...(tool.auth ? { auth: tool.auth } : {}),
        ...(tool.timeoutMs ? { timeoutMs: tool.timeoutMs } : {}),
      },
      { onSuccess: (res) => setListed(res.tools) },
    );
  const toggle = (row: McpRow, on: boolean) => {
    const next = on && row.listed ? pinMcpTool(selection, row.listed) : unpinMcpTool(selection, row.name);
    set(next as Partial<ToolSpec>);
  };
  const problem = load.error instanceof ApiError ? say(load.error.problem) : undefined;
  const loaded = listed !== undefined;

  return (
    <>
      <Section title={t("inspector.mcp.server")} icon={Plug}>
        <Field label={t("inspector.http.address")} help={t("inspector.mcp.addressHelp")} error={urlIssue}>
          {(c) => (
            <Input
              {...c}
              value={tool.url}
              onChange={(e) => {
                set({ url: e.target.value } as Partial<ToolSpec>);
                setListed(undefined);
              }}
              dir="ltr"
              placeholder={EXAMPLE_MCP_URL}
            />
          )}
        </Field>
        <HeaderFields headers={tool.headers ?? {}} onChange={(headers) => set({ headers } as Partial<ToolSpec>)} />
      </Section>
      <Section
        title={t("inspector.mcp.toolsTitle")}
        icon={ListChecks}
        actions={
          loaded || rows.length > 0 ? (
            <Button size="compact" onClick={loadTools} disabled={load.isPending || urlIssue !== undefined}>
              {loaded ? t("inspector.mcp.refresh") : t("inspector.mcp.load")}
            </Button>
          ) : null
        }
      >
        {problem ? (
          <Banner tone="error" title={problem.title}>
            {problem.fix}
          </Banner>
        ) : null}
        {load.isPending ? (
          <div role="status" aria-label={t("inspector.mcp.loading")} className="flex flex-col gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-start gap-4">
            <p className="text-body text-secondary">{t(loaded ? "inspector.mcp.noTools" : "inspector.mcp.empty")}</p>
            {loaded ? null : (
              <Button variant="primary" size="compact" onClick={loadTools} disabled={urlIssue !== undefined}>
                {t("inspector.mcp.load")}
              </Button>
            )}
          </div>
        ) : (
          <ul className="flex flex-col gap-3" aria-label={t("inspector.mcp.tools")}>
            {rows.map((row) => {
              const badge = STATE_BADGE[row.state];
              return (
                <li key={row.name} className="flex items-start gap-4 rounded-sm border border-hairline p-4">
                  <input
                    type="checkbox"
                    className="mt-1 size-icon shrink-0 accent-accent"
                    checked={row.checked}
                    // A tool the server no longer lists, or did not list, can only be unticked.
                    disabled={!row.checked && !row.listed}
                    aria-label={t("inspector.mcp.allowTool", { name: row.name })}
                    onChange={(e) => toggle(row, e.target.checked)}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span dir="ltr" className="text-small font-medium text-primary">
                        {row.name}
                      </span>
                      {badge ? <Badge tone={badge.tone}>{t(badge.key)}</Badge> : null}
                    </div>
                    {row.description ? (
                      <p dir="auto" className="text-small text-secondary">
                        {shorten(row.description)}
                      </p>
                    ) : null}
                    {row.checked && row.state !== "unpinned" ? (
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-secondary">
                          <span aria-hidden="true" className="whitespace-nowrap">
                            {t("inspector.mcp.wait")}
                          </span>
                          <Select
                            aria-label={t("inspector.mcp.waitFor", { name: row.name })}
                            className="w-auto"
                            value={row.timeoutMs === undefined ? "" : String(row.timeoutMs / 1000)}
                            onChange={(e) =>
                              set(
                                setMcpTimeout(
                                  selection,
                                  row.name,
                                  e.target.value === "" ? undefined : Number(e.target.value) * 1000,
                                ) as Partial<ToolSpec>,
                              )
                            }
                          >
                            <option value="">
                              {t("inspector.mcp.waitDefault", { seconds: (tool.timeoutMs ?? 10_000) / 1000 })}
                            </option>
                            {WAITS.map((s) => (
                              <option key={s} value={s}>
                                {t("inspector.mcp.seconds", { seconds: s })}
                              </option>
                            ))}
                          </Select>
                        </div>
                        {waitIssue(row.name) ? (
                          <p className="text-small text-error">{t("inspector.mcp.waitTooLong")}</p>
                        ) : null}
                      </div>
                    ) : null}
                    {row.checked && row.listed && (row.state === "changed" || row.state === "unpinned") ? (
                      <div>
                        <Button size="compact" onClick={() => toggle(row, true)}>
                          {t("inspector.mcp.useVersion")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {allowIssue && !load.isPending ? <p className="text-small text-error">{t("inspector.mcp.pickOne")}</p> : null}
        <p className="text-small text-tertiary">{t("inspector.mcp.note")}</p>
      </Section>
      <Section title={t("inspector.mcp.results")}>
        <Field label={t("inspector.mcp.resultSize")} help={t("inspector.mcp.resultSizeHelp")}>
          {(c) => (
            <Select
              {...c}
              value={String(tool.resultChars ?? 6_000)}
              onChange={(e) => set({ resultChars: Number(e.target.value) } as Partial<ToolSpec>)}
            >
              {RESULT_SIZES.map((n) => (
                <option key={n} value={n}>
                  {t("inspector.mcp.characters", { count: n })}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Section>
    </>
  );
}
