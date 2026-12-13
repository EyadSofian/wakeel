import { Link } from "@tanstack/react-router";
import type { AgentSpecInput } from "@wakeel/contracts/browser";
import { Badge, Field, Input, Switch, Textarea } from "@wakeel/ui";
import { BookOpenText } from "lucide-react";
import { useT } from "../../i18n";
import { renameReference } from "../model";
import { type Edit, Section, useIssue } from "./parts";

/** A knowledge source's fields: its name, when to search it, how much to read, and search first. */

export function KnowledgeFields({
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
  const t = useT();
  const k = (candidate.knowledge ?? [])[index];
  const nameIssue = useIssue(`knowledge.${index}.name`);
  const descIssue = useIssue(`knowledge.${index}.description`);
  if (!k) return null;
  const set = (patch: Partial<typeof k>) =>
    edit((c) => ({ ...c, knowledge: (c.knowledge ?? []).map((x, i) => (i === index ? { ...x, ...patch } : x)) }));
  return (
    <Section title={t("inspector.kind.knowledge")} icon={BookOpenText}>
      <Field
        label={t("inspector.field.name")}
        help={t("inspector.knowledge.nameHelp", { tool: `search_${k.name.replace(/^search_/, "")}` })}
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
      <Field label={t("inspector.knowledge.when")} error={descIssue}>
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
      <Field label={t("inspector.knowledge.topK")}>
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
      <Switch
        label={t("inspector.knowledge.searchFirst")}
        hint={t("inspector.knowledge.searchFirstHelp")}
        checked={k.autoRetrieve ?? false}
        onChange={(on) => set({ autoRetrieve: on })}
      />
      <div className="flex items-center gap-4">
        <Badge>{t("inspector.knowledge.badge")}</Badge>
        <Link
          to="/w/$workspaceId/b/$botId/knowledge/$kbId"
          params={{ workspaceId, botId, kbId: k.kbId }}
          className="text-body text-accent-text underline-offset-4 hover:underline"
        >
          {t("inspector.knowledge.manage")}
        </Link>
      </div>
    </Section>
  );
}
