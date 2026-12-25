// The agent as a card on the agents shelf, its week's numbers with sparklines, and its skeleton.
import { Link, useNavigate } from "@tanstack/react-router";
import type { AgentActivity } from "@wakeel/contracts/browser";
import { Badge, Skeleton } from "@wakeel/ui";
import { Activity, BookOpenText, Ellipsis, Pencil, Play, PlugZap, Trash2 } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { type MessageKey, useLocale } from "../../i18n";
import { Menu, MenuItem } from "../../shell/Menu";
import { ArchiveAgentDialog } from "../ArchiveAgent";
import type { AgentListItem } from "../api";
import { AgentAvatar } from "../appearance";
import { activityFor, ago, changeLabel, sparkPaths, type WeekStat, weekStat } from "../home-model";
import { iconButton } from "./icon-button";

function Sparkline({ values, tone, label }: { values: number[]; tone: "accent" | "error"; label: string }) {
  const { line, area } = sparkPaths(values);
  return (
    <svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className={`h-spark w-full ${tone === "accent" ? "text-accent" : "text-error"}`}
    >
      <path d={area} fill="currentColor" fillOpacity="0.12" />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Stat({
  total,
  spark,
  stat,
  tone,
}: {
  /** The week's total with its noun: "12 Messages". */
  total: MessageKey;
  /** The sparkline, for screen readers. */
  spark: MessageKey;
  stat: WeekStat;
  tone: "accent" | "error";
}) {
  const { t, locale } = useLocale();
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="text-content font-semibold tabular-nums text-primary">{t(total, { count: stat.total })}</span>
        <span className="text-small text-secondary">{changeLabel(stat, t, locale)}</span>
      </div>
      <Sparkline values={stat.series} tone={tone} label={t(spark)} />
    </div>
  );
}

export function AgentCard({
  agent,
  workspaceId,
  activity,
  order,
  canManage,
}: {
  agent: AgentListItem;
  workspaceId: string;
  activity: AgentActivity | undefined;
  /** Place in the cards' arrival (ADR-086); the stylesheet turns it into a delay. */
  order: number;
  /** `bot.delete`: may archive (ADR-090). */
  canManage: boolean;
}) {
  const navigate = useNavigate();
  const { t, locale } = useLocale();
  const [archiving, setArchiving] = useState(false);
  const data = activityFor(activity, agent.botId);
  const params = { workspaceId, botId: agent.botId };
  return (
    <article className="wk-agent-card wk-build-in group" style={{ "--wk-order": order } as CSSProperties}>
      <div className="flex items-start gap-5">
        <Link to="/w/$workspaceId/b/$botId" params={params} className="flex min-w-0 flex-1 items-start gap-5">
          <AgentAvatar appearance={agent.appearance} botId={agent.botId} />
          <span className="flex min-w-0 flex-col gap-1">
            <span dir="auto" className="truncate text-title font-semibold text-primary group-hover:text-accent-text">
              {agent.name}
            </span>
            <span className="flex items-center gap-3 text-small text-secondary">
              {agent.publishedVersionId ? (
                <Badge tone="success">{t("agentsHome.status.live")}</Badge>
              ) : (
                <Badge>{t("agentsHome.status.draft")}</Badge>
              )}
              <span dir="auto" className="truncate">
                {t("agentsHome.edited", { when: ago(agent.updatedAt, locale) })}
              </span>
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <Link
            to="/w/$workspaceId/b/$botId/test"
            params={params}
            className={iconButton}
            aria-label={t("agentsHome.testAgent", { name: agent.name })}
            title={t("agentsHome.test")}
          >
            <Play className="size-icon-lg" />
          </Link>
          <Link
            to="/w/$workspaceId/b/$botId"
            params={params}
            className={iconButton}
            aria-label={t("agentsHome.editAgent", { name: agent.name })}
            title={t("agentsHome.edit")}
          >
            <Pencil className="size-icon-lg" />
          </Link>
          <Menu
            label={t("agentsHome.moreFor", { name: agent.name })}
            align="end"
            triggerClassName={iconButton}
            trigger={<Ellipsis className="size-icon-lg" />}
          >
            {(close) => (
              <>
                <MenuItem
                  icon={<Activity />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/runs", params });
                  }}
                >
                  {t("agentsHome.menu.runs")}
                </MenuItem>
                <MenuItem
                  icon={<BookOpenText />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/knowledge", params });
                  }}
                >
                  {t("agentsHome.menu.knowledge")}
                </MenuItem>
                <MenuItem
                  icon={<PlugZap />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/connections", params });
                  }}
                >
                  {t("agentsHome.menu.connections")}
                </MenuItem>
                {canManage ? (
                  <>
                    <hr className="my-2 border-hairline" />
                    <MenuItem
                      icon={<Trash2 />}
                      tone="danger"
                      onSelect={() => {
                        close();
                        setArchiving(true);
                      }}
                    >
                      {t("agentsHome.menu.archive")}
                    </MenuItem>
                  </>
                ) : null}
              </>
            )}
          </Menu>
        </div>
      </div>
      {archiving ? (
        <ArchiveAgentDialog
          workspaceId={workspaceId}
          agent={agent}
          live={agent.publishedVersionId !== null}
          onClose={() => setArchiving(false)}
        />
      ) : null}
      {agent.summary ? (
        <p dir="auto" className="line-clamp-2 text-body text-secondary">
          {agent.summary}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-8 border-t border-hairline pt-6">
        <Stat
          total="agentsHome.card.messages"
          spark="agentsHome.card.messagesSpark"
          stat={weekStat(data?.messages)}
          tone="accent"
        />
        <Stat
          total="agentsHome.card.errors"
          spark="agentsHome.card.errorsSpark"
          stat={weekStat(data?.errors)}
          tone="error"
        />
      </div>
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div className="wk-agent-card" aria-hidden="true">
      <div className="flex items-center gap-5">
        <Skeleton className="size-tile-lg rounded-lg" />
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton className="h-4 w-11" />
          <Skeleton className="h-3 w-10" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-8 border-t border-hairline pt-6">
        <Skeleton className="h-spark w-full" />
        <Skeleton className="h-spark w-full" />
      </div>
    </div>
  );
}
