import type { ModelSummary } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Field, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useEffect, useState } from "react";
import { fieldErrors } from "../../../api/client";
import { useModelDefaults, useModels } from "../../../api/models";
import { useWorkspace } from "../../../api/queries";
import { useLocale, useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { SettingsLayout } from "../../workspace/SettingsLayout";
import { ModelPicker, providerLabel, TIER_PLANS, unavailableReasonKey } from "./ModelPicker";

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
      <div className="flex flex-col gap-10">
        {workspace.isError ? (
          <div>
            <ProblemBanner error={workspace.error} />
          </div>
        ) : (
          <>
            <Defaults workspaceId={workspaceId} canEdit={canDefaults} />
            <Included workspaceId={workspaceId} />
          </>
        )}
      </div>
    </SettingsLayout>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-5" aria-label={title}>
      <div className="flex flex-col gap-1">
        <h2 className="text-title text-primary">{title}</h2>
        <p className="text-body text-secondary">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** The chat models, most capable last, with whether the plan includes each and which plan does. */
function Included({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const models = useModels(workspaceId);
  const chat = (models.data ?? []).filter((m) => m.kind === "chat");
  return (
    <Section title={t("workspace.settings.tab.models")} description={t("workspace.models.description")}>
      {models.isError ? (
        <ProblemBanner error={models.error} />
      ) : !models.isPending && chat.length === 0 ? (
        <EmptyState title={t("workspace.models.empty.title")} detail={t("workspace.models.empty.detail")} />
      ) : (
        <Table label={t("workspace.settings.tab.models")}>
          <THead>
            <tr>
              <Th>{t("workspace.models.col.model")}</Th>
              <Th>{t("workspace.models.col.provider")}</Th>
              <Th>{t("workspace.models.col.context")}</Th>
              <Th>{t("workspace.models.col.includedOn")}</Th>
              <Th>{t("workspace.models.col.status")}</Th>
            </tr>
          </THead>
          <tbody>
            {models.isPending
              ? [0, 1, 2, 3, 4].map((i) => (
                  <Tr key={i} aria-hidden="true">
                    {[0, 1, 2, 3, 4].map((c) => (
                      <Td key={c}>
                        <Skeleton className="h-3 w-12" />
                      </Td>
                    ))}
                  </Tr>
                ))
              : chat.map((m) => <ModelRow key={m.id} model={m} />)}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

function ModelRow({ model: m }: { model: ModelSummary }) {
  const { t, formatNumber } = useLocale();
  const reason = unavailableReasonKey(m);
  return (
    <Tr>
      <Td>
        <code dir="ltr" className="font-mono text-code-small text-primary">
          {m.id}
        </code>
      </Td>
      <Td className="text-secondary">{providerLabel(m.provider, t)}</Td>
      <Td className="text-secondary">
        {t("workspace.models.tokens", { size: formatNumber(m.contextWindow, { notation: "compact" }) })}
      </Td>
      <Td className="text-secondary">{t(TIER_PLANS[m.tier])}</Td>
      <Td>
        {reason === undefined ? (
          <Badge tone="success">{t("workspace.models.included")}</Badge>
        ) : m.inPlan ? (
          <Badge tone="warning">{t("workspace.models.unavailable")}</Badge>
        ) : (
          <Badge>{t("workspace.models.needs", { plan: t(reason) })}</Badge>
        )}
      </Td>
    </Tr>
  );
}

function Defaults({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const t = useT();
  const workspace = useWorkspace(workspaceId);
  const models = useModels(workspaceId);
  const save = useModelDefaults(workspaceId);
  const settings = workspace.data?.settings as
    | { defaultModel?: string; utilityModel?: string; rerankModel?: string }
    | undefined;
  const [defaultModel, setDefault] = useState<string | null>(null);
  const [utilityModel, setUtility] = useState<string | null>(null);
  const [rerankModel, setRerank] = useState<string | null>(null);
  const errors = fieldErrors(save.error);
  useEffect(() => {
    setDefault(settings?.defaultModel ?? null);
    setUtility(settings?.utilityModel ?? null);
    setRerank(settings?.rerankModel ?? null);
  }, [settings?.defaultModel, settings?.utilityModel, settings?.rerankModel]);

  // Nothing to choose from: the Models section below says why, and a Save button would do nothing.
  if (models.data?.length === 0) return null;

  return (
    <Section title={t("workspace.models.defaults.title")} description={t("workspace.models.defaults.description")}>
      {models.isError ? <ProblemBanner error={models.error} /> : null}
      {save.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={save.error} /> : null}
      {models.isPending ? (
        <div className="flex max-w-inspector-max flex-col gap-6" aria-hidden="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : models.data ? (
        <form
          className="flex max-w-inspector-max flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ defaultModel, utilityModel, rerankModel });
          }}
        >
          <Field
            label={t("workspace.models.default")}
            help={t("workspace.models.defaultHelp")}
            error={errors["defaultModel"]}
          >
            {(p) => (
              <ModelPicker
                {...p}
                models={models.data}
                value={defaultModel}
                onValueChange={setDefault}
                disabled={!canEdit}
                allowNone={t("workspace.models.none")}
              />
            )}
          </Field>
          <Field
            label={t("workspace.models.utility")}
            help={t("workspace.models.utilityHelp")}
            error={errors["utilityModel"]}
          >
            {(p) => (
              <ModelPicker
                {...p}
                models={models.data}
                value={utilityModel}
                onValueChange={setUtility}
                disabled={!canEdit}
                allowNone={t("workspace.models.none")}
              />
            )}
          </Field>
          <Field
            label={t("workspace.models.rerank")}
            help={t("workspace.models.rerankHelp")}
            error={errors["rerankModel"]}
          >
            {(p) => (
              <ModelPicker
                {...p}
                kind="rerank"
                models={models.data}
                value={rerankModel}
                onValueChange={setRerank}
                disabled={!canEdit}
                allowNone={t("workspace.models.none")}
              />
            )}
          </Field>
          {canEdit ? (
            <div>
              <Button type="submit" variant="primary" disabled={save.isPending}>
                {t("workspace.models.save")}
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}
    </Section>
  );
}
