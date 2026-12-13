import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { KnowledgeDocumentSummary } from "@wakeel/contracts/browser";
import { Badge, Button, Field, Input } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { api } from "../../api/client";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";

/**
 * A document's tags and access groups (ADR-087 §4). Tags narrow a search; access groups decide who
 * may see the document, matched against the groups the Bridge sends for each user. Empty means
 * everyone. Documents a connector owns show the values read-only, since its next sync replaces them.
 */

/** "hr, رواتب ،finance" → ["hr", "رواتب", "finance"]; Arabic and Latin commas both separate. */
export function parseLabels(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[,،]/u)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}

/** The access cell of the documents table. */
export function AccessBadge({ groups }: { groups: readonly string[] }) {
  const t = useT();
  if (!groups.length) return <Badge>{t("knowledge.access.everyone")}</Badge>;
  return (
    <Badge tone="warning">
      {groups.length === 1 ? (
        <span dir="auto">{groups[0]}</span>
      ) : (
        t("knowledge.access.groups", { count: groups.length })
      )}
    </Badge>
  );
}

export function DocumentAccess({ path, document }: { path: string; document: KnowledgeDocumentSummary }) {
  const t = useT();
  const client = useQueryClient();
  const [tags, setTags] = useState(document.tags.join(", "));
  const [groups, setGroups] = useState(document.accessGroups.join(", "));
  const save = useMutation({
    mutationFn: () =>
      api(
        "PATCH",
        path,
        { tags: parseLabels(tags), accessGroups: parseLabels(groups) },
        { "if-match": document.revision },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["knowledge"] }),
  });
  const managed = document.managedBy === "sharepoint";
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  return (
    <section
      aria-label={t("knowledge.access.title")}
      className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-5"
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-title">{t("knowledge.access.title")}</h3>
        <p className="text-small text-secondary">
          {managed ? t("knowledge.access.managed") : t("knowledge.access.hint")}
        </p>
      </div>
      {save.isError && <ProblemBanner error={save.error} />}
      <form className="grid grid-cols-2 gap-4" onSubmit={submit}>
        <Field label={t("knowledge.access.tags")} help={t("knowledge.access.tagsHelp")}>
          {(props) => (
            <Input {...props} dir="auto" value={tags} disabled={managed} onChange={(e) => setTags(e.target.value)} />
          )}
        </Field>
        <Field label={t("knowledge.access.who")} help={t("knowledge.access.whoHelp")}>
          {(props) => (
            <Input
              {...props}
              dir="auto"
              value={groups}
              disabled={managed}
              onChange={(e) => setGroups(e.target.value)}
            />
          )}
        </Field>
        {!managed && (
          <div className="col-span-2 flex items-center gap-3">
            <Button variant="primary" type="submit" disabled={save.isPending}>
              {save.isPending ? t("knowledge.access.saving") : t("knowledge.access.save")}
            </Button>
            {save.isSuccess && <span className="text-small text-secondary">{t("knowledge.access.saved")}</span>}
          </div>
        )}
      </form>
    </section>
  );
}
