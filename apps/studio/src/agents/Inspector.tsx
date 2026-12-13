import {
  ArrowsOutSimple,
  BookOpenText,
  Brain,
  CaretDown,
  CaretRight,
  Check,
  Code,
  DotsThree,
  Globe,
  type Icon,
  IdentificationCard,
  Lightning,
  MagnifyingGlass,
  NotePencil,
  Robot,
  Table,
  Toolbox,
  Trash,
  UsersThree,
  Wrench,
} from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import {
  AgentAppearance,
  type AgentSpecInput,
  type HttpToolSpec,
  type ModelSummary,
  type ToolSpec,
} from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  CATEGORY_CLASSES,
  type Category,
  Dialog,
  Field,
  Input,
  PANES,
  paneStyle,
  ResizeHandle,
  SEGMENT_ITEM,
  Select,
  Textarea,
  TypeTile,
} from "@wakeel/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { useModels } from "../api/models";
import { useTableSchemas } from "../api/tables";
import { PROVIDER_LABELS, unavailableReason } from "../routes/settings/models/ModelPicker";
import { Menu, MenuItem } from "../shell/Menu";
import { usePane } from "../shell/use-pane";
import { partIcon } from "./agent-icons";
import { AppearancePicker, TONES } from "./appearance";
import { capabilities, planModels, setSearchFirst } from "./build-model";
import { removeSelection, renameReference, type Selection, selectionId, TOOL_LABEL } from "./model";
import { useAgent } from "./store";

/**
 * The inspector (ADR-079 §3): edits the selected part of the agent. Every change goes through the
 * store, which validates the whole spec; a field shows the schema's message for its own path.
 */

type Edit = (change: (current: AgentSpecInput) => AgentSpecInput) => void;

function useIssue(path: string): string | undefined {
  return useAgent((s) => s.issues.find((i) => i.path === path || i.path.startsWith(`${path}.`))?.message);
}

/**
 * One group of fields as a card on the inspector's canvas (ADR-092): an ink tile and a title, then
 * the fields. The inspector reads as a stack of cards, like the dashboard, not one long form.
 */
