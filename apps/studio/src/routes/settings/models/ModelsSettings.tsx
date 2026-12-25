import type { ModelSummary } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Skeleton } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import {
  ArrowDownWideNarrow,
  Braces,
  Eye,
  FileText,
  type LucideIcon,
  MessageSquareText,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useModelDefaults, useModels } from "../../../api/models";
import { useWorkspace } from "../../../api/queries";
import { type MessageKey, useLocale, useT } from "../../../i18n";
import { useSettingsT } from "../../../i18n/settings-copy";
import { Logo } from "../../../shell/Logo";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { SetCard } from "../../workspace/parts";
import { SettingsLayout } from "../../workspace/SettingsLayout";
import { ModelPicker, providerLabel, TIER_PLANS, unavailableReasonKey } from "./ModelPicker";
import { byProvider, modelLogo, modelName, providerLogo } from "./model-look";

const CAPABILITIES = [
  { id: "vision", icon: Eye },
  { id: "caching", icon: Zap },
  { id: "structuredOutput", icon: Braces },
] as const satisfies readonly { id: keyof ModelSummary["capabilities"]; icon: LucideIcon }[];

/**
 * Settings → Models (task 6.2, ADR-088). Wakeelk provides every model and pays the provider, so
 * there are no keys here: the workspace sees which models its plan includes and picks its defaults.
 * Everyone can see the list; owners and admins change the defaults.
 */
export function ModelsSettings({ workspaceId }: { workspaceId: string }) {
  const workspace = useWorkspace(workspaceId);
  const canDefaults = workspace.data?.permissions.includes("workspace.update") ?? false;
  return (
    <SettingsLayout workspaceId={workspaceId} tab="models">
      {workspace.isError ? (
        <ProblemBanner error={workspace.error} />
      ) : (
        <>
          <Defaults workspaceId={workspaceId} canEdit={canDefaults} />
          <Included workspaceId={workspaceId} />
        </>
      )}
    </SettingsLayout>
  );
}

