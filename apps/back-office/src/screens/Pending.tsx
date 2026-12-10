import { useT } from "../i18n";
import { NotBuilt, ScreenHeader } from "../shell/States";

/**
 * The three modules whose API does not exist yet.
 *
 * Each says what is missing and where the design is, rather than showing a mocked table. The
 * brief forbids placeholder cards and invented production data, and it is right to: an
 * administrator who reads a plausible fake figure as real is worse off than one who reads
 * "not built yet".
 *
 * Plans and pricing is next — migration 0025 already holds `plans` and `plan_prices`, and
 * ADR-078 §§6 and 8 have the versioning and the pricing-snapshot design.
 */

export function Plans() {
  const t = useT();
  return (
    <>
      <ScreenHeader title={t("plans.title")} subtitle={t("plans.subtitle")} />
      <NotBuilt title={t("plans.notBuilt")} body={t("plans.notBuiltBody")} />
    </>
  );
}

export function Integrations() {
  const t = useT();
  return (
    <>
      <ScreenHeader title={t("integrations.title")} />
      <NotBuilt title={t("integrations.notBuilt")} body={t("integrations.notBuiltBody")} />
    </>
  );
}

export function Settings() {
  const t = useT();
  return (
    <>
      <ScreenHeader title={t("settings.title")} />
      <NotBuilt title={t("settings.notBuilt")} body={t("settings.notBuiltBody")} />
    </>
  );
}

/**
 * Subscriptions, which is the workspace list read for its commercial state.
 *
 * It is deliberately a signpost rather than a second list: the entitlement, the trial and the
 * grants all belong to one workspace, and the place to see and change them is that workspace.
 * Naming the module "Subscriptions" while Wakeelk cannot take a payment is a real risk of
 * misreading, so the screen says what it is.
 */
export function Subscriptions() {
  const t = useT();
  return (
    <>
      <ScreenHeader title={t("subs.title")} subtitle={t("subs.subtitle")} />
      <NotBuilt title={t("subs.notBilling")} body={t("workspaces.subtitle")} />
    </>
  );
}
