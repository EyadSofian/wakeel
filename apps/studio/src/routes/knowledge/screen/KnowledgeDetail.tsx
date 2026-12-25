// One knowledge base: its header and the Sources, Documents, Search and Settings tabs.
import { Link } from "@tanstack/react-router";
import type { KnowledgeSummary } from "@wakeel/contracts/browser";
import { tabClasses } from "@wakeel/ui";
import { useState } from "react";
import { knowledgePath } from "../../../api/knowledge";
import { type MessageKey, useT } from "../../../i18n";
import { PageHeader } from "../../../shell/PageHeader";
import { Documents } from "./Documents";
import { Search } from "./Search";
import { Settings } from "./Settings";
import { Sources } from "./Sources";
import { home } from "./shared";

const tabs = [
  { id: "sources", labelKey: "knowledge.tab.sources" },
  { id: "documents", labelKey: "knowledge.tab.documents" },
  { id: "search", labelKey: "knowledge.tab.search" },
  { id: "settings", labelKey: "knowledge.tab.settings" },
] as const satisfies readonly { id: string; labelKey: MessageKey }[];
type Tab = (typeof tabs)[number]["id"];

export function KnowledgeDetail({
  workspaceId,
  botId,
  base,
}: {
  workspaceId: string;
  botId: string;
  base: KnowledgeSummary;
}) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("sources");
  const path = `${knowledgePath(workspaceId, botId)}/${base.id}`;
  return (
    <>
      <Link to={home} params={{ workspaceId, botId }} className="text-accent-text">
        {t("knowledge.allBases")}
      </Link>
      <PageHeader title={<span dir="auto">{base.name}</span>} />
      <nav className="flex flex-wrap gap-5 border-b border-hairline" aria-label={t("knowledge.sections")}>
        {tabs.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-current={tab === item.id ? "page" : undefined}
            className={tabClasses(tab === item.id)}
            onClick={() => setTab(item.id)}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </nav>
      {tab === "sources" && <Sources path={path} workspaceId={workspaceId} botId={botId} />}
      {tab === "documents" && <Documents path={path} />}
      {tab === "search" && <Search path={path} />}
      {tab === "settings" && (
        <Settings key={base.revision} path={path} workspaceId={workspaceId} botId={botId} base={base} />
      )}
    </>
  );
}
