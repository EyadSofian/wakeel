// The dialog that creates a knowledge base.
import { Button, Dialog, Field, Input } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { knowledgePath } from "../../../api/knowledge";
import { useModels } from "../../../api/models";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { ModelPicker } from "../../settings/models/ModelPicker";
import { useKnowledgeWrite } from "./shared";

export function NewBase({ workspaceId, botId, close }: { workspaceId: string; botId: string; close: () => void }) {
  const t = useT();
  const models = useModels(workspaceId);
  const [name, setName] = useState("");
  const [model, setModel] = useState<string | null>(null);
  const create = useKnowledgeWrite(async () => {
    const selected = models.data?.find((m) => m.id === model && m.kind === "embedding");
    if (!selected) return;
    return api("POST", knowledgePath(workspaceId, botId), {
      name,
      embeddingModel: `${selected.provider}:${selected.id}`,
    });
  }, close);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={t("knowledge.newBase")}
      footer={
        <>
          <Button onClick={close}>{t("knowledge.cancel")}</Button>
          <Button
            type="submit"
            form="new-knowledge"
            variant="primary"
            disabled={create.isPending || !model || !name.trim()}
          >
            {t("knowledge.create")}
          </Button>
        </>
      }
    >
      <form
        id="new-knowledge"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(undefined);
        }}
      >
        {models.isError && <ProblemBanner error={models.error} />}
        {create.isError && <ProblemBanner error={create.error} />}
        <Field label={t("knowledge.field.name")}>
          {(props) => (
            <Input
              {...props}
              dir="auto"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={80}
            />
          )}
        </Field>
        <Field label={t("knowledge.field.embeddingModel")}>
          {(props) => (
            <ModelPicker
              {...props}
              kind="embedding"
              models={models.data ?? []}
              value={model}
              onValueChange={setModel}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
