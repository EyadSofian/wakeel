// The connection's Bridge keys: the list, and creating and revoking one.
import { Button, EmptyState, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { type ConnectionKey, useConnectionKeys, useCreateConnectionKey } from "../../../api/connections";
import { useLocale } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { ShownOnceDialog } from "../parts";
import { NameKeyDialog, RevokeKeyDialog } from "./KeyDialogs";
import { type Ids, Section } from "./shared";

const DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

export function Keys(ids: Ids) {
  const { t, formatDate } = useLocale();
  const keys = useConnectionKeys(ids.workspaceId, ids.botId, ids.connectionId);
  const create = useCreateConnectionKey(ids.workspaceId, ids.botId, ids.connectionId);
  const [naming, setNaming] = useState(false);
  const [revoking, setRevoking] = useState<ConnectionKey>();
  const active = (keys.data ?? []).filter((k) => k.revokedAt === null);
  return (
    <Section
      title={t("connections.keys.title")}
      description={t("connections.keys.description")}
      actions={<Button onClick={() => setNaming(true)}>{t("connections.keys.new")}</Button>}
    >
      {keys.isError ? (
        <ProblemBanner error={keys.error} />
      ) : keys.data && active.length === 0 ? (
        <EmptyState title={t("connections.keys.empty.title")} detail={t("connections.keys.empty.detail")} />
      ) : (
        <Table label={t("connections.keys.title")}>
          <THead>
            <tr>
              <Th>{t("connections.col.name")}</Th>
              <Th>{t("connections.keys.col.key")}</Th>
              <Th>{t("connections.keys.col.lastUsed")}</Th>
              <Th>{t("connections.keys.col.created")}</Th>
              <Th>
                <span className="sr-only">{t("connections.col.actions")}</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {keys.isPending
              ? [0, 1].map((i) => (
                  <Tr key={i} aria-hidden="true">
                    {[0, 1, 2, 3, 4].map((col) => (
                      <Td key={col}>
                        <Skeleton className="h-3 w-12" />
                      </Td>
                    ))}
                  </Tr>
                ))
              : active.map((k) => (
                  <Tr key={k.id}>
                    <Td className="max-w-node">
                      <span className="block truncate font-medium">
                        <bdi dir="auto">{k.name}</bdi>
                      </span>
                    </Td>
                    <Td>
                      <code dir="ltr" className="text-code-small text-secondary">
                        {k.prefix}_…
                      </code>
                    </Td>
                    <Td className="text-secondary">
                      {k.lastUsedAt ? formatDate(new Date(k.lastUsedAt), DATE) : t("connections.keys.never")}
                    </Td>
                    <Td className="text-secondary">{formatDate(new Date(k.createdAt), DATE)}</Td>
                    <Td className="text-end">
                      <Button variant="ghost" size="compact" onClick={() => setRevoking(k)}>
                        {t("connections.keys.revoke")}
                      </Button>
                    </Td>
                  </Tr>
                ))}
          </tbody>
        </Table>
      )}
      <NameKeyDialog
        open={naming && !create.data}
        pending={create.isPending}
        error={create.error}
        onSubmit={(name) => create.mutate({ name })}
        onClose={() => {
          setNaming(false);
          create.reset();
        }}
      />
      <ShownOnceDialog
        open={create.data !== undefined}
        title={t("connections.keys.copyTitle")}
        label={t("connections.keys.bridgeKey")}
        value={create.data?.key}
        onClose={() => {
          setNaming(false);
          create.reset();
        }}
      />
      <RevokeKeyDialog {...ids} apiKey={revoking} onClose={() => setRevoking(undefined)} />
    </Section>
  );
}
