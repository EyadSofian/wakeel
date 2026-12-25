import { Button, Dialog, Field, Input, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { useAdmins, useGrantAdmin, useMe, useRevokeAdmin } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";

/**
 * Admins and roles: who can act, and what their role allows.
 *
 * Two things this screen deliberately does. It shows revoked grants on request, because "who had
 * access in October" is an audit question and a deleted row cannot answer it. And it refuses to
 * act on the signed-in administrator's own grant — the server refuses too, which is the control;
 * disabling the button here is so nobody is surprised by the refusal.
 *
 * An administrator whose two-factor is off is flagged, because they hold a grant that cannot
 * currently do anything, and that is confusing until someone says why.
 */
export function Admins() {
  const t = useT();
  const { formatDate } = useLocale();
  const me = useMe();
  const [includeRevoked, setIncludeRevoked] = useState(false);
  const admins = useAdmins(includeRevoked);
  const grant = useGrantAdmin();
  const revoke = useRevokeAdmin();

  const [granting, setGranting] = useState(false);
  const [revokingUserId, setRevokingUserId] = useState<string | null>(null);
  const [userId, setUserId] = useState("");
  const [roleKey, setRoleKey] = useState("support");
  const [note, setNote] = useState("");

  // A refusal belongs to the attempt that caused it: closing the dialog clears it.
  const close = () => {
    setGranting(false);
    setRevokingUserId(null);
    grant.reset();
    revoke.reset();
  };

  if (admins.isPending) return <Loading />;
  if (admins.isError) return <ErrorState error={admins.error} onRetry={() => void admins.refetch()} />;

  const { admins: rows, roles } = admins.data;
  const canWrite = (me.data?.permissions ?? []).includes("admins.write");
  const busy = grant.isPending || revoke.isPending;

  return (
    <>
      <ScreenHeader
        title={t("admins.title")}
        subtitle={t("admins.subtitle")}
        action={
          canWrite ? (
            <Button type="button" variant="primary" disabled={busy} onClick={() => setGranting(true)}>
              {t("admins.grant")}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" checked={includeRevoked} onChange={(e) => setIncludeRevoked(e.target.checked)} />
          {t("admins.showRevoked")}
        </label>
      </div>

      {rows.length === 0 ? (
        <Empty />
      ) : (
        <Table label={t("admins.title")}>
          <THead>
            <Tr>
              <Th>{t("users.email")}</Th>
              <Th>{t("admins.roleLabel")}</Th>
              <Th>{t("users.twoFactor")}</Th>
              <Th>{t("subs.granted")}</Th>
              <Th>{t("admins.note")}</Th>
              <Th>
                <span className="sr-only">{t("admins.revoke")}</span>
              </Th>
            </Tr>
          </THead>
          <tbody>
            {rows.map((a) => {
              const isSelf = a.userId === me.data?.userId;
              return (
                <Tr key={a.id}>
                  <Td dir="auto">{a.email}</Td>
                  <Td dir="auto">{a.roleName}</Td>
                  <Td>
                    {a.twoFactorEnabled ? (
                      t("users.yes")
                    ) : (
                      <span className="text-warning-text" title={t("admins.mfaMissing")}>
                        {t("users.no")}
                      </span>
                    )}
                  </Td>
                  <Td className="tabular-nums">
                    {a.revokedAt !== null
                      ? `${t("subs.revoked")} ${formatDate(a.revokedAt, { dateStyle: "medium" })}`
                      : formatDate(a.grantedAt, { dateStyle: "medium" })}
                  </Td>
                  <Td dir="auto">{a.note}</Td>
                  <Td>
                    {a.revokedAt === null && canWrite ? (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy || isSelf}
                        title={isSelf ? t("admins.cannotSelf") : undefined}
                        onClick={() => setRevokingUserId(a.userId)}
                      >
                        {t("admins.revoke")}
                      </Button>
                    ) : null}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-heading font-semibold">{t("admins.roles")}</h2>
        <p className="text-micro text-tertiary" dir="auto">
          {t("admins.builtinHelp")}
        </p>
        <Table label={t("admins.roles")}>
          <THead>
            <Tr>
              <Th>{t("admins.roleLabel")}</Th>
              <Th>{t("admins.permissions")}</Th>
              <Th>{t("admins.builtin")}</Th>
            </Tr>
          </THead>
          <tbody>
            {roles.map((r) => (
              <Tr key={r.id}>
                <Td dir="auto">{r.name}</Td>
                <Td dir="auto">
                  {/* The built-in superadmin stores no list: its authority comes from its key, so
                      printing an empty array here would read as "no permissions". */}
                  {r.isBuiltin && r.key === "superadmin"
                    ? me.data?.allPermissions.join(", ")
                    : r.permissions.join(", ")}
                </Td>
                <Td>{r.isBuiltin ? t("users.yes") : t("users.no")}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </section>

      <Dialog
        open={granting}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("admins.grantTitle")}
        description={t("admins.grantBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy || userId.trim() === ""}
              onClick={() =>
                grant.mutate(
                  { userId: userId.trim(), roleKey, ...(note.trim() === "" ? {} : { note: note.trim() }) },
                  { onSuccess: close },
                )
              }
            >
              {t("admins.grant")}
            </Button>
          </>
        }
      >
        {/* Shown in the dialog, where the person is looking, not behind it (a role above their own). */}
        {grant.isError ? <ErrorState error={grant.error} /> : null}
        <Field label={t("admins.userId")}>
          {(p) => <Input {...p} value={userId} onChange={(e) => setUserId(e.target.value)} />}
        </Field>
        <Field label={t("admins.roleLabel")}>
          {(p) => (
            <select {...p} className="wk-select" value={roleKey} onChange={(e) => setRoleKey(e.target.value)}>
              {roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("admins.note")}>
          {(p) => <Input {...p} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </Dialog>

      <Dialog
        open={revokingUserId !== null}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("admins.revokeTitle")}
        description={t("admins.revokeBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (revokingUserId !== null) revoke.mutate({ userId: revokingUserId }, { onSuccess: close });
              }}
            >
              {t("admins.revoke")}
            </Button>
          </>
        }
      >
        {revoke.isError ? <ErrorState error={revoke.error} /> : null}
        <p className="text-body text-secondary">{revokingUserId}</p>
      </Dialog>
    </>
  );
}
