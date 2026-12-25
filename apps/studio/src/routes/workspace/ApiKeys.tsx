import type { ApiKeyResponse } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
} from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Activity, Ban, Eye, KeyRound, PencilRuler, Terminal } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useApiKeys, useCreateApiKey, useRevokeApiKey, useWorkspace } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CopyBox, SetCard, Tally } from "./parts";
import { SettingsLayout } from "./SettingsLayout";

/**
 * Access levels offered when creating a key. Each is a set of scopes from the permission matrix
 * (docs/security/rbac.md); keys can never manage people, keys or secrets.
 */
export const ACCESS_LEVELS = {
  read: {
    label: "workspace.keys.access.read",
    help: "workspace.keys.access.readHelp",
    scopes: ["workspace.read", "member.read", "bot.read", "conversation.read", "usage.read", "audit.read"],
  },
  build: {
    label: "workspace.keys.access.build",
    help: "workspace.keys.access.buildHelp",
    scopes: [
      "workspace.read",
      "member.read",
      "bot.read",
      "conversation.read",
      "usage.read",
      "audit.read",
      "bot.create",
      "bot.update",
      "bot.delete",
      "bot.publish",
      "connection.read",
      "connection.manage",
      "eval.run",
    ],
  },
} as const satisfies Record<string, { label: MessageKey; help: MessageKey; scopes: readonly string[] }>;
type Access = keyof typeof ACCESS_LEVELS;

const accessOf = (k: ApiKeyResponse): Access => (k.scopes.includes("bot.update") ? "build" : "read");
const ACCESS_ICON = { read: Eye, build: PencilRuler } as const;

const MONTH_MS = 30 * 86_400_000;

