// The dialog that adds a text, page, sitemap or crawl source.
import type { KbSourceConfig } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { useKnowledgeWrite } from "./shared";

export function NewSource({ path, close }: { path: string; close: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<Exclude<KbSourceConfig["kind"], "file">>("text");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const create = useKnowledgeWrite(async () => {
    let source: unknown;
    if (kind === "text") source = { kind, title, text: content };
    else source = { kind, url: content.trim() };
    return api("POST", `${path}/sources`, { source });
  }, close);
  const valid = kind === "text" ? Boolean(title.trim() && content.trim()) : Boolean(content.trim());
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !create.isPending) close();
      }}
      title={t("knowledge.newSource.title")}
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
            </Select>
          )}
        </Field>
        {kind === "text" ? (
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
