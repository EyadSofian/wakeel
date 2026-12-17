import type { Pipeline, StageInput } from "@wakeel/contracts/browser";
import { Badge, Button, Checkbox, Dialog, Field, Input, Select, Skeleton } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  useArchiveCustomField,
  useCreateCustomField,
  useCreateLabel,
  useCreatePipeline,
  useCreateReason,
  useCustomFields,
  useDeleteLabel,
  useLabels,
  useLostReasons,
  usePipelines,
  useSetDefaultPipeline,
  useUpdatePipeline,
  useUpdateReason,
} from "../../api/crm";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";

const BASIC = ["value", "expected_close", "next_step"] as const;
const REQ_KEY = {
  value: "crm.requirement.value",
  expected_close: "crm.requirement.expectedClose",
  next_step: "crm.requirement.nextStep",
} as const;

interface Draft {
  id?: string | undefined;
  name: string;
  nameAr: string;
  requirements: string[];
}

const toDrafts = (p: Pipeline): Draft[] =>
  p.stages
    .filter((s) => s.kind === "open" && !s.archived)
    .map((s) => ({ id: s.id, name: s.name, nameAr: s.nameAr ?? "", requirements: [...s.requirements] }));

/** Pipelines and the lists that go with them (ADR-115 §1, §2): stages and what they require, lost reasons, labels, custom fields. */
export function PipelinesScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const pipelines = usePipelines(workspaceId);
  const [picked, setPicked] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);
  const pipeline =
    pipelines.data?.find((p) => p.id === picked) ?? pipelines.data?.find((p) => p.isDefault) ?? pipelines.data?.[0];
  const setDefault = useSetDefaultPipeline(workspaceId);
  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("crm.pipelines.title")}
          description={t("crm.pipelines.description")}
          actions={
            <Button
              variant="primary"
              icon={<Plus className="size-icon" aria-hidden="true" />}
              onClick={() => setCreating(true)}
            >
              {t("crm.pipelines.new")}
            </Button>
          }
        />
        {pipelines.isError ? <ProblemBanner error={pipelines.error} /> : null}
        {!pipeline ? (
          <Skeleton className="h-9 w-full" />
        ) : (
          <section
            className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-5"
            aria-label={t("crm.pipelines.stages")}
          >
            <div className="flex flex-wrap items-center gap-3">
              {(pipelines.data?.length ?? 0) > 1 ? (
                <Select
                  aria-label={t("crm.deals.pipeline")}
                  value={pipeline.id}
                  onChange={(e) => setPicked(e.target.value)}
                >
                  {pipelines.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              ) : null}
              {pipeline.isDefault ? (
                <Badge tone="success">{t("crm.pipelines.default")}</Badge>
              ) : (
                <Button onClick={() => setDefault.mutate(pipeline.id)} disabled={setDefault.isPending}>
                  {t("crm.pipelines.makeDefault")}
                </Button>
              )}
            </div>
            <StageEditor key={`${pipeline.id}:${pipeline.revision}`} workspaceId={workspaceId} pipeline={pipeline} />
          </section>
        )}
        <ReasonsCard workspaceId={workspaceId} />
        <LabelsCard workspaceId={workspaceId} />
        <FieldsCard workspaceId={workspaceId} />
      </Page>
      <NewPipelineDialog
        workspaceId={workspaceId}
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={setPicked}
      />
    </AppShell>
  );
}

