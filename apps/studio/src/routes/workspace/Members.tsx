import {
  MEMBER_ACCESS,
  type MemberAccess,
  type MemberResponse,
  WORKSPACE_ROLES,
  type WorkspaceRole,
} from "@wakeel/contracts/browser";
import { Badge, Button, Dialog, Field, Input, initials, Select, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Mail, ShieldCheck, UserPlus, Users } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  useInvitations,
  useInvite,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
  useSession,
  useUpdateMember,
  useWorkspace,
} from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { SetCard, Tally } from "./parts";
import { ACCESS_LABELS, ROLE_LABELS, SettingsLayout } from "./SettingsLayout";

/** Settings → Members (design system §5.13): table, invite, role select. */
export function Members({ workspaceId }: { workspaceId: string }) {
  const { t, formatDate } = useLocale();
  const s = useSettingsT();
  const date = (iso: string | Date) => formatDate(new Date(iso), { dateStyle: "medium" });
  const workspace = useWorkspace(workspaceId);
  const session = useSession();
  const can = (p: string) => workspace.data?.permissions.includes(p) ?? false;
  const members = useMembers(workspaceId);
  const invitations = useInvitations(workspaceId, can("member.invite"));
  const update = useUpdateMember(workspaceId);
  const revoke = useRevokeInvitation(workspaceId);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removing, setRemoving] = useState<MemberResponse | undefined>();
  const workspaceName = workspace.data?.name ?? "";

  return (
    <SettingsLayout
      workspaceId={workspaceId}
      tab="members"
      actions={
        can("member.invite") ? (
          <Button
            variant="primary"
            icon={<UserPlus className="size-icon" strokeWidth={1.5} aria-hidden="true" />}
            onClick={() => setInviteOpen(true)}
          >
            {t("workspace.members.invite")}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-8">
        {members.isError ? null : (
          <Tally
            loading={members.isPending}
            items={[
              { id: "all", icon: <Users />, label: s("members.stat.all"), value: members.data?.length ?? 0 },
              {
                id: "admins",
                icon: <ShieldCheck />,
                label: s("members.stat.admins"),
                value: (members.data ?? []).filter((m) => m.role === "owner" || m.role === "admin").length,
              },
              ...(can("member.invite")
                ? [
                    {
                      id: "pending",
                      icon: <Mail />,
                      label: t("workspace.members.pending"),
                      value: invitations.data?.length ?? 0,
                    },
                  ]
                : []),
            ]}
          />
        )}
        {update.isError ? (
          <div>
            <ProblemBanner error={update.error} />
          </div>
        ) : null}
        {members.isError ? (
          <div>
            <ProblemBanner error={members.error} />
          </div>
        ) : (
          <SetCard
            title={s("members.people")}
            about={s("members.people.about")}
            icon={<Users />}
            flush
            busy={members.isPending}
          >
            <Table stack label={t("workspace.settings.tab.members")}>
              <THead>
                <tr>
                  <Th>{t("workspace.col.name")}</Th>
                  <Th>{t("workspace.col.role")}</Th>
                  <Th>{t("workspace.members.col.access")}</Th>
                  <Th className="wk-set-late">{t("workspace.members.col.joined")}</Th>
                  <Th>
                    <span className="sr-only">{t("workspace.col.actions")}</span>
                  </Th>
                </tr>
              </THead>
              <tbody>
                {members.isPending
                  ? [0, 1, 2].map((i) => (
                      <Tr key={i} aria-hidden="true">
                        {[0, 1, 2, 3, 4].map((c) => (
                          <Td key={c}>
                            <Skeleton className="h-3 w-12" />
                          </Td>
                        ))}
                      </Tr>
                    ))
                  : (members.data ?? []).map((m) => (
                      <Tr key={m.id}>
                        <Td className="max-w-node-compact">
                          <Person
                            name={m.name}
                            line={m.email}
                            you={m.userId === session.data?.user.id ? s("members.you") : undefined}
                          />
                        </Td>
                        <Td>
                          {can("member.update_role") ? (
                            <Select
                              aria-label={t("workspace.members.roleOf", { name: m.name })}
                              className="w-widget-min"
                              value={m.role}
                              disabled={update.isPending}
                              onChange={(e) => update.mutate({ memberId: m.id, role: e.target.value as WorkspaceRole })}
                            >
                              {WORKSPACE_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {t(ROLE_LABELS[r])}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <span className="text-secondary">{t(ROLE_LABELS[m.role])}</span>
                          )}
                        </Td>
                        <Td>
                          {can("member.update_role") && m.role !== "owner" && m.userId !== session.data?.user.id ? (
                            <Select
                              aria-label={t("workspace.members.accessOf", { name: m.name })}
                              className="w-widget-min"
                              value={m.access}
                              disabled={update.isPending}
                              onChange={(e) =>
                                update.mutate({ memberId: m.id, access: e.target.value as MemberAccess })
                              }
                            >
                              <AccessOptions />
                            </Select>
                          ) : (
                            <span className="text-secondary">{t(ACCESS_LABELS[m.access])}</span>
                          )}
                        </Td>
                        <Td className="wk-set-late text-secondary">{date(m.createdAt)}</Td>
                        <Td className="text-end">
                          {can("member.remove") && m.userId !== session.data?.user.id ? (
                            <Button variant="ghost" size="compact" onClick={() => setRemoving(m)}>
                              {t("workspace.members.remove")}
                            </Button>
                          ) : null}
                        </Td>
                      </Tr>
                    ))}
              </tbody>
            </Table>
          </SetCard>
        )}

        {can("member.invite") ? (
          <SetCard
            title={t("workspace.members.pending")}
            about={s("members.pending.about")}
            icon={<Mail />}
            flush={(invitations.data?.length ?? 0) > 0}
            busy={invitations.isPending}
          >
            {invitations.isError ? (
              <div>
                <ProblemBanner error={invitations.error} />
              </div>
            ) : invitations.data && invitations.data.length === 0 ? (
              <p className="text-body text-secondary">{t("workspace.members.noPending")}</p>
            ) : (
              <Table stack label={t("workspace.members.pending")}>
                <THead>
                  <tr>
                    <Th>{t("workspace.col.email")}</Th>
                    <Th>{t("workspace.col.role")}</Th>
                    <Th>{t("workspace.members.col.access")}</Th>
                    <Th>{t("workspace.members.col.expires")}</Th>
                    <Th>
                      <span className="sr-only">{t("workspace.col.actions")}</span>
                    </Th>
                  </tr>
                </THead>
                <tbody>
                  {(invitations.data ?? []).map((i) => (
                    <Tr key={i.id}>
                      <Td>
                        <Person name={i.email} />
                      </Td>
                      <Td className="text-secondary">{t(ROLE_LABELS[i.role])}</Td>
                      <Td className="text-secondary">{t(ACCESS_LABELS[i.access])}</Td>
                      <Td className="text-secondary">{date(i.expiresAt)}</Td>
                      <Td className="text-end">
                        <Button
                          variant="ghost"
                          size="compact"
                          disabled={revoke.isPending}
                          onClick={() => revoke.mutate(i.id)}
                        >
                          {t("workspace.revoke")}
                        </Button>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </SetCard>
        ) : null}
      </div>

      <InviteDialog workspaceId={workspaceId} open={inviteOpen} onOpenChange={setInviteOpen} />
      <RemoveDialog
        workspaceId={workspaceId}
        workspaceName={workspaceName}
        member={removing}
        onClose={() => setRemoving(undefined)}
      />
    </SettingsLayout>
  );
}

/** A person: their initials, their name, and one line that tells two of the same name apart. */
function Person({ name, line, you }: { name: string; line?: string; you?: string | undefined }) {
  return (
    <span className="wk-who">
      <span className="wk-monogram wk-monogram--round" data-tone={you ? "you" : undefined} aria-hidden="true">
        <bdi>{initials(name)}</bdi>
      </span>
      <span className="min-w-0">
        <span className="wk-who__name wk-who__name--row">
          <bdi title={name}>{name}</bdi>
          {you ? <Badge>{you}</Badge> : null}
        </span>
        {line ? (
          <span className="wk-who__line">
            <bdi dir="ltr" title={line}>
              {line}
            </bdi>
          </span>
        ) : null}
      </span>
    </span>
  );
}

function AccessOptions() {
  const t = useT();
  return MEMBER_ACCESS.map((a) => (
    <option key={a} value={a}>
      {t(ACCESS_LABELS[a])}
    </option>
  ));
}

/** What a role usually needs: staff who answer customers work in Desk, the rest in both. */
const usualAccess = (role: WorkspaceRole): MemberAccess => (role === "agent" ? "desk" : "all");

function InviteDialog({
  workspaceId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const t = useT();
  const invite = useInvite(workspaceId);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WorkspaceRole>("builder");
  const [access, setAccess] = useState<MemberAccess>("all");
  const chooseRole = (next: WorkspaceRole) => {
    setRole(next);
    setAccess(usualAccess(next));
  };
  const errors = fieldErrors(invite.error);
  const link = invite.data?.acceptUrl;

  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) {
      invite.reset();
      setEmail("");
      chooseRole("builder");
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    invite.mutate({ email, role, access });
  };

  if (link !== undefined) {
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        title={t("workspace.members.share.title")}
        description={t("workspace.members.share.description")}
        footer={
          <Button variant="primary" size="large" onClick={() => close(false)}>
            {t("workspace.done")}
          </Button>
        }
      >
        <Field label={t("workspace.members.share.link")}>
          {(p) => (
            <Input
              {...p}
              readOnly
              dir="ltr"
              className="font-mono"
              value={link}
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
      title={t("workspace.members.invite")}
      footer={
        <>
          <Button size="large" onClick={() => close(false)}>
            {t("workspace.cancel")}
          </Button>
          <Button type="submit" form="invite-form" variant="primary" size="large" disabled={invite.isPending}>
            {t("workspace.members.invite")}
          </Button>
        </>
      }
    >
      <form id="invite-form" className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {invite.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={invite.error} /> : null}
        <Field label={t("workspace.col.email")} error={errors["email"]}>
          {(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label={t("workspace.col.role")} help={t("workspace.members.roleHelp")}>
          {(p) => (
            <Select {...p} value={role} onChange={(e) => chooseRole(e.target.value as WorkspaceRole)}>
              {WORKSPACE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(ROLE_LABELS[r])}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("workspace.members.col.access")} help={t("workspace.members.accessHelp")}>
          {(p) => (
            <Select
              {...p}
              value={access}
              disabled={role === "owner"}
              onChange={(e) => setAccess(e.target.value as MemberAccess)}
            >
              <AccessOptions />
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function RemoveDialog({
  workspaceId,
  workspaceName,
  member,
  onClose,
}: {
  workspaceId: string;
  workspaceName: string;
  member: MemberResponse | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const remove = useRemoveMember(workspaceId);
  return (
    <Dialog
      open={member !== undefined}
      onOpenChange={(o) => {
        if (!o) {
          remove.reset();
          onClose();
        }
      }}
      title={t("workspace.members.remove.title", { name: member?.name ?? "", workspace: workspaceName })}
      description={t("workspace.members.remove.description")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("workspace.cancel")}
          </Button>
          <Button
            variant="danger"
            size="large"
            disabled={remove.isPending}
            onClick={() => member && remove.mutate(member.id, { onSuccess: onClose })}
          >
            {t("workspace.members.remove.confirm")}
          </Button>
        </>
      }
    >
      {remove.isError ? (
        <ProblemBanner error={remove.error} />
      ) : (
        <span className="sr-only">{t("workspace.members.remove.sr")}</span>
      )}
    </Dialog>
  );
}
