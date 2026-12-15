import type { AdminPlan } from "@wakeel/contracts/browser";
import { Field, Select } from "@wakeel/ui";
import { usePlans } from "../../api/queries";
import { useT } from "../../i18n";
import { usePlanName } from "./parts";

/**
 * Chooses a plan on sale, for a trial, a grant or a subscription (ADR-098). It lists only published
 * versions, by name and version, so an administrator can no longer type a key that is not a plan
 * (the old free-text field defaulted to "standard", which entitled nothing). The server refuses a
 * key that is not on sale regardless.
 */
export function PlanPicker({
  value,
  onChange,
  label,
  help,
}: {
  value: string;
  onChange: (plan: AdminPlan | undefined) => void;
  label?: string;
  help?: string;
}) {
  const t = useT();
  const plans = usePlans();
  const nameOf = usePlanName();
  const onSale = (plans.data ?? []).flatMap((f) => (f.published === null ? [] : [f.published]));
  const error = plans.isError ? t("plans.pickerUnavailable") : undefined;

  return (
    <Field label={label ?? t("plans.plan")} help={help} error={error}>
      {(p) => (
        <Select
          {...p}
          value={value}
          disabled={!plans.isSuccess}
          onChange={(e) => onChange(onSale.find((plan) => plan.key === e.target.value))}
        >
          <option value="" disabled>
            {plans.isPending ? t("state.loading") : t("plans.choose")}
          </option>
          {onSale.map((plan) => (
            <option key={plan.key} value={plan.key}>
              {t("plans.pickerOption", { name: nameOf(plan), version: plan.version })}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
