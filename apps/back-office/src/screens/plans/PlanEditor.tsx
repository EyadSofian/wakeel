import { type AdminPlan, MODEL_TIERS } from "@wakeel/contracts/browser";
import { Button, Card, Checkbox, Field, Input, Select, Textarea } from "@wakeel/ui";
import { PencilLine } from "lucide-react";
import { useMemo, useState } from "react";
import { useSavePlanDraft } from "../../api/queries";
import { type MessageKey, useT } from "../../i18n";
import { ErrorState } from "../../shell/States";
import {
  CAPABILITY_FLAGS,
  CURRENCIES,
  fieldErrors,
  formOf,
  type LimitKey,
  OPTIONAL_LIMITS,
  type PlanForm,
  type PriceForm,
  REQUIRED_LIMITS,
  toDraftBody,
} from "./model";
import { CAPABILITY_LABEL, LIMIT_LABEL, TIER_LABEL } from "./parts";

/** Which sentence explains a failed field, by the schema path that failed. */
function errorKeyOf(path: string): MessageKey {
  if (path === "name") return "plans.err.name";
  if (path.startsWith("limits.") || path === "sortOrder") return "plans.err.whole";
  if (path.startsWith("prices.") && path.endsWith("amountCents")) return "plans.err.amount";
  return "plans.err.tooLong";
}

/**
 * The draft editor. The whole draft is sent on save, with the revision it was loaded at, so two
 * administrators editing the same draft cannot overwrite each other: the second save is refused
 * with "changed elsewhere" and the screen offers to reload.
 *
 * Validation is the server's schema run here first (`toDraftBody`), so the messages under the fields
 * are the ones the server would give, without a round trip. The server checks again regardless.
 */
