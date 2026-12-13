import type { ModelSummary } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Field, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useEffect, useState } from "react";
import { fieldErrors } from "../../../api/client";
import { useModelDefaults, useModels } from "../../../api/models";
import { useWorkspace } from "../../../api/queries";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { SettingsLayout } from "../../workspace/SettingsLayout";
import { ModelPicker, PROVIDER_LABELS, TIER_PLANS, unavailableReason } from "./ModelPicker";

const contextFormat = new Intl.NumberFormat("en", { notation: "compact" });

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
  const models = useModels(workspaceId);
  const chat = (models.data ?? []).filter((m) => m.kind === "chat");
  return (
    <Section
      title="Models"
      description="Wakeelk provides every model and pays the provider. There are no keys to add: your plan decides which models your agents can use. Knowledge search is included on every plan."
    >
      {models.isError ? (
        <ProblemBanner error={models.error} />
      ) : !models.isPending && chat.length === 0 ? (
        <EmptyState
          title="No models are listed yet"
          detail="This usually clears in a few minutes. Contact support if it does not."
        />
      ) : (
        <Table label="Models">
          <THead>
            <tr>
              <Th>Model</Th>
              <Th>Provider</Th>
              <Th>Context</Th>
              <Th>Included on</Th>
              <Th>Status</Th>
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
  const reason = unavailableReason(m);
  return (
    <Tr>
      <Td>
        <code dir="ltr" className="font-mono text-code-small text-primary">
          {m.id}
        </code>
      </Td>
      <Td className="text-secondary">{PROVIDER_LABELS[m.provider]}</Td>
      <Td className="text-secondary">{contextFormat.format(m.contextWindow)} tokens</Td>
      <Td className="text-secondary">{TIER_PLANS[m.tier]}</Td>
      <Td>
        {reason === undefined ? (
          <Badge tone="success">Included</Badge>
        ) : m.inPlan ? (
          <Badge tone="warning">Not available right now</Badge>
        ) : (
          <Badge>Needs the {reason}</Badge>
        )}
      </Td>
    </Tr>
  );
}

function Defaults({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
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
    <Section
      title="Defaults"
      description="The models your agents use unless they choose one. Models outside your plan are listed but cannot be chosen."
    >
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
            label="Default model"
            help="New agents write their replies with this model."
            error={errors["defaultModel"]}
          >
            {(p) => (
              <ModelPicker
                {...p}
                models={models.data}
                value={defaultModel}
                onValueChange={setDefault}
                disabled={!canEdit}
                allowNone="None"
              />
            )}
          </Field>
          <Field
            label="Utility model"
            help="Used for handoff summaries and conversation summaries."
            error={errors["utilityModel"]}
          >
            {(p) => (
              <ModelPicker
                {...p}
                models={models.data}
                value={utilityModel}
                onValueChange={setUtility}
                disabled={!canEdit}
                allowNone="None"
              />
            )}
          </Field>
          <Field
            label="Rerank model"
            help="Ranks knowledge passages after hybrid search."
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
                allowNone="None"
              />
            )}
          </Field>
          {canEdit ? (
            <div>
              <Button type="submit" variant="primary" disabled={save.isPending}>
                Save defaults
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}
    </Section>
  );
}
