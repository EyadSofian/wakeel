import { useT } from "../i18n";
import { NotBuilt, ScreenHeader } from "../shell/States";

/**
 * The modules whose API does not exist yet.
 *
 * Each says what is missing and where the design is, rather than showing a mocked table. The
 * brief forbids placeholder cards and invented production data, and it is right to: an
 * administrator who reads a plausible fake figure as real is worse off than one who reads
 * "not built yet".
 *
 * Plans and Subscriptions moved to their own folders (ADR-098).
 */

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
