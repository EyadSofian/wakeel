import type { AgentSpecInput } from "@wakeel/contracts/browser";
import { Button, Field, Input, Select, Switch, Textarea } from "@wakeel/ui";
import { BellRing, Hourglass, Plus } from "lucide-react";
import { useState } from "react";
import { useIntegrations } from "../../api/integrations";
import { useT } from "../../i18n";
import { ConnectIntegrationDialog } from "../../routes/workspace/ConnectIntegrationDialog";
import { type Edit, Section, useIssue } from "./parts";

const WAIT_MINUTES = [5, 10, 15, 30, 60, 120, 240, 720, 1440];

/** ADR-130 §3: which e-mails the team gets about this agent's conversations. */
export function AlertFields({
  workspaceId,
  candidate,
  edit,
}: {
  workspaceId: string;
  candidate: AgentSpecInput;
  edit: Edit;
}) {
  const t = useT();
  const integrations = useIntegrations(workspaceId);
  const [connecting, setConnecting] = useState(false);
  const connectionIssue = useIssue("alerts.connectionId");
  const toIssue = useIssue("alerts.to");
  const whichIssue = useIssue("alerts.newConversation");
  const mailboxes = (integrations.data?.pages.flatMap((p) => p.data) ?? []).filter((c) => c.provider === "email");
  const { alerts } = candidate;
  type Alerts = NonNullable<AgentSpecInput["alerts"]>;
  const set = (patch: Partial<Alerts>) => edit((c) => (c.alerts ? { ...c, alerts: { ...c.alerts, ...patch } } : c));
  const toggle = (on: boolean) =>
    edit(({ alerts: _off, ...rest }) =>
      on
        ? {
            ...rest,
            alerts: { connectionId: mailboxes[0]?.id ?? "", to: [], newConversation: true, handoff: true } as Alerts,
          }
        : rest,
    );
  return (
    <Section title={t("inspector.alerts.title")} icon={BellRing}>
      <Switch
        label={t("inspector.alerts.on")}
        hint={t("inspector.alerts.help")}
        checked={alerts !== undefined}
        onChange={toggle}
      />
      {alerts ? (
        <>
          <Field label={t("inspector.alerts.mailbox")} error={connectionIssue}>
            {(c) => (
              <div className="flex flex-col gap-2">
                <Select
                  {...c}
                  className="w-full"
                  value={alerts.connectionId}
                  onChange={(e) => set({ connectionId: e.target.value as Alerts["connectionId"] })}
                >
                  <option value="">{t("inspector.alerts.choose")}</option>
                  {mailboxes.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
                <Button
                  className="self-start"
                  variant="ghost"
                  icon={<Plus className="size-icon" aria-hidden="true" />}
                  onClick={() => setConnecting(true)}
                >
                  {t("inspector.alerts.connect")}
                </Button>
              </div>
            )}
          </Field>
          <Field label={t("inspector.alerts.to")} help={t("inspector.alerts.toHelp")} error={toIssue}>
            {(c) => (
              <Textarea
                {...c}
                dir="ltr"
                rows={3}
                value={alerts.to.join("\n")}
                onChange={(e) =>
                  set({
                    to: e.target.value
                      .split(/[\n,،;]/)
                      .map((v) => v.trim())
                      .filter((v, i, all) => v !== "" || i === all.length - 1)
                      .slice(0, 10),
                  })
                }
                onBlur={() => set({ to: alerts.to.filter(Boolean) })}
              />
            )}
          </Field>
          <Switch
            label={t("inspector.alerts.new")}
            checked={alerts.newConversation ?? true}
            onChange={(newConversation) => set({ newConversation })}
          />
          <Switch
            label={t("inspector.alerts.handoff")}
            checked={alerts.handoff ?? true}
            onChange={(handoff) => set({ handoff })}
          />
          {whichIssue ? <p className="text-small text-danger">{whichIssue}</p> : null}
        </>
      ) : null}
      <ConnectIntegrationDialog
        open={connecting}
        workspaceId={workspaceId}
        provider="email"
        onClose={() => setConnecting(false)}
        onCloseAutoFocus={() => undefined}
        onConnected={(connection) => set({ connectionId: connection.id })}
      />
    </Section>
  );
}

/** ADR-130 §4: what happens when the customer stops answering. */
export function FollowUpFields({ candidate, edit }: { candidate: AgentSpecInput; edit: Edit }) {
  const t = useT();
  const { followUp } = candidate;
  type FollowUp = NonNullable<AgentSpecInput["followUp"]>;
  const set = (patch: Partial<FollowUp>) =>
    edit((c) => (c.followUp ? { ...c, followUp: { ...c.followUp, ...patch } } : c));
  const toggle = (on: boolean) =>
    edit(({ followUp: _off, ...rest }) => (on ? { ...rest, followUp: { minutes: 15, message: "", note: "" } } : rest));
  const messageIssue = useIssue("followUp.message");
  const noteIssue = useIssue("followUp.note");
  const waits =
    followUp && !WAIT_MINUTES.includes(followUp.minutes) ? [followUp.minutes, ...WAIT_MINUTES] : WAIT_MINUTES;
  return (
    <Section title={t("inspector.followUp.title")} icon={Hourglass}>
      <Switch
        label={t("inspector.followUp.on")}
        hint={t("inspector.followUp.help")}
        checked={followUp !== undefined}
        onChange={toggle}
      />
      {followUp ? (
        <>
          <Field label={t("inspector.followUp.minutes")}>
            {(c) => (
              <Select
                {...c}
                value={String(followUp.minutes)}
                onChange={(e) => set({ minutes: Number(e.target.value) })}
              >
                {waits.map((n) => (
                  <option key={n} value={n}>
                    {n < 60
                      ? t("inspector.followUp.min", { count: n })
                      : t("inspector.followUp.hours", { count: n / 60 })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label={t("inspector.followUp.message")}
            help={t("inspector.followUp.messageHelp")}
            error={messageIssue}
          >
            {(c) => (
              <Textarea
                {...c}
                dir="auto"
                rows={3}
                value={followUp.message ?? ""}
                onChange={(e) => set({ message: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("inspector.followUp.note")} help={t("inspector.followUp.noteHelp")} error={noteIssue}>
            {(c) => (
              <Input {...c} dir="auto" value={followUp.note ?? ""} onChange={(e) => set({ note: e.target.value })} />
            )}
          </Field>
        </>
      ) : null}
    </Section>
  );
}
