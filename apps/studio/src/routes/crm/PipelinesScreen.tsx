import type { Pipeline, StageInput } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  SEGMENT_ITEM,
  SegmentedActions,
  Select,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
} from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { ArrowDown, ArrowUp, Plus, Trash2, Workflow } from "lucide-react";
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
            <SegmentedActions label={t("crm.pipelines.actions")}>
              <button type="button" className={SEGMENT_ITEM} data-primary="" onClick={() => setCreating(true)}>
                <Plus />
                {t("crm.pipelines.new")}
              </button>
            </SegmentedActions>
          }
        />
        {pipelines.isError ? <ProblemBanner error={pipelines.error} /> : null}
        <Card
          icon={<Workflow />}
          title={t("crm.pipelines.stages")}
          actions={
            pipeline ? (
              <>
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
              </>
            ) : null
          }
        >
          {pipeline ? (
            <StageEditor key={`${pipeline.id}:${pipeline.revision}`} workspaceId={workspaceId} pipeline={pipeline} />
          ) : (
            <Skeleton className="h-11 w-full" />
          )}
        </Card>
        <div className="wk-settings-grid">
          <ReasonsCard workspaceId={workspaceId} />
          <LabelsCard workspaceId={workspaceId} />
        </div>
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
    <>
      {update.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={update.error} /> : null}
      <div className="wk-form-grid">
        <Field label={t("crm.pipelines.name")} error={errors["name"]}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
      </div>
      <Table label={t("crm.pipelines.stages")}>
        <THead>
          <tr>
            <Th>{t("crm.pipelines.stageName")}</Th>
            <Th>{t("crm.pipelines.stageNameAr")}</Th>
            <Th>{t("crm.pipelines.requires")}</Th>
            <Th>
              <span className="sr-only">{t("crm.pipelines.order")}</span>
            </Th>
          </tr>
        </THead>
        <tbody>
          {drafts.map((d, i) => (
            <Tr key={d.id ?? `new-${i}`}>
              <Td>
                <Input
                  aria-label={t("crm.pipelines.stageName")}
                  className="wk-table-input"
                  dir="auto"
                  value={d.name}
                  onChange={(e) => set(i, { name: e.target.value })}
                />
              </Td>
              <Td>
                <Input
                  aria-label={t("crm.pipelines.stageNameAr")}
                  className="wk-table-input"
                  dir="rtl"
                  value={d.nameAr}
                  onChange={(e) => set(i, { nameAr: e.target.value })}
                />
              </Td>
              <Td>
                <span className="wk-toggles">
                  {BASIC.map((r) => (
                    <button
                      key={r}
                      type="button"
                      className="wk-toggle"
                      aria-pressed={d.requirements.includes(r)}
                      onClick={() =>
                        set(i, {
                          requirements: d.requirements.includes(r)
                            ? d.requirements.filter((x) => x !== r)
                            : [...d.requirements, r],
                        })
                      }
                    >
                      {t(REQ_KEY[r])}
                    </button>
                  ))}
                </span>
              </Td>
              <Td>
                <span className="flex gap-3">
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
                </span>
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {removed.length > 0 ? (
        <div className="wk-block">
          <p className="m-0 text-body text-primary">{t("crm.pipelines.moveDeals")}</p>
          <div className="wk-form-grid">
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
        </div>
      ) : null}
      <p className="m-0 text-small text-secondary">{t("crm.pipelines.fixedStages")}</p>
      <div className="flex flex-wrap gap-5">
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
    </>
  );
}

/** A dialog with one form and a submit, the shape every "add" on this page takes. */
function FormDialog({
  open,
  title,
  submit,
  busy,
  onClose,
  onSubmit,
  children,
}: {
  open: boolean;
  title: string;
  submit: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("crm.cancel")}
          </Button>
          <Button type="submit" form="crm-form" variant="primary" size="large" disabled={busy}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        id="crm-form"
        className="flex flex-col gap-6"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </Dialog>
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
  return (
    <FormDialog
      open={open}
      title={t("crm.pipelines.new")}
      submit={t("crm.pipelines.create")}
      busy={create.isPending}
      onClose={onClose}
      onSubmit={() =>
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
        )
      }
    >
      {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
      <Field label={t("crm.pipelines.name")} error={errors["name"]}>
        {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label={t("crm.pipelines.stagesOnePerLine")} help={t("crm.pipelines.stagesHelp")} error={errors["stages"]}>
        {(p) => (
          <textarea
            {...p}
            dir="auto"
            rows={5}
            className="rounded-sm border border-hairline bg-surface p-5 text-body text-primary"
            value={stages}
            onChange={(e) => setStages(e.target.value)}
          />
        )}
      </Field>
    </FormDialog>
  );
}

function ReasonsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const reasons = useLostReasons(workspaceId);
  const create = useCreateReason(workspaceId);
  const update = useUpdateReason(workspaceId);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const [labelAr, setLabelAr] = useState("");
  const [code, setCode] = useState("");
  const errors = fieldErrors(create.error);
  return (
    <Card
      flush
      title={t("crm.reasons.title")}
      actions={
        <Button icon={<Plus className="size-icon" aria-hidden="true" />} onClick={() => setAdding(true)}>
          {t("crm.add")}
        </Button>
      }
    >
      {reasons.isError ? <ProblemBanner error={reasons.error} /> : null}
      {reasons.data?.map((r) => (
        <div key={r.id} className="wk-list-row">
          <span className="wk-list-row__text">
            <bdi dir="auto" className={`wk-list-row__title ${r.active ? "" : "text-tertiary"}`}>
              {locale === "ar" ? r.labelAr : r.label}
            </bdi>
          </span>
          <Button onClick={() => update.mutate({ id: r.id, label: r.label, labelAr: r.labelAr, active: !r.active })}>
            {t(r.active ? "crm.reasons.retire" : "crm.reasons.restore")}
          </Button>
        </div>
      ))}
      <FormDialog
        open={adding}
        title={t("crm.reasons.new")}
        submit={t("crm.add")}
        busy={create.isPending}
        onClose={() => setAdding(false)}
        onSubmit={() =>
          create.mutate(
            { code, label, labelAr },
            {
              onSuccess: () => {
                setLabel("");
                setLabelAr("");
                setCode("");
                setAdding(false);
              },
            },
          )
        }
      >
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("crm.reasons.label")}>
          {(p) => <Input {...p} dir="ltr" value={label} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
        <Field label={t("crm.reasons.labelAr")}>
          {(p) => <Input {...p} dir="rtl" value={labelAr} onChange={(e) => setLabelAr(e.target.value)} />}
        </Field>
        <Field label={t("crm.reasons.code")} help={t("crm.reasons.codeHelp")} error={errors["code"]}>
          {(p) => <Input {...p} dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
      </FormDialog>
    </Card>
  );
}

const COLOURS = ["neutral", "accent", "success", "warning", "error", "info"] as const;

function LabelsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const labels = useLabels(workspaceId);
  const create = useCreateLabel(workspaceId);
  const del = useDeleteLabel(workspaceId);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [colour, setColour] = useState<(typeof COLOURS)[number]>("neutral");
  const [applies, setApplies] = useState<"both" | "contact" | "deal">("both");
  return (
    <Card
      flush
      title={t("crm.labels.title")}
      actions={
        <Button icon={<Plus className="size-icon" aria-hidden="true" />} onClick={() => setAdding(true)}>
          {t("crm.add")}
        </Button>
      }
    >
      {labels.isError ? <ProblemBanner error={labels.error} /> : null}
      {labels.data?.length === 0 ? <EmptyState title={t("crm.labels.empty")} /> : null}
      {labels.data?.map((l) => (
        <div key={l.id} className="wk-list-row">
          <span className="wk-list-row__text">
            <span>
              <Badge tone={l.colour === "neutral" || l.colour === "accent" ? undefined : l.colour}>
                <bdi dir="auto">{l.name}</bdi>
              </Badge>
            </span>
            <span className="wk-list-row__meta">
              {t("crm.labels.usage", { contacts: l.contactCount ?? 0, deals: l.dealCount ?? 0 })}
            </span>
          </span>
          <Button
            aria-label={t("crm.labels.delete", { name: l.name })}
            onClick={() => del.mutate(l)}
            icon={<Trash2 className="size-icon" aria-hidden="true" />}
          />
        </div>
      ))}
      <FormDialog
        open={adding}
        title={t("crm.labels.new")}
        submit={t("crm.add")}
        busy={create.isPending}
        onClose={() => setAdding(false)}
        onSubmit={() =>
          create.mutate(
            { name, colour, appliesTo: applies },
            {
              onSuccess: () => {
                setName("");
                setAdding(false);
              },
            },
          )
        }
      >
        {create.isError ? <ProblemBanner error={create.error} /> : null}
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
      </FormDialog>
    </Card>
  );
}

function FieldsCard({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const fields = useCustomFields(workspaceId);
  const create = useCreateCustomField(workspaceId);
  const archive = useArchiveCustomField(workspaceId);
  const [adding, setAdding] = useState(false);
  const [entity, setEntity] = useState<"deal" | "contact" | "company">("deal");
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [type, setType] = useState<"text" | "number" | "date" | "select" | "boolean">("text");
  const [options, setOptions] = useState("");
  const errors = fieldErrors(create.error);
  const live = fields.data?.filter((f) => !f.archived) ?? [];
  return (
    <Card
      flush
      title={t("crm.fields.title")}
      actions={
        <Button icon={<Plus className="size-icon" aria-hidden="true" />} onClick={() => setAdding(true)}>
          {t("crm.add")}
        </Button>
      }
    >
      {fields.isError ? <ProblemBanner error={fields.error} /> : null}
      {fields.data && live.length === 0 ? (
        <EmptyState title={t("crm.fields.empty")} detail={t("crm.fields.description")} />
      ) : null}
      {live.map((f) => (
        <div key={f.id} className="wk-list-row">
          <span className="wk-list-row__text">
            <bdi dir="auto" className="wk-list-row__title">
              {f.label}
            </bdi>
            <span className="wk-list-row__meta">
              <span>{t(`crm.fields.entity.${f.entity}`)}</span>
              <span>{t(`crm.fields.type.${f.type}`)}</span>
              <bdi dir="ltr">{f.key}</bdi>
            </span>
          </span>
          <Button onClick={() => archive.mutate(f.id)}>{t("crm.fields.archive")}</Button>
        </div>
      ))}
      <FormDialog
        open={adding}
        title={t("crm.fields.new")}
        submit={t("crm.add")}
        busy={create.isPending}
        onClose={() => setAdding(false)}
        onSubmit={() =>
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
                setAdding(false);
              },
            },
          )
        }
      >
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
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
        <Field label={t("crm.fields.label")}>
          {(p) => <Input {...p} dir="auto" value={label} onChange={(e) => setLabel(e.target.value)} />}
        </Field>
        <Field label={t("crm.fields.key")} help={t("crm.fields.keyHelp")} error={errors["key"]}>
          {(p) => <Input {...p} dir="ltr" value={key} onChange={(e) => setKey(e.target.value)} />}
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
        {type === "select" ? (
          <Field label={t("crm.fields.options")} help={t("crm.fields.optionsHelp")} error={errors["options"]}>
            {(p) => <Input {...p} dir="auto" value={options} onChange={(e) => setOptions(e.target.value)} />}
          </Field>
        ) : null}
      </FormDialog>
    </Card>
  );
}
