import {
  type AgentSpecInput,
  type AiTaskToolSpec,
  type ConnectorToolSpec,
  CRM_TOOL_ACTIONS,
  type HttpToolSpec,
  type ImageToolSpec,
  type McpToolSpec,
  type ToolSpec,
} from "@wakeel/contracts/browser";
import { Checkbox, Field, Input, Select, Textarea } from "@wakeel/ui";
import { Code, Handshake } from "lucide-react";
import type { z } from "zod";
import { useT } from "../../i18n";
import { renameReference } from "../model";
import { AiTaskFields, ImageFields } from "./AiCardFields";
import { ConnectorFields } from "./ConnectorFields";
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
  if (!tool) return null;
  const set = (patch: Partial<ToolSpec>) =>
    edit((c) => ({ ...c, tools: (c.tools ?? []).map((x, i) => (i === index ? ({ ...x, ...patch } as ToolSpec) : x)) }));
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
        {/* ADR-128: who agrees before the tool acts; the customer can, in every channel (step 2). */}
        <Field label={t("inspector.tool.approval")} help={t("inspector.tool.approvalHelp")}>
          {(c) => (
            <Select
              {...c}
              value={tool.approval ?? "never"}
              onChange={(e) => set({ approval: e.target.value as "never" | "confirm" | "always" })}
            >
              <option value="never">{t("inspector.tool.approval.never")}</option>
              <option value="confirm">{t("inspector.tool.approval.confirm")}</option>
              <option value="always">{t("inspector.tool.approval.always")}</option>
            </Select>
          )}
        </Field>
        {tool.approval === "confirm" ? (
          <Field label={t("inspector.tool.confirmText")} help={t("inspector.tool.confirmTextHelp")}>
            {(c) => (
              <Input
                {...c}
                value={tool.confirmText ?? ""}
                onChange={(e) => set({ confirmText: e.target.value.trim() ? e.target.value : undefined })}
                maxLength={300}
                dir="auto"
              />
            )}
          </Field>
        ) : null}
      </Section>
      {tool.kind === "http" ? <HttpFields index={index} tool={tool as z.input<typeof HttpToolSpec>} set={set} /> : null}
      {tool.kind === "connector" ? (
        <ConnectorFields
          workspaceId={workspaceId}
          index={index}
          tool={tool as z.input<typeof ConnectorToolSpec>}
          set={set}
        />
      ) : null}
      {tool.kind === "ai_task" ? (
        <AiTaskFields index={index} tool={tool as z.input<typeof AiTaskToolSpec>} set={set} />
      ) : null}
      {tool.kind === "image" ? <ImageFields tool={tool as z.input<typeof ImageToolSpec>} set={set} /> : null}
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
      {tool.kind === "crm" ? (
        <Section title={t("inspector.crm.title")} icon={Handshake}>
          <p className="text-small text-secondary">{t("inspector.crm.help")}</p>
          {CRM_TOOL_ACTIONS.map((a) => {
            const on = (tool.actions ?? [...CRM_TOOL_ACTIONS]).includes(a);
            const current = tool.actions ?? [...CRM_TOOL_ACTIONS];
            return (
              <Checkbox
                key={a}
                label={t(`inspector.crm.action.${a}`)}
                checked={on}
                disabled={on && current.length === 1}
                onChange={(next) =>
                  set({ actions: next ? [...current, a] : current.filter((x) => x !== a) } as Partial<ToolSpec>)
                }
              />
            );
          })}
        </Section>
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
