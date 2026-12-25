import { Link } from "@tanstack/react-router";
import { type AgentCard, type AgentSpecInput, type CardCategory, CardManifest } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Dialog, EmptyState, Field, Textarea, TypeTile, tabClasses } from "@wakeel/ui";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useCards } from "../../api/cards";
import { useChannels } from "../../api/inbox";
import { useIntegrations } from "../../api/integrations";
import { useLocale, useT } from "../../i18n";
import { useAgent } from "../store";
import { AppMark } from "./AppMark";
import { CardEditor } from "./CardEditor";
import { useCardItemMessages } from "./card-item-copy";
import {
  CATEGORY_KEY,
  CATEGORY_ORDER,
  CATEGORY_TONE,
  detailKey,
  LIBRARY,
  libraryTool,
  manifestTool,
  suggestions,
  titleKey,
} from "./library";

type Tab = "library" | "yours" | "developer";

const EXAMPLE = JSON.stringify(
  {
    manifestVersion: 1,
    name: "price_check",
    title: "Price check",
    description: "Looks a price up in the company's own price service and returns it.",
    category: "apps_data",
    pack: null,
    inputs: [{ name: "item", label: "Item", type: "text" }],
    outputs: [{ name: "price", label: "Price", type: "number" }],
    permissions: ["network"],
    tool: {
      kind: "http",
      name: "price_check",
      description: "Looks a price up in the company's own price service and returns it.",
      method: "GET",
      url: "https://prices.example.com/api/price",
      input: { type: "object", properties: { item: { type: "string" } }, required: ["item"] },
    },
  },
  null,
  2,
);

/**
 * The card library (ADR-116): ready cards by category, the cards this workspace made, and the
 * developer door for a manifest. Adding a card puts its tool on the agent and selects it, exactly
 * like adding any tool. What the workspace and the agent have decides what is suggested first.
 */
