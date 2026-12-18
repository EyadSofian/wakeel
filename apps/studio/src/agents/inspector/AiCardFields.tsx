import { AI_TASKS, type AiTaskToolSpec, type ImageToolSpec, type ToolSpec } from "@wakeel/contracts/browser";
import { Field, Input, Select, Textarea } from "@wakeel/ui";
import { ImagePlus, ScanText } from "lucide-react";
import type { z } from "zod";
import { interpolate, useLocale } from "../../i18n";
import { type AiCardsKey, aiCardsEn } from "../../i18n/messages/ai-cards";
import { aiCardsAr } from "../../i18n/messages/ar/ai-cards";
import { Section, useIssue } from "./parts";

function useAiCardMessages() {
  const { locale } = useLocale();
  const catalogue = locale === "ar" ? aiCardsAr : aiCardsEn;
  return (key: AiCardsKey) => interpolate(catalogue[key]);
}

type ExtractField = NonNullable<AiTaskToolSpec["fields"]>[number];
const TYPE_MARK: Record<ExtractField["type"], string> = { string: "", number: " (number)", boolean: " (yes/no)" };

/** Fields as the form shows them: `name: description (type)`, one per line. */
export function fieldsToText(fields: readonly ExtractField[] | undefined): string {
  return (fields ?? []).map((f) => `${f.name}: ${f.description}${TYPE_MARK[f.type]}`.trim()).join("\n");
}

/** Reads the form's lines back; a line without a valid name is kept as typed so the spec shows the issue. */
export function textToFields(text: string): ExtractField[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const type: ExtractField["type"] = /\(number\)\s*$/i.test(line)
        ? "number"
        : /\((yes\/no|boolean)\)\s*$/i.test(line)
          ? "boolean"
          : "string";
      const clean = line.replace(/\((number|yes\/no|boolean)\)\s*$/i, "").trim();
      const [name = "", ...rest] = clean.split(":");
      return { name: name.trim(), type, description: rest.join(":").trim() };
    });
}

const splitList = (v: string) =>
  v
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** ADR-120 §2: an AI task card's task and its settings. */
export function AiTaskFields({
  index,
  tool,
  set,
}: {
  index: number;
  tool: z.input<typeof AiTaskToolSpec>;
  set: (p: Partial<ToolSpec>) => void;
}) {
  const t = useAiCardMessages();
  const labelsIssue = useIssue(`tools.${index}.labels`);
  const fieldsIssue = useIssue(`tools.${index}.fields`);
  const languageIssue = useIssue(`tools.${index}.targetLanguage`);
  const patch = (p: Record<string, unknown>) => set(p as Partial<ToolSpec>);
  return (
    <Section title={t("aiCards.task.title")} icon={ScanText}>
      <div className="flex flex-col gap-5">
        <Field label={t("aiCards.task.task")}>
          {(c) => (
            <Select {...c} value={tool.task} onChange={(e) => patch({ task: e.target.value })}>
              {AI_TASKS.map((task) => (
                <option key={task} value={task}>
                  {t(`aiCards.task.${task}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {tool.task === "classify" ? (
          <Field label={t("aiCards.task.labels")} help={t("aiCards.task.labelsHelp")} error={labelsIssue}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                value={(tool.labels ?? []).join(", ")}
                onChange={(e) => patch({ labels: splitList(e.target.value) })}
              />
            )}
          </Field>
        ) : null}
        {tool.task === "extract" ? (
          <Field label={t("aiCards.task.fields")} help={t("aiCards.task.fieldsHelp")} error={fieldsIssue}>
            {(c) => (
              <Textarea
                {...c}
                dir="auto"
                rows={5}
                className="font-mono"
                defaultValue={fieldsToText(tool.fields as ExtractField[] | undefined)}
                onBlur={(e) => patch({ fields: textToFields(e.target.value) })}
              />
            )}
          </Field>
        ) : null}
        {tool.task === "translate" ? (
          <Field label={t("aiCards.task.language")} error={languageIssue}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                value={tool.targetLanguage ?? ""}
                onChange={(e) => patch({ targetLanguage: e.target.value })}
              />
            )}
          </Field>
        ) : null}
        {tool.task === "summarize" ? (
          <Field label={t("aiCards.task.length")}>
            {(c) => (
              <Select {...c} value={tool.length ?? "short"} onChange={(e) => patch({ length: e.target.value })}>
                {(["short", "medium", "long"] as const).map((l) => (
                  <option key={l} value={l}>
                    {t(`aiCards.task.${l}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        <Field label={t("aiCards.task.instructions")} help={t("aiCards.task.instructionsHelp")}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={3}
              value={tool.instructions ?? ""}
              onChange={(e) => patch({ instructions: e.target.value || undefined })}
            />
          )}
        </Field>
        <p className="text-small text-secondary">{t("aiCards.task.note")}</p>
      </div>
    </Section>
  );
}

const SIZE_KEY = {
  "1024x1024": "aiCards.image.square",
  "1024x1536": "aiCards.image.portrait",
  "1536x1024": "aiCards.image.landscape",
} as const;

/** ADR-120 §2: an image card's model, shape and house style. */
export function ImageFields({
  tool,
  set,
}: {
  tool: z.input<typeof ImageToolSpec>;
  set: (p: Partial<ToolSpec>) => void;
}) {
  const t = useAiCardMessages();
  const patch = (p: Record<string, unknown>) => set(p as Partial<ToolSpec>);
  return (
    <Section title={t("aiCards.image.title")} icon={ImagePlus}>
      <div className="flex flex-col gap-5">
        <Field label={t("aiCards.image.provider")}>
          {(c) => (
            <Select {...c} value={tool.provider ?? "openai"} onChange={(e) => patch({ provider: e.target.value })}>
              <option value="openai">{t("aiCards.image.openai")}</option>
              <option value="google">{t("aiCards.image.google")}</option>
            </Select>
          )}
        </Field>
        <Field label={t("aiCards.image.size")}>
          {(c) => (
            <Select {...c} value={tool.size ?? "1024x1024"} onChange={(e) => patch({ size: e.target.value })}>
              {(Object.keys(SIZE_KEY) as (keyof typeof SIZE_KEY)[]).map((s) => (
                <option key={s} value={s}>
                  {t(SIZE_KEY[s])}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("aiCards.image.style")} help={t("aiCards.image.styleHelp")}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={3}
              value={tool.style ?? ""}
              onChange={(e) => patch({ style: e.target.value || undefined })}
            />
          )}
        </Field>
        <p className="text-small text-secondary">{t("aiCards.image.note")}</p>
      </div>
    </Section>
  );
}
