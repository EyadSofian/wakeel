// The dialogs that name a new Bridge key and revoke one.
import { Button, Dialog, Field, Input } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { useState } from "react";
import { type ConnectionKey, useRevokeConnectionKey } from "../../../api/connections";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import type { Ids } from "./shared";

export function NameKeyDialog({
  open,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  pending: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const errors = fieldErrors(error);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setName("");
          onClose();
        }
      }}
      title={t("connections.keys.new")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("connections.cancel")}
          </Button>
          <Button type="submit" form="key-form" variant="primary" size="large" disabled={pending}>
            {t("connections.keys.create")}
          </Button>
        </>
      }
    >
      <form
        id="key-form"
        className="flex flex-col gap-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(name);
        }}
      >
        {error && Object.keys(errors).length === 0 ? <ProblemBanner error={error} /> : null}
        <Field label={t("connections.field.name")} help={t("connections.keys.name.help")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}

export function RevokeKeyDialog({
  apiKey,
  onClose,
  ...ids
}: Ids & { apiKey: ConnectionKey | undefined; onClose: () => void }) {
  const t = useT();
  const revoke = useRevokeConnectionKey(ids.workspaceId, ids.botId, ids.connectionId);
  return (
    <Dialog
      open={apiKey !== undefined}
      onOpenChange={(o) => {
        if (!o) {
          revoke.reset();
          onClose();
        }
      }}
      title={t("connections.keys.revoke.title", { name: apiKey?.name ?? "" })}
      description={t("connections.keys.revoke.description")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("connections.cancel")}
          </Button>
          <Button
            variant="danger"
            size="large"
            disabled={revoke.isPending}
            onClick={() => apiKey && revoke.mutate(apiKey.id, { onSuccess: onClose })}
          >
            {t("connections.keys.revoke.confirm")}
          </Button>
        </>
      }
    >
      {revoke.isError ? (
        <ProblemBanner error={revoke.error} />
      ) : (
        <span className="sr-only">{t("connections.keys.revoke.sr")}</span>
      )}
    </Dialog>
  );
}
