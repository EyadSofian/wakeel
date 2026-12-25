import { Badge, Field, Input, Monogram, Skeleton } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Building2, Code2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useQuota, useUpdateWorkspace, useWorkspace } from "../../api/queries";
import { useLocale } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { planLabel } from "../../shell/Sidebar";
import { CopyBox, SetCard } from "./parts";
import { ROLE_LABELS, SettingsLayout } from "./SettingsLayout";

/** Settings → General: the workspace's name and address. Only owners and admins may change them. */
export function General({ workspaceId }: { workspaceId: string }) {
  const { t, formatDate } = useLocale();
  const s = useSettingsT();
  const workspace = useWorkspace(workspaceId);
  const quota = useQuota(workspaceId);
  const update = useUpdateWorkspace(workspaceId);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [saved, setSaved] = useState(false);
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
      {workspace.data ? (
        <section className="wk-set wk-identity" aria-labelledby="workspace-name">
          <div className="wk-set__body">
            <div className="wk-who">
              <Monogram name={workspace.data.name} />
              <div className="min-w-0">
                <p id="workspace-name" className="wk-identity__name">
                  <bdi>{workspace.data.name}</bdi>
                </p>
                <span className="wk-who__line">
                  <bdi dir="ltr">{workspace.data.slug}</bdi>
                </span>
              </div>
            </div>
          </div>
          <dl className="wk-factrow">
            <div>
              <dt>{s("settings.fact.plan")}</dt>
              <dd>{planLabel(quota.data?.planKey ?? workspace.data.plan, t) || "—"}</dd>
            </div>
            {workspace.data.role ? (
              <div>
                <dt>{s("settings.fact.role")}</dt>
                <dd>{t(ROLE_LABELS[workspace.data.role])}</dd>
              </div>
            ) : null}
            <div>
              <dt>{s("settings.fact.created")}</dt>
              <dd>{formatDate(new Date(workspace.data.createdAt), { dateStyle: "medium" })}</dd>
            </div>
          </dl>
        </section>
      ) : null}
      <SetCard
        title={s("settings.profile")}
        about={s("settings.profile.about")}
        icon={<Building2 />}
        busy={workspace.isPending}
        actions={saved && !update.isPending ? <Badge tone="success">{t("workspace.general.saved")}</Badge> : null}
        foot={
          workspace.data ? (
            <p role="status">
              {canEdit
                ? t(
                    update.isPending
                      ? "workspace.general.saving"
                      : saved
                        ? "workspace.general.saved"
                        : "workspace.general.autosave",
                  )
                : t("workspace.general.readOnly")}
            </p>
          ) : null
        }
      >
        {workspace.isPending ? (
          <div className="wk-set__fields" aria-hidden="true">
            <Skeleton className="h-control-lg w-full" />
            <Skeleton className="h-control-lg w-full" />
          </div>
        ) : workspace.data ? (
          <div className="wk-set__fields">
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
                  value={slug}
                  disabled={!canEdit}
                  onChange={(e) => setSlug(e.target.value)}
                  onBlur={() => save("slug", slug)}
                  onKeyDown={onEnter}
                />
              )}
            </Field>
          </div>
        ) : null}
      </SetCard>
      {workspace.data ? (
        <SetCard title={s("settings.identity")} about={s("settings.identity.about")} icon={<Code2 />}>
          <CopyBox text={workspaceId} />
        </SetCard>
      ) : null}
    </SettingsLayout>
  );
}
