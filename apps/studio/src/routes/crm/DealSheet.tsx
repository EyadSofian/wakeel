import type { Currency, Deal, Pipeline } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Field, Input, Select, Sheet, Skeleton, Textarea } from "@wakeel/ui";
import { ApiError, fieldErrors } from "@wakeel/web/api";
import { useState } from "react";
import { useAddNote, useDeal, useDealAction, useLostReasons, useTimeline } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { amountText, formatMoney, isoToLocal, localToIso, parseAmount, requirementNames, SOURCE_LABEL } from "./model";
import { TaskList } from "./TaskList";

/**
 * One deal (ADR-115 §2): its stage and the actions that end or reopen it, the next step, the value
 * and lines, tasks, notes and its history. A refused move explains what the stage needs; a manager
 * sees the same refusal with a way past it, which asks for a reason.
 */
export function DealSheet({
  workspaceId,
  dealId,
  pipelines,
  onClose,
}: {
  workspaceId: string;
  dealId: string | undefined;
  pipelines: Pipeline[];
  onClose: () => void;
}) {
  const t = useT();
  const deal = useDeal(workspaceId, dealId);
  return (
    <Sheet
      open={dealId !== undefined}
      onOpenChange={(o) => !o && onClose()}
      title={deal.data?.title ?? t("crm.sheet.title")}
    >
      {deal.isError ? (
        <div className="wk-sheet-body">
          <ProblemBanner error={deal.error} />
        </div>
      ) : deal.data ? (
        <DealBody
          key={`${deal.data.id}:${deal.data.revision}`}
          workspaceId={workspaceId}
          deal={deal.data}
          pipelines={pipelines}
        />
      ) : (
        <div className="wk-sheet-body" aria-hidden="true">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      )}
    </Sheet>
  );
}

