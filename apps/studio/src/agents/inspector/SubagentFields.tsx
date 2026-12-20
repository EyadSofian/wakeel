import type { AgentSpecInput } from "@wakeel/contracts/browser";
import { Field, Input, Switch, Textarea } from "@wakeel/ui";
import { Toolbox, Users } from "lucide-react";
import { useT } from "../../i18n";
import { TOOL_LABEL_KEY } from "../model";
import { type Edit, Section, useIssue } from "./parts";

/** A specialist's fields: who it is, when to use it, and which tools and knowledge it may use. */

export function SubagentFields({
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
  const t = useT();
  const sub = (candidate.subagents ?? [])[index];
  const nameIssue = useIssue(`subagents.${index}.name`);
  const descIssue = useIssue(`subagents.${index}.description`);
  const instIssue = useIssue(`subagents.${index}.instructions`);
  if (!sub) return null;
  const set = (patch: Partial<typeof sub>) =>
    edit((c) => ({ ...c, subagents: (c.subagents ?? []).map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  const usable = (candidate.tools ?? []).filter((x) => (x.approval ?? "never") === "never");
  const toggle = (field: "tools" | "knowledge", name: string, on: boolean) =>
    set({ [field]: on ? [...(sub[field] ?? []), name] : (sub[field] ?? []).filter((n) => n !== name) });
  return (
    <>
      <Section title={t("inspector.kind.specialist")} icon={Users}>
        <Field label={t("inspector.field.name")} help={t("inspector.subagent.nameHelp")} error={nameIssue}>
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
        <Field label={t("inspector.whenToUse")} help={t("inspector.subagent.whenHelp")} error={descIssue}>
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
        <Field
          label={t("inspector.instructions.title")}
          help={t("inspector.subagent.instructionsHelp")}
          error={instIssue}
        >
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
      <Section title={t("inspector.subagent.uses")} icon={Toolbox}>
        {usable.length === 0 && (candidate.knowledge ?? []).length === 0 ? (
          <p className="text-body text-secondary">{t("inspector.subagent.usesEmpty")}</p>
        ) : null}
        {(candidate.knowledge ?? []).map((k) => (
          <Switch
            key={`k-${k.name}`}
            label={k.name}
            hint={t("inspector.kind.knowledge")}
            checked={(sub.knowledge ?? []).includes(k.name)}
            onChange={(on) => toggle("knowledge", k.name, on)}
          />
        ))}
        {usable.map((x) => (
          <Switch
            key={`t-${x.name}`}
            label={x.name}
            hint={t(TOOL_LABEL_KEY[x.kind])}
            checked={(sub.tools ?? []).includes(x.name)}
            onChange={(on) => toggle("tools", x.name, on)}
          />
        ))}
        {(candidate.tools ?? []).some((x) => (x.approval ?? "never") !== "never") ? (
          <p className="text-small text-tertiary">{t("inspector.subagent.approvalNote")}</p>
        ) : null}
      </Section>
    </>
  );
}
