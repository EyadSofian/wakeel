import {
  BookOpenText,
  Check,
  CircleNotch,
  GearSix,
  type Icon,
  Plus,
  Sparkle,
  TextAlignLeft,
  UsersThree,
  Wrench,
} from "@phosphor-icons/react";
import type { AgentSpec } from "@wakeel/contracts/browser";
import { Button, CATEGORY_CLASSES, type Category } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { ApiError } from "../api/client";
import { type MessageKey, useProblemText, useT } from "../i18n";
import { askArchitect } from "./api";
import { type ChangePart, mergeProposal, type ProposedChange, proposedChanges, type SettingKey } from "./proposal";
import { useAgent } from "./store";

type ArchitectState =
  | { status: "idle" }
  | { status: "working"; text: string }
  | { status: "note"; text: string; note: string; failed: boolean }
  | {
      status: "review";
      text: string;
      notes: string;
      before: AgentSpec;
      after: AgentSpec;
      changes: ProposedChange[];
      kept: ReadonlySet<string>;
    };

const PART: Record<ChangePart, { icon: Icon; category: Category }> = {
  subagent: { icon: UsersThree, category: "logic" },
  tool: { icon: Wrench, category: "tool" },
  knowledge: { icon: BookOpenText, category: "trigger" },
  instructions: { icon: TextAlignLeft, category: "ai" },
  settings: { icon: GearSix, category: "ai" },
};

const CHANGE_LABEL = {
  added: "agentsHome.architect.change.added",
  changed: "agentsHome.architect.change.changed",
  removed: "agentsHome.architect.change.removed",
} as const satisfies Record<ProposedChange["change"], MessageKey>;

const SETTING_LABEL = {
  name: "agentsHome.architect.field.name",
  summary: "agentsHome.architect.field.summary",
  appearance: "agentsHome.architect.field.appearance",
  language: "agentsHome.architect.field.language",
  greeting: "agentsHome.architect.field.greeting",
  model: "agentsHome.architect.field.model",
  limits: "agentsHome.architect.field.limits",
  starters: "agentsHome.architect.field.starters",
} as const satisfies Record<SettingKey, MessageKey>;

/** Requests a first-time builder can send as they are; a click puts one in the box, in their language. */
const EXAMPLES = [
  "agentsHome.architect.example.refunds",
  "agentsHome.architect.example.handoff",
  "agentsHome.architect.example.search",
] as const satisfies readonly MessageKey[];

/**
 * Wakeelk Architect, docked beside the graph (ADR-086; the request and review are ADR-079 §3 and
 * the owner's mockup, 2026-12-11). Describe a change in plain words; the Architect rewrites the
 * draft, and the panel lists what it proposes, part by part. Everything is kept by default; leave a
 * part out and Apply saves the draft without it, or Undo all puts the agent back as it was.
 */
