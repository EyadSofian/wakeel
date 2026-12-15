import { Link } from "@tanstack/react-router";
import { Badge } from "@wakeel/ui";
import { useT } from "../i18n";
import { useAgent } from "./store";

/**
 * Studio / Agents / *agent*, then Published or Draft (ADR-089 top bar). Agents links to the list;
 * on a page under the agent (Test) the page follows the agent's name.
 */
export function AgentBreadcrumb({ workspaceId, page }: { workspaceId: string; page?: string }) {
  const t = useT();
  const name = useAgent((s) => s.spec.name);
  const published = useAgent((s) => s.publishedVersionId);
  return (
    <nav aria-label={t("build.breadcrumb.label")} className="flex min-w-0 items-center gap-3 text-body">
      <span className="text-secondary">{t("build.breadcrumb.studio")}</span>
      <span aria-hidden="true" className="text-tertiary">
        /
      </span>
      <Link to="/w/$workspaceId" params={{ workspaceId }} className="text-secondary hover:text-primary">
        {t("build.breadcrumb.agents")}
      </Link>
      <span aria-hidden="true" className="text-tertiary">
        /
      </span>
      <span
        dir="auto"
        className={`truncate ${page ? "text-secondary" : "text-title font-semibold text-primary"}`}
        {...(page ? {} : { "aria-current": "page" as const })}
      >
        {name}
      </span>
      {page ? (
        <>
          <span aria-hidden="true" className="text-tertiary">
            /
          </span>
          <span className="truncate font-medium text-primary" aria-current="page">
            {page}
          </span>
        </>
      ) : null}
      <span className="shrink-0">
        {published ? (
          <Badge tone="success">{t("build.status.published")}</Badge>
        ) : (
          <Badge>{t("build.status.draft")}</Badge>
        )}
      </span>
    </nav>
  );
}
