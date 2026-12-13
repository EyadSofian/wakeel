import { Banner } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { useProblemText, useT } from "../i18n";

/**
 * A failed request, as the api said it: what happened and how to fix it (design system §3.3).
 *
 * The api writes its problem documents in English; `useProblemText` puts a known code into the
 * session's language (i18n/problems.ts). The last resort — a failure that never reached the api, or
 * one with no problem document — goes through the message catalogue like everything else.
 */
export function ProblemBanner({ error }: { error: unknown }) {
  const t = useT();
  const say = useProblemText();
  if (error === null || error === undefined) return null;
  if (error instanceof ApiError) {
    return (
      <Banner tone="error" title={say(error.problem).title}>
        {say(error.problem).fix}
      </Banner>
    );
  }
  return (
    <Banner tone="error" title={t("common.unexpectedTitle")}>
      {t("common.unexpectedFix")}
    </Banner>
  );
}