/** The chat models under the company that makes each, with whether the plan includes it and which plan does. */
function Included({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const s = useSettingsT();
  const models = useModels(workspaceId);
  const settings = useWorkspace(workspaceId).data?.settings as { defaultModel?: string } | undefined;
  const chat = (models.data ?? []).filter((m) => m.kind === "chat");
  if (models.isError) return <ProblemBanner error={models.error} />;
  if (models.isPending)
    return (
      <SetCard title={t("workspace.settings.tab.models")} about={t("workspace.models.description")} busy>
        <div className="flex flex-col gap-4" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      </SetCard>
    );
  if (chat.length === 0)
    return (
      <div className="wk-dashboard-table">
        <EmptyState title={t("workspace.models.empty.title")} detail={t("workspace.models.empty.detail")} />
      </div>
    );
  return byProvider(chat).map((g) => (
    <SetCard
      key={g.provider}
      title={providerLabel(g.provider, t)}
      about={s("models.count", { count: g.models.length })}
      mark={<Logo id={providerLogo(g.provider)} />}
      flush
    >
      <ul aria-label={providerLabel(g.provider, t)}>
        {g.models.map((m) => (
          <ModelRow key={m.id} model={m} isDefault={m.id === settings?.defaultModel} />
        ))}
      </ul>
    </SetCard>
  ));
}

function ModelRow({ model: m, isDefault }: { model: ModelSummary; isDefault: boolean }) {
  const { t, formatNumber } = useLocale();
  const s = useSettingsT();
  const reason = unavailableReasonKey(m);
  return (
    <li className="wk-mrow wk-draws" data-locked={reason !== undefined || undefined}>
      <div className="wk-who">
        <Logo id={modelLogo(m)} />
        <div className="min-w-0">
          <h3 className="wk-who__name">
            <bdi dir="ltr">{modelName(m.id)}</bdi>
          </h3>
          <span className="wk-who__line">
            {t("workspace.models.tokens", { size: formatNumber(m.contextWindow, { notation: "compact" }) })}
            {isDefault ? (
              <>
                {" · "}
                <strong className="font-medium text-primary">{s("models.isDefault")}</strong>
              </>
            ) : null}
          </span>
        </div>
      </div>
      <ul className="wk-mrow__can">
        {CAPABILITIES.filter((c) => m.capabilities[c.id]).map(({ id, icon: Glyph }) => (
          <li key={id} title={s(`models.can.${id}`)}>
            <Glyph aria-hidden="true" />
            <span>{s(`models.can.${id}`)}</span>
          </li>
        ))}
      </ul>
      <span className="wk-mrow__plan">{t(TIER_PLANS[m.tier])}</span>
      <span className="wk-mrow__state">
        {reason === undefined ? (
          <Badge tone="success">{t("workspace.models.included")}</Badge>
        ) : m.inPlan ? (
          <Badge tone="warning">{t("workspace.models.unavailable")}</Badge>
        ) : (
          <Badge>{t("workspace.models.needs", { plan: t(reason) })}</Badge>
        )}
      </span>
    </li>
  );
}

const ROLES = [
  {
    id: "defaultModel",
    icon: MessageSquareText,
    label: "workspace.models.default",
    help: "workspace.models.defaultHelp",
  },
  { id: "utilityModel", icon: FileText, label: "workspace.models.utility", help: "workspace.models.utilityHelp" },
  {
    id: "rerankModel",
    icon: ArrowDownWideNarrow,
    label: "workspace.models.rerank",
    help: "workspace.models.rerankHelp",
    kind: "rerank",
  },
] as const satisfies readonly {
  id: string;
  icon: LucideIcon;
  label: MessageKey;
  help: MessageKey;
  kind?: ModelSummary["kind"];
}[];

type Chosen = Record<(typeof ROLES)[number]["id"], string | null>;

/** What the workspace uses when an agent does not say: one row a job, with the model that does it. */
function Defaults({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const t = useT();
  const workspace = useWorkspace(workspaceId);
  const models = useModels(workspaceId);
  const save = useModelDefaults(workspaceId);
  const settings = workspace.data?.settings as Partial<Chosen> | undefined;
  const [chosen, setChosen] = useState<Chosen>({ defaultModel: null, utilityModel: null, rerankModel: null });
  const errors = fieldErrors(save.error);
  const { defaultModel = null, utilityModel = null, rerankModel = null } = settings ?? {};
  useEffect(() => setChosen({ defaultModel, utilityModel, rerankModel }), [defaultModel, utilityModel, rerankModel]);

  // Nothing to choose from: the list below says why, and a Save button would do nothing.
  if (models.isError || models.data?.length === 0) return null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(chosen);
      }}
    >
      <SetCard
        title={t("workspace.models.defaults.title")}
        about={t("workspace.models.defaults.description")}
        icon={<SlidersHorizontal />}
        flush
        busy={models.isPending}
        foot={
          canEdit ? (
            <Button type="submit" variant="primary" disabled={save.isPending || models.isPending}>
              {t("workspace.models.save")}
            </Button>
          ) : null
        }
      >
        {save.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={save.error} /> : null}
        {ROLES.map((r) => {
          const picked = models.data?.find((m) => m.id === chosen[r.id]);
          return (
            <div key={r.id} className="wk-role wk-draws">
              <div className="wk-who">
                <span className="wk-set__icon" aria-hidden="true">
                  <r.icon />
                </span>
                <div className="min-w-0">
                  <label htmlFor={`model-${r.id}`} className="wk-who__name">
                    {t(r.label)}
                  </label>
                  <p id={`model-${r.id}-help`} className="wk-hub__about">
                    {t(r.help)}
                  </p>
                </div>
              </div>
              {models.data ? (
                <div className="wk-role__pick">
                  {picked ? (
                    <Logo id={modelLogo(picked)} />
                  ) : (
                    <span className="wk-mark wk-mark--md" aria-hidden="true">
                      <Sparkles strokeWidth={1.75} />
                    </span>
                  )}
                  <ModelPicker
                    id={`model-${r.id}`}
                    aria-describedby={`model-${r.id}-help`}
                    aria-invalid={errors[r.id] ? true : undefined}
                    {...("kind" in r ? { kind: r.kind } : {})}
                    models={models.data}
                    value={chosen[r.id]}
                    onValueChange={(id) => setChosen((c) => ({ ...c, [r.id]: id }))}
                    disabled={!canEdit}
                    allowNone={t("workspace.models.none")}
                  />
                  {errors[r.id] ? (
                    <p role="alert" className="col-start-2 text-small text-error">
                      {errors[r.id]}
                    </p>
                  ) : null}
                </div>
              ) : (
                <Skeleton className="h-control-lg w-full" />
              )}
            </div>
          );
        })}
      </SetCard>
    </form>
  );
}
