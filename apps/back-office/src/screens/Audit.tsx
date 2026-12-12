import { Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useAudit } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";

/**
 * The audit log: every administrative change, newest first.
 *
 * Each entry names the permission the actor used, not only what they did, so an entry says by what
 * authority. There is no edit and no delete — the api has no route for either — and the screen
 * says so, because a log that can be edited is not a log.
 *
 * Addresses are not here. The entries store a hash of the caller's IP and never the address, and
 * the `before`/`after` payloads are written already redacted by the routes that record them.
 */
export function Audit() {
  const t = useT();
  const { formatDate } = useLocale();
  const audit = useAudit();

  if (audit.isPending) return <Loading />;
  if (audit.isError) return <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />;

  const { entries } = audit.data;

  return (
    <>
      <ScreenHeader title={t("audit.title")} subtitle={t("audit.subtitle")} />
      <p className="text-micro text-tertiary" dir="auto">
        {t("audit.appendOnly")}
      </p>

      {entries.length === 0 ? (
        <Empty />
      ) : (
        <Table label={t("audit.title")}>
          <THead>
            <Tr>
              <Th>{t("audit.when")}</Th>
              <Th>{t("audit.action")}</Th>
              <Th>{t("audit.permission")}</Th>
              <Th>{t("audit.target")}</Th>
              <Th>{t("audit.workspace")}</Th>
            </Tr>
          </THead>
          <tbody>
            {entries.map((e) => (
              <Tr key={e.id}>
                <Td className="tabular-nums">
                  {formatDate(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                </Td>
                <Td dir="auto">{e.action}</Td>
                <Td dir="auto">{e.permission}</Td>
                <Td dir="auto">
                  {e.targetType}
                  {e.targetId === null ? "" : ` · ${e.targetId}`}
                </Td>
                <Td className="tabular-nums">{e.targetWorkspaceId ?? "—"}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
