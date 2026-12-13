import { Link } from "@tanstack/react-router";
import type { AdminUserDetail } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Card, Dialog, Field, Table, Td, Textarea, THead, Th, Tr } from "@wakeel/ui";
import { Building2, UserRound } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type UserAction, useMe, useUser, useUserAction } from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";
import { usePlanLabel } from "./subscriptions/parts";

/**
 * One person (ADR-098 §5): the account facts an administrator needs, the workspaces they belong to,
 * and the two actions on the account — suspend (or restore) and sign out everywhere.
 *
 * Both actions ask why and say what happens first. The buttons show only for `users.write` and
 * never on your own account or on a live administrator's; the server refuses those regardless.
 */

const METHOD: Record<AdminUserDetail["signInMethods"][number], MessageKey> = {
  password: "users.method.password",
  google: "users.method.google",
  other: "users.method.other",
};

const COPY: Record<UserAction, { title: MessageKey; body: MessageKey; confirm: MessageKey; danger: boolean }> = {
  suspend: { title: "users.suspendTitle", body: "users.suspendBody", confirm: "users.suspend", danger: true },
  unsuspend: { title: "users.unsuspendTitle", body: "users.unsuspendBody", confirm: "users.unsuspend", danger: false },
  "sign-out": { title: "users.signOutTitle", body: "users.signOutBody", confirm: "users.signOut", danger: true },
};

export function UserDetail({ userId }: { userId: string }) {
  const t = useT();
  const { locale, formatDate } = useLocale();
  const me = useMe();
  const user = useUser(userId);
  const planLabel = usePlanLabel();
  const [action, setAction] = useState<UserAction | null>(null);

  if (user.isPending || me.isPending) return <Loading />;
  if (user.isError) return <ErrorState error={user.error} onRetry={() => void user.refetch()} />;

  const u = user.data;
  const date = (d: Date | null) =>
    d === null ? t("users.never") : formatDate(d, { dateStyle: "medium", timeStyle: "short" });
  const canAct = (me.data?.permissions ?? []).includes("users.write") && me.data?.userId !== u.id && !u.isAdmin;

  return (
    <>
      <ScreenHeader
        crumbs={[
          <Link key="users" to="/users">
            {t("users.back")}
          </Link>,
        ]}
        title={u.name}
        subtitle={t("users.emailLabel", { email: u.email })}
        action={
          canAct ? (
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={u.liveSessions === 0}
                onClick={() => setAction("sign-out")}
              >
                {t("users.signOut")}
              </Button>
              {u.suspendedAt === null ? (
                <Button type="button" variant="danger" onClick={() => setAction("suspend")}>
                  {t("users.suspend")}
                </Button>
              ) : (
                <Button type="button" variant="primary" onClick={() => setAction("unsuspend")}>
                  {t("users.unsuspend")}
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {u.suspendedAt === null ? null : (
        <Banner tone="error" title={t("users.suspendedSince", { date: date(u.suspendedAt) })}>
          <span dir="auto">{u.suspendedReason}</span>
        </Banner>
      )}
      {u.isAdmin ? <Banner title={t("users.isAdmin")} /> : null}

      <Card title={t("users.account")} icon={<UserRound />}>
        <dl className="grid grid-cols-4 gap-6">
          <Fact label={t("users.email")}>
            <span dir="ltr">{u.email}</span>
          </Fact>
          <Fact label={t("users.verified")}>{u.emailVerified ? t("users.yes") : t("users.no")}</Fact>
          <Fact label={t("users.twoFactor")}>
            {u.twoFactorEnabled ? <Badge tone="success">{t("users.on")}</Badge> : <Badge>{t("users.off")}</Badge>}
          </Fact>
          <Fact label={t("users.methods")}>
            {u.signInMethods.length === 0
              ? "—"
              : new Intl.ListFormat(locale, { type: "conjunction" }).format(u.signInMethods.map((m) => t(METHOD[m])))}
          </Fact>
          <Fact label={t("users.created")}>{date(u.createdAt)}</Fact>
          <Fact label={t("users.lastSignIn")}>{date(u.lastSignInAt)}</Fact>
          <Fact label={t("users.sessions")}>
            <span className="tabular-nums">{u.liveSessions}</span>
          </Fact>
          <Fact label={t("users.status")}>
            {u.suspendedAt === null ? t("users.active") : <Badge tone="error">{t("users.suspended")}</Badge>}
          </Fact>
        </dl>
      </Card>

      <Card title={t("users.workspaces")} icon={<Building2 />} flush>
        {u.workspaces.length === 0 ? (
          <Empty>{t("users.noWorkspaces")}</Empty>
        ) : (
          <Table label={t("users.workspaces")}>
            <THead>
              <Tr>
                <Th>{t("workspaces.name")}</Th>
                <Th>{t("users.role")}</Th>
                <Th>{t("workspaces.plan")}</Th>
                <Th>
                  <span className="sr-only">{t("workspaces.open")}</span>
                </Th>
              </Tr>
            </THead>
            <tbody>
              {u.workspaces.map((w) => (
                <Tr key={w.id}>
                  <Td>
                    <bdi>{w.name}</bdi>
                  </Td>
                  <Td>{t(ROLE[w.role] ?? "users.role.viewer")}</Td>
                  <Td>{w.plan === "free" ? t("workspace.noPlan") : planLabel(w.plan)}</Td>
                  <Td>
                    <Link to="/workspaces/$workspaceId" params={{ workspaceId: w.id }} className="text-accent-text">
                      {t("workspaces.open")}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {action === null ? null : <ActionDialog userId={u.id} action={action} onClose={() => setAction(null)} />}
    </>
  );
}

const ROLE: Record<string, MessageKey> = {
  owner: "users.role.owner",
  admin: "users.role.admin",
  builder: "users.role.builder",
  viewer: "users.role.viewer",
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-small text-secondary">{label}</dt>
      <dd className="text-body font-medium text-primary">{children}</dd>
    </div>
  );
}

function ActionDialog({ userId, action, onClose }: { userId: string; action: UserAction; onClose: () => void }) {
  const t = useT();
  const act = useUserAction();
  const [reason, setReason] = useState("");
  const copy = COPY[action];
  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t(copy.title)}
      description={t(copy.body)}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant={copy.danger ? "danger" : "primary"}
            disabled={act.isPending || reason.trim().length < 8}
            onClick={() => act.mutate({ userId, action, reason: reason.trim() }, { onSuccess: onClose })}
          >
            {t(copy.confirm)}
          </Button>
        </>
      }
    >
      {act.isError ? <ErrorState error={act.error} /> : null}
      <Field label={t("subs.reason")} help={t("plans.reasonHelp")}>
        {(p) => <Textarea {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  );
}
