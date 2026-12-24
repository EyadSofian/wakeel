import type { Channel } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Skeleton } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { useSyncTemplates, useTemplates } from "../../api/inbox-files";
import { useLocale } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useFilesT } from "./files-copy";
import { TemplateList } from "./TemplateDialog";
import "../../styles/inbox-files.css";

/** A WhatsApp number's templates: the account they belong to, the list, and updating it. */
export function ChannelTemplates({
  workspaceId,
  channel,
  onClose,
}: {
  workspaceId: string;
  channel: Channel;
  onClose: () => void;
}) {
  const f = useFilesT();
  const { locale } = useLocale();
  const list = useTemplates(workspaceId, channel.id);
  const sync = useSyncTemplates(workspaceId, channel);
  const saved = channel.settings["businessAccountId"];
  const [account, setAccount] = useState(typeof saved === "string" ? saved : "");
  const synced = list.data?.[0]?.syncedAt;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (account.trim()) sync.mutate(account.trim());
  };
  return (
    <Dialog
      open
      scrollBody
      onOpenChange={(open) => !open && onClose()}
      title={f("templates.manage")}
      description={f("templates.manage.about")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {f("templates.close")}
          </Button>
          <Button
            type="submit"
            form="channel-templates"
            variant="primary"
            size="large"
            disabled={!account.trim() || sync.isPending}
          >
            {f("templates.sync")}
          </Button>
        </>
      }
    >
      <form id="channel-templates" className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {sync.isError ? <ProblemBanner error={sync.error} /> : null}
        <Field label={f("templates.account")} help={f("templates.accountHelp")}>
          {(p) => (
            <Input
              {...p}
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              value={account}
              onChange={(e) => setAccount(e.target.value)}
            />
          )}
        </Field>
        {list.isPending || sync.isPending ? (
          <div className="flex flex-col gap-4" role="status" aria-label={f("templates.loading")}>
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : list.isError ? (
          <ProblemBanner error={list.error} />
        ) : (
          <>
            <p className="text-small text-secondary" role="status">
              {synced
                ? f("templates.synced", {
                    time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
                      new Date(synced),
                    ),
                  })
                : f("templates.never")}
            </p>
            {list.data.length > 0 ? <TemplateList templates={list.data} /> : null}
          </>
        )}
      </form>
    </Dialog>
  );
}