function Section({
  title,
  icon: Glyph = NotePencil,
  actions,
  children,
}: {
  title?: string;
  icon?: Icon;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="wk-insp-card">
      {title ? (
        <header className="wk-insp-card__head">
          <TypeTile icon={<Glyph weight="duotone" />} tone="ink" size="sm" />
          <h3 className="flex-1 text-body font-semibold text-primary">{title}</h3>
          {actions}
        </header>
      ) : null}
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

export type InspectorTab = "configuration" | "conversation" | "inputs";

/** The tabs a part has (ADR-089): the agent has Conversation, a tool with an input schema has Inputs. */
function tabsFor(selection: Selection, tool: ToolSpec | undefined): { id: InspectorTab; label: string }[] {
  const tabs: { id: InspectorTab; label: string }[] = [{ id: "configuration", label: "Configuration" }];
  if (selection.kind === "agent") tabs.push({ id: "conversation", label: "Conversation" });
  if (tool && (tool.kind === "http" || tool.kind === "code")) tabs.push({ id: "inputs", label: "Inputs" });
  return tabs;
}

/**
 * The docked inspector (ADR-089): the selected part's header with its ⋯ menu, its tabs, and its
 * fields. With nothing else selected it shows the main agent.
 */
export function Inspector({
  workspaceId,
  botId,
  onAddTool,
}: {
  workspaceId: string;
  botId: string;
  /** The Capabilities "Add" button: opens the components panel on Tools. */
  onAddTool?: () => void;
}) {
  const pane = usePane("build.inspector", PANES.inspector);
  const selection = useAgent((s) => s.selection);
  const candidate = useAgent((s) => s.candidate);
  const edit = useAgent((s) => s.edit);
  const select = useAgent((s) => s.select);
  const spec = useAgent((s) => s.spec);
  const [tabState, setTab] = useState<{ for: string; tab: InspectorTab }>({ for: "", tab: "configuration" });
  const id = selectionId(selection);
  // A newly selected part opens on Configuration.
  const tab = tabState.for === id ? tabState.tab : "configuration";

  const remove = (s: Selection) => {
    edit((c) => removeSelection(c as never, s));
    select({ kind: "agent" });
  };

  const tool = selection.kind === "tool" ? spec.tools.find((t) => t.name === selection.name) : undefined;
  const tabs = tabsFor(selection, tool);

  let body: ReactNode;
  if (selection.kind === "agent")
    body =
      tab === "conversation" ? (
        <ConversationFields candidate={candidate} edit={edit} />
      ) : (
        <AgentFields
          workspaceId={workspaceId}
          candidate={candidate}
          edit={edit}
          {...(onAddTool ? { onAddTool } : {})}
        />
      );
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
          tab={tab}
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

  const Glyph = partIcon(selection, spec);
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
    <aside id="agent-inspector" aria-label="Inspector" className="wk-inspector" style={paneStyle(pane.size, pane.spec)}>
      <ResizeHandle
        edge="inline-start"
        size={pane.size}
        spec={pane.spec}
        label="Resize the inspector"
        controls="agent-inspector"
        onResize={pane.resize}
        onCommit={pane.commit}
      />
      <header className="wk-insp-hero">
        <svg className="wk-stat__shape" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
          <path d="M96 0V78C78 82 66 70 60 54C53 36 40 30 24 26C12 23 6 12 6 0Z" />
        </svg>
        <span
          className={`wk-node-tile wk-node-tile--lg ${
            selection.kind === "agent" && spec.appearance
              ? TONES[spec.appearance.color].tile
              : CATEGORY_CLASSES[category].tile
          }`}
          aria-hidden="true"
        >
          <Glyph className="size-icon-lg" weight="duotone" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-title font-semibold text-primary">
            <bdi dir="auto">{title}</bdi>
          </h2>
          <span className="text-small text-tertiary">{kind}</span>
        </div>
        {selection.kind !== "agent" ? (
          <Menu
            label={`Actions for ${title}`}
            align="end"
            triggerClassName="wk-icon-button"
            trigger={<DotsThree className="size-icon-lg" weight="bold" aria-hidden="true" />}
          >
            {(close) => (
              <>
                <MenuItem
                  icon={<Robot />}
                  onSelect={() => {
                    close();
                    select({ kind: "agent" });
                  }}
                >
                  Back to the main agent
                </MenuItem>
                <MenuItem
                  icon={<Trash />}
                  tone="danger"
                  onSelect={() => {
                    close();
                    remove(selection);
                  }}
                >
                  Remove
                </MenuItem>
              </>
            )}
          </Menu>
        ) : null}
      </header>
      <div role="tablist" aria-label="Settings sections" className="wk-segments wk-inspector-tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={SEGMENT_ITEM}
            onClick={() => setTab({ for: id, tab: t.id })}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="wk-insp-body wk-scroll">
        {body ?? (
          <p className="p-7 text-body text-secondary">
            This part was removed or renamed. Select it again on the canvas.
          </p>
        )}
      </div>
    </aside>
  );
}

function AgentFields({
  workspaceId,
  candidate,
  edit,
  onAddTool,
}: {
  workspaceId: string;
  candidate: AgentSpecInput;
  edit: Edit;
  onAddTool?: () => void;
}) {
  const models = useModels(workspaceId);
  const chat = (models.data ?? []).filter((m) => m.kind === "chat");
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  const model = candidate.model;
  const caps = capabilities(candidate);
  const [expanded, setExpanded] = useState(false);
  const instructionsIssue = useIssue("instructions");
  return (
    <>
      <Section title="Agent" icon={IdentificationCard}>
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
        <Field label="Model" help={modelHelp(chat.find((m) => m.id === model.id))} error={useIssue("model")}>
          {(c) => (
            <ModelMenu
              id={c.id}
              models={models.data ?? []}
              loading={models.isLoading}
              value={model.id}
              onChange={(id) => set({ model: { ...model, id } })}
            />
          )}
        </Field>
      </Section>
      <Section
        title="Instructions"
        icon={NotePencil}
        actions={
          <button
            type="button"
            className="wk-icon-button"
            aria-label="Open the instructions in a large editor"
            title="Expand"
            onClick={() => setExpanded(true)}
          >
            <ArrowsOutSimple className="size-icon" aria-hidden="true" />
          </button>
        }
      >
        <div className="flex flex-col gap-3">
          <Textarea
            id="agent-instructions"
            aria-label="Instructions"
            value={candidate.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            rows={6}
            dir="auto"
            aria-invalid={instructionsIssue ? true : undefined}
          />
          {instructionsIssue ? (
            <span className="text-small text-error">{instructionsIssue}</span>
          ) : (
            <span className="text-small text-tertiary">
              How the agent works: who it talks to, its tone, what it must never do.
            </span>
          )}
        </div>
        <Dialog
          open={expanded}
          onOpenChange={setExpanded}
          size="wide"
          title="Instructions"
          description="How the agent works: who it talks to, what it does, its tone, what it must never do."
          footer={
            <Button variant="primary" onClick={() => setExpanded(false)}>
              Done
            </Button>
          }
        >
          <Textarea
            aria-label="Instructions"
            value={candidate.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            rows={22}
            dir="auto"
          />
        </Dialog>
      </Section>
      <Section title="Capabilities" icon={Lightning}>
        <ul className="flex flex-col gap-5">
          <CapabilityRow
            icon={MagnifyingGlass}
            label="Search knowledge before answering"
            help={
              caps.searchFirst === "unavailable"
                ? "Add knowledge to the agent first."
                : "Searches with the user's message before the first reply step. Saves a step on knowledge questions."
            }
          >
            <Switch
              label="Search knowledge before answering"
              checked={caps.searchFirst === "on"}
              disabled={caps.searchFirst === "unavailable"}
              onChange={(on) => edit((c) => setSearchFirst(c, on))}
            />
          </CapabilityRow>
          <CapabilityRow
            icon={Wrench}
            label="Tools and integrations"
            help={
              caps.toolCount === 0
                ? "No tools yet."
                : `${caps.toolCount} ${caps.toolCount === 1 ? "tool" : "tools"} on this agent.`
            }
          >
            {onAddTool ? (
              <Button size="compact" onClick={onAddTool}>
                Add
              </Button>
            ) : null}
          </CapabilityRow>
          <CapabilityRow
            icon={Brain}
            label="Conversation memory"
            help="Always on: the agent remembers the conversation."
          >
            <Switch label="Conversation memory" checked disabled onChange={() => undefined} />
          </CapabilityRow>
        </ul>
      </Section>
      <details className="wk-advanced">
        <summary className="wk-advanced-summary">
          <CaretRight className="wk-advanced-caret wk-flip-rtl size-icon" aria-hidden="true" />
          Advanced
        </summary>
        <div className="flex flex-col gap-6 px-7 pb-7">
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
                {planModels(chat, model.fallbacks?.[0] ?? "")
                  .filter((o) => o.model.id !== model.id)
                  .map((o) => (
                    <option key={o.model.id} value={o.model.id} disabled={o.disabled !== undefined}>
                      {o.model.id}
                      {o.disabled ? ` (${o.disabled})` : ""}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        </div>
      </details>
    </>
  );
}

/** The agent's Conversation tab: what users see first and the language it answers in. */
function ConversationFields({ candidate, edit }: { candidate: AgentSpecInput; edit: Edit }) {
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  return (
    <Section>
      <Field label="Greeting" help="Sent first, when a channel asks for a greeting." error={useIssue("greeting")}>
        {(c) => (
          <Textarea
            {...c}
            value={candidate.greeting ?? ""}
            onChange={(e) => set({ greeting: e.target.value })}
            rows={3}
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
      <Field
        label="Suggested first questions"
        help="One per line, up to six. Shown to users before they type."
        error={useIssue("starters")}
      >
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
            rows={5}
            dir="auto"
          />
        )}
      </Field>
    </Section>
  );
}

/**
 * The canvas's Settings tab (ADR-089): how the agent looks in the Studio and its per-turn limits.
 * Everything else about the agent is in the inspector.
 */
export function AgentSettingsForm({ botId }: { botId: string }) {
  const candidate = useAgent((s) => s.candidate);
  const edit = useAgent((s) => s.edit);
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  const limits = { modelCalls: 12, toolCalls: 24, turnSeconds: 120, ...candidate.limits };
  const callsIssue = useIssue("limits.modelCalls");
  const toolsIssue = useIssue("limits.toolCalls");
  const secondsIssue = useIssue("limits.turnSeconds");
  return (
    <div className="mx-auto flex w-full max-w-chat-column flex-col gap-6 px-7 py-8">
      <section className="wk-settings-card">
        <h2 className="text-title font-semibold text-primary">Appearance</h2>
        <p className="text-small text-secondary">How the agent shows in the Studio and in the test chat.</p>
        <AppearancePicker
          value={candidate.appearance ? AgentAppearance.parse(candidate.appearance) : undefined}
          botId={botId}
          onChange={(appearance) => set({ appearance })}
        />
      </section>
      <section className="wk-settings-card">
        <h2 className="text-title font-semibold text-primary">Limits for each reply</h2>
        <p className="text-small text-secondary">
          A reply stops when it reaches one of these, and the trace says which. Raise them for long multi-step work.
        </p>
        <div className="grid grid-cols-3 gap-4">
          <Field label="Model calls" error={callsIssue}>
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
          <Field label="Tool calls" error={toolsIssue}>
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
          <Field label="Seconds" error={secondsIssue}>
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
      </section>
    </div>
  );
}

function CapabilityRow({
  icon: Glyph,
  label,
  help,
  children,
}: {
  icon: Icon;
  label: string;
  help: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-4">
      <TypeTile icon={<Glyph weight="duotone" />} tone="accent" size="sm" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="wk-text text-body text-primary">{label}</span>
        <span className="wk-text text-small text-tertiary">{help}</span>
      </span>
      {children ? <span className="shrink-0">{children}</span> : null}
    </li>
  );
}

/** An on/off switch: a button with the switch role, so it is announced as one. */
function Switch({
  label,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="wk-switch"
    >
      <span className="wk-switch-thumb" aria-hidden="true" />
    </button>
  );
}

/** A provider's initial on a quiet tile. Wakeelk ships no third-party logos (ADR-089). */
function ProviderMark({ provider }: { provider: ModelSummary["provider"] }) {
  return (
    <span className="wk-provider-mark" aria-hidden="true" title={PROVIDER_LABELS[provider]}>
      {PROVIDER_LABELS[provider].charAt(0)}
    </span>
  );
}

/**
 * The Model field (ADR-088, ADR-089): the chosen model with its provider's mark, and a list of only
 * the chat models the plan includes. One the platform cannot serve right now is listed but disabled
 * with the reason. There is never a key to enter.
 */
function ModelMenu({
  id,
  models,
  loading,
  value,
  onChange,
}: {
  id: string;
  models: readonly ModelSummary[];
  loading: boolean;
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const options = planModels(models, value);
  const current = models.find((m) => m.id === value);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // The list opens in the flow of the form, under the field: the inspector scrolls, and a floating
  // list inside it would be cut off at its edge.
  return (
    <div ref={box} className="flex flex-col gap-2">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model: ${value}`}
        onClick={() => setOpen((o) => !o)}
        className="wk-model-trigger"
      >
        {current ? <ProviderMark provider={current.provider} /> : null}
        <span className="min-w-0 flex-1 truncate text-start text-body text-primary">{value}</span>
        <CaretDown
          className={`size-icon shrink-0 text-tertiary transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div className="wk-model-list wk-menu-enter" role="listbox" aria-label="Models in your plan">
          {loading ? <p className="px-4 py-3 text-small text-tertiary">Loading the models…</p> : null}
          {!loading && options.length === 0 ? (
            <p className="px-4 py-3 text-small text-tertiary">No models are available right now. Try again later.</p>
          ) : null}
          {options.map(({ model: m, disabled }) => (
            <button
              key={m.id}
              type="button"
              role="option"
              aria-selected={m.id === value}
              disabled={disabled !== undefined && m.id !== value}
              onClick={() => {
                setOpen(false);
                onChange(m.id);
              }}
              className="wk-model-option"
            >
              <ProviderMark provider={m.provider} />
              <span className="flex min-w-0 flex-1 flex-col text-start">
                <span className="truncate text-body text-primary">{m.id}</span>
                <span className="truncate text-small text-tertiary">
                  {disabled ? `${PROVIDER_LABELS[m.provider]} · ${disabled}` : PROVIDER_LABELS[m.provider]}
                </span>
              </span>
              {m.id === value ? (
                <Check className="size-icon shrink-0 text-accent-text" weight="bold" aria-hidden="true" />
              ) : null}
            </button>
          ))}
          <p className="border-t border-hairline px-4 pt-3 pb-2 text-small text-tertiary">
            Wakeelk provides every model. Your plan decides which ones you can choose.
          </p>
        </div>
      ) : null}
    </div>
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
      <Section title="Specialist" icon={UsersThree}>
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
      <Section title="What it can use" icon={Toolbox}>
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
  const tool = (candidate.tools ?? [])[index];
  const nameIssue = useIssue(`tools.${index}.name`);
  const descIssue = useIssue(`tools.${index}.description`);
  const sourceIssue = useIssue(`tools.${index}.source`);
  if (!tool) return null;
  const set = (patch: Partial<ToolSpec>) =>
    edit((c) => ({ ...c, tools: (c.tools ?? []).map((t, i) => (i === index ? ({ ...t, ...patch } as ToolSpec) : t)) }));
  if (tab === "inputs" && (tool.kind === "http" || tool.kind === "code"))
    return (
      <Section>
        <p className="text-small text-secondary">
          What the agent passes when it calls the tool. The model fills these in from the conversation.
        </p>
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
        <Section title="Code" icon={Code}>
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
    <Section title="Request" icon={Globe}>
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
    <Section title="Table" icon={Table}>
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
    <Section title="Knowledge" icon={BookOpenText}>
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
