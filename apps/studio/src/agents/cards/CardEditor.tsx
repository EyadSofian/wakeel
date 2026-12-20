import {
  type AgentCard,
  CARD_CATEGORIES,
  CARD_PERMISSIONS,
  type CardCategory,
  type CardField,
  CardManifest,
  type CardPermission,
} from "@wakeel/contracts/browser";
import { Button, Checkbox, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { fieldErrors } from "@wakeel/web/api";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useDeleteCard, useSaveCard } from "../../api/cards";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { CATEGORY_KEY } from "./library";

type Kind = "http" | "mcp" | "code";
type Draft = {
  kind: Kind;
  name: string;
  title: string;
  titleAr: string;
  description: string;
  category: CardCategory;
  pack: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  secret: string;
  allow: string;
  source: string;
  /** Ask before every use; who answers is kept from the tool (ADR-128: the customer unless a person). */
  approval: boolean;
  approvalBy: "confirm" | "always";
  inputs: CardField[];
  outputs: CardField[];
  permissions: CardPermission[];
};

const TYPES = ["text", "number", "boolean", "choice", "file"] as const;
const JSON_TYPE = { text: "string", number: "number", boolean: "boolean", choice: "string", file: "string" } as const;

const empty = (): Draft => ({
  kind: "http",
  name: "",
  title: "",
  titleAr: "",
  description: "",
  category: "apps_data",
  pack: "",
  method: "POST",
  url: "https://",
  secret: "",
  allow: "",
  source: "// `input` holds the values the agent passes in.\nreturn { result: input };",
  approval: false,
  approvalBy: "confirm",
  inputs: [],
  outputs: [],
  permissions: ["network"],
});

/** The form's state from a saved card, so editing shows what was saved. */
function draftOf(card: AgentCard): Draft {
  const m = card.manifest;
  const tool = m.tool;
  return {
    ...empty(),
    kind: tool.kind as Kind,
    name: m.name,
    title: m.title,
    titleAr: m.titleAr ?? "",
    description: m.description,
    category: m.category,
    pack: m.pack ?? "",
    method: tool.kind === "http" ? tool.method : "POST",
    url: tool.kind === "http" || tool.kind === "mcp" ? tool.url : "https://",
    secret:
      tool.kind === "http" &&
      tool.headers["Authorization"] &&
      typeof tool.headers["Authorization"] === "object" &&
      "secret" in tool.headers["Authorization"]
        ? String(tool.headers["Authorization"].secret)
        : "",
    allow: tool.kind === "mcp" ? tool.allow.join(", ") : "",
    source: tool.kind === "code" ? tool.source : empty().source,
    approval: (tool.approval ?? "never") !== "never",
    approvalBy: tool.approval === "always" ? "always" : "confirm",
    inputs: m.inputs,
    outputs: m.outputs,
    permissions: m.permissions,
  };
}

/** The JSON Schema an HTTP or code tool takes, from the fields the maker listed; every field is required. */
function schemaOf(inputs: CardField[]) {
  return {
    type: "object",
    properties: Object.fromEntries(
      inputs.map((f) => [
        f.name,
        {
          type: JSON_TYPE[f.type],
          description: f.description ?? f.label,
          ...(f.type === "choice" ? { enum: f.choices ?? [] } : {}),
        },
      ]),
    ),
    required: inputs.map((f) => f.name),
  };
}