export function CardLibrary({
  workspaceId,
  workspaceHasFeature = true,
  spec,
  onClose,
}: {
  workspaceId: string;
  workspaceHasFeature?: boolean;
  spec: AgentSpecInput;
  onClose: () => void;
}) {
  const t = useT();
  const ti = useCardItemMessages();
  const { locale } = useLocale();
  const edit = useAgent((s) => s.edit);
  const select = useAgent((s) => s.select);
  const cards = useCards(workspaceId);
  const integrations = useIntegrations(workspaceId);
  const connections = integrations.data?.pages.flatMap((p) => p.data) ?? [];
  const channels = useChannels(workspaceId);
  const [tab, setTab] = useState<Tab>("library");
  const [category, setCategory] = useState<CardCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ card?: AgentCard; start?: CardManifest } | undefined>();
  const [manifestText, setManifestText] = useState("");
  const [manifestError, setManifestError] = useState<string | undefined>();

  const tools = spec.tools ?? [];
  const offered = suggestions({
    channels: channels.data?.length ?? 1,
    hasCrm: tools.some((x) => x.kind === "crm"),
    hasHandoff: tools.some((x) => x.kind === "handoff"),
    hasHttpOrMcp: tools.some((x) => x.kind === "http" || x.kind === "mcp"),
  }).filter((s) => !dismissed.has(s));

  const add = (tool: AgentSpecInput["tools"] extends (infer T)[] | undefined ? T : never) => {
    edit((c) => ({ ...c, tools: [...(c.tools ?? []), tool] }));
    select({ kind: "tool", name: (tool as { name: string }).name });
    onClose();
  };
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      LIBRARY.filter(
        (c) =>
          (category === "all" || c.category === category) &&
          (q === "" || ti(titleKey(c.id)).toLowerCase().includes(q) || ti(detailKey(c.id)).toLowerCase().includes(q)),
      ),
    [category, q, ti],
  );
  const counts = (c: CardCategory) => LIBRARY.filter((x) => x.category === c).length;
  const mine = cards.data ?? [];
  const cardTitle = (m: CardManifest) => (locale === "ar" && m.titleAr ? m.titleAr : m.title);

  if (editing) {
    return (
      <CardEditor
        workspaceId={workspaceId}
        {...(editing.card ? { card: editing.card } : {})}
        {...(editing.start ? { start: editing.start } : {})}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined);
          setTab("yours");
        }}
      />
    );
  }

  const importManifest = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(manifestText);
    } catch {
      return setManifestError(t("cards.dev.invalid"));
    }
    const m = CardManifest.safeParse(parsed);
    if (!m.success) return setManifestError(m.error.issues[0]?.message ?? t("cards.dev.invalid"));
    setManifestError(undefined);
    setEditing({ start: m.data });
  };

  return (
    <Dialog
      open
      size="wide"
      onOpenChange={(o) => !o && onClose()}
      title={t("cards.library.title")}
      description={t("cards.library.description")}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("cards.library.close")}
          </Button>
          <Button
            size="large"
            variant="primary"
            icon={<Plus className="size-icon" aria-hidden="true" />}
            onClick={() => setEditing({})}
          >
            {t("cards.library.create")}
          </Button>
        </>
      }
    >
      <div className="wk-tabs" role="tablist" aria-label={t("cards.library.title")}>
        {(["library", "yours", "developer"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tabClasses(tab === id)}
            onClick={() => setTab(id)}
          >
            {t(`cards.tab.${id}`)}
            {id === "yours" && mine.length > 0 ? <span className="ms-3 text-secondary">{mine.length}</span> : null}
          </button>
        ))}
      </div>

      <div className="wk-dialog-scroll">
        {tab === "library" ? (
          <>
            {workspaceHasFeature && offered.length > 0 ? (
              <section className="wk-block" aria-label={t("cards.suggest.title")}>
                <h3 className="wk-block__title">{t("cards.suggest.title")}</h3>
                {offered.map((s) => (
                  <Banner key={s} tone="info" title={t(`cards.suggest.${s}`)}>
                    <div className="mt-5 flex flex-wrap gap-5">
                      {s === "crm" ? (
                        <Button variant="primary" onClick={() => add(libraryTool("sales_record", spec) as never)}>
                          {t("cards.suggest.crmAction")}
                        </Button>
                      ) : s === "erp" ? (
                        <Button variant="primary" onClick={() => setCategory("apps_data")}>
                          {t("cards.suggest.erpAction")}
                        </Button>
                      ) : (
                        <Link to="/w/$workspaceId/settings/integrations" params={{ workspaceId }} onClick={onClose}>
                          <Button variant="primary">{t("cards.suggest.channelsAction")}</Button>
                        </Link>
                      )}
                      <Button onClick={() => setDismissed((d) => new Set([...d, s]))}>
                        {t("cards.suggest.dismiss")}
                      </Button>
                    </div>
                  </Banner>
                ))}
              </section>
            ) : null}
            <div className="wk-library">
              <nav className="wk-library__nav" aria-label={t("cards.library.title")}>
                {(["all", ...CATEGORY_ORDER] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={category === c}
                    className="wk-library__cat"
                    onClick={() => setCategory(c)}
                  >
                    <span>{t(c === "all" ? "cards.category.all" : CATEGORY_KEY[c])}</span>
                    <span className="text-secondary">{c === "all" ? LIBRARY.length : counts(c)}</span>
                  </button>
                ))}
              </nav>
              <div className="wk-library__main">
                <label className="wk-add-search">
                  <Search className="size-icon shrink-0 text-tertiary" aria-hidden="true" />
                  <input
                    aria-label={t("cards.library.search")}
                    placeholder={t("cards.library.search")}
                    dir="auto"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
                  />
                </label>
                {shown.length === 0 ? (
                  <EmptyState title={t("cards.empty.search")} />
                ) : (
                  <ul className="wk-card-grid">
                    {shown.map((c) => {
                      const Icon = c.icon;
                      return (
                        <li key={c.id} className="wk-lib-card" data-soon={c.ready ? undefined : ""}>
                          {c.provider ? (
                            <AppMark provider={c.provider} />
                          ) : (
                            <TypeTile
                              icon={<Icon />}
                              tone={c.ready ? CATEGORY_TONE[c.category] : "neutral"}
                              size="md"
                            />
                          )}
                          <div className="wk-lib-card__text">
                            <h4 className="wk-lib-card__title">{ti(titleKey(c.id))}</h4>
                            <p className="wk-lib-card__detail">{ti(detailKey(c.id))}</p>
                          </div>
                          <div className="wk-lib-card__foot">
                            {c.pack ? <Badge>{t("cards.pack", { name: c.pack })}</Badge> : <span />}
                            {c.ready ? (
                              <Button onClick={() => add(libraryTool(c.id, spec, connections) as never)}>
                                {t("cards.add")}
                              </Button>
                            ) : (
                              <Badge>{t("cards.soon")}</Badge>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </>
        ) : null}

        {tab === "yours" ? (
          mine.length === 0 ? (
            <EmptyState title={t("cards.empty.yours")} />
          ) : (
            <ul className="wk-card-grid">
              {mine.map((c) => (
                <li key={c.id} className="wk-lib-card">
                  <TypeTile icon={<Plus />} tone="ink" size="md" />
                  <div className="wk-lib-card__text">
                    <h4 className="wk-lib-card__title">
                      <bdi dir="auto">{cardTitle(c.manifest)}</bdi>
                    </h4>
                    <p className="wk-lib-card__detail">
                      <bdi dir="auto">{c.manifest.description}</bdi>
                    </p>
                  </div>
                  <div className="wk-lib-card__foot">
                    <Badge tone={c.status === "published" ? "success" : undefined}>
                      {c.status === "published"
                        ? t("cards.make.published", { version: c.version })
                        : t("cards.make.draft")}
                    </Badge>
                    <span className="flex gap-4">
                      <Button onClick={() => setEditing({ card: c })}>{t("cards.edit")}</Button>
                      {c.status === "published" ? (
                        <Button variant="primary" onClick={() => add(manifestTool(c.manifest, spec))}>
                          {t("cards.add")}
                        </Button>
                      ) : null}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {tab === "developer" ? (
          <section className="wk-block">
            <h3 className="wk-block__title">{t("cards.dev.title")}</h3>
            <p className="m-0 text-body text-secondary">{t("cards.dev.description")}</p>
            <Field label={t("cards.dev.manifest")} error={manifestError}>
              {(p) => (
                <Textarea
                  {...p}
                  className="font-mono"
                  dir="ltr"
                  rows={12}
                  spellCheck={false}
                  value={manifestText}
                  onChange={(e) => setManifestText(e.target.value)}
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-5">
              <Button variant="primary" disabled={manifestText.trim() === ""} onClick={importManifest}>
                {t("cards.dev.import")}
              </Button>
              <Button onClick={() => setManifestText(EXAMPLE)}>{t("cards.dev.example")}</Button>
              {mine.length > 0 ? (
                <Button onClick={() => setManifestText(JSON.stringify(mine[0]?.manifest, null, 2))}>
                  {t("cards.dev.copy")}
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
    </Dialog>
  );
}
