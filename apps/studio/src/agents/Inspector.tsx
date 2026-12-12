import { Trash, X } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import {
  AgentAppearance,
  type AgentSpecInput,
  type HttpToolSpec,
  type ModelSummary,
  type ToolSpec,
} from "@wakeel/contracts";
import { Badge, Button, CATEGORY_CLASSES, type Category, Field, Input, Select, Textarea } from "@wakeel/ui";
import type { ReactNode } from "react";
import type { z } from "zod";
import { useModels } from "../api/models";
import { useTableSchemas } from "../api/tables";
import { unavailableReason } from "../routes/settings/models/ModelPicker";
import { partIcon } from "./agent-icons";
import { AppearancePicker, TONES } from "./appearance";
import { removeSelection, renameReference, type Selection, TOOL_LABEL } from "./model";
import { useAgent } from "./store";

/**
 * The inspector (ADR-079 §3): edits the selected part of the agent. Every change goes through the
 * store, which validates the whole spec; a field shows the schema's message for its own path.
 */

type Edit = (change: (current: AgentSpecInput) => AgentSpecInput) => void;

function useIssue(path: string): string | undefined {
  return useAgent((s) => s.issues.find((i) => i.path === path || i.path.startsWith(`${path}.`))?.message);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-6 border-b border-hairline px-7 py-7 last:border-b-0">
      <h3 className="text-small font-semibold text-tertiary">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  help,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  help?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-4">
      <input
        type="checkbox"
        className="mt-1 size-icon accent-accent"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="flex flex-col">
        <span className="wk-text text-body text-primary">{label}</span>
        {help ? <span className="wk-text text-small text-tertiary">{help}</span> : null}
      </span>
    </label>
  );
}

export function Inspector({
  workspaceId,
  botId,
  onClose,
}: {
  workspaceId: string;
  botId: string;
  /** Build's drawer (ADR-086): shows a close button in the header. */
  onClose?: () => void;
}) {
  const selection = useAgent((s) => s.selection);
  const candidate = useAgent((s) => s.candidate);
  const edit = useAgent((s) => s.edit);
  const select = useAgent((s) => s.select);

  const remove = (s: Selection) => {
    edit((c) => removeSelection(c as never, s));
    select({ kind: "agent" });
  };

  let body: ReactNode;
  if (selection.kind === "agent")
    body = <AgentFields workspaceId={workspaceId} botId={botId} candidate={candidate} edit={edit} />;
  else if (selection.kind === "subagent") {
    const at = (candidate.subagents ?? []).findIndex((s) => s.name === selection.name);
    body =
      at < 0 ? null : (
        <SubagentFields
          index={at}
          candidate={candidate}
          edit={edit}
          onRename={(name) => select({ kind: "subagent", name })}
        />
      );
  } else if (selection.kind === "tool") {
    const at = (candidate.tools ?? []).findIndex((t) => t.name === selection.name);
    body =
      at < 0 ? null : (
        <ToolFields
          workspaceId={workspaceId}
          botId={botId}
          index={at}
          candidate={candidate}
          edit={edit}
          onRename={(name) => select({ kind: "tool", name })}
        />
      );
  } else {
    const at = (candidate.knowledge ?? []).findIndex((k) => k.name === selection.name);
    body =
      at < 0 ? null : (
        <KnowledgeFields
          workspaceId={workspaceId}
          botId={botId}
          index={at}
          candidate={candidate}
          edit={edit}
          onRename={(name) => select({ kind: "knowledge", name })}
        />
      );
  }

  const spec = useAgent((s) => s.spec);
  const Glyph = partIcon(selection, spec);
  const tool = selection.kind === "tool" ? spec.tools.find((t) => t.name === selection.name) : undefined;
  const category: Category =
    selection.kind === "agent"
      ? "ai"
      : selection.kind === "subagent"
        ? "logic"
        : selection.kind === "knowledge"
          ? "trigger"
          : tool?.kind === "handoff"
            ? "human"
            : "tool";
  const kind =
    selection.kind === "agent"
      ? "Main agent"
      : selection.kind === "subagent"
        ? "Specialist"
        : selection.kind === "knowledge"
          ? "Knowledge"
          : tool
            ? TOOL_LABEL[tool.kind]
            : "Tool";
  const title = selection.kind === "agent" ? spec.name : selection.name;

  return (
    <aside
      aria-label="Inspector"
      className={
        onClose
          ? "flex h-full w-full flex-col overflow-y-auto bg-surface"
          : "flex w-inspector min-w-inspector-min shrink-0 flex-col overflow-y-auto border-s border-hairline bg-surface"
      }
    >
      <header className="sticky top-0 z-10 flex items-center gap-5 border-b border-hairline bg-surface px-7 py-6">
        <span
          className={`wk-node-tile ${
            selection.kind === "agent" && spec.appearance
              ? TONES[spec.appearance.color].tile
              : CATEGORY_CLASSES[category].tile
          }`}
          aria-hidden="true"
        >
          <Glyph className="size-icon-lg" weight="duotone" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-small text-tertiary">{kind}</span>
          <h2 dir="auto" className="truncate text-title font-semibold text-primary">
            {title}
          </h2>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the settings"
            title="Close (Esc)"
            className="flex size-control shrink-0 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-subtle hover:text-primary"
          >
            <X className="size-icon-lg" aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {body ?? (
        <p className="p-6 text-body text-secondary">This part was removed or renamed. Select it again in the graph.</p>
      )}
      {selection.kind !== "agent" && body ? (
        <div className="px-7 pb-7">
          <Button variant="danger" icon={<Trash className="size-icon" />} onClick={() => remove(selection)}>
            Remove
          </Button>
        </div>
      ) : null}
    </aside>
  );
}

