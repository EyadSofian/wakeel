import { Link, useNavigate } from "@tanstack/react-router";
import type { AdminPlan } from "@wakeel/contracts/browser";
import { Button, Card, Dialog, Field, Table, Td, Textarea, THead, Th, Tr, WidgetGrid } from "@wakeel/ui";
import { History } from "lucide-react";
import { useState } from "react";
import {
  useDeletePlanDraft,
  useMe,
  usePlanHistory,
  usePublishPlan,
  useRetirePlan,
  useStartPlanVersion,
} from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { ErrorState, Loading, ScreenHeader } from "../../shell/States";
import { type Change, changesBetween, formOf, type PlanForm, toDraftBody } from "./model";
import { PlanEditor } from "./PlanEditor";
import {
  CAPABILITY_LABEL,
  LIMIT_LABEL,
  PlanPreview,
  PriceText,
  StatusBadge,
  TIER_LABEL,
  useLimitText,
  usePlanName,
} from "./parts";

/**
 * One plan: what is on sale, the draft being prepared, a preview of what visitors will see, and
 * every version there has been.
 *
 * Publishing and retiring change what new customers buy, so both ask first. The publish dialog
 * lists exactly what moves from the version on sale, and says that customers already on a version
 * keep it (ADR-098 §1) — the thing an operator most needs to know before pressing it.
 *
 * Buttons show only when the role allows them. That is a courtesy: the server checks again.
 */