export function PlanEditor({ draft, onPreview }: { draft: AdminPlan; onPreview: (form: PlanForm) => void }) {
  const t = useT();
  const save = useSavePlanDraft();
  const initial = useMemo(() => formOf(draft), [draft]);
  const [form, setForm] = useState(initial);
  const [touched, setTouched] = useState(false);

  const parsed = toDraftBody(form);
  const invalid = parsed.success || !touched ? {} : fieldErrors(parsed.error.issues);
  // The schema's own messages are English; each field shows its rule in the interface language.
  const errors = Object.fromEntries(Object.keys(invalid).map((path) => [path, t(errorKeyOf(path))]));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const update = (next: Partial<PlanForm>) => {
    const merged = { ...form, ...next };
    setForm(merged);
    onPreview(merged);
  };
  const setLimit = (key: LimitKey, value: string) => update({ limits: { ...form.limits, [key]: value } });
  const setPrice = (interval: "monthly" | "annual", next: Partial<PriceForm>) =>
    update({ [interval]: { ...form[interval], ...next } });

  const onSave = () => {
    setTouched(true);
    if (!parsed.success) return;
    save.mutate({ id: draft.id, revision: draft.revision, body: parsed.data });
  };

  const limitField = (key: LimitKey, optional: boolean) => (
    <Field
      key={key}
      label={t(LIMIT_LABEL[key])}
      help={optional ? t("plans.optionalLimitHelp") : undefined}
      error={errors[`limits.${key}`]}
    >
      {(p) => (
        <Input
          {...p}
          inputMode={key === "storageBytes" ? "decimal" : "numeric"}
          dir="ltr"
          value={form.limits[key]}
          disabled={key === "agents" && form.agentsUncapped}
          onChange={(e) => setLimit(key, e.target.value)}
        />
      )}
    </Field>
  );

  const priceFields = (interval: "monthly" | "annual", label: MessageKey) => (
    <div className="flex flex-col gap-3">
      <Field label={t(label)} error={errors[`prices.${interval}.amountCents`]}>
        {(p) => (
          <Input
            {...p}
            inputMode="decimal"
            dir="ltr"
            value={form[interval].amount}
            disabled={form[interval].contactSales}
            onChange={(e) => setPrice(interval, { amount: e.target.value })}
          />
        )}
      </Field>
      <Checkbox
        label={t("plans.contactSales")}
        checked={form[interval].contactSales}
        onChange={(contactSales) => setPrice(interval, { contactSales })}
      />
    </div>
  );

  return (
    <Card
      title={t("plans.editDraft", { version: draft.version })}
      icon={<PencilLine />}
      actions={
        <Button type="button" variant="primary" disabled={!dirty || save.isPending} onClick={onSave}>
          {save.isPending ? t("plans.saving") : t("plans.save")}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-8"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        {save.isError ? <ErrorState error={save.error} /> : null}

        <fieldset className="grid grid-cols-2 gap-6">
          <legend className="mb-4 text-title">{t("plans.sectionNames")}</legend>
          <Field label={t("plans.name")} error={errors["name"]}>
            {(p) => <Input {...p} dir="auto" value={form.name} onChange={(e) => update({ name: e.target.value })} />}
          </Field>
          <Field label={t("plans.nameAr")} error={errors["nameAr"]}>
            {(p) => (
              <Input
                {...p}
                dir="rtl"
                lang="ar"
                value={form.nameAr}
                onChange={(e) => update({ nameAr: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("plans.description")} error={errors["description"]}>
            {(p) => (
              <Textarea
                {...p}
                // The same minimum for both languages: Arabic lines are taller, and the pair must align.
                className="min-h-12"
                dir="auto"
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("plans.descriptionAr")} error={errors["descriptionAr"]}>
            {(p) => (
              <Textarea
                {...p}
                // The same minimum for both languages: Arabic lines are taller, and the pair must align.
                className="min-h-12"
                dir="rtl"
                lang="ar"
                value={form.descriptionAr}
                onChange={(e) => update({ descriptionAr: e.target.value })}
              />
            )}
          </Field>
        </fieldset>

        <fieldset className="grid grid-cols-3 gap-6">
          <legend className="mb-4 text-title">{t("plans.sectionPrices")}</legend>
          <Field label={t("plans.currency")} error={errors["prices.currency"]}>
            {(p) => (
              <Select {...p} value={form.currency} onChange={(e) => update({ currency: e.target.value })}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {priceFields("monthly", "plans.monthlyPrice")}
          <div className="flex flex-col gap-3">
            <Checkbox
              label={t("plans.offerAnnual")}
              help={t("plans.offerAnnualHelp")}
              checked={form.annualOffered}
              onChange={(annualOffered) => update({ annualOffered })}
            />
            {form.annualOffered ? priceFields("annual", "plans.annualPrice") : null}
          </div>
        </fieldset>

        <fieldset className="grid grid-cols-3 gap-6">
          <legend className="mb-4 text-title">{t("plans.sectionLimits")}</legend>
          <div className="flex flex-col gap-3">
            {limitField("agents", false)}
            <Checkbox
              label={t("plans.noCapAgents")}
              help={t("plans.noCapAgentsHelp")}
              checked={form.agentsUncapped}
              onChange={(agentsUncapped) => update({ agentsUncapped })}
            />
          </div>
          {REQUIRED_LIMITS.filter((k) => k !== "agents").map((k) => limitField(k, false))}
          {OPTIONAL_LIMITS.map((k) => limitField(k, true))}
        </fieldset>

        <fieldset className="grid grid-cols-2 gap-6">
          <legend className="mb-4 text-title">{t("plans.sectionCapabilities")}</legend>
          <div className="flex flex-col gap-4">
            {CAPABILITY_FLAGS.map((flag) => (
              <Checkbox
                key={flag}
                label={t(CAPABILITY_LABEL[flag])}
                checked={form.capabilities[flag]}
                onChange={(on) => update({ capabilities: { ...form.capabilities, [flag]: on } })}
              />
            ))}
          </div>
          <Field label={t("plans.modelTier")} help={t("plans.modelTierHelp")}>
            {(p) => (
              <Select
                {...p}
                value={form.modelTier}
                onChange={(e) => update({ modelTier: e.target.value as PlanForm["modelTier"] })}
              >
                {MODEL_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {t(TIER_LABEL[tier])}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </fieldset>

        <fieldset className="grid grid-cols-2 gap-6">
          <legend className="mb-4 text-title">{t("plans.sectionVisibility")}</legend>
          <Checkbox
            label={t("plans.showOnSite")}
            help={t("plans.showOnSiteHelp")}
            checked={form.isPublic}
            onChange={(isPublic) => update({ isPublic })}
          />
          <Field label={t("plans.sortOrder")} help={t("plans.sortOrderHelp")} error={errors["sortOrder"]}>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                dir="ltr"
                value={form.sortOrder}
                onChange={(e) => update({ sortOrder: e.target.value })}
              />
            )}
          </Field>
        </fieldset>
      </form>
    </Card>
  );
}
