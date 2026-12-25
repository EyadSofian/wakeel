import { Button, Field, Input, Skeleton } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { useEffect, useState } from "react";
import { useUpdateWorkspace, useWorkspace } from "../../api/queries";
import { useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { SettingsLayout } from "./SettingsLayout";

/** Settings → General: the workspace's name and address. Only owners and admins may change them. */
export function General({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const s = useSettingsT();
  const workspace = useWorkspace(workspaceId);
  const update = useUpdateWorkspace(workspaceId);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (workspace.data) {
      setName(workspace.data.name);
      setSlug(workspace.data.slug);
    }
  }, [workspace.data]);
  const canEdit = workspace.data?.permissions.includes("workspace.update") ?? false;
  const errors = fieldErrors(update.error);

  /** Autosave (design system §3.2): a field saves when it loses focus or on Enter, if it changed. */
  const save = (field: "name" | "slug", value: string) => {
    if (!workspace.data || value === workspace.data[field]) return;
    setSaved(false);
    update.mutate({ [field]: value }, { onSuccess: () => setSaved(true) });
  };
  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  return (
    <SettingsLayout workspaceId={workspaceId} tab="general">
      {workspace.isError ? <ProblemBanner error={workspace.error} /> : null}
      {update.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={update.error} /> : null}
      <section className="wk-setting" aria-labelledby="settings-profile">
        <div>
          <h2 id="settings-profile" className="wk-hub__title">
            {s("settings.profile")}
          </h2>
          <p className="wk-hub__about">{s("settings.profile.about")}</p>
        </div>
        {workspace.isPending ? (
          <div className="flex flex-col gap-6" aria-busy="true">
            <Skeleton className="h-control w-full" />
            <Skeleton className="h-control w-full" />
          </div>
        ) : workspace.data ? (
          <div className="flex flex-col gap-6">
            <Field label={t("auth.newWorkspace.name")} error={errors["name"]}>
              {(p) => (
                <Input
                  {...p}
                  dir="auto"
                  value={name}
                  disabled={!canEdit}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => save("name", name)}
                  onKeyDown={onEnter}
                />
              )}
            </Field>
            <Field label={t("auth.newWorkspace.slug")} help={t("auth.newWorkspace.slugHelp")} error={errors["slug"]}>
              {(p) => (
                <Input
                  {...p}
                  dir="ltr"
                  className="font-mono"
                  value={slug}
                  disabled={!canEdit}
                  onChange={(e) => setSlug(e.target.value)}
                  onBlur={() => save("slug", slug)}
                  onKeyDown={onEnter}
                />
              )}
            </Field>
            <p role="status" className="text-small text-secondary">
              {canEdit
                ? update.isPending
                  ? t("workspace.general.saving")
                  : saved
                    ? t("workspace.general.saved")
                    : t("workspace.general.autosave")
                : t("workspace.general.readOnly")}
            </p>
          </div>
        ) : null}
      </section>
      {workspace.data ? (
        <section className="wk-setting" aria-labelledby="settings-identity">
          <div>
            <h2 id="settings-identity" className="wk-hub__title">
              {s("settings.identity")}
            </h2>
            <p className="wk-hub__about">{s("settings.identity.about")}</p>
          </div>
          <div className="flex items-center gap-5">
            <code dir="ltr" className="min-w-0 flex-1 truncate text-code-small text-secondary">
              {workspaceId}
            </code>
            <Button onClick={() => void navigator.clipboard.writeText(workspaceId).then(() => setCopied(true))}>
              {s(copied ? "settings.copied" : "settings.copy")}
            </Button>
          </div>
        </section>
      ) : null}
    </SettingsLayout>
  );
}