function StageEditor({ workspaceId, pipeline }: { workspaceId: string; pipeline: Pipeline }) {
  const t = useT();
  const update = useUpdatePipeline(workspaceId);
  const [name, setName] = useState(pipeline.name);
  const [drafts, setDrafts] = useState<Draft[]>(() => toDrafts(pipeline));
  const [moves, setMoves] = useState<Record<string, string>>({});
  const errors = fieldErrors(update.error);
  const original = toDrafts(pipeline);
  const removed = original.filter((o) => !drafts.some((d) => d.id === o.id));
  const set = (i: number, patch: Partial<Draft>) =>
    setDrafts((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const swap = (i: number, by: number) =>
    setDrafts((all) => {
      const next = [...all];
      const a = next[i];
      const b = next[i + by];
      if (!a || !b) return all;
      next[i] = b;
      next[i + by] = a;
      return next;
    });
  const save = () =>
    update.mutate({
      pipeline,
      body: {
        name,
        stages: drafts.map(
          (d): StageInput => ({
            ...(d.id ? { id: d.id as never } : {}),
            name: d.name,
            ...(d.nameAr.trim() ? { nameAr: d.nameAr } : {}),
            requirements: d.requirements as never,
          }),
        ),
        retire: removed.flatMap((r) =>
          r.id && moves[r.id] ? [{ stageId: r.id as never, moveOpenDealsTo: moves[r.id] as never }] : [],
        ),
      },
    });
  return (
    <div className="flex flex-col gap-4">
      {update.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={update.error} /> : null}
      <Field label={t("crm.pipelines.name")} error={errors["name"]}>
        {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {drafts.map((d, i) => (
          <li key={d.id ?? `new-${i}`} className="wk-stage-row">
            <div className="flex min-w-0 flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("crm.pipelines.stageName")}>
                  {(p) => <Input {...p} dir="auto" value={d.name} onChange={(e) => set(i, { name: e.target.value })} />}
                </Field>
                <Field label={t("crm.pipelines.stageNameAr")}>
                  {(p) => (
                    <Input {...p} dir="rtl" value={d.nameAr} onChange={(e) => set(i, { nameAr: e.target.value })} />
                  )}
                </Field>
              </div>
              <fieldset className="m-0 flex flex-wrap gap-4 border-0 p-0">
                <legend className="mb-2 text-small text-secondary">{t("crm.pipelines.requires")}</legend>
                {BASIC.map((r) => (
                  <Checkbox
                    key={r}
                    label={t(REQ_KEY[r])}
                    checked={d.requirements.includes(r)}
                    onChange={(on) =>
                      set(i, { requirements: on ? [...d.requirements, r] : d.requirements.filter((x) => x !== r) })
                    }
                  />
                ))}
              </fieldset>
            </div>
            <div className="flex flex-col gap-1">
              <Button
                aria-label={t("crm.pipelines.up")}
                disabled={i === 0}
                onClick={() => swap(i, -1)}
                icon={<ArrowUp className="size-icon" aria-hidden="true" />}
              />
              <Button
                aria-label={t("crm.pipelines.down")}
                disabled={i === drafts.length - 1}
                onClick={() => swap(i, 1)}
                icon={<ArrowDown className="size-icon" aria-hidden="true" />}
              />
              <Button
                aria-label={t("crm.pipelines.remove")}
                disabled={drafts.length === 1}
                onClick={() => setDrafts((all) => all.filter((_, j) => j !== i))}
                icon={<Trash2 className="size-icon" aria-hidden="true" />}
              />
            </div>
          </li>
        ))}
      </ol>
      {removed.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-md bg-subtle p-4">
          <p className="m-0 text-body text-primary">{t("crm.pipelines.moveDeals")}</p>
          {removed.map((r) => (
            <Field key={r.id} label={t("crm.pipelines.moveFrom", { stage: r.name })}>
              {(p) => (
                <Select
                  {...p}
                  value={moves[r.id ?? ""] ?? ""}
                  onChange={(e) => setMoves((m) => ({ ...m, [r.id ?? ""]: e.target.value }))}
                >
                  <option value="">{t("crm.pipelines.moveNone")}</option>
                  {drafts
                    .filter((d) => d.id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
          ))}
        </div>
      ) : null}
      <p className="m-0 text-small text-secondary">{t("crm.pipelines.fixedStages")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<Plus className="size-icon" aria-hidden="true" />}
          disabled={drafts.length >= 20}
          onClick={() => setDrafts((all) => [...all, { name: "", nameAr: "", requirements: [] }])}
        >
          {t("crm.pipelines.addStage")}
        </Button>
        <Button variant="primary" onClick={save} disabled={update.isPending}>
          {t("crm.pipelines.save")}
        </Button>
      </div>
    </div>
  );
}

function NewPipelineDialog({
  workspaceId,
  open,
  onClose,
  onCreated,
}: {
  workspaceId: string;
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const t = useT();
  const create = useCreatePipeline(workspaceId);
  const [name, setName] = useState("");
  const [stages, setStages] = useState("");
  const errors = fieldErrors(create.error);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        name,
        stages: stages
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => ({ name: s, requirements: [] })),
      },
      {
        onSuccess: (p) => {
          onCreated(p.id);
          setName("");
          setStages("");
          onClose();
        },
      },
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("crm.pipelines.new")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("crm.cancel")}
          </Button>
          <Button type="submit" form="pipeline-form" variant="primary" size="large" disabled={create.isPending}>
            {t("crm.pipelines.create")}
          </Button>
        </>
      }
    >
      <form id="pipeline-form" className="flex flex-col gap-5" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("crm.pipelines.name")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field
          label={t("crm.pipelines.stagesOnePerLine")}
          help={t("crm.pipelines.stagesHelp")}
          error={errors["stages"]}
        >
          {(p) => (
            <textarea
              {...p}
              dir="auto"
              rows={5}
              className="rounded-md border border-hairline bg-surface p-3 text-body text-primary"
              value={stages}
              onChange={(e) => setStages(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function Card({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-5">
      <header className="flex flex-col gap-1">
        <h2 className="m-0 text-title text-primary">{title}</h2>
        <p className="m-0 text-body text-secondary">{description}</p>
      </header>
      {children}
    </section>
  );
}

function ReasonsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const reasons = useLostReasons(workspaceId);
  const create = useCreateReason(workspaceId);
  const update = useUpdateReason(workspaceId);
  const [label, setLabel] = useState("");
  const [labelAr, setLabelAr] = useState("");
  const [code, setCode] = useState("");
  const errors = fieldErrors(create.error);
  return (
    <Card title={t("crm.reasons.title")} description={t("crm.reasons.description")}>
      {reasons.isError ? <ProblemBanner error={reasons.error} /> : null}
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
        {reasons.data?.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 py-2">
            <bdi dir="auto" className={`text-body ${r.active ? "text-primary" : "text-tertiary"}`}>
              {locale === "ar" ? r.labelAr : r.label}
            </bdi>
            <Button onClick={() => update.mutate({ id: r.id, label: r.label, labelAr: r.labelAr, active: !r.active })}>
              {t(r.active ? "crm.reasons.retire" : "crm.reasons.restore")}
            </Button>
          </li>
        ))}
      </ul>
      {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
      <div className="wk-row wk-row--reason">
        <Field label={t("crm.reasons.label")}>
          {(p) => <Input {...p} dir="ltr" value={label} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
        <Field label={t("crm.reasons.labelAr")}>
          {(p) => <Input {...p} dir="rtl" value={labelAr} onChange={(e) => setLabelAr(e.target.value)} />}
        </Field>
        <Field label={t("crm.reasons.code")} help={t("crm.reasons.codeHelp")} error={errors["code"]}>
          {(p) => <Input {...p} dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
        <Button
          disabled={!label.trim() || !labelAr.trim() || !code.trim() || create.isPending}
          onClick={() =>
            create.mutate(
              { code, label, labelAr },
              {
                onSuccess: () => {
                  setLabel("");
                  setLabelAr("");
                  setCode("");
                },
              },
            )
          }
        >
          {t("crm.add")}
        </Button>
      </div>
    </Card>
  );
}

const COLOURS = ["neutral", "accent", "success", "warning", "error", "info"] as const;

function LabelsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const labels = useLabels(workspaceId);
  const create = useCreateLabel(workspaceId);
  const del = useDeleteLabel(workspaceId);
  const [name, setName] = useState("");
  const [colour, setColour] = useState<(typeof COLOURS)[number]>("neutral");
  const [applies, setApplies] = useState<"both" | "contact" | "deal">("both");
  return (
    <Card title={t("crm.labels.title")} description={t("crm.labels.description")}>
      {labels.isError ? <ProblemBanner error={labels.error} /> : null}
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {labels.data?.map((l) => (
          <li key={l.id} className="flex items-center gap-2 rounded-full border border-hairline py-1 ps-3 pe-1">
            <Badge tone={l.colour === "neutral" || l.colour === "accent" ? undefined : l.colour}>
              <bdi dir="auto">{l.name}</bdi>
            </Badge>
            <span className="text-small text-secondary">{(l.contactCount ?? 0) + (l.dealCount ?? 0)}</span>
            <Button
              aria-label={t("crm.labels.delete", { name: l.name })}
              onClick={() => del.mutate(l)}
              icon={<Trash2 className="size-icon" aria-hidden="true" />}
            />
          </li>
        ))}
      </ul>
      {create.isError ? <ProblemBanner error={create.error} /> : null}
      <div className="wk-row wk-row--label">
        <Field label={t("crm.labels.name")}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("crm.labels.colour")}>
          {(p) => (
            <Select {...p} value={colour} onChange={(e) => setColour(e.target.value as typeof colour)}>
              {COLOURS.map((c) => (
                <option key={c} value={c}>
                  {t(`crm.colour.${c}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("crm.labels.appliesTo")}>
          {(p) => (
            <Select {...p} value={applies} onChange={(e) => setApplies(e.target.value as typeof applies)}>
              <option value="both">{t("crm.labels.both")}</option>
              <option value="contact">{t("crm.labels.contacts")}</option>
              <option value="deal">{t("crm.labels.deals")}</option>
            </Select>
          )}
        </Field>
        <Button
          disabled={!name.trim() || create.isPending}
          onClick={() => create.mutate({ name, colour, appliesTo: applies }, { onSuccess: () => setName("") })}
        >
          {t("crm.add")}
        </Button>
      </div>
    </Card>
  );
}

function FieldsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const fields = useCustomFields(workspaceId);
  const create = useCreateCustomField(workspaceId);
  const archive = useArchiveCustomField(workspaceId);
  const [entity, setEntity] = useState<"deal" | "contact" | "company">("deal");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [type, setType] = useState<"text" | "number" | "date" | "select" | "boolean">("text");
  const [options, setOptions] = useState("");
  const errors = fieldErrors(create.error);
  return (
    <Card title={t("crm.fields.title")} description={t("crm.fields.description")}>
      {fields.isError ? <ProblemBanner error={fields.error} /> : null}
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
        {fields.data
          ?.filter((f) => !f.archived)
          .map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 py-2">
              <span className="flex flex-col">
                <bdi dir="auto" className="text-body text-primary">
                  {f.label}
                </bdi>
                <span className="text-small text-secondary">
                  {t(`crm.fields.entity.${f.entity}`)} · {t(`crm.fields.type.${f.type}`)} · <bdi dir="ltr">{f.key}</bdi>
                </span>
              </span>
              <Button onClick={() => archive.mutate(f.id)}>{t("crm.fields.archive")}</Button>
            </li>
          ))}
      </ul>
      {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("crm.fields.entityLabel")}>
          {(p) => (
            <Select {...p} value={entity} onChange={(e) => setEntity(e.target.value as typeof entity)}>
              {(["deal", "contact", "company"] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`crm.fields.entity.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("crm.fields.typeLabel")}>
          {(p) => (
            <Select {...p} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              {(["text", "number", "date", "select", "boolean"] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`crm.fields.type.${x}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("crm.fields.label")}>
          {(p) => <Input {...p} dir="auto" value={label} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
        <Field label={t("crm.fields.key")} help={t("crm.fields.keyHelp")} error={errors["key"]}>
          {(p) => <Input {...p} dir="ltr" value={key} onChange={(e) => setKey(e.target.value)} />}
        </Field>
        {type === "select" ? (
          <Field label={t("crm.fields.options")} help={t("crm.fields.optionsHelp")} error={errors["options"]}>
            {(p) => <Input {...p} dir="auto" value={options} onChange={(e) => setOptions(e.target.value)} />}
          </Field>
        ) : null}
      </div>
      <div>
        <Button
          disabled={!label.trim() || !key.trim() || create.isPending}
          onClick={() =>
            create.mutate(
              {
                entity,
                key,
                label,
                type,
                options:
                  type === "select"
                    ? options
                        .split(",")
                        .map((o) => o.trim())
                        .filter(Boolean)
                    : [],
                required: false,
              },
              {
                onSuccess: () => {
                  setKey("");
                  setLabel("");
                  setOptions("");
                },
              },
            )
          }
        >
          {t("crm.add")}
        </Button>
      </div>
    </Card>
  );
}