/** Settings → API keys: list, create (the key is shown once), revoke. Owners and admins only. */
export function ApiKeys({ workspaceId }: { workspaceId: string }) {
  const { t, formatDate } = useLocale();
  const s = useSettingsT();
  const date = (iso: string | Date) => formatDate(new Date(iso), { dateStyle: "medium" });
  const workspace = useWorkspace(workspaceId);
  const canRead = workspace.data?.permissions.includes("api_key.read") ?? false;
  const keys = useApiKeys(workspaceId, canRead);
  const [createOpen, setCreateOpen] = useState(false);
  const [revoking, setRevoking] = useState<ApiKeyResponse | undefined>();
  const active = (keys.data ?? []).filter((k) => k.revokedAt === null);
  const all = keys.data ?? [];
  const usedLately = active.filter((k) => k.lastUsedAt && Date.now() - new Date(k.lastUsedAt).getTime() < MONTH_MS);
  const icon = <KeyRound className="size-icon" strokeWidth={1.5} aria-hidden="true" />;

  return (
    <SettingsLayout
      workspaceId={workspaceId}
      tab="api-keys"
      actions={
        canRead ? (
          <Button variant="primary" icon={icon} onClick={() => setCreateOpen(true)}>
            {t("workspace.keys.new")}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-8">
        {workspace.isError ? (
          <div>
            <ProblemBanner error={workspace.error} />
          </div>
        ) : workspace.data && !canRead ? (
          <div className="wk-dashboard-table">
            <EmptyState title={t("workspace.keys.forbidden.title")} detail={t("workspace.keys.forbidden.detail")} />
          </div>
        ) : keys.isError ? (
          <div>
            <ProblemBanner error={keys.error} />
          </div>
        ) : (
          <>
            {all.length > 0 || keys.isPending ? (
              <Tally
                loading={keys.isPending}
                items={[
                  { id: "active", icon: <KeyRound />, label: s("keys.stat.active"), value: active.length },
                  { id: "used", icon: <Activity />, label: s("keys.stat.used"), value: usedLately.length },
                  {
                    id: "revoked",
                    icon: <Ban />,
                    label: t("workspace.keys.revoked"),
                    value: all.length - active.length,
                  },
                ]}
              />
            ) : null}
            <SetCard
              title={s("keys.list")}
              about={s("keys.list.about")}
              icon={<KeyRound />}
              flush
              busy={keys.isPending}
            >
              {keys.data && all.length === 0 ? (
                <EmptyState title={t("workspace.keys.empty.title")} detail={t("workspace.keys.empty.detail")} />
              ) : (
                <Table stack label={t("workspace.settings.tab.apiKeys")}>
                  <THead>
                    <tr>
                      <Th>{t("workspace.col.name")}</Th>
                      <Th>{t("workspace.keys.col.access")}</Th>
                      <Th>{t("workspace.keys.col.lastUsed")}</Th>
                      <Th className="wk-set-late">{t("workspace.keys.col.created")}</Th>
                      <Th>
                        <span className="sr-only">{t("workspace.col.actions")}</span>
                      </Th>
                    </tr>
                  </THead>
                  <tbody>
                    {keys.isPending || !workspace.data
                      ? [0, 1, 2].map((i) => (
                          <Tr key={i} aria-hidden="true">
                            {[0, 1, 2, 3, 4].map((c) => (
                              <Td key={c}>
                                <Skeleton className="h-3 w-12" />
                              </Td>
                            ))}
                          </Tr>
                        ))
                      : [...active, ...all.filter((k) => k.revokedAt !== null)].map((k) => (
                          <Tr key={k.id} className={k.revokedAt === null ? "" : "text-tertiary"}>
                            <Td className="max-w-node">
                              <span className="wk-who">
                                <span className="min-w-0">
                                  <span className="wk-who__name">
                                    <bdi>{k.name}</bdi>
                                  </span>
                                  <span className="wk-who__line">
                                    <code dir="ltr">{k.prefix}_…</code>
                                  </span>
                                </span>
                              </span>
                            </Td>
                            <Td>
                              <AccessChip access={accessOf(k)} />
                            </Td>
                            <Td className="text-secondary">
                              {k.lastUsedAt ? date(k.lastUsedAt) : t("workspace.keys.never")}
                            </Td>
                            <Td className="wk-set-late text-secondary">{date(k.createdAt)}</Td>
                            <Td className="text-end">
                              {k.revokedAt === null ? (
                                <Button variant="ghost" size="compact" onClick={() => setRevoking(k)}>
                                  {t("workspace.revoke")}
                                </Button>
                              ) : (
                                <Badge>{t("workspace.keys.revoked")}</Badge>
                              )}
                            </Td>
                          </Tr>
                        ))}
                  </tbody>
                </Table>
              )}
            </SetCard>
            <SetCard title={s("keys.use")} about={s("keys.use.about")} icon={<Terminal />}>
              <CopyBox text={curlFor(workspaceId)} />
            </SetCard>
          </>
        )}
      </div>
      <CreateKeyDialog workspaceId={workspaceId} open={createOpen} onOpenChange={setCreateOpen} />
      <RevokeKeyDialog workspaceId={workspaceId} apiKey={revoking} onClose={() => setRevoking(undefined)} />
    </SettingsLayout>
  );
}

/** The first call a developer makes: it lists the agents, which a key of either kind may do. */
const curlFor = (workspaceId: string) =>
  `curl ${window.location.origin}/v1/workspaces/${workspaceId}/bots \\\n  -H "Authorization: Bearer YOUR_KEY"`;

function AccessChip({ access }: { access: Access }) {
  const t = useT();
  const Glyph = ACCESS_ICON[access];
  return (
    <span className="wk-chip">
      <Glyph aria-hidden="true" />
      {t(ACCESS_LEVELS[access].label)}
    </span>
  );
}

function CreateKeyDialog({
  workspaceId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const t = useT();
  const create = useCreateApiKey(workspaceId);
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("read");
  const [copied, setCopied] = useState(false);
  const errors = fieldErrors(create.error);
  const key = create.data?.key;

  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) {
      create.reset();
      setName("");
      setAccess("read");
      setCopied(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ name, scopes: [...ACCESS_LEVELS[access].scopes] });
  };

  if (key !== undefined) {
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        title={t("workspace.keys.copy.title")}
        description={t("workspace.keys.copy.description")}
        footer={
          <>
            <Button
              size="large"
              onClick={() => {
                void navigator.clipboard?.writeText(key).then(() => setCopied(true));
              }}
            >
              {copied ? t("security.copied") : t("workspace.keys.copy.action")}
            </Button>
            <Button variant="primary" size="large" onClick={() => close(false)}>
              {t("workspace.done")}
            </Button>
          </>
        }
      >
        <Field label={t("workspace.keys.field.key")}>
          {(p) => (
            <Input
              {...p}
              readOnly
              dir="ltr"
              className="font-mono"
              data-testid="new-api-key"
              value={key}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </Field>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t("workspace.keys.new")}
      footer={
        <>
          <Button size="large" onClick={() => close(false)}>
            {t("workspace.cancel")}
          </Button>
          <Button type="submit" form="key-form" variant="primary" size="large" disabled={create.isPending}>
            {t("workspace.keys.create")}
          </Button>
        </>
      }
    >
      <form id="key-form" className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("workspace.col.name")} help={t("workspace.keys.nameHelp")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("workspace.keys.col.access")} help={t(ACCESS_LEVELS[access].help)} error={errors["scopes"]}>
          {(p) => (
            <Select {...p} value={access} onChange={(e) => setAccess(e.target.value as Access)}>
              {(Object.keys(ACCESS_LEVELS) as Access[]).map((a) => (
                <option key={a} value={a}>
                  {t(ACCESS_LEVELS[a].label)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function RevokeKeyDialog({
  workspaceId,
  apiKey,
  onClose,
}: {
  workspaceId: string;
  apiKey: ApiKeyResponse | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const revoke = useRevokeApiKey(workspaceId);
  return (
    <Dialog
      open={apiKey !== undefined}
      onOpenChange={(o) => {
        if (!o) {
          revoke.reset();
          onClose();
        }
      }}
      title={t("workspace.keys.revoke.title", { name: apiKey?.name ?? "" })}
      description={t("workspace.keys.revoke.description")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("workspace.cancel")}
          </Button>
          <Button
            variant="danger"
            size="large"
            disabled={revoke.isPending}
            onClick={() => apiKey && revoke.mutate(apiKey.id, { onSuccess: onClose })}
          >
            {t("workspace.keys.revoke.confirm")}
          </Button>
        </>
      }
    >
      {revoke.isError ? (
        <ProblemBanner error={revoke.error} />
      ) : (
        <span className="sr-only">{t("workspace.keys.revoke.sr")}</span>
      )}
    </Dialog>
  );
}
