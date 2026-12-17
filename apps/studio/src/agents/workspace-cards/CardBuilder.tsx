import {
  type WorkspaceCardTest as Fixture,
  type McpPinnedTool,
  SecretRef,
  ToolInputSchema,
  WorkspaceCardLiveTest,
  WorkspaceCardTest,
  type WorkspaceCardVersion,
} from "@wakeel/contracts/browser";
import { Banner, Button, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { useState } from "react";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useLoadMcpTools } from "../api";
import { useWorkspaceCardActions } from "./api";

const objectSchema = '{\n  "type": "object",\n  "properties": {}\n}';
const pretty = (value: unknown) => JSON.stringify(value, undefined, 2);
const steps = ["configure", "schemas", "sample"] as const;

export function CardBuilder({
  workspaceId,
  botId,
  previous,
  onClose,
  onPublished,
}: {
  workspaceId: string;
  botId: string;
  previous?: WorkspaceCardVersion | undefined;
  onClose: () => void;
  onPublished: () => void;
}) {
  const t = useT();
  const base = previous?.definition.tool;
  const firstHeader = Object.entries(base?.headers ?? {})[0];
  const [step, setStep] = useState<(typeof steps)[number]>("configure");
  const [kind, setKind] = useState<"http" | "mcp">(base?.kind ?? "http");
  const [name, setName] = useState(base?.name ?? "");
  const [label, setLabel] = useState(previous?.definition.label ?? "");
  const [description, setDescription] = useState(base?.description ?? "");
  const [url, setUrl] = useState(base?.url ?? "");
  const [method, setMethod] = useState(base?.kind === "http" ? base.method : "GET");
  const [header, setHeader] = useState(firstHeader?.[0] ?? "Authorization");
  const [secret, setSecret] = useState(
    firstHeader && typeof firstHeader[1] !== "string" && "secret" in firstHeader[1] ? firstHeader[1].secret : "",
  );
  const [input, setInput] = useState(base?.kind === "http" ? pretty(base.input) : objectSchema);
  const [output, setOutput] = useState(previous ? pretty(previous.definition.output) : objectSchema);
  const [settings, setSettings] = useState<string[]>(previous?.definition.settings ?? []);
  const [pin, setPin] = useState<McpPinnedTool | undefined>(base?.kind === "mcp" ? base.pinned[0] : undefined);
  const [sampleInput, setSampleInput] = useState("{}");
  const [sampleOutput, setSampleOutput] = useState("{}");
  const [problems, setProblems] = useState<string[]>([]);
  const [passed, setPassed] = useState<Fixture>();
  const { test, live, publish } = useWorkspaceCardActions(workspaceId, botId);
  const load = useLoadMcpTools(workspaceId, botId);
  const headers = secret === "" ? {} : { [header]: { secret } };
  const busy = test.isPending || live.isPending || publish.isPending || load.isPending;

  function definition() {
    return {
      label,
      settings,
      tool: {
        name,
        kind,
        description,
        url,
        headers,
        approval: kind === "mcp" || method !== "GET" ? "always" : "never",
        ...(kind === "http"
          ? { method, input: JSON.parse(input) }
          : { allow: pin ? [pin.name] : [], pinned: pin ? [pin] : [] }),
      },
      output: JSON.parse(output),
    };
  }

  function candidate() {
    return WorkspaceCardTest.safeParse({
      definition: definition(),
      input: JSON.parse(sampleInput),
      result: JSON.parse(sampleOutput),
    });
  }

  function validFixture(): Fixture | undefined {
    try {
      const parsed = candidate();
      if (parsed.success) return parsed.data;
      setProblems(parsed.error.issues.map((issue) => `${issue.path.join(".")} · ${issue.message}`));
    } catch {
      setProblems([t("cards.jsonError")]);
    }
    return undefined;
  }

  let canPublish = false;
  if (passed) {
    try {
      const current = candidate();
      canPublish = current.success && pretty(current.data) === pretty(passed);
    } catch {
      // Editing an incomplete JSON sample invalidates its last test.
    }
  }

  function testFixture() {
    setPassed(undefined);
    setProblems([]);
    const fixture = validFixture();
    if (fixture) test.mutate(fixture, { onSuccess: () => setPassed(fixture) });
  }

  function runLiveTest() {
    setProblems([]);
    live.reset();
    try {
      const parsed = WorkspaceCardLiveTest.safeParse({ definition: definition(), input: JSON.parse(sampleInput) });
      if (parsed.success) live.mutate(parsed.data);
      else setProblems(parsed.error.issues.map((issue) => `${issue.path.join(".")} · ${issue.message}`));
    } catch {
      setProblems([t("cards.jsonError")]);
    }
  }

  function loadTools() {
    setProblems([]);
    if (secret && !SecretRef.safeParse({ secret }).success) {
      setProblems([t("cards.invalid")]);
      return;
    }
    load.mutate({ url, headers });
  }

  function resetPins() {
    setPin(undefined);
    setSettings([]);
    load.reset();
  }

  let schema: Record<string, unknown> = {};
  if (kind === "mcp") schema = pin?.inputSchema ?? {};
  else {
    try {
      const parsed = ToolInputSchema.safeParse(JSON.parse(input));
      if (parsed.success) schema = parsed.data;
    } catch {
      // While the builder types a schema, the list of selectable fields is empty.
    }
  }
  const fields = Object.entries((schema["properties"] ?? {}) as Record<string, { type?: string }>).filter(([, field]) =>
    ["string", "number", "integer", "boolean"].includes(field.type ?? ""),
  );
  const error = test.error ?? live.error ?? publish.error ?? load.error;

  return (
    <Dialog
      open
      size="wide"
      variant="plain"
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t(previous ? "cards.newVersion" : "cards.create")}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t("cards.cancel")}
          </Button>
          <Button disabled={busy || step !== "sample"} onClick={testFixture}>
            {t(test.isPending ? "cards.testing" : "cards.test")}
          </Button>
          <Button
            variant="primary"
            disabled={!canPublish || busy}
            onClick={() => {
              if (passed)
                publish.mutate(
                  {
                    fixture: passed,
                    ...(previous ? { previous: { id: previous.id, version: previous.version } } : {}),
                  },
                  { onSuccess: onPublished },
                );
            }}
          >
            {t(publish.isPending ? "cards.publishing" : "cards.publish")}
          </Button>
        </>
      }
    >
      <div className="wk-kind-chips">
        {steps.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={step === key}
            className="wk-kind-chip"
            onClick={() => setStep(key)}
          >
            {t(`cards.${key}`)}
          </button>
        ))}
      </div>
      {step === "configure" ? (
        <div className="wk-card-builder-grid">
          <Field label={t("cards.name")}>
            {(attrs) => <Input {...attrs} dir="auto" value={label} onChange={(e) => setLabel(e.target.value)} />}
          </Field>
          <Field label={t("cards.toolName")}>
            {(attrs) => (
              <Input
                {...attrs}
                dir="ltr"
                value={name}
                disabled={Boolean(previous)}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <div className="wk-card-builder-wide">
            <Field label={t("cards.description")}>
              {(attrs) => (
                <Input {...attrs} dir="auto" value={description} onChange={(e) => setDescription(e.target.value)} />
              )}
            </Field>
          </div>
          <Field label={t("cards.connection")}>
            {(attrs) => (
              <Select
                {...attrs}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value === "mcp" ? "mcp" : "http");
                  resetPins();
                }}
              >
                <option value="http">{t("cards.http")}</option>
                <option value="mcp">{t("cards.mcp")}</option>
              </Select>
            )}
          </Field>
          {kind === "http" ? (
            <Field label={t("cards.method")}>
              {(attrs) => (
                <Select {...attrs} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                  {(["GET", "POST", "PUT", "PATCH", "DELETE"] as const).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <div className="wk-card-builder-wide">
            <Field label={t("cards.address")}>
              {(attrs) => (
                <Input
                  {...attrs}
                  dir="ltr"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    resetPins();
                  }}
                />
              )}
            </Field>
          </div>
          <Field label={t("cards.header")}>
            {(attrs) => (
              <Input
                {...attrs}
                dir="ltr"
                value={header}
                onChange={(e) => {
                  setHeader(e.target.value);
                  if (kind === "mcp") resetPins();
                }}
              />
            )}
          </Field>
          <Field label={t("cards.secret")} help={t("cards.headerHelp")}>
            {(attrs) => (
              <Input
                {...attrs}
                dir="ltr"
                value={secret}
                onChange={(e) => {
                  setSecret(e.target.value);
                  if (kind === "mcp") resetPins();
                }}
              />
            )}
          </Field>
          {kind === "mcp" ? (
            <>
              <div>
                <Button size="compact" disabled={busy || !url} onClick={loadTools}>
                  {t(load.isPending ? "inspector.mcp.loading" : "inspector.mcp.load")}
                </Button>
              </div>
              <Field label={t("cards.selectMcp")}>
                {(attrs) => (
                  <Select
                    {...attrs}
                    dir="auto"
                    value={pin?.name ?? ""}
                    onChange={(e) => {
                      setPin(load.data?.tools.find((tool) => tool.name === e.target.value));
                      setSettings([]);
                    }}
                  >
                    <option value="" />
                    {(load.data?.tools ?? (pin ? [pin] : [])).map((tool) => (
                      <option key={tool.name} value={tool.name}>
                        {tool.title ?? tool.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </>
          ) : null}
          <p className="wk-card-builder-wide text-small text-secondary">
            {t(kind === "mcp" || method !== "GET" ? "cards.approval" : "cards.read")}
          </p>
        </div>
      ) : null}
      {step === "schemas" ? (
        <>
          <div className="wk-card-builder-grid">
            <Field label={t("cards.inputSchema")} help={t("cards.schemaHelp")}>
              {(attrs) => (
                <Textarea
                  {...attrs}
                  dir="ltr"
                  rows={6}
                  className="font-mono"
                  readOnly={kind === "mcp"}
                  value={kind === "mcp" ? pretty(schema) : input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setSettings([]);
                  }}
                />
              )}
            </Field>
            <Field label={t("cards.outputSchema")} help={t("cards.schemaHelp")}>
              {(attrs) => (
                <Textarea
                  {...attrs}
                  dir="ltr"
                  rows={6}
                  className="font-mono"
                  value={output}
                  onChange={(e) => setOutput(e.target.value)}
                />
              )}
            </Field>
          </div>
          {fields.length ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="text-body font-medium text-primary">{t("cards.settings")}</legend>
              <p className="text-small text-secondary">{t("cards.settingsHelp")}</p>
              {fields.map(([field]) => (
                <label key={field} className="flex items-center gap-3 text-small text-primary">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    checked={settings.includes(field)}
                    onChange={(e) =>
                      setSettings(e.target.checked ? [...settings, field] : settings.filter((value) => value !== field))
                    }
                  />
                  <bdi dir="auto">{field}</bdi>
                </label>
              ))}
            </fieldset>
          ) : null}
        </>
      ) : null}
      {step === "sample" ? (
        <>
          <p className="text-small text-secondary">{t("cards.sampleHelp")}</p>
          <div className="wk-card-builder-grid">
            <Field label={t("cards.fixtureInput")}>
              {(attrs) => (
                <Textarea
                  {...attrs}
                  dir="ltr"
                  rows={5}
                  className="font-mono"
                  value={sampleInput}
                  onChange={(e) => setSampleInput(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("cards.fixtureOutput")}>
              {(attrs) => (
                <Textarea
                  {...attrs}
                  dir="ltr"
                  rows={5}
                  className="font-mono"
                  value={sampleOutput}
                  onChange={(e) => setSampleOutput(e.target.value)}
                />
              )}
            </Field>
          </div>
          {kind === "http" && method === "GET" ? (
            <div>
              <Button size="compact" disabled={busy} onClick={runLiveTest}>
                {t(live.isPending ? "cards.testing" : "cards.liveTest")}
              </Button>
              {live.isSuccess ? (
                <p role="status" className="text-small text-secondary">
                  {t("cards.livePassed")}
                </p>
              ) : null}
            </div>
          ) : null}
          {canPublish ? (
            <p role="status" className="text-small text-secondary">
              {t("cards.passed")}
            </p>
          ) : null}
        </>
      ) : null}
      {problems.length ? (
        <Banner tone="error" title={t("cards.invalid")}>
          <ul>
            {problems.map((message, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: validation messages can repeat across the schema.
              <li key={index} dir="auto">
                {message}
              </li>
            ))}
          </ul>
        </Banner>
      ) : null}
      {error ? <ProblemBanner error={error} /> : null}
    </Dialog>
  );
}
