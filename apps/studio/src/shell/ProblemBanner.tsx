import { Banner } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { useT } from "../i18n";

/**
 * A failed request, as the api said it: what happened and how to fix it (design system §3.3).
 *
 * The api's own problem documents are already localised by the api. Only the last resort — a
 * failure that never reached the api, or one with no problem document — is written here, and it
 * goes through the message catalogue like everything else. It used to be an English string in this
 * file, which meant the one banner a user was most likely to see on a bad connection was the one
 * sentence of the product that never translated.
 */
export function ProblemBanner({ error }: { error: unknown }) {
  const t = useT();
  if (error === null || error === undefined) return null;
  if (error instanceof ApiError) {
    return (
      <Banner tone="error" title={error.problem.title}>
        {error.problem.fix}
      </Banner>
    );
  }
  return (
    <Banner tone="error" title={t("common.unexpectedTitle")}>
      {t("common.unexpectedFix")}
    </Banner>
  );
}
