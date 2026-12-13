import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { KnowledgeDocumentSummary } from "@wakeel/contracts/browser";
import { Badge, Button, Field, Input } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { api } from "../../api/client";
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
  if (!groups.length) return <Badge>Everyone</Badge>;
  return (
    <Badge tone="warning">
      {groups.length === 1 ? <span dir="auto">{groups[0]}</span> : `${groups.length} groups`}
    </Badge>
  );
}

export function DocumentAccess({ path, document }: { path: string; document: KnowledgeDocumentSummary }) {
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
      aria-label="Access and tags"
      className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-5"
    >
      <div className="flex flex-col gap-1">
        <h3 className="text-title">Access and tags</h3>
        <p className="text-small text-secondary">
          {managed
            ? "SharePoint sets these on every sync. Change them in SharePoint."
            : "Leave who can see it empty to show this document to everyone."}
        </p>
      </div>
      {save.isError && <ProblemBanner error={save.error} />}
      <form className="grid grid-cols-2 gap-4" onSubmit={submit}>
        <Field label="Tags" help="Separate with commas. A search can be narrowed to a tag.">
          {(props) => (
            <Input {...props} dir="auto" value={tags} disabled={managed} onChange={(e) => setTags(e.target.value)} />
          )}
        </Field>
        <Field label="Who can see it" help="Group names your Bridge sends for each user, separated with commas.">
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
              {save.isPending ? "Saving" : "Save"}
            </Button>
            {save.isSuccess && <span className="text-small text-secondary">Saved</span>}
          </div>
        )}
      </form>
    </section>
  );
}