/** The manifest the form describes, before it is checked. */
export function manifestOf(d: Draft): unknown {
  const common = { name: d.name, description: d.description.trim(), approval: d.approval ? d.approvalBy : "never" };
  const tool =
    d.kind === "http"
      ? {
          kind: "http",
          ...common,
          method: d.method,
          url: d.url,
          headers: d.secret.trim() ? { Authorization: { secret: d.secret.trim() } } : {},
          input: schemaOf(d.inputs),
        }
      : d.kind === "mcp"
        ? {
            kind: "mcp",
            ...common,
            url: d.url,
            allow: d.allow
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : { kind: "code", ...common, source: d.source, input: schemaOf(d.inputs) };
  return {
    manifestVersion: 1,
    name: d.name,
    title: d.title,
    ...(d.titleAr.trim() ? { titleAr: d.titleAr } : {}),
    description: d.description.trim(),
    category: d.category,
    pack: d.pack.trim() || null,
    inputs: d.kind === "mcp" ? [] : d.inputs,
    outputs: d.outputs,
    permissions: d.permissions,
    tool,
  };
}

/**
 * Creates or edits a workspace card (ADR-116). The form writes a manifest and the same schema the
 * API uses checks it here first, so every message a person sees is the contract's. Saving a draft
 * keeps it private to builders; publishing offers it to every agent in the workspace.
 */
export function CardEditor({
  workspaceId,
  card,
  start,
  onClose,
  onSaved,
}: {
  workspaceId: string;
  card?: AgentCard | undefined;
  /** A manifest to begin from (an import), when there is no saved card. */
  start?: CardManifest | undefined;
  onClose: () => void;
  onSaved: (card: AgentCard) => void;
}) {
  const t = useT();
  const save = useSaveCard(workspaceId);
  const del = useDeleteCard(workspaceId);
  const [d, setD] = useState<Draft>(() =>
    card ? draftOf(card) : start ? draftOf({ manifest: start } as AgentCard) : empty(),
  );
  const [issues, setIssues] = useState<Record<string, string>>({});
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const server = fieldErrors(save.error);

  const kindPermission: CardPermission = d.kind === "code" ? "runs_code" : "network";
  const submit = (publish: boolean) => {
    // The kind's own permission is always disclosed; the maker adds the others.
    const permissions = [...new Set([...d.permissions, kindPermission])];
    const parsed = CardManifest.safeParse(manifestOf({ ...d, permissions }));
    if (!parsed.success) {
      setIssues(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message])));
      return;
    }
    setIssues({});
    save.mutate({ ...(card ? { card } : {}), manifest: parsed.data, publish }, { onSuccess: onSaved });
  };
  const problem = (key: string) => issues[key] ?? server[key];
  const field = (i: number, list: "inputs" | "outputs", patch: Partial<CardField>) =>
    set({ [list]: d[list].map((f, j) => (j === i ? { ...f, ...patch } : f)) } as Partial<Draft>);
  const list = (which: "inputs" | "outputs") => (
    <div className="wk-block">
      <h3 className="wk-block__title">{t(which === "inputs" ? "cards.make.inputs" : "cards.make.outputs")}</h3>
      {d[which].map((f, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the rows are edited in place and have no id
        <div key={i} className="wk-field-row">
          <Input
            aria-label={t("cards.make.fieldName")}
            dir="ltr"
            value={f.name}
            onChange={(e) => field(i, which, { name: e.target.value, label: f.label || e.target.value })}
          />
          <Select
            aria-label={t("cards.make.fieldType")}
            value={f.type}
            onChange={(e) => field(i, which, { type: e.target.value as CardField["type"] })}
          >
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`cards.type.${x}`)}
              </option>
            ))}
          </Select>
          <Button
            aria-label={t("cards.make.remove")}
            icon={<Trash2 className="size-icon" aria-hidden="true" />}
            onClick={() => set({ [which]: d[which].filter((_, j) => j !== i) } as Partial<Draft>)}
          />
        </div>
      ))}
      <div>
        <Button
          icon={<Plus className="size-icon" aria-hidden="true" />}
          onClick={() => set({ [which]: [...d[which], { name: "", label: "", type: "text" }] } as Partial<Draft>)}
        >
          {t(which === "inputs" ? "cards.make.addInput" : "cards.make.addOutput")}
        </Button>
      </div>
    </div>
  );

  return (
    <Dialog
      open
      size="wide"
      onOpenChange={(o) => !o && onClose()}
      title={t(card ? "cards.make.edit" : "cards.make.title")}
      footer={
        <>
          {card ? (
            <Button
              variant="danger"
              size="large"
              disabled={del.isPending}
              onClick={() => del.mutate(card.id, { onSuccess: onClose })}
            >
              {t("cards.make.delete")}
            </Button>
          ) : null}
          <Button size="large" onClick={() => submit(false)} disabled={save.isPending}>
            {t("cards.make.saveDraft")}
          </Button>
          <Button size="large" variant="primary" onClick={() => submit(true)} disabled={save.isPending}>
            {t("cards.make.publish")}
          </Button>
        </>
      }
    >
      <div className="wk-editor">
        {save.isError && Object.keys(server).length === 0 ? <ProblemBanner error={save.error} /> : null}
        <div className="wk-form-grid">
          <Field label={t("cards.make.kind")}>
            {(p) => (
              <Select
                {...p}
                value={d.kind}
                onChange={(e) =>
                  set({
                    kind: e.target.value as Kind,
                    permissions: [e.target.value === "code" ? "runs_code" : "network"],
                  })
                }
              >
                {(["http", "mcp", "code"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(`cards.make.kind.${k}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("cards.make.category")}>
            {(p) => (
              <Select {...p} value={d.category} onChange={(e) => set({ category: e.target.value as CardCategory })}>
                {CARD_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(CATEGORY_KEY[c])}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("cards.make.cardTitle")} error={problem("title")}>
            {(p) => <Input {...p} dir="auto" value={d.title} onChange={(e) => set({ title: e.target.value })} />}
          </Field>
          <Field label={t("cards.make.cardTitleAr")} error={problem("titleAr")}>
            {(p) => <Input {...p} dir="rtl" value={d.titleAr} onChange={(e) => set({ titleAr: e.target.value })} />}
          </Field>
          <Field label={t("cards.make.name")} help={t("cards.make.nameHelp")} error={problem("name")}>
            {(p) => <Input {...p} dir="ltr" value={d.name} onChange={(e) => set({ name: e.target.value })} />}
          </Field>
          <Field label={t("cards.make.pack")} help={t("cards.make.packHelp")} error={problem("pack")}>
            {(p) => <Input {...p} dir="auto" value={d.pack} onChange={(e) => set({ pack: e.target.value })} />}
          </Field>
          <div data-wide="">
            <Field label={t("cards.make.description")} error={problem("description")}>
              {(p) => (
                <Textarea
                  {...p}
                  dir="auto"
                  value={d.description}
                  onChange={(e) => set({ description: e.target.value })}
                  rows={3}
                />
              )}
            </Field>
          </div>
        </div>

        {d.kind === "http" ? (
          <div className="wk-form-grid">
            <Field label={t("cards.make.method")}>
              {(p) => (
                <Select {...p} value={d.method} onChange={(e) => set({ method: e.target.value as Draft["method"] })}>
                  {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t("cards.make.secret")} help={t("cards.make.secretHelp")}>
              {(p) => <Input {...p} dir="ltr" value={d.secret} onChange={(e) => set({ secret: e.target.value })} />}
            </Field>
            <div data-wide="">
              <Field label={t("cards.make.url")} help={t("cards.make.urlHelp")} error={problem("tool")}>
                {(p) => <Input {...p} dir="ltr" value={d.url} onChange={(e) => set({ url: e.target.value })} />}
              </Field>
            </div>
          </div>
        ) : null}
        {d.kind === "mcp" ? (
          <div className="wk-form-grid">
            <div data-wide="">
              <Field label={t("cards.make.mcpUrl")} error={problem("tool")}>
                {(p) => <Input {...p} dir="ltr" value={d.url} onChange={(e) => set({ url: e.target.value })} />}
              </Field>
            </div>
            <div data-wide="">
              <Field label={t("cards.make.allow")} help={t("cards.make.allowHelp")}>
                {(p) => <Input {...p} dir="ltr" value={d.allow} onChange={(e) => set({ allow: e.target.value })} />}
              </Field>
            </div>
          </div>
        ) : null}
        {d.kind === "code" ? (
          <Field label={t("cards.make.code")} help={t("cards.make.codeHelp")} error={problem("tool")}>
            {(p) => (
              <Textarea
                {...p}
                className="font-mono"
                dir="ltr"
                rows={8}
                spellCheck={false}
                value={d.source}
                onChange={(e) => set({ source: e.target.value })}
              />
            )}
          </Field>
        ) : null}

        {d.kind === "mcp" ? null : list("inputs")}
        {list("outputs")}

        <div className="wk-block">
          <h3 className="wk-block__title">{t("cards.make.permissions")}</h3>
          {CARD_PERMISSIONS.map((p) => (
            <Checkbox
              key={p}
              label={t(`cards.perm.${p}`)}
              checked={d.permissions.includes(p) || p === kindPermission}
              disabled={p === kindPermission}
              onChange={(on) => set({ permissions: on ? [...d.permissions, p] : d.permissions.filter((x) => x !== p) })}
            />
          ))}
          {problem("permissions") ? <p className="m-0 text-small text-error">{problem("permissions")}</p> : null}
          <Checkbox label={t("cards.make.approval")} checked={d.approval} onChange={(on) => set({ approval: on })} />
        </div>
      </div>
    </Dialog>
  );
}
