// The Setup tab: the connection's settings form, then its keys, signing secret and code examples.
import type { StudioConnection } from "@wakeel/contracts/browser";
import { Button, Field, Input, Select } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { type FormEvent, useEffect, useState } from "react";
import { useUpdateConnection } from "../../../api/connections";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { TARGET_LABELS } from "../model";
import { EventChecklist } from "../parts";
import { Examples } from "./Examples";
import { Keys } from "./Keys";
import { SigningSecret } from "./SigningSecret";
import { type Ids, Section } from "./shared";

/** Code, not copy: the same in every locale. */
const URL_PLACEHOLDER = "https://";

export function SetupTab({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  return (
    <div className="flex flex-col gap-10">
      <SettingsForm {...ids} connection={c} />
      <Keys {...ids} />
      <SigningSecret {...ids} connection={c} />
      <Examples />
    </div>
  );
}

function SettingsForm({ connection: c, ...ids }: Ids & { connection: StudioConnection }) {
  const t = useT();
  const update = useUpdateConnection(ids.workspaceId, ids.botId, ids.connectionId);
  const [name, setName] = useState(c.name);
  const [target, setTarget] = useState(c.target);
  const [webhookUrl, setWebhookUrl] = useState(c.webhookUrl ?? "");
  const [events, setEvents] = useState<string[]>(c.subscribedEvents);
  const errors = fieldErrors(update.error);
  useEffect(() => {
    setName(c.name);
    setTarget(c.target);
    setWebhookUrl(c.webhookUrl ?? "");
    setEvents(c.subscribedEvents);
  }, [c]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({
      name,
      target,
      webhookUrl: webhookUrl.trim() ? webhookUrl.trim() : null,
      subscribedEvents: events,
    } as Parameters<typeof update.mutate>[0]);
  };
  return (
    <Section title={t("connections.settings.title")} description={t("connections.settings.description")}>
      <form className="flex max-w-inspector-max flex-col gap-6" onSubmit={submit} noValidate>
        {update.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={update.error} /> : null}
        <Field label={t("connections.field.name")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("connections.field.runs")} error={errors["target"]}>
          {(p) => (
            <Select {...p} value={target} onChange={(e) => setTarget(e.target.value as "production" | "draft")}>
              <option value="production">{t(TARGET_LABELS.production)}</option>
              <option value="draft">{t(TARGET_LABELS.draft)}</option>
            </Select>
          )}
        </Field>
        <Field
          label={t("connections.field.webhook")}
          help={t("connections.field.webhook.helpEdit")}
          error={errors["webhookUrl"]}
        >
          {(p) => (
            <Input
              {...p}
              dir="ltr"
              inputMode="url"
              placeholder={URL_PLACEHOLDER}
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
            />
          )}
        </Field>
        <EventChecklist value={events} onChange={setEvents} />
        <div>
          <Button type="submit" variant="primary" disabled={update.isPending}>
            {t("connections.save")}
          </Button>
        </div>
      </form>
    </Section>
  );
}
