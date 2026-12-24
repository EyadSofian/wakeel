import { CURRENCIES, type Currency, type Deal, type Pipeline } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Field, Input, Select, Sheet, Skeleton, Textarea, tabClasses } from "@wakeel/ui";
import { ApiError, fieldErrors } from "@wakeel/web/api";
import { useState } from "react";
import { useAddNote, useDeal, useDealAction, useLostReasons, useTimeline } from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { amountText, formatMoney, isoToLocal, localToIso, parseAmount, requirementNames, SOURCE_LABEL } from "./model";
import { TaskList } from "./TaskList";

type Tab = "details" | "tasks" | "history";
type Run = (path: string, body: unknown, method?: "POST" | "PUT" | "PATCH", onSaved?: () => void) => void;

/**
 * One deal (ADR-115 §2). The stage track and the two closing actions come first because they are
 * what people do here; the rest is in three tabs so no tab is long. A refused move says what the
 * stage needs; a manager sees the same refusal with a way past it, which asks for a reason.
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
        <div className="wk-sheet">
          <ProblemBanner error={deal.error} />
        </div>
      ) : deal.data ? (
        // Keyed by the deal alone: a save changes the revision, and must not close the open tab or
        // throw away what is typed in the other fields.
        <DealBody key={deal.data.id} workspaceId={workspaceId} deal={deal.data} pipelines={pipelines} />
      ) : (
        <div className="wk-sheet" aria-hidden="true">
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
  const pipeline = pipelines.find((p) => p.id === deal.pipelineId);
  const stages = (pipeline?.stages ?? []).filter((s) => s.kind === "open" && !s.archived);
  const [tab, setTab] = useState<Tab>("details");
  const [mode, setMode] = useState<"lose" | "reopen" | "override" | undefined>();
  const [pendingStage, setPendingStage] = useState<string | undefined>();
  const [reason, setReason] = useState("");
  const open = deal.status === "open";
  const refusal = act.error instanceof ApiError ? act.error.problem : null;
  const missing = refusal?.params?.["missing"]?.split(", ") ?? [];
  const requirementRefusal = refusal?.code === "deal_stage_requirements" || refusal?.code === "deal_won_requirements";
  const errors = fieldErrors(act.error);

  const run: Run = (path, body, method, onSaved) =>
    act.mutate({ path, body, ...(method ? { method } : {}) }, { onSuccess: onSaved });
  /** The stage, won, lost and reopen forms close once their action went through. */
  const settled = () => {
    setMode(undefined);
    setPendingStage(undefined);
    setReason("");
  };
  const move = (toStageId: string, override = false) =>
    run("stage", { toStageId, overrideRequirements: override, ...(override ? { reason } : {}) }, "POST", settled);

  return (
    <div className="wk-sheet">
      <div className="wk-sheet__who">
        <div className="wk-sheet__who-text">
          <bdi dir="auto" className="text-body text-secondary">
            {deal.contactName ?? ""}
          </bdi>
          <span className="text-heading text-primary">
            {deal.value
              ? formatMoney(deal.value.amountMinor, deal.value.currency as Currency, locale)
              : t("crm.deal.noValue")}
          </span>
        </div>
        <Badge tone={deal.status === "won" ? "success" : deal.status === "lost" ? "error" : undefined}>
          {t(`crm.status.${deal.status}`)}
        </Badge>
      </div>

      {open ? (
        <div className="wk-block">
          <h3 className="wk-block__title">{t("crm.section.stage")}</h3>
          <fieldset className="wk-stages" aria-label={t("crm.section.stage")}>
            {stages.map((s) => (
              <button
                key={s.id}
                type="button"
                className="wk-stage-pill"
                aria-current={s.id === deal.stageId ? "step" : undefined}
                disabled={act.isPending}
                onClick={() => {
                  if (s.id === deal.stageId) return;
                  setPendingStage(s.id);
                  move(s.id);
                }}
              >
                <bdi dir="auto">{locale === "ar" && s.nameAr ? s.nameAr : s.name}</bdi>
              </button>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-5">
            <Button
              variant="primary"
              onClick={() => {
                setPendingStage(undefined);
                run("win", { overrideRequirements: false }, "POST", settled);
              }}
            >
              {t("crm.action.win")}
            </Button>
            <Button onClick={() => setMode(mode === "lose" ? undefined : "lose")}>{t("crm.action.lose")}</Button>
          </div>
        </div>
      ) : (
        <LostLine
          deal={deal}
          workspaceId={workspaceId}
          onReopen={() => setMode(mode === "reopen" ? undefined : "reopen")}
        />
      )}

      {act.isError && !requirementRefusal && Object.keys(errors).length === 0 ? (
        <ProblemBanner error={act.error} />
      ) : null}
      {requirementRefusal ? (
        <Banner tone="warning" title={t("crm.refused.title")}>
          <p className="m-0">{t("crm.refused.detail", { missing: requirementNames(missing, t) })}</p>
          <Button className="mt-5" onClick={() => setMode("override")}>
            {t("crm.refused.override")}
          </Button>
        </Banner>
      ) : null}

      {mode === "lose" ? (
        <LoseForm
          workspaceId={workspaceId}
          onLose={(body) => run("lose", body, "POST", settled)}
          error={errors["lostReasonCode"]}
        />
      ) : null}
      {mode === "reopen" || mode === "override" ? (
        <div className="wk-block">
          <Field
            label={t(mode === "reopen" ? "crm.field.reopenReason" : "crm.field.overrideReason")}
            error={errors["reason"]}
          >
            {(p) => <Textarea {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <div>
            <Button
              variant="primary"
              disabled={reason.trim().length === 0}
              onClick={() =>
                mode === "reopen"
                  ? run("reopen", { reason }, "POST", settled)
                  : pendingStage
                    ? move(pendingStage, true)
                    : run("win", { overrideRequirements: true, reason }, "POST", settled)
              }
            >
              {t(mode === "reopen" ? "crm.action.confirmReopen" : "crm.action.confirmOverride")}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="wk-tabs" role="tablist" aria-label={t("crm.sheet.sections")}>
        {(["details", "tasks", "history"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tabClasses(tab === id)}
            onClick={() => setTab(id)}
          >
            {t(`crm.tab.${id}`)}
          </button>
        ))}
      </div>

      {tab === "details" ? <Details deal={deal} open={open} run={run} saving={act.isPending} errors={errors} /> : null}
      {tab === "tasks" ? <TaskList workspaceId={workspaceId} dealId={deal.id} contactId={deal.contactId} /> : null}
      {tab === "history" ? <History workspaceId={workspaceId} deal={deal} /> : null}
    </div>
  );
}

function LostLine({ deal, workspaceId, onReopen }: { deal: Deal; workspaceId: string; onReopen: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const reasons = useLostReasons(workspaceId);
  const reason = reasons.data?.find((r) => r.code === deal.lostReasonCode);
  return (
    <div className="wk-block">
      {deal.status === "lost" ? (
        <p className="m-0 text-body text-secondary">
          {t("crm.lost.because", {
            reason: (locale === "ar" ? reason?.labelAr : reason?.label) ?? deal.lostReasonCode ?? "",
          })}
          {deal.lostNote ? <bdi dir="auto"> · {deal.lostNote}</bdi> : null}
        </p>
      ) : null}
      <div>
        <Button onClick={onReopen}>{t("crm.action.reopen")}</Button>
      </div>
    </div>
  );
}

function LoseForm({
  workspaceId,
  onLose,
  error,
}: {
  workspaceId: string;
  onLose: (body: { lostReasonCode: string; note?: string }) => void;
  error: string | undefined;
}) {
  const t = useT();
  const { locale } = useLocale();
  const reasons = useLostReasons(workspaceId);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="wk-block">
      <Field label={t("crm.field.lostReason")} error={error}>
        {(p) => (
          <Select {...p} value={code} onChange={(e) => setCode(e.target.value)}>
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
        {(p) => <Textarea {...p} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <div>
        <Button
          variant="primary"
          disabled={!code}
          onClick={() => onLose({ lostReasonCode: code, ...(note.trim() ? { note } : {}) })}
        >
          {t("crm.action.confirmLose")}
        </Button>
      </div>
    </div>
  );
}

function Details({
  deal,
  open,
  run,
  saving,
  errors,
}: {
  deal: Deal;
  open: boolean;
  run: Run;
  saving: boolean;
  errors: Record<string, string>;
}) {
  return (
    <>
      {open ? <NextStep deal={deal} run={run} saving={saving} errors={errors} /> : null}
      {open ? <Worth deal={deal} run={run} saving={saving} errors={errors} /> : null}
      <Lines deal={deal} />
    </>
  );
}

/**
 * The two forms below keep only what the member changed (`undefined` until then), so a field nobody
 * touched follows the deal, and saving one form leaves the other as it was typed.
 */
function NextStep({
  deal,
  run,
  saving,
  errors,
}: {
  deal: Deal;
  run: Run;
  saving: boolean;
  errors: Record<string, string>;
}) {
  const t = useT();
  const [edit, setEdit] = useState<{ step?: string; due?: string; noStep?: string }>({});
  const step = edit.step ?? deal.nextStep ?? "";
  const due = edit.due ?? isoToLocal(deal.nextStepDueAt);
  const noStep = edit.noStep ?? deal.noNextStepReason ?? "";
  return (
    <div className="wk-block">
      <h3 className="wk-block__title">{t("crm.section.nextStep")}</h3>
      <div className="wk-form-grid">
        <div data-wide="">
          <Field label={t("crm.field.nextStep")} error={errors["nextStep"]}>
            {(p) => (
              <Input {...p} dir="auto" value={step} onChange={(e) => setEdit({ ...edit, step: e.target.value })} />
            )}
          </Field>
        </div>
        <Field label={t("crm.field.nextStepDue")}>
          {(p) => (
            <Input
              {...p}
              dir="ltr"
              type="datetime-local"
              value={due}
              onChange={(e) => setEdit({ ...edit, due: e.target.value })}
            />
          )}
        </Field>
        <Field label={t("crm.field.noNextStep")}>
          {(p) => (
            <Input {...p} dir="auto" value={noStep} onChange={(e) => setEdit({ ...edit, noStep: e.target.value })} />
          )}
        </Field>
      </div>
      <div>
        <Button
          disabled={saving}
          onClick={() =>
            run(
              "next-step",
              step.trim()
                ? { nextStep: step, ...(due ? { dueAt: localToIso(due) } : {}) }
                : { nextStep: null, noNextStepReason: noStep },
              "PUT",
              () => setEdit({}),
            )
          }
        >
          {t("crm.action.saveStep")}
        </Button>
      </div>
    </div>
  );
}

/** What the deal is worth and when it should close: the two things a late stage asks for. */
function Worth({
  deal,
  run,
  saving,
  errors,
}: {
  deal: Deal;
  run: Run;
  saving: boolean;
  errors: Record<string, string>;
}) {
  const t = useT();
  const [edit, setEdit] = useState<{ amount?: string; currency?: Currency; close?: string }>({});
  const [bad, setBad] = useState(false);
  // With lines, the amount is their total and is not typed here.
  const typed = deal.lineItems.length === 0;
  const currency = edit.currency ?? ((deal.value?.currency ?? "EGP") as Currency);
  const amount = edit.amount ?? (deal.value ? amountText(deal.value.amountMinor, deal.value.currency as Currency) : "");
  const close = edit.close ?? deal.expectedCloseOn ?? "";
  const save = () => {
    const minor = amount.trim() ? parseAmount(amount, currency) : undefined;
    if (typed && minor === null) return setBad(true);
    setBad(false);
    // The amount always goes with the date: leaving it out would clear it (ADR-115 §2).
    const value = minor === undefined || minor === null ? null : { amountMinor: minor, currency };
    run("details", { title: deal.title, expectedCloseOn: close || null, ...(typed ? { value } : {}) }, "PATCH", () =>
      setEdit({}),
    );
  };
  return (
    <div className="wk-block">
      <h3 className="wk-block__title">{t(typed ? "crm.section.worth" : "crm.field.expectedClose")}</h3>
      <div className="wk-form-grid">
        {typed ? (
          <>
            <Field label={t("crm.field.amount")} error={bad ? t("crm.field.valueInvalid") : errors["value"]}>
              {(p) => (
                <Input
                  {...p}
                  dir="ltr"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setEdit({ ...edit, amount: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("crm.field.currency")}>
              {(p) => (
                <Select
                  {...p}
                  value={currency}
                  onChange={(e) => setEdit({ ...edit, currency: e.target.value as Currency })}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </>
        ) : null}
        <div data-wide="">
          <Field label={t("crm.field.expectedClose")} error={errors["expectedCloseOn"]}>
            {(p) => (
              <Input
                {...p}
                dir="ltr"
                type="date"
                value={close}
                onChange={(e) => setEdit({ ...edit, close: e.target.value })}
              />
            )}
          </Field>
        </div>
      </div>
      <div>
        <Button disabled={saving} onClick={save}>
          {t(typed ? "crm.action.saveWorth" : "crm.action.saveClose")}
        </Button>
      </div>
    </div>
  );
}

function Lines({ deal }: { deal: Deal }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <>
      {deal.lineItems.length > 0 ? (
        <div className="wk-block">
          <h3 className="wk-block__title">{t("crm.section.lines")}</h3>
          <ul className="m-0 flex list-none flex-col gap-5 p-0">
            {deal.lineItems.map((l) => (
              <li key={`${l.description}-${l.unitPriceMinor}`} className="flex justify-between gap-6 text-body">
                <bdi dir="auto" className="text-primary">
                  {l.quantity} × {l.description}
                </bdi>
                <span className="text-secondary">
                  {formatMoney(l.totalMinor, (deal.value?.currency ?? "EGP") as Currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

function History({ workspaceId, deal }: { workspaceId: string; deal: Deal }) {
  const t = useT();
  const { locale } = useLocale();
  const timeline = useTimeline(workspaceId, deal.id);
  const add = useAddNote(workspaceId, deal.id);
  const [text, setText] = useState("");
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <>
      <div className="wk-block">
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
      </div>
      <ol className="wk-history">
        {(timeline.data ?? []).map((item) => (
          <li key={`${item.kind}-${item.at}-${item.text}`}>
            <span className="text-small text-tertiary">
              {t(`crm.timeline.${item.kind}`)} · {when.format(new Date(item.at))}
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
      {deal.history.some((h) => h.source !== "user" && h.source !== "created") ? (
        <p className="m-0 text-small text-secondary">
          {deal.history
            .filter((h) => h.source !== "user" && h.source !== "created")
            .map((h) => t(SOURCE_LABEL[h.source] ?? "crm.source.user"))
            .join(" · ")}
        </p>
      ) : null}
    </>
  );
}