function AgentFields({
  workspaceId,
  botId,
  candidate,
  edit,
}: {
  workspaceId: string;
  botId: string;
  candidate: AgentSpecInput;
  edit: Edit;
}) {
  const models = useModels(workspaceId);
  const chat = (models.data ?? []).filter((m) => m.kind === "chat");
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  const model = candidate.model;
  const limits = { modelCalls: 12, toolCalls: 24, turnSeconds: 120, ...candidate.limits };
  return (
    <>
      <Section title="Agent">
        <Field label="Name" error={useIssue("name")}>
          {(c) => (
            <Input
              {...c}
              value={candidate.name}
              onChange={(e) => set({ name: e.target.value })}
              maxLength={80}
              dir="auto"
            />
          )}
        </Field>
        <Field
          label="Summary"
          help="One line people see in the agents list. The agent does not read it."
          error={useIssue("summary")}
        >
          {(c) => (
            <Input
              {...c}
              value={candidate.summary ?? ""}
              onChange={(e) => set({ summary: e.target.value })}
              maxLength={300}
              dir="auto"
            />
          )}
        </Field>
        <AppearancePicker
          value={candidate.appearance ? AgentAppearance.parse(candidate.appearance) : undefined}
          botId={botId}
          onChange={(appearance) => set({ appearance })}
        />
        <Field
          label="Instructions"
          help="How the agent works: who it talks to, what it does, its tone, what it must never do."
          error={useIssue("instructions")}
        >
          {(c) => (
            <Textarea
              {...c}
              value={candidate.instructions}
              onChange={(e) => set({ instructions: e.target.value })}
              rows={14}
              dir="auto"
            />
          )}
        </Field>
        <Field label="Greeting" help="Sent first, when a channel asks for a greeting." error={useIssue("greeting")}>
          {(c) => (
            <Textarea
              {...c}
              value={candidate.greeting ?? ""}
              onChange={(e) => set({ greeting: e.target.value })}
              rows={2}
              dir="auto"
            />
          )}
        </Field>
        <Field label="Language">
          {(c) => (
            <Select
              {...c}
              value={candidate.language ?? "auto"}
              onChange={(e) => set({ language: e.target.value as "auto" })}
            >
              <option value="auto">The user's language</option>
              <option value="ar">Always Arabic</option>
              <option value="en">Always English</option>
            </Select>
          )}
        </Field>
      </Section>
      <Section title="Model">
        <Field label="Model" help={modelHelp(chat.find((m) => m.id === model.id))} error={useIssue("model")}>
          {(c) => (
            <Select {...c} value={model.id} onChange={(e) => set({ model: { ...model, id: e.target.value } })}>
              {chat.some((m) => m.id === model.id) ? null : <option value={model.id}>{model.id}</option>}
              {chat.map((m) => (
                <option key={m.id} value={m.id} disabled={unavailableReason(m) !== undefined && m.id !== model.id}>
                  {m.id}
                  {unavailableReason(m) ? ` (${unavailableReason(m)})` : ""}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Thinking" help="More thinking helps multi-step questions and costs time on every reply.">
          {(c) => (
            <Select
              {...c}
              value={model.reasoning ?? "auto"}
              onChange={(e) => set({ model: { ...model, reasoning: e.target.value as "auto" } })}
            >
              <option value="auto">Model default</option>
              <option value="none">None (fastest)</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </Select>
          )}
        </Field>
        <Field label="Fallback model" help="Answers when the model fails after its retries.">
          {(c) => (
            <Select
              {...c}
              value={model.fallbacks?.[0] ?? ""}
              onChange={(e) => set({ model: { ...model, fallbacks: e.target.value ? [e.target.value] : [] } })}
            >
              <option value="">None</option>
              {chat
                .filter((m) => m.id !== model.id)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </Section>
      <Section title="Limits">
        <div className="grid grid-cols-3 gap-4">
          <Field label="Model calls" error={useIssue("limits.modelCalls")}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={1}
                max={30}
                value={limits.modelCalls}
                onChange={(e) => set({ limits: { ...limits, modelCalls: Number(e.target.value) } })}
              />
            )}
          </Field>
          <Field label="Tool calls" error={useIssue("limits.toolCalls")}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={1}
                max={60}
                value={limits.toolCalls}
                onChange={(e) => set({ limits: { ...limits, toolCalls: Number(e.target.value) } })}
              />
            )}
          </Field>
          <Field label="Seconds" error={useIssue("limits.turnSeconds")}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={10}
                max={600}
                value={limits.turnSeconds}
                onChange={(e) => set({ limits: { ...limits, turnSeconds: Number(e.target.value) } })}
              />
            )}
          </Field>
        </div>
      </Section>
      <Section title="Suggested first questions">
        <Field label="One per line" help="Shown to users before they type. Up to six." error={useIssue("starters")}>
          {(c) => (
            <Textarea
              {...c}
              value={(candidate.starters ?? []).join("\n")}
              onChange={(e) =>
                set({
                  starters: e.target.value
                    .split("\n")
                    .map((s) => s.trimStart())
                    .filter((s, i, all) => s !== "" || i === all.length - 1)
                    .slice(0, 6),
                })
              }
              rows={4}
              dir="auto"
            />
          )}
        </Field>
      </Section>
    </>
  );
}

function SubagentFields({
  index,
  candidate,
  edit,
  onRename,
}: {
  index: number;
  candidate: AgentSpecInput;
  edit: Edit;
  onRename: (name: string) => void;
}) {
  const sub = (candidate.subagents ?? [])[index];
  const nameIssue = useIssue(`subagents.${index}.name`);
  const descIssue = useIssue(`subagents.${index}.description`);
  const instIssue = useIssue(`subagents.${index}.instructions`);
  if (!sub) return null;
  const set = (patch: Partial<typeof sub>) =>
    edit((c) => ({ ...c, subagents: (c.subagents ?? []).map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  const usable = (candidate.tools ?? []).filter((t) => (t.approval ?? "never") === "never");
  const toggle = (field: "tools" | "knowledge", name: string, on: boolean) =>
    set({ [field]: on ? [...(sub[field] ?? []), name] : (sub[field] ?? []).filter((n) => n !== name) });
  return (
    <>
      <Section title="Specialist">
        <Field
          label="Name"
          help="Lower case, digits and underscores. The main agent calls it by this name."
          error={nameIssue}
        >
          {(c) => (
            <Input
              {...c}
              value={sub.name}
              onChange={(e) => {
                set({ name: e.target.value });
                onRename(e.target.value);
              }}
              maxLength={48}
            />
          )}
        </Field>
        <Field
          label="When to use it"
          help="The main agent reads this to decide when to hand it a task."
          error={descIssue}
        >
          {(c) => (
            <Textarea
              {...c}
              value={sub.description}
              onChange={(e) => set({ description: e.target.value })}
              rows={3}
              dir="auto"
            />
          )}
        </Field>
        <Field label="Instructions" help="It sees only the task it is given, not the conversation." error={instIssue}>
          {(c) => (
            <Textarea
              {...c}
              value={sub.instructions}
              onChange={(e) => set({ instructions: e.target.value })}
              rows={10}
              dir="auto"
            />
          )}
        </Field>
      </Section>
      <Section title="What it can use">
        {usable.length === 0 && (candidate.knowledge ?? []).length === 0 ? (
          <p className="text-body text-secondary">
            Add tools or knowledge to the agent first; then give them to this specialist here.
          </p>
        ) : null}
        {(candidate.knowledge ?? []).map((k) => (
          <Toggle
            key={`k-${k.name}`}
            label={k.name}
            help="Knowledge"
            checked={(sub.knowledge ?? []).includes(k.name)}
            onChange={(on) => toggle("knowledge", k.name, on)}
          />
        ))}
        {usable.map((t) => (
          <Toggle
            key={`t-${t.name}`}
            label={t.name}
            help={TOOL_LABEL[t.kind]}
            checked={(sub.tools ?? []).includes(t.name)}
            onChange={(on) => toggle("tools", t.name, on)}
          />
        ))}
        {(candidate.tools ?? []).some((t) => t.approval === "always") ? (
          <p className="text-small text-tertiary">Tools that ask for approval stay with the main agent.</p>
        ) : null}
      </Section>
    </>
  );
}

function ToolFields({
  workspaceId,
  botId,
  index,
  candidate,
  edit,
  onRename,
}: {
  workspaceId: string;
  botId: string;
  index: number;
  candidate: AgentSpecInput;
  edit: Edit;
  onRename: (name: string) => void;
}) {
  const tool = (candidate.tools ?? [])[index];
  const nameIssue = useIssue(`tools.${index}.name`);
  const descIssue = useIssue(`tools.${index}.description`);
  const sourceIssue = useIssue(`tools.${index}.source`);
  if (!tool) return null;
  const set = (patch: Partial<ToolSpec>) =>
    edit((c) => ({ ...c, tools: (c.tools ?? []).map((t, i) => (i === index ? ({ ...t, ...patch } as ToolSpec) : t)) }));
  return (
    <>
      <Section title={TOOL_LABEL[tool.kind]}>
        <Field
          label="Name"
          help="Lower case, digits and underscores. The model calls the tool by this name."
          error={nameIssue}
        >
          {(c) => (
            <Input
              {...c}
              value={tool.name}
              onChange={(e) => {
                const to = e.target.value;
                edit((c) =>
                  renameReference(
                    { ...c, tools: (c.tools ?? []).map((t, i) => (i === index ? { ...t, name: to } : t)) },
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
        <Field
          label="When to use it"
          help="The model reads this to decide when to call the tool and what to expect back."
          error={descIssue}
        >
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
        <Toggle
          checked={(tool.approval ?? "never") === "always"}
          onChange={(on) => set({ approval: on ? "always" : "never" })}
          label="Ask a person before it runs"
          help="The run pauses and shows the action with Approve and Reject. Use it for anything that changes data or contacts someone."
        />
      </Section>
      {tool.kind === "http" ? <HttpFields index={index} tool={tool as z.input<typeof HttpToolSpec>} set={set} /> : null}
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
        <Section title="Code">
          <Field
            label="JavaScript"
            help="Runs in the sandbox. `input` holds what the agent passes; return the result."
            error={sourceIssue}
          >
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
          <InputFields index={index} schema={tool.input as Schema | undefined} onChange={(input) => set({ input })} />
        </Section>
      ) : null}
    </>
  );
}

type Schema = {
  type?: string;
  properties?: Record<string, { type?: string; description?: string }>;
  required?: string[];
};

/** The tool's input as a list of fields, written back as the JSON Schema subset. */
function InputFields({
  index,
  schema,
  onChange,
}: {
  index: number;
  schema: Schema | undefined;
  onChange: (s: Record<string, unknown>) => void;
}) {
  const issue = useIssue(`tools.${index}.input`);
  const props = Object.entries(schema?.properties ?? {});
  const required = new Set(schema?.required ?? []);
  const write = (rows: { name: string; type: string; description: string; required: boolean }[]) =>
    onChange({
      type: "object",
      properties: Object.fromEntries(
        rows.map((r) => [r.name, { type: r.type, ...(r.description ? { description: r.description } : {}) }]),
      ),
      ...(rows.some((r) => r.required) ? { required: rows.filter((r) => r.required).map((r) => r.name) } : {}),
    });
  const rows = props.map(([name, p]) => ({
    name,
    type: p.type ?? "string",
    description: p.description ?? "",
    required: required.has(name),
  }));
  return (
    <div className="flex flex-col gap-4">
      <span className="text-body font-medium text-primary">Inputs the agent sends</span>
      {issue ? <span className="text-small text-error">{issue}</span> : null}
      {rows.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place; a name is not a stable key while it is typed.
        <div key={i} className="flex flex-col gap-3 rounded-sm border border-hairline p-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              aria-label="Input name"
              value={r.name}
              onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <Select
              aria-label="Type"
              value={r.type}
              onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}
            >
              <option value="string">Text</option>
              <option value="number">Number</option>
              <option value="integer">Whole number</option>
              <option value="boolean">Yes / no</option>
            </Select>
          </div>
          <Input
            aria-label="Description"
            placeholder="What it is, for the agent"
            value={r.description}
            onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
            dir="auto"
          />
          <label className="flex items-center gap-2 text-small text-secondary">
            <input
              type="checkbox"
              className="accent-accent"
              checked={r.required}
              onChange={(e) => write(rows.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)))}
            />
            Required
          </label>
        </div>
      ))}
      <div>
        <Button
          size="compact"
          onClick={() =>
            write([...rows, { name: `field_${rows.length + 1}`, type: "string", description: "", required: false }])
          }
        >
          Add input
        </Button>
      </div>
    </div>
  );
}

function HttpFields({
  index,
  tool,
  set,
}: {
  index: number;
  tool: z.input<typeof HttpToolSpec>;
  set: (p: Partial<ToolSpec>) => void;
}) {
  const urlIssue = useIssue(`tools.${index}.url`);
  const headers = Object.entries(tool.headers ?? {});
  const writeHeaders = (rows: [string, string | { secret: string }][]) =>
    set({ headers: Object.fromEntries(rows.filter(([k]) => k)) } as Partial<ToolSpec>);
  return (
    <Section title="Request">
      <div className="flex flex-col gap-5">
        <Field label="Method">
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
          <Field label="Address" help="Put {input_name} in the path to fill it from an input." error={urlIssue}>
            {(c) => (
              <Input
                {...c}
                value={tool.url}
                onChange={(e) => set({ url: e.target.value } as Partial<ToolSpec>)}
                dir="ltr"
                placeholder="https://api.example.com/orders/{order_id}"
              />
            )}
          </Field>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <span className="text-body font-medium text-primary">Headers</span>
        {headers.map(([name, value], i) => {
          const secret = typeof value === "object";
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place; a name is not a stable key while it is typed.
            <div key={i} className="flex flex-col gap-3 rounded-sm border border-hairline p-4">
              <div className="grid grid-cols-2 gap-3">
                <Input
                  aria-label="Header name"
                  value={name}
                  onChange={(e) => writeHeaders(headers.map((h, j) => (j === i ? [e.target.value, h[1]] : h)))}
                  dir="ltr"
                />
                <Input
                  aria-label={secret ? "Secret name" : "Header value"}
                  placeholder={secret ? "CRM_TOKEN" : "value"}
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
                Read the value from a secret
              </label>
            </div>
          );
        })}
        <div>
          <Button size="compact" onClick={() => writeHeaders([...headers, ["Authorization", { secret: "" }]])}>
            Add header
          </Button>
        </div>
        <p className="text-small text-tertiary">
          A secret is read from the agent's secrets when the tool runs; its value never reaches the model or the logs.
        </p>
      </div>
      <InputFields
        index={index}
        schema={tool.input as Schema | undefined}
        onChange={(input) => set({ input } as Partial<ToolSpec>)}
      />
    </Section>
  );
}

function TableFields({
  workspaceId,
  botId,
  tableId,
  access,
  set,
}: {
  workspaceId: string;
  botId: string;
  tableId: string;
  access: "read" | "read_write";
  set: (p: Partial<ToolSpec>) => void;
}) {
  const tables = useTableSchemas(workspaceId, botId);
  return (
    <Section title="Table">
      <Field label="Table">
        {(c) => (
          <Select {...c} value={tableId} onChange={(e) => set({ tableId: e.target.value } as Partial<ToolSpec>)}>
            {(tables.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Access">
        {(c) => (
          <Select
            {...c}
            value={access}
            onChange={(e) => set({ access: e.target.value as "read" } as Partial<ToolSpec>)}
          >
            <option value="read">Read rows</option>
            <option value="read_write">Read and change rows</option>
          </Select>
        )}
      </Field>
      <p className="text-small text-tertiary">
        Changes to rows happen only in live conversations; the test chat reads.
      </p>
    </Section>
  );
}

function KnowledgeFields({
  workspaceId,
  botId,
  index,
  candidate,
  edit,
  onRename,
}: {
  workspaceId: string;
  botId: string;
  index: number;
  candidate: AgentSpecInput;
  edit: Edit;
  onRename: (name: string) => void;
}) {
  const k = (candidate.knowledge ?? [])[index];
  const nameIssue = useIssue(`knowledge.${index}.name`);
  const descIssue = useIssue(`knowledge.${index}.description`);
  if (!k) return null;
  const set = (patch: Partial<typeof k>) =>
    edit((c) => ({ ...c, knowledge: (c.knowledge ?? []).map((x, i) => (i === index ? { ...x, ...patch } : x)) }));
  return (
    <Section title="Knowledge">
      <Field
        label="Name"
        help={`The agent searches it with the tool search_${k.name.replace(/^search_/, "")}.`}
        error={nameIssue}
      >
        {(c) => (
          <Input
            {...c}
            value={k.name}
            onChange={(e) => {
              const to = e.target.value;
              edit((c) =>
                renameReference(
                  { ...c, knowledge: (c.knowledge ?? []).map((x, i) => (i === index ? { ...x, name: to } : x)) },
                  "knowledge",
                  k.name,
                  to,
                ),
              );
              onRename(to);
            }}
            maxLength={48}
          />
        )}
      </Field>
      <Field label="When to search it" error={descIssue}>
        {(c) => (
          <Textarea
            {...c}
            value={k.description}
            onChange={(e) => set({ description: e.target.value })}
            rows={3}
            dir="auto"
          />
        )}
      </Field>
      <Field label="Passages per search">
        {(c) => (
          <Input
            {...c}
            type="number"
            min={1}
            max={20}
            value={k.topK ?? 6}
            onChange={(e) => set({ topK: Number(e.target.value) })}
          />
        )}
      </Field>
      <Toggle
        checked={k.autoRetrieve ?? false}
        onChange={(on) => set({ autoRetrieve: on })}
        label="Search before every reply"
        help="Saves a step when nearly every question needs this knowledge. Turn it off when only some do."
      />
      <div className="flex items-center gap-4">
        <Badge>Files and pages</Badge>
        <Link
          to="/w/$workspaceId/b/$botId/knowledge/$kbId"
          params={{ workspaceId, botId, kbId: k.kbId }}
          className="text-body text-accent-text underline-offset-4 hover:underline"
        >
          Manage in Knowledge
        </Link>
      </div>
    </Section>
  );
}

/**
 * What the Model field says about the chosen model (ADR-088). Wakeelk provides every model, so this
 * is about the plan or a platform outage, never a key to add.
 */
function modelHelp(m: ModelSummary | undefined): string | undefined {
  if (!m) return undefined;
  if (!m.inPlan)
    return `Not included in your plan. It needs the ${unavailableReason(m)}; choose another model to save.`;
  if (!m.available) return "This model is not available right now. Choose another one, or try again later.";
  return undefined;
}
