// The Settings tab: name, retrieval and OCR settings, and deleting the base.
import { useNavigate } from "@tanstack/react-router";
import type { KbSettings, KnowledgeSummary } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Textarea } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { home, useKnowledgeWrite } from "./shared";

export function Settings({
  path,
  workspaceId,
  botId,
  base,
}: {
  path: string;
  workspaceId: string;
  botId: string;
  base: KnowledgeSummary;
}) {
  const t = useT();
  const nav = useNavigate();
  const [name, setName] = useState(base.name);
  const [description, setDescription] = useState(base.description);
  const [floor, setFloor] = useState(base.settings.minScore?.toString() ?? "");
  const [ocr, setOcr] = useState(base.settings.ocrModel ?? "");
  const [pages, setPages] = useState(base.settings.maxOcrPages?.toString() ?? "");
  const [confirm, setConfirm] = useState(false);
  const save = useKnowledgeWrite(async () => {
    const settings: KbSettings = {
      ...(floor ? { minScore: Number(floor) } : {}),
      ...(ocr.trim() ? { ocrModel: ocr.trim() } : {}),
      ...(pages ? { maxOcrPages: Number(pages) } : {}),
    };
    return api("PATCH", path, { name, description, settings }, { "if-match": base.revision });
  });
  const del = useKnowledgeWrite(
    () => api("DELETE", path, undefined, { "if-match": base.revision }),
    () => {
      void nav({ to: home, params: { workspaceId, botId } });
    },
  );
  return (
    <>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {save.isError && <ProblemBanner error={save.error} />}
        <Field label={t("knowledge.settings.name")}>
          {(p) => (
            <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
          )}
        </Field>
        <Field label={t("knowledge.settings.description")}>
          {(p) => (
            <Textarea
              {...p}
              dir="auto"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
            />
          )}
        </Field>
        <Field label={t("knowledge.settings.embeddingModel")}>
          {(p) => <Input {...p} value={base.embeddingModel} readOnly />}
        </Field>
        <Field label={t("knowledge.settings.minScore")}>
          {(p) => <Input {...p} type="number" step="any" value={floor} onChange={(e) => setFloor(e.target.value)} />}
        </Field>
        <Field label={t("knowledge.settings.ocrModel")}>
          {(p) => <Input {...p} value={ocr} onChange={(e) => setOcr(e.target.value)} />}
        </Field>
        <Field label={t("knowledge.settings.maxOcrPages")}>
          {(p) => (
            <Input {...p} type="number" min={1} max={500} value={pages} onChange={(e) => setPages(e.target.value)} />
          )}
        </Field>
        <div>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {t("knowledge.settings.save")}
          </Button>
        </div>
      </form>
      <div>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          {t("knowledge.delete")}
        </Button>
      </div>
      {confirm && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) setConfirm(false);
          }}
          title={t("knowledge.delete.title")}
          description={t("knowledge.delete.body")}
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>{t("knowledge.cancel")}</Button>
              <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate(undefined)}>
                {t("knowledge.delete.confirm")}
              </Button>
            </>
          }
        >
          {del.isError && <ProblemBanner error={del.error} />}
        </Dialog>
      )}
    </>
  );
}
