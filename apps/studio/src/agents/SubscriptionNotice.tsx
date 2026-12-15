import { BRAND } from "@wakeel/config/brand";
import type { QuotaStatus } from "@wakeel/contracts/browser";
import { Banner } from "@wakeel/ui";
import { useLocale, useT } from "../i18n";
import { standingNotice } from "./home-model";

/**
 * What the Back Office decided about this workspace's subscription, said in the Studio (ADR-098 §4).
 *
 * Suspended and lapsed workspaces run no turns: the server refuses them. This banner is how the
 * people building in the workspace learn that before a test chat fails, and who to contact. In the
 * grace weeks after a period ends it warns, with the date the agents will stop. Nothing is shown for
 * a workspace in good standing or without a subscription.
 */
export function SubscriptionNotice({ standing }: { standing: QuotaStatus["standing"] | undefined }) {
  const t = useT();
  const { formatDate } = useLocale();
  const notice = standingNotice(standing);
  if (notice === null || standing === null || standing === undefined) return null;
  const date = (d: Date) => formatDate(d, { dateStyle: "long" });
  const params = { email: BRAND.contactEmail, end: date(standing.periodEnd), stop: date(standing.graceEndsAt) };
  return (
    <Banner tone={notice.tone} title={t(`standing.${notice.kind}.title`, params)}>
      {t(`standing.${notice.kind}.body`, params)}
    </Banner>
  );
}