export function PlanDetail({ planKey }: { planKey: string }) {
  const t = useT();
  const me = useMe();
  const history = usePlanHistory(planKey);
  const nameOf = usePlanName();
  const [preview, setPreview] = useState<PlanForm | null>(null);
  const [dialog, setDialog] = useState<"publish" | "retire" | "delete" | null>(null);

  const start = useStartPlanVersion();
  const can = (p: string) => (me.data?.permissions ?? []).includes(p as never);

  if (history.isPending || me.isPending) return <Loading />;
  if (history.isError) return <ErrorState error={history.error} onRetry={() => void history.refetch()} />;

  const versions = history.data;
  const draft = versions.find((v) => v.status === "draft") ?? null;
  const published = versions.find((v) => v.status === "published") ?? null;
  const shown = draft ?? published ?? (versions[0] as AdminPlan);
  // The preview follows the editor as it is typed, but only once the typing is a valid plan.
  const previewBody = preview === null ? null : toDraftBody(preview);
  const previewPlan: AdminPlan = draft !== null && previewBody?.success ? { ...draft, ...previewBody.data } : shown;
  // Publishing sends the saved draft; unsaved typing would silently not be what goes on sale.
  const unsaved = draft !== null && preview !== null && JSON.stringify(preview) !== JSON.stringify(formOf(draft));

  return (
    <>
      <ScreenHeader
        crumbs={[
          <Link key="plans" to="/plans">
            {t("plans.back")}
          </Link>,
        ]}
        title={nameOf(shown)}
        subtitle={t("plans.keyLabel", { key: planKey })}
        action={
          <div className="flex flex-wrap items-center gap-3">
            {draft === null && can("plans.write") ? (
              <Button
                type="button"
                variant="secondary"
                disabled={start.isPending}
                onClick={() => start.mutate({ key: planKey })}
              >
                {t("plans.newVersion")}
              </Button>
            ) : null}
            {published !== null && can("plans.publish") ? (
              <Button type="button" variant="danger" onClick={() => setDialog("retire")}>
                {t("plans.retire")}
              </Button>
            ) : null}
            {draft !== null && can("plans.write") ? (
              <Button type="button" variant="ghost" onClick={() => setDialog("delete")}>
                {t("plans.deleteDraft")}
              </Button>
            ) : null}
            {draft !== null && can("plans.publish") ? (
              <Button
                type="button"
                variant="primary"
                disabled={unsaved}
                title={unsaved ? t("plans.unsaved") : undefined}
                onClick={() => setDialog("publish")}
              >
                {t("plans.publish")}
              </Button>
            ) : null}
          </div>
        }
      />

      {start.isError ? <ErrorState error={start.error} /> : null}
      {unsaved ? <p className="text-small text-secondary">{t("plans.unsaved")}</p> : null}

      <WidgetGrid variant="split">
        {draft !== null && can("plans.write") ? (
          <PlanEditor key={`${draft.id}:${draft.revision}`} draft={draft} onPreview={setPreview} />
        ) : (
          <PlanPreview plan={shown} title={t("plans.onSale", { version: shown.version })} />
        )}
        <PlanPreview plan={previewPlan} />
      </WidgetGrid>

      <VersionHistory versions={versions} />

      {dialog === "publish" && draft !== null ? (
        <PublishDialog draft={draft} current={published} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "retire" && published !== null ? (
        <RetireDialog plan={published} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "delete" && draft !== null ? (
        <DeleteDraftDialog draft={draft} onlyVersion={versions.length === 1} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

function VersionHistory({ versions }: { versions: readonly AdminPlan[] }) {
  const t = useT();
  const { formatDate } = useLocale();
  const when = (d: Date | null) => (d === null ? "—" : formatDate(d, { dateStyle: "medium" }));
  return (
    <Card title={t("plans.history")} icon={<History />} flush>
      <Table label={t("plans.history")}>
        <THead>
          <Tr>
            <Th>{t("plans.version")}</Th>
            <Th>{t("plans.status")}</Th>
            <Th>{t("plans.monthly")}</Th>
            <Th>{t("plans.annual")}</Th>
            <Th>{t("plans.publishedOn")}</Th>
            <Th>{t("plans.retiredOn")}</Th>
            <Th>{t("plans.retiredWhy")}</Th>
          </Tr>
        </THead>
        <tbody>
          {versions.map((v) => (
            <Tr key={v.id}>
              <Td className="tabular-nums">v{v.version}</Td>
              <Td>
                <StatusBadge plan={v} />
              </Td>
              <Td className="tabular-nums">
                <PriceText prices={v.prices} interval="monthly" />
              </Td>
              <Td className="tabular-nums">
                <PriceText prices={v.prices} interval="annual" />
              </Td>
              <Td className="tabular-nums">{when(v.publishedAt)}</Td>
              <Td className="tabular-nums">{when(v.retiredAt)}</Td>
              <Td dir="auto">
                {v.retiredReason ?? (v.status === "retired" ? t("plans.supersededBy", { version: v.version + 1 }) : "")}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

function PublishDialog({
  draft,
  current,
  onClose,
}: {
  draft: AdminPlan;
  current: AdminPlan | null;
  onClose: () => void;
}) {
  const t = useT();
  const publish = usePublishPlan();
  const changes = changesBetween(current, draft);
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t("plans.publishTitle", { version: draft.version })}
      description={
        current === null ? t("plans.publishFirstBody") : t("plans.publishBody", { version: current.version })
      }
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={publish.isPending || (current !== null && changes.length === 0)}
            onClick={() => publish.mutate({ id: draft.id, revision: draft.revision }, { onSuccess: onClose })}
          >
            {t("plans.publish")}
          </Button>
        </>
      }
    >
      {publish.isError ? <ErrorState error={publish.error} /> : null}
      {current !== null && changes.length === 0 ? (
        <p className="text-body text-secondary">{t("plans.noChanges")}</p>
      ) : null}
      {changes.length > 0 && current !== null ? (
        <ChangeTable changes={changes} current={current} draft={draft} />
      ) : null}
      {draft.isPublic ? null : <p className="text-small text-secondary">{t("plans.publishHidden")}</p>}
    </Dialog>
  );
}

const TEXT_LABEL: Record<string, MessageKey> = {
  name: "plans.name",
  nameAr: "plans.nameAr",
  description: "plans.description",
  descriptionAr: "plans.descriptionAr",
  "prices.currency": "plans.currency",
  "prices.monthly": "plans.monthlyPrice",
  "prices.annual": "plans.annualPrice",
  "capabilities.modelTier": "plans.modelTier",
  isPublic: "plans.visibility",
  sortOrder: "plans.sortOrder",
};

/** The publish confirmation's body: each changed field, labelled, as it reads now and after. */
function ChangeTable({ changes, current, draft }: { changes: Change[]; current: AdminPlan; draft: AdminPlan }) {
  const t = useT();
  const limitText = useLimitText();
  const label = (field: string): string => {
    const [group, key] = field.split(".") as [string, string | undefined];
    if (group === "limits" && key !== undefined) return t(LIMIT_LABEL[key as keyof typeof LIMIT_LABEL]);
    if (group === "capabilities" && key !== undefined && key !== "modelTier")
      return t(CAPABILITY_LABEL[key as keyof typeof CAPABILITY_LABEL]);
    return t(TEXT_LABEL[field] ?? "plans.name");
  };
  const value = (field: string, v: unknown, plan: AdminPlan) => {
    const [group, key] = field.split(".") as [string, string | undefined];
    if (field === "prices.monthly" || field === "prices.annual")
      return <PriceText prices={plan.prices} interval={key as "monthly" | "annual"} />;
    if (group === "limits") return limitText(key as keyof AdminPlan["limits"], v as number | null | undefined) || "—";
    if (field === "capabilities.modelTier") return t(TIER_LABEL[v as AdminPlan["capabilities"]["modelTier"]]);
    if (group === "capabilities") return v ? t("plans.included") : t("plans.notIncluded");
    if (field === "isPublic") return v ? t("plans.public") : t("plans.hidden");
    if (v === null || v === undefined || v === "") return "—";
    return <span dir="auto">{String(v)}</span>;
  };
  return (
    <Table label={t("plans.changes")}>
      <THead>
        <Tr>
          <Th>{t("plans.changeField")}</Th>
          <Th>{t("plans.changeNow")}</Th>
          <Th>{t("plans.changeAfter")}</Th>
        </Tr>
      </THead>
      <tbody>
        {changes.map((c) => (
          <Tr key={c.field}>
            <Td className="font-medium">{label(c.field)}</Td>
            <Td className="tabular-nums text-secondary">{value(c.field, c.from, current)}</Td>
            <Td className="tabular-nums">{value(c.field, c.to, draft)}</Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

function RetireDialog({ plan, onClose }: { plan: AdminPlan; onClose: () => void }) {
  const t = useT();
  const retire = useRetirePlan();
  const [reason, setReason] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t("plans.retireTitle", { version: plan.version })}
      description={t("plans.retireBody")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={retire.isPending || reason.trim().length < 8}
            onClick={() => retire.mutate({ id: plan.id, reason: reason.trim() }, { onSuccess: onClose })}
          >
            {t("plans.retire")}
          </Button>
        </>
      }
    >
      {retire.isError ? <ErrorState error={retire.error} /> : null}
      <Field label={t("plans.retireReason")} help={t("plans.reasonHelp")}>
        {(p) => <Textarea {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  );
}

function DeleteDraftDialog({
  draft,
  onlyVersion,
  onClose,
}: {
  draft: AdminPlan;
  onlyVersion: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const remove = useDeletePlanDraft();
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t("plans.deleteTitle", { version: draft.version })}
      description={onlyVersion ? t("plans.deleteOnlyBody") : t("plans.deleteBody")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(
                { id: draft.id, revision: draft.revision },
                { onSuccess: () => (onlyVersion ? void navigate({ to: "/plans" }) : onClose()) },
              )
            }
          >
            {t("plans.deleteDraft")}
          </Button>
        </>
      }
    >
      {remove.isError ? <ErrorState error={remove.error} /> : null}
    </Dialog>
  );
}
