import type { AgentSpecInput } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, Switch, Textarea, TypeTile } from "@wakeel/ui";
import { Brain, ChevronRight, Expand, IdCard, type LucideIcon, NotebookPen, Search, Wrench, Zap } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useModels } from "../../api/models";
import { useT } from "../../i18n";
import { capabilities, planModels, setSearchFirst } from "../build-model";
import { ModelMenu, modelHelp } from "./ModelMenu";
import { type Edit, Section, useIssue } from "./parts";

/** The main agent's Configuration tab: identity and model, instructions, capabilities, advanced. */

export function AgentFields({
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
  const t = useT();
  const models = useModels(workspaceId);
  const chat = (models.data ?? []).filter((m) => m.kind === "chat");
  const set = (patch: Partial<AgentSpecInput>) => edit((c) => ({ ...c, ...patch }));
  const model = candidate.model;
  const caps = capabilities(candidate);
  const [expanded, setExpanded] = useState(false);
  const instructionsIssue = useIssue("instructions");
  return (
    <>
      <Section title={t("inspector.agent.title")} icon={IdCard}>
        <Field label={t("inspector.field.name")} error={useIssue("name")}>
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
          label={t("inspector.field.model")}
          help={modelHelp(
            chat.find((m) => m.id === model.id),
            t,
          )}
          error={useIssue("model")}
        >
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
        title={t("inspector.instructions.title")}
        icon={NotebookPen}
        actions={
          <button
            type="button"
            className="wk-icon-button"
            aria-label={t("inspector.instructions.expand")}
            title={t("inspector.instructions.expandTitle")}
            onClick={() => setExpanded(true)}
          >
            <Expand className="size-icon" aria-hidden="true" />
          </button>
        }
      >
        <div className="flex flex-col gap-3">
          <Textarea
            id="agent-instructions"
            aria-label={t("inspector.instructions.title")}
            value={candidate.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            rows={6}
            dir="auto"
            aria-invalid={instructionsIssue ? true : undefined}
          />
          {instructionsIssue ? (
            <span className="text-small text-error">{instructionsIssue}</span>
          ) : (
            <span className="text-small text-tertiary">{t("inspector.instructions.help")}</span>
          )}
        </div>
        <Dialog
          open={expanded}
          onOpenChange={setExpanded}
          size="wide"
          title={t("inspector.instructions.title")}
          description={t("inspector.instructions.dialogHelp")}
          footer={
            <Button variant="primary" onClick={() => setExpanded(false)}>
              {t("inspector.done")}
            </Button>
          }
        >
          <Textarea
            aria-label={t("inspector.instructions.title")}
            value={candidate.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            rows={22}
            dir="auto"
          />
        </Dialog>
      </Section>
      <Section title={t("inspector.capabilities.title")} icon={Zap}>
        <ul className="flex flex-col gap-5">
          <CapabilityRow
            icon={Search}
            label={t("inspector.capabilities.searchFirst")}
            help={
              caps.searchFirst === "unavailable"
                ? t("inspector.capabilities.searchFirstUnavailable")
                : t("inspector.capabilities.searchFirstHelp")
            }
          >
            <Switch
              label={t("inspector.capabilities.searchFirst")}
              labelHidden
              checked={caps.searchFirst === "on"}
              disabled={caps.searchFirst === "unavailable"}
              onChange={(on) => edit((c) => setSearchFirst(c, on))}
            />
          </CapabilityRow>
          <CapabilityRow
            icon={Wrench}
            label={t("inspector.capabilities.tools")}
            help={t("inspector.capabilities.toolCount", { count: caps.toolCount })}
          >
            {onAddTool ? (
              <Button size="compact" onClick={onAddTool}>
                {t("inspector.capabilities.add")}
              </Button>
            ) : null}
          </CapabilityRow>
          <CapabilityRow
            icon={Brain}
            label={t("inspector.capabilities.memory")}
            help={t("inspector.capabilities.memoryHelp")}
          >
            <Switch
              label={t("inspector.capabilities.memory")}
              labelHidden
              checked
              disabled
              onChange={() => undefined}
            />
          </CapabilityRow>
        </ul>
      </Section>
      <details className="wk-advanced">
        <summary className="wk-advanced-summary">
          <ChevronRight className="wk-advanced-caret wk-flip-rtl size-icon" aria-hidden="true" />
          {t("inspector.advanced")}
        </summary>
        <div className="flex flex-col gap-6 px-7 pb-7">
          <Field label={t("inspector.summary.label")} help={t("inspector.summary.help")} error={useIssue("summary")}>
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
          <Field label={t("inspector.thinking.label")} help={t("inspector.thinking.help")}>
            {(c) => (
              <Select
                {...c}
                value={model.reasoning ?? "auto"}
                onChange={(e) => set({ model: { ...model, reasoning: e.target.value as "auto" } })}
              >
                <option value="auto">{t("inspector.thinking.auto")}</option>
                <option value="none">{t("inspector.thinking.none")}</option>
                <option value="low">{t("inspector.thinking.low")}</option>
                <option value="medium">{t("inspector.thinking.medium")}</option>
                <option value="high">{t("inspector.thinking.high")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("inspector.fallback.label")} help={t("inspector.fallback.help")}>
            {(c) => (
              <Select
                {...c}
                value={model.fallbacks?.[0] ?? ""}
                onChange={(e) => set({ model: { ...model, fallbacks: e.target.value ? [e.target.value] : [] } })}
              >
                <option value="">{t("inspector.fallback.none")}</option>
                {planModels(chat, model.fallbacks?.[0] ?? "")
                  .filter((o) => o.model.id !== model.id)
                  .map((o) => (
                    <option key={o.model.id} value={o.model.id} disabled={o.disabled !== undefined}>
                      {o.disabled ? `${o.model.id} (${t(o.disabled)})` : o.model.id}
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

function CapabilityRow({
  icon: Glyph,
  label,
  help,
  children,
}: {
  icon: LucideIcon;
  label: string;
  help: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-4">
      <TypeTile icon={<Glyph />} tone="accent" size="sm" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="wk-text text-body text-primary">{label}</span>
        <span className="wk-text text-small text-tertiary">{help}</span>
      </span>
      {children ? <span className="shrink-0">{children}</span> : null}
    </li>
  );
}
