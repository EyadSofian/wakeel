// The dialog that adds a text, page, sitemap, crawl or database source.
import type { KbSourceConfig } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, Skeleton, Textarea } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { lazy, Suspense, useState } from "react";
import {
  type DatabaseSourceDraft,
  databaseSourceBody,
  databaseSourceReady,
  EMPTY_DATABASE_SOURCE,
} from "../../../database/source-model";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { useKnowledgeWrite } from "./shared";

/** Loaded when chosen: most sources are files and pages, and the editor brings its own words. */
const DatabaseSourceFields = lazy(async () => ({
  default: (await import("../../../database/DatabaseSourceFields")).DatabaseSourceFields,
}));

export function NewSource({ path, workspaceId, close }: { path: string; workspaceId: string; close: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<Exclude<KbSourceConfig["kind"], "file">>("text");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [database, setDatabase] = useState<DatabaseSourceDraft>(EMPTY_DATABASE_SOURCE);
  const create = useKnowledgeWrite(async () => {
    if (kind === "database") return api("POST", `${path}/sources`, databaseSourceBody(database));
    let source: unknown;
    if (kind === "text") source = { kind, title, text: content };
    else source = { kind, url: content.trim() };
    return api("POST", `${path}/sources`, { source });
  }, close);
  const valid =
    kind === "database"
      ? databaseSourceReady(database)
      : kind === "text"
        ? Boolean(title.trim() && content.trim())
        : Boolean(content.trim());
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !create.isPending) close();
      }}
      title={t("knowledge.newSource.title")}
      scrollBody
      footer={
        <>
          <Button disabled={create.isPending} onClick={close}>
            {t("knowledge.cancel")}
          </Button>
          <Button type="submit" form="new-source" variant="primary" disabled={!valid || create.isPending}>
            {t("knowledge.newSource.add")}
          </Button>
        </>
      }
    >
      <form
        id="new-source"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(undefined);
        }}
      >
        {create.isError && <ProblemBanner error={create.error} />}
        <Field label={t("knowledge.newSource.type")}>
          {(p) => (
            <Select
              {...p}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Exclude<KbSourceConfig["kind"], "file">);
                setContent("");
              }}
            >
              <option value="text">{t("knowledge.newSource.text")}</option>
              <option value="url">{t("knowledge.newSource.url")}</option>
              <option value="sitemap">{t("knowledge.newSource.sitemap")}</option>
              <option value="crawl">{t("knowledge.newSource.crawl")}</option>
              <option value="database">{t("knowledge.newSource.database")}</option>
            </Select>
          )}
        </Field>
        {kind === "database" ? (
          <Suspense fallback={<Skeleton className="h-12 w-full" />}>
            <DatabaseSourceFields
              workspaceId={workspaceId}
              draft={database}
              onChange={(patch) => setDatabase((d) => ({ ...d, ...patch }))}
            />
          </Suspense>
        ) : kind === "text" ? (
          <>
            <Field label={t("knowledge.newSource.titleField")}>
              {(p) => (
                <Input
                  {...p}
                  dir="auto"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={200}
                />
              )}
            </Field>
            <Field label={t("knowledge.newSource.textField")}>
              {(p) => (
                <Textarea
                  {...p}
                  dir="auto"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                  maxLength={200_000}
                />
              )}
            </Field>
          </>
        ) : (
          <Field label={t("knowledge.newSource.address")}>
            {(p) => (
              <Input
                {...p}
                type="url"
                dir="ltr"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
              />
            )}
          </Field>
        )}
      </form>
    </Dialog>
  );
}