function DealBody({ workspaceId, deal, pipelines }: { workspaceId: string; deal: Deal; pipelines: Pipeline[] }) {
  const t = useT();
  const { locale } = useLocale();
  const act = useDealAction(workspaceId, deal);
  const timeline = useTimeline(workspaceId, deal.id);
  const reasons = useLostReasons(workspaceId);
  const pipeline = pipelines.find((p) => p.id === deal.pipelineId);
  const stages = (pipeline?.stages ?? []).filter((s) => s.kind === "open" && !s.archived);
  const [reason, setReason] = useState("");
  const [lostCode, setLostCode] = useState("");
  const [lostNote, setLostNote] = useState("");
  const [mode, setMode] = useState<"lose" | "reopen" | "override" | undefined>();
  const [pendingStage, setPendingStage] = useState<string | undefined>();
  const [step, setStep] = useState(deal.nextStep ?? "");
  const [stepDue, setStepDue] = useState(isoToLocal(deal.nextStepDueAt));
  const [noStep, setNoStep] = useState(deal.noNextStepReason ?? "");
  const [value, setValue] = useState(
    deal.value ? amountText(deal.value.amountMinor, deal.value.currency as Currency) : "",
  );
  const [valueBad, setValueBad] = useState(false);
  const open = deal.status === "open";
  const refusal = act.error instanceof ApiError ? act.error.problem : null;
  const missing = refusal?.params?.["missing"]?.split(", ") ?? [];
  const requirementRefusal = refusal?.code === "deal_stage_requirements" || refusal?.code === "deal_won_requirements";
  const errors = fieldErrors(act.error);

  const run = (path: string, body: unknown, method?: "POST" | "PUT" | "PATCH") =>
    act.mutate({ path, body, ...(method ? { method } : {}) });
  const move = (toStageId: string, override = false) =>
    run("stage", { toStageId, overrideRequirements: override, ...(override ? { reason } : {}) });

  return (
    <div className="wk-sheet-body">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={deal.status === "won" ? "success" : deal.status === "lost" ? "error" : undefined}>
          {t(`crm.status.${deal.status}`)}
        </Badge>
        <bdi dir="auto" className="text-body text-secondary">
          {deal.contactName ?? ""}
        </bdi>
        {deal.value ? (
          <span className="text-title text-primary">
            {formatMoney(deal.value.amountMinor, deal.value.currency as Currency, locale)}
          </span>
        ) : null}
      </div>

      {act.isError && !requirementRefusal && Object.keys(errors).length === 0 ? (
        <ProblemBanner error={act.error} />
      ) : null}
      {requirementRefusal ? (
        <Banner tone="warning" title={t("crm.refused.title")}>
          <p className="m-0">{t("crm.refused.detail", { missing: requirementNames(missing, t) })}</p>
          {pendingStage || refusal?.code === "deal_won_requirements" ? (
            <Button className="mt-3" onClick={() => setMode("override")}>
              {t("crm.refused.override")}
            </Button>
          ) : null}
        </Banner>
      ) : null}

      {open ? (
        <section className="wk-sheet-section" aria-label={t("crm.section.stage")}>
          <Field label={t("crm.field.stage")}>
            {(p) => (
              <Select
                {...p}
                value={deal.stageId}
                onChange={(e) => {
                  setPendingStage(e.target.value);
                  move(e.target.value);
                }}
              >
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => run("win", { overrideRequirements: false })}>
              {t("crm.action.win")}
            </Button>
            <Button onClick={() => setMode(mode === "lose" ? undefined : "lose")}>{t("crm.action.lose")}</Button>
          </div>
        </section>
      ) : (
        <section className="wk-sheet-section">
          <Button onClick={() => setMode(mode === "reopen" ? undefined : "reopen")}>{t("crm.action.reopen")}</Button>
          {deal.status === "lost" && deal.lostReasonCode ? (
            <p className="m-0 text-body text-secondary">
              {t("crm.lost.because", {
                reason:
                  reasons.data?.find((r) => r.code === deal.lostReasonCode)?.[locale === "ar" ? "labelAr" : "label"] ??
                  deal.lostReasonCode,
              })}
              {deal.lostNote ? <bdi dir="auto"> · {deal.lostNote}</bdi> : null}
            </p>
          ) : null}
        </section>
      )}

      {mode === "lose" ? (
        <section className="wk-sheet-section">
          <Field label={t("crm.field.lostReason")} error={errors["lostReasonCode"]}>
            {(p) => (
              <Select {...p} value={lostCode} onChange={(e) => setLostCode(e.target.value)}>
                <option value="">{t("crm.field.lostReasonPick")}</option>
                {reasons.data
                  ?.filter((r) => r.active)
                  .map((r) => (
                    <option key={r.id} value={r.code}>
                      {locale === "ar" ? r.labelAr : r.label}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
          <Field label={t("crm.field.lostNote")}>
            {(p) => <Textarea {...p} dir="auto" value={lostNote} onChange={(e) => setLostNote(e.target.value)} />}
          </Field>
          <Button
            variant="primary"
            disabled={!lostCode}
            onClick={() => run("lose", { lostReasonCode: lostCode, ...(lostNote.trim() ? { note: lostNote } : {}) })}
          >
            {t("crm.action.confirmLose")}
          </Button>
        </section>
      ) : null}

      {mode === "reopen" || mode === "override" ? (
        <section className="wk-sheet-section">
          <Field
            label={t(mode === "reopen" ? "crm.field.reopenReason" : "crm.field.overrideReason")}
            error={errors["reason"]}
          >
            {(p) => <Textarea {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <Button
            variant="primary"
            disabled={reason.trim().length === 0}
            onClick={() =>
              mode === "reopen"
                ? run("reopen", { reason })
                : pendingStage
                  ? move(pendingStage, true)
                  : run("win", { overrideRequirements: true, reason })
            }
          >
            {t(mode === "reopen" ? "crm.action.confirmReopen" : "crm.action.confirmOverride")}
          </Button>
        </section>
      ) : null}

      {open ? (
        <section className="wk-sheet-section" aria-label={t("crm.section.nextStep")}>
          <Field label={t("crm.field.nextStep")} error={errors["nextStep"]}>
            {(p) => <Input {...p} dir="auto" value={step} onChange={(e) => setStep(e.target.value)} />}
          </Field>
          <Field label={t("crm.field.nextStepDue")}>
            {(p) => (
              <Input
                {...p}
                dir="ltr"
                type="datetime-local"
                value={stepDue}
                onChange={(e) => setStepDue(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("crm.field.noNextStep")} help={t("crm.field.noNextStepHelp")}>
            {(p) => <Input {...p} dir="auto" value={noStep} onChange={(e) => setNoStep(e.target.value)} />}
          </Field>
          <div>
            <Button
              onClick={() =>
                run(
                  "next-step",
                  step.trim()
                    ? { nextStep: step, ...(stepDue ? { dueAt: localToIso(stepDue) } : {}) }
                    : { nextStep: null, noNextStepReason: noStep },
                  "PUT",
                )
              }
            >
              {t("crm.action.saveStep")}
            </Button>
          </div>
        </section>
      ) : null}

      {open && deal.lineItems.length === 0 ? (
        <section className="wk-sheet-section" aria-label={t("crm.section.value")}>
          <Field label={t("crm.field.value")} error={valueBad ? t("crm.field.valueInvalid") : errors["value"]}>
            {(p) => (
              <Input {...p} dir="ltr" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
            )}
          </Field>
          <div>
            <Button
              onClick={() => {
                const currency = (deal.value?.currency ?? "EGP") as Currency;
                if (!value.trim()) return run("details", { title: deal.title, value: null }, "PATCH");
                const minor = parseAmount(value, currency);
                if (minor === null) return setValueBad(true);
                setValueBad(false);
                run("details", { title: deal.title, value: { amountMinor: minor, currency } }, "PATCH");
              }}
            >
              {t("crm.action.saveValue")}
            </Button>
          </div>
        </section>
      ) : null}

      {deal.lineItems.length > 0 ? (
        <section className="wk-sheet-section" aria-label={t("crm.section.lines")}>
          <h3 className="m-0 text-body font-medium text-primary">{t("crm.section.lines")}</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {deal.lineItems.map((l) => (
              <li key={`${l.description}-${l.unitPriceMinor}`} className="flex justify-between gap-3 text-body">
                <bdi dir="auto" className="text-primary">
                  {l.quantity} × {l.description}
                </bdi>
                <span className="text-secondary">
                  {formatMoney(l.totalMinor, (deal.value?.currency ?? "EGP") as Currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="wk-sheet-section" aria-label={t("crm.section.tasks")}>
        <h3 className="m-0 text-body font-medium text-primary">{t("crm.section.tasks")}</h3>
        <TaskList workspaceId={workspaceId} dealId={deal.id} contactId={deal.contactId} />
      </section>

      <NoteBox workspaceId={workspaceId} dealId={deal.id} />

      <section className="wk-sheet-section" aria-label={t("crm.section.history")}>
        <h3 className="m-0 text-body font-medium text-primary">{t("crm.section.history")}</h3>
        <ol className="wk-history">
          {(timeline.data ?? []).map((item) => (
            <li key={`${item.kind}-${item.at}-${item.text}`}>
              <span className="text-small text-tertiary">
                {t(`crm.timeline.${item.kind}`)} ·{" "}
                {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.at))}
              </span>
              <bdi dir="auto" className="text-body text-primary">
                {item.text}
              </bdi>
              {item.detail ? (
                <bdi dir="auto" className="text-small text-secondary">
                  {item.detail}
                </bdi>
              ) : null}
            </li>
          ))}
        </ol>
        {deal.history.some((h) => h.source !== "user") ? (
          <p className="m-0 text-small text-secondary">
            {deal.history
              .filter((h) => h.source !== "user" && h.source !== "created")
              .map((h) => t(SOURCE_LABEL[h.source] ?? "crm.source.user"))
              .join(" · ")}
          </p>
        ) : null}
      </section>
    </div>
  );
}

function NoteBox({ workspaceId, dealId }: { workspaceId: string; dealId: string }) {
  const t = useT();
  const add = useAddNote(workspaceId, dealId);
  const [text, setText] = useState("");
  return (
    <section className="wk-sheet-section" aria-label={t("crm.section.note")}>
      <Field label={t("crm.section.note")}>
        {(p) => <Textarea {...p} dir="auto" value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <div>
        <Button
          disabled={text.trim().length === 0 || add.isPending}
          onClick={() => add.mutate(text, { onSuccess: () => setText("") })}
        >
          {t("crm.action.addNote")}
        </Button>
      </div>
    </section>
  );
}
