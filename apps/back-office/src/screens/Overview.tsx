import { useOverview } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { ErrorState, Loading, ScreenHeader } from "../shell/States";

/**
 * Overview: the figures an administrator wants before they want anything else.
 *
 * Counts only. The query behind it reads `count(*)` from platform tables and never opens a tenant
 * transaction, so this page cannot show one customer's content to another — and says so, because
 * an administrator should know what they are and are not looking at.
 */
export function Overview() {
  const t = useT();
  const { formatNumber } = useLocale();
  const overview = useOverview();

  const tiles = [
    { label: t("overview.users"), value: overview.data?.users },
    { label: t("overview.verifiedUsers"), value: overview.data?.verifiedUsers },
    { label: t("overview.workspaces"), value: overview.data?.workspaces },
    { label: t("overview.activeTrials"), value: overview.data?.activeTrials },
    { label: t("overview.admins"), value: overview.data?.admins },
  ];

  return (
    <>
      <ScreenHeader title={t("overview.title")} subtitle={t("overview.subtitle")} />
      {overview.isPending ? <Loading /> : null}
      {overview.isError ? <ErrorState error={overview.error} onRetry={() => void overview.refetch()} /> : null}
      {overview.isSuccess ? (
        <>
          <div className="bo-tiles">
            {tiles.map((tile) => (
              <div key={tile.label} className="bo-tile">
                <span className="text-body text-secondary" dir="auto">
                  {tile.label}
                </span>
                <span className="bo-tile-figure">{formatNumber(tile.value ?? 0)}</span>
              </div>
            ))}
          </div>
          <p className="text-micro text-tertiary" dir="auto">
            {t("overview.countsOnly")}
          </p>
        </>
      ) : null}
    </>
  );
}
