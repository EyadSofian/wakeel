import { Link, useNavigate } from "@tanstack/react-router";
import { type PlanFamily, PlanKey } from "@wakeel/contracts/browser";
import { Badge, Button, Dialog, Field, Input, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useCreatePlan, useMe, usePlans } from "../../api/queries";
import { useT } from "../../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../../shell/States";
import { blankPlanBody } from "./model";
import { PriceText, StatusBadge, usePlanName } from "./parts";

/**
 * Plans and pricing: the catalogue the public pricing page and every workspace's limits read
 * (ADR-098 §1). One row per plan key, showing what is on sale and whether a new version is being
 * edited. Editing happens on the plan's own page, because a price change is a decision about one
 * plan, not a cell to tweak in a grid.
 */
export function PlansList() {
  const t = useT();
  const me = useMe();
  const plans = usePlans();
  const [creating, setCreating] = useState(false);
  const can = (p: string) => (me.data?.permissions ?? []).includes(p as never);

  return (
    <>
      <ScreenHeader
        title={t("plans.title")}
        subtitle={t("plans.subtitle")}
        action={
          can("plans.write") ? (
            <Button type="button" variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
              {t("plans.new")}
            </Button>
          ) : undefined
        }
      />

      {plans.isPending ? <Loading /> : null}
      {plans.isError ? <ErrorState error={plans.error} onRetry={() => void plans.refetch()} /> : null}
      {plans.isSuccess && plans.data.length === 0 ? <Empty>{t("plans.empty")}</Empty> : null}
      {plans.isSuccess && plans.data.length > 0 ? <PlanTable families={plans.data} /> : null}

      {creating ? <CreatePlanDialog onClose={() => setCreating(false)} /> : null}
    </>
  );
}

function PlanTable({ families }: { families: readonly PlanFamily[] }) {
  const t = useT();
  const nameOf = usePlanName();
  return (
    <Table label={t("plans.title")}>
      <THead>
        <Tr>
          <Th>{t("plans.plan")}</Th>
          <Th>{t("plans.status")}</Th>
          <Th>{t("plans.monthly")}</Th>
          <Th>{t("plans.annual")}</Th>
          <Th>{t("plans.visibility")}</Th>
          <Th>{t("plans.versions")}</Th>
          <Th>
            <span className="sr-only">{t("plans.open")}</span>
          </Th>
        </Tr>
      </THead>
      <tbody>
        {families.map((f) => {
          // What a customer would see: the version on sale, else the one being prepared.
          const shown = f.published ?? f.draft ?? f.latest;
          return (
            <Tr key={f.key}>
              <Td>
                <span className="flex flex-col">
                  <span className="text-body font-medium text-primary" dir="auto">
                    {nameOf(shown)}
                  </span>
                  <span className="text-small text-tertiary" dir="ltr">
                    {f.key}
                  </span>
                </span>
              </Td>
              <Td>
                <span className="flex flex-wrap gap-2">
                  <StatusBadge plan={f.published ?? f.latest} />
                  {f.draft !== null && f.published !== null ? (
                    <Badge tone="warning">{t("plans.draftPending", { version: f.draft.version })}</Badge>
                  ) : null}
                </span>
              </Td>
              <Td className="tabular-nums">
                <PriceText prices={shown.prices} interval="monthly" />
              </Td>
              <Td className="tabular-nums">
                <PriceText prices={shown.prices} interval="annual" />
              </Td>
              <Td>{shown.isPublic ? t("plans.public") : t("plans.hidden")}</Td>
              <Td className="tabular-nums">{f.versionCount}</Td>
              <Td>
                <Link to="/plans/$key" params={{ key: f.key }} className="text-accent-text">
                  {t("plans.open")}
                </Link>
              </Td>
            </Tr>
          );
        })}
      </tbody>
    </Table>
  );
}

/**
 * Asks for the two things that cannot change later without a new plan — the key and a name — and
 * creates a hidden draft with the smallest plan's limits. Everything else is edited on the plan's
 * page, where the preview is.
 */
function CreatePlanDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const create = useCreatePlan();
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const keyValid = PlanKey.safeParse(key).success && key !== "versions";

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t("plans.newTitle")}
      description={t("plans.newBody")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={create.isPending || !keyValid || name.trim() === ""}
            onClick={() =>
              create.mutate(blankPlanBody(key, name.trim()), {
                onSuccess: (plan) => void navigate({ to: "/plans/$key", params: { key: plan.key } }),
              })
            }
          >
            {t("plans.create")}
          </Button>
        </>
      }
    >
      {create.isError ? <ErrorState error={create.error} /> : null}
      <Field
        label={t("plans.key")}
        help={t("plans.keyHelp")}
        error={key !== "" && !keyValid ? t("plans.keyInvalid") : undefined}
      >
        {(p) => <Input {...p} dir="ltr" value={key} onChange={(e) => setKey(e.target.value.trim())} />}
      </Field>
      <Field label={t("plans.name")}>
        {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
    </Dialog>
  );
}
