import type { AgentSpecInput, HttpToolSpec, McpToolSpec, ToolSpec } from "@wakeel/contracts/browser";
import { WorkspaceCardTool, workspaceCardInput } from "@wakeel/contracts/browser";
import { Field, Input, Switch, Textarea } from "@wakeel/ui";
import { Code } from "lucide-react";
import type { z } from "zod";
import { useT } from "../../i18n";
import { renameReference } from "../model";
import { SettingsFields } from "../workspace-cards/SettingsFields";
import { HttpFields } from "./HttpFields";
import { InputFields, type Schema } from "./InputFields";
import { McpFields } from "./McpFields";
import { CODE_LANGUAGE, type Edit, type InspectorTab, Section, useIssue } from "./parts";
import { TableFields } from "./TableFields";

/** A tool's fields: the common ones, then the HTTP, MCP, table or code group, or its Inputs tab. */

export function ToolFields({
  workspaceId,
  botId,
  index,
  candidate,
  edit,
  onRename,
  tab,
}: {
  workspaceId: string;
  botId: string;
  index: number;
  candidate: AgentSpecInput;
  edit: Edit;
  onRename: (name: string) => void;
  tab: InspectorTab;
}) {
  const t = useT();
  const tool = (candidate.tools ?? [])[index];
  const nameIssue = useIssue(`tools.${index}.name`);
  const descIssue = useIssue(`tools.${index}.description`);
  const sourceIssue = useIssue(`tools.${index}.source`);
  const useCardIssue = useIssue(`tools.${index}.card.values`);
  if (!tool) return null;
  const set = (patch: Partial<ToolSpec>) =>
    edit((c) => ({ ...c, tools: (c.tools ?? []).map((x, i) => (i === index ? ({ ...x, ...patch } as ToolSpec) : x)) }));
  if ((tool.kind === "http" || tool.kind === "mcp") && tool.card) {
    const card = tool.card;
    const parsed = WorkspaceCardTool.safeParse(tool);
    const schema = parsed.success
      ? workspaceCardInput(parsed.data)
      : tool.kind === "http"
        ? (tool.input ?? {})
        : (tool.pinned?.[0]?.inputSchema ?? {});
    return (
      <Section>
        <p dir="auto" className="text-body font-medium text-primary">
          {card.label}
        </p>
        <p className="text-small text-secondary">
          {t("cards.version", { version: card.version })} ·{" "}
          {t(tool.approval === "always" ? "cards.approval" : "cards.read")}
        </p>
        <SettingsFields
          fields={card.settings}
          schema={schema}
          values={card.values}
          onChange={(values) => set({ card: { ...card, values } })}
        />
        {useCardIssue ? (
          <p dir="auto" className="text-small text-error">
            {useCardIssue}
          </p>
        ) : null}
      </Section>
    );
  }
  if (tab === "inputs" && (tool.kind === "http" || tool.kind === "code"))
    return (
      <Section>
        <p className="text-small text-secondary">{t("inspector.tool.inputsHelp")}</p>
        <InputFields
          index={index}
          schema={tool.input as Schema | undefined}
          onChange={(input) => set({ input } as Partial<ToolSpec>)}
        />
      </Section>
    );
  return (
    <>
      <Section>
        <Field label={t("inspector.field.name")} help={t("inspector.tool.nameHelp")} error={nameIssue}>
          {(c) => (
            <Input
              {...c}
              value={tool.name}
              onChange={(e) => {
                const to = e.target.value;
                edit((c) =>
                  renameReference(
                    { ...c, tools: (c.tools ?? []).map((x, i) => (i === index ? { ...x, name: to } : x)) },
                    "tool",
                    tool.name,
                    to,
                  ),
                );
                onRename(to);
              }}
              maxLength={48}
            />
          )}
        </Field>
        <Field label={t("inspector.whenToUse")} help={t("inspector.tool.whenHelp")} error={descIssue}>
          {(c) => (
            <Textarea
              {...c}
              value={tool.description}
              onChange={(e) => set({ description: e.target.value })}
              rows={3}
              dir="auto"
            />
          )}
        </Field>
        <Switch
          label={t("inspector.tool.approval")}
          hint={t("inspector.tool.approvalHelp")}
          checked={(tool.approval ?? "never") === "always"}
          onChange={(on) => set({ approval: on ? "always" : "never" })}
        />
      </Section>
      {tool.kind === "http" ? <HttpFields index={index} tool={tool as z.input<typeof HttpToolSpec>} set={set} /> : null}
      {tool.kind === "mcp" ? (
        <McpFields
          workspaceId={workspaceId}
          botId={botId}
          index={index}
          tool={tool as z.input<typeof McpToolSpec>}
          set={set}
        />
      ) : null}
      {tool.kind === "table" ? (
        <TableFields
          workspaceId={workspaceId}
          botId={botId}
          tableId={tool.tableId}
          access={tool.access ?? "read"}
          set={set}
        />
      ) : null}
      {tool.kind === "code" ? (
        <Section title={t("inspector.code.title")} icon={Code}>
          <Field label={CODE_LANGUAGE} help={t("inspector.code.help")} error={sourceIssue}>
            {(c) => (
              <Textarea
                {...c}
                className="font-mono"
                value={tool.source}
                onChange={(e) => set({ source: e.target.value })}
                rows={10}
                dir="ltr"
                spellCheck={false}
              />
            )}
          </Field>
        </Section>
      ) : null}
    </>
  );
}
