import {
  AgentSpec,
  type WorkspaceCardValues,
  type WorkspaceCardVersion,
  workspaceCardInput,
} from "@wakeel/contracts/browser";
import { Banner, Button, Dialog, TypeTile } from "@wakeel/ui";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { useWorkspace } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { TOOL_ICONS } from "../agent-icons";
import { freeName, type Selection } from "../model";
import { useAgent } from "../store";
import { useWorkspaceCards } from "./api";
import { CardBuilder } from "./CardBuilder";
import { SettingsFields } from "./SettingsFields";

function normalizeCardText(text: string): string {
  return text.trim().normalize("NFKC").toLocaleLowerCase();
}

function libraryDescription(text: string): string {
  const words = text.trim().split(/\s+/u);
  let description = "";
  for (const word of words) {
    if (description && description.length + word.length > 110) return `${description}…`;
    description = description ? `${description} ${word}` : word;
  }
  return description;
}

export function CardLibrary({
  workspaceId,
  botId,
  mode,
  onSelect,
  onPublished,
}: {
  workspaceId: string;
  botId: string;
  mode: "library" | "developer";
  onSelect: (selection: Selection) => void;
  onPublished: () => void;
}) {
  const t = useT();
  const cards = useWorkspaceCards(workspaceId);
  const workspace = useWorkspace(workspaceId);
  const spec = useAgent((s) => s.spec);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<WorkspaceCardVersion | "new">();
  const [attaching, setAttaching] = useState<WorkspaceCardVersion>();
  const [published, setPublished] = useState(false);
  const permissions = workspace.data?.permissions ?? [];
  const canPublish = permissions.includes("bot.publish");
  const canAdd = permissions.includes("bot.update");
  const search = normalizeCardText(query);
  const all = cards.data?.pages.flatMap((page) => page.data) ?? [];
  const shown = all.filter((card) =>
    normalizeCardText(`${card.definition.label} ${card.definition.tool.description}`).includes(search),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-4 px-6">
        {mode === "developer" && canPublish ? (
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus className="size-icon" aria-hidden="true" />
            {t("cards.create")}
          </Button>
        ) : null}
        <label className="wk-add-search">
          <Search className="size-icon shrink-0 text-tertiary" aria-hidden="true" />
          <input
            type="search"
            aria-label={t("cards.search")}
            placeholder={t("cards.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            dir="auto"
            className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
          />
        </label>
        {published ? (
          <p role="status" className="text-small text-secondary">
            {t("cards.published")}
          </p>
        ) : null}
      </div>
      <div className="wk-parts-list">
        {cards.isPending ? (
          <p role="status" className="px-6 py-4 text-small text-secondary">
            {t("cards.loading")}
          </p>
        ) : null}
        {cards.isError ? (
          <div className="flex flex-col gap-3 px-6">
            <ProblemBanner error={cards.error} />
            <Button size="compact" onClick={() => void cards.refetch()}>
              {t("cards.retry")}
            </Button>
          </div>
        ) : null}
        {cards.isSuccess && shown.length === 0 ? (
          <p className="px-6 py-4 text-small text-secondary">{t(all.length ? "cards.noMatch" : "cards.empty")}</p>
        ) : null}
        <ul className="flex flex-col gap-2 pb-4">
          {shown.map((card) => {
            const tool = card.definition.tool;
            const Icon = TOOL_ICONS[tool.kind];
            const installed = spec.tools.find(
              (part) => (part.kind === "http" || part.kind === "mcp") && part.card?.id === card.id,
            );
            return (
              <li key={card.id}>
                <button
                  type="button"
                  className="wk-part-row"
                  data-category="tool"
                  disabled={mode === "developer" ? !canPublish : !canAdd}
                  onClick={() => (mode === "developer" ? setEditing(card) : setAttaching(card))}
                >
                  <TypeTile icon={<Icon />} tone="ink" size="sm" />
                  <span className="flex min-w-0 flex-1 flex-col text-start">
                    <bdi dir="auto" className="break-words text-body font-semibold text-primary">
                      {card.definition.label}
                    </bdi>
                    <bdi dir="auto" className="break-words text-small text-secondary">
                      {libraryDescription(tool.description)}
                    </bdi>
                    <span className="text-small text-tertiary">
                      {t("cards.version", { version: card.version })} ·{" "}
                      {t(tool.approval === "always" ? "cards.approval" : "cards.read")}
                    </span>
                    <span className="text-small text-tertiary">
                      {t(mode === "developer" ? "cards.newVersion" : installed ? "cards.update" : "cards.add")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {cards.hasNextPage ? (
          <div className="px-6">
            <Button size="compact" disabled={cards.isFetchingNextPage} onClick={() => void cards.fetchNextPage()}>
              {t("cards.more")}
            </Button>
          </div>
        ) : null}
      </div>
      {editing ? (
        <CardBuilder
          workspaceId={workspaceId}
          botId={botId}
          previous={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onPublished={() => {
            setEditing(undefined);
            setPublished(true);
            setQuery("");
            onPublished();
          }}
        />
      ) : null}
      {attaching ? <AttachCard card={attaching} onClose={() => setAttaching(undefined)} onSelect={onSelect} /> : null}
    </div>
  );
}

function AttachCard({
  card,
  onClose,
  onSelect,
}: {
  card: WorkspaceCardVersion;
  onClose: () => void;
  onSelect: (selection: Selection) => void;
}) {
  const t = useT();
  const candidate = useAgent((s) => s.candidate);
  const edit = useAgent((s) => s.edit);
  const attached = candidate.tools?.find(
    (tool) => (tool.kind === "http" || tool.kind === "mcp") && tool.card?.id === card.id,
  );
  const priorValues = attached?.kind === "http" || attached?.kind === "mcp" ? attached.card?.values : undefined;
  const { definition } = card;
  const [values, setValues] = useState<z.infer<typeof WorkspaceCardValues>>(
    Object.fromEntries(Object.entries(priorValues ?? {}).filter(([key]) => definition.settings.includes(key))),
  );
  const [error, setError] = useState<string>();
  const toolName = attached?.name ?? freeName(candidate, definition.tool.name.slice(0, 42));

  function apply() {
    const tool = {
      ...definition.tool,
      name: toolName,
      card: {
        id: card.id,
        version: card.version,
        label: definition.label,
        output: definition.output,
        settings: definition.settings,
        values,
      },
    };
    const change = (current: typeof candidate) => ({
      ...current,
      tools: attached
        ? (current.tools ?? []).map((part) => (part.name === attached.name ? tool : part))
        : [...(current.tools ?? []), tool],
    });
    const parsed = AgentSpec.safeParse(change(candidate));
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t("cards.invalid"));
      return;
    }
    edit(change);
    onSelect({ kind: "tool", name: toolName });
    onClose();
  }

  return (
    <Dialog
      open
      variant="plain"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(attached ? "cards.update" : "cards.add")}
      footer={
        <>
          <Button onClick={onClose}>{t("cards.cancel")}</Button>
          <Button variant="primary" onClick={apply}>
            {t(attached ? "cards.update" : "cards.add")}
          </Button>
        </>
      }
    >
      <p dir="auto" className="text-body font-medium text-primary">
        {definition.label}
      </p>
      <p className="text-small text-secondary">
        {t("cards.version", { version: card.version })} ·{" "}
        {t(definition.tool.approval === "always" ? "cards.approval" : "cards.read")}
      </p>
      <SettingsFields
        fields={definition.settings}
        schema={workspaceCardInput(definition.tool)}
        values={values}
        onChange={setValues}
      />
      {error ? (
        <Banner tone="error" title={t("cards.invalid")}>
          <bdi dir="auto">{error}</bdi>
        </Banner>
      ) : null}
    </Dialog>
  );
}