export function ArchitectPanel({
  workspaceId,
  botId,
  onApplied,
}: {
  workspaceId: string;
  botId: string;
  /** After a change lands, so the graph can play its build sequence again. */
  onApplied?: () => void;
}) {
  const t = useT();
  const say = useProblemText();
  const rev = useAgent((s) => s.rev);
  const spec = useAgent((s) => s.spec);
  const flush = useAgent((s) => s.flush);
  const replace = useAgent((s) => s.replace);
  const edit = useAgent((s) => s.edit);
  const [text, setText] = useState("");
  const [state, setState] = useState<ArchitectState>({ status: "idle" });
  const working = state.status === "working";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const description = text.trim();
    if (description.length < 10 || working) return;
    setState({ status: "working", text: description });
    setText("");
    try {
      await flush();
      const before = spec;
      const result = await askArchitect(workspaceId, botId, rev, description, "change");
      replace(result);
      onApplied?.();
      const changes = proposedChanges(before, result.spec);
      setState(
        changes.length === 0
          ? {
              status: "note",
              text: description,
              note: result.notes || t("agentsHome.architect.nothing"),
              failed: false,
            }
          : {
              status: "review",
              text: description,
              notes: result.notes,
              before,
              after: result.spec,
              changes,
              kept: new Set(changes.map((c) => c.id)),
            },
      );
    } catch (error) {
      setState({
        status: "note",
        text: description,
        failed: true,
        note:
          error instanceof ApiError
            ? `${say(error.problem).title}. ${say(error.problem).fix}`
            : t("agentsHome.architect.failed"),
      });
    }
  };

  const toggle = (id: string) =>
    setState((s) => {
      if (s.status !== "review") return s;
      const kept = new Set(s.kept);
      if (kept.has(id)) kept.delete(id);
      else kept.add(id);
      return { ...s, kept };
    });

  const apply = () => {
    if (state.status !== "review") return;
    // Everything kept: the Architect already saved it.
    if (state.kept.size < state.changes.length) edit(() => mergeProposal(state.before, state.after, state.kept));
    setState({ status: "idle" });
  };
  const undo = () => {
    if (state.status !== "review") return;
    edit(() => state.before);
    setState({ status: "idle" });
  };

  /** A change's name: the part's own, or the panel's word for the instructions and the settings. */
  const titleOf = (c: ProposedChange) =>
    c.part === "instructions"
      ? t("agentsHome.architect.part.instructions")
      : c.part === "settings"
        ? t("agentsHome.architect.part.settings")
        : c.title;
  const detailOf = (c: ProposedChange) =>
    c.fields ? c.fields.map((f) => t(SETTING_LABEL[f])).join(t("agentsHome.listSeparator")) : c.detail;

  const send = () => {
    const form = document.getElementById("wk-architect-form");
    if (form instanceof HTMLFormElement) form.requestSubmit();
  };

  return (
    <aside aria-label={t("agentsHome.architect.name")} className="wk-architect-panel">
      <header className="wk-architect-head">
        <span className="wk-architect-mark" aria-hidden="true">
          <Sparkle className="size-icon-lg" weight="fill" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-body font-semibold text-primary">{t("agentsHome.architect.name")}</h2>
          <p className="text-small text-tertiary">{t("agentsHome.architect.tagline")}</p>
        </div>
      </header>

      <div className="wk-architect-body">
        {state.status === "idle" ? (
          <div className="flex flex-col gap-4">
            <p className="text-small text-secondary">{t("agentsHome.architect.intro")}</p>
            <h3 className="text-small font-medium text-tertiary">{t("agentsHome.architect.examples")}</h3>
            <ul className="flex flex-col gap-2">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button type="button" className="wk-architect-example" onClick={() => setText(t(example))}>
                    {t(example)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <section className="wk-architect" aria-live="polite">
            <p dir="auto" className="wk-architect-ask">
              {state.text}
            </p>
            {state.status === "working" ? (
              <p role="status" className="wk-processing flex items-center gap-3 text-small text-secondary">
                <CircleNotch className="wk-spin size-icon shrink-0 text-accent" weight="bold" aria-hidden="true" />
                {t("agentsHome.architect.working")}
              </p>
            ) : null}
            {state.status === "note" ? (
              <>
                <p role="status" dir="auto" className={`text-small ${state.failed ? "text-error" : "text-secondary"}`}>
                  {state.note}
                </p>
                <div className="flex justify-end">
                  <Button variant="secondary" size="compact" onClick={() => setState({ status: "idle" })}>
                    {t("agentsHome.architect.dismiss")}
                  </Button>
                </div>
              </>
            ) : null}
            {state.status === "review" ? (
              <>
                {state.notes ? (
                  <p dir="auto" className="text-small text-secondary">
                    {state.notes}
                  </p>
                ) : null}
                <h3 className="text-small font-medium text-tertiary">{t("agentsHome.architect.proposed")}</h3>
                <ul className="wk-architect-list">
                  {state.changes.map((c) => {
                    const { icon: Glyph, category } = PART[c.part];
                    const kept = state.kept.has(c.id);
                    return (
                      <li key={c.id} className="wk-architect-row">
                        <span className={`wk-node-tile ${CATEGORY_CLASSES[category].tile}`} aria-hidden="true">
                          <Glyph className="size-icon" weight="duotone" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex items-center gap-2">
                            <span dir="auto" className="truncate text-body font-medium text-primary">
                              {titleOf(c)}
                            </span>
                            <span className="wk-node-chip">{t(CHANGE_LABEL[c.change])}</span>
                          </span>
                          <span dir="auto" className="line-clamp-2 text-small text-tertiary">
                            {detailOf(c)}
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-pressed={kept}
                          aria-label={t(kept ? "agentsHome.architect.leaveOut" : "agentsHome.architect.keep", {
                            title: titleOf(c),
                          })}
                          className="wk-architect-keep"
                          onClick={() => toggle(c.id)}
                        >
                          {kept ? (
                            <Check className="size-icon-sm" weight="bold" aria-hidden="true" />
                          ) : (
                            <Plus className="size-icon-sm" weight="bold" aria-hidden="true" />
                          )}
                          {t(kept ? "agentsHome.architect.kept" : "agentsHome.architect.add")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex justify-end gap-3">
                  <Button variant="secondary" size="compact" onClick={undo}>
                    {t("agentsHome.architect.undo")}
                  </Button>
                  <Button variant="primary" size="compact" onClick={apply}>
                    {t("agentsHome.architect.apply")}
                  </Button>
                </div>
              </>
            ) : null}
          </section>
        )}
      </div>

      <form id="wk-architect-form" onSubmit={(e) => void submit(e)} className="wk-architect-compose">
        <textarea
          aria-label={t("agentsHome.architect.input")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter starts a new line, and composing (IME) text is left alone.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          dir="auto"
          rows={3}
          disabled={working}
          placeholder={t("agentsHome.architect.placeholder")}
          className="wk-architect-input"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-micro text-tertiary">{t("agentsHome.architect.keys")}</span>
          <Button variant="primary" size="compact" type="submit" disabled={working || text.trim().length < 10}>
            {t(working ? "agentsHome.architect.sending" : "agentsHome.architect.send")}
          </Button>
        </div>
      </form>
    </aside>
  );
}
