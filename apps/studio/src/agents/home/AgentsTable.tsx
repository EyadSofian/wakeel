// The agents as a table, each row with its test link and actions menu, and the table's skeleton.
import { Link, useNavigate } from "@tanstack/react-router";
import type { AgentActivity } from "@wakeel/contracts/browser";
import { Badge, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { Activity, Ellipsis, Pencil, Play, Trash2 } from "lucide-react";
import { useState } from "react";
import { useLocale, useT } from "../../i18n";
import { Menu, MenuItem } from "../../shell/Menu";
import { ArchiveAgentDialog } from "../ArchiveAgent";
import type { AgentListItem } from "../api";
import { AgentAvatar } from "../appearance";
import { activityFor, ago, weekStat } from "../home-model";
import { iconButton } from "./icon-button";

function AgentRowActions({
  agent,
  workspaceId,
  canManage,
}: {
  agent: AgentListItem;
  workspaceId: string;
  canManage: boolean;
}) {
  const navigate = useNavigate();
  const t = useT();
  const [archiving, setArchiving] = useState(false);
  const params = { workspaceId, botId: agent.botId };
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        to="/w/$workspaceId/b/$botId/test"
        params={params}
        className={iconButton}
        aria-label={t("agentsHome.testAgent", { name: agent.name })}
        title={t("agentsHome.test")}
      >
        <Play className="size-icon" />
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
              icon={<Pencil />}
              onSelect={() => {
                close();
                void navigate({ to: "/w/$workspaceId/b/$botId", params });
              }}
            >
              {t("agentsHome.edit")}
            </MenuItem>
            <MenuItem
              icon={<Activity />}
              onSelect={() => {
                close();
                void navigate({ to: "/w/$workspaceId/b/$botId/runs", params });
              }}
            >
              {t("agentsHome.menu.conversations")}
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
      {archiving ? (
        <ArchiveAgentDialog
          workspaceId={workspaceId}
          agent={agent}
          live={agent.publishedVersionId !== null}
          onClose={() => setArchiving(false)}
        />
      ) : null}
    </div>
  );
}

export function AgentsTable({
  list,
  workspaceId,
  activity,
  canManage,
}: {
  list: AgentListItem[];
  workspaceId: string;
  activity: AgentActivity | undefined;
  canManage: boolean;
}) {
  const { t, locale, formatNumber } = useLocale();
  return (
    <Table stack label={t("agentsHome.table.label")}>
      <THead>
        <tr>
          <Th>{t("agentsHome.table.agent")}</Th>
          <Th>{t("agentsHome.table.status")}</Th>
          <Th className="text-end">
            {t("agentsHome.table.messages")}
            <span className="sr-only">{t("agentsHome.table.lastWeek")}</span>
          </Th>
          <Th className="text-end">
            {t("agentsHome.table.errors")}
            <span className="sr-only">{t("agentsHome.table.lastWeek")}</span>
          </Th>
          <Th>
            <span className="sr-only">{t("agentsHome.table.actions")}</span>
          </Th>
        </tr>
      </THead>
      <tbody>
        {list.map((a) => {
          const data = activityFor(activity, a.botId);
          return (
            <Tr key={a.botId}>
              <Td>
                <Link
                  to="/w/$workspaceId/b/$botId"
                  params={{ workspaceId, botId: a.botId }}
                  className="flex min-w-0 items-center gap-5"
                >
                  <AgentAvatar appearance={a.appearance} botId={a.botId} />
                  <span className="flex min-w-0 flex-col">
                    <span dir="auto" className="truncate text-body font-medium text-primary">
                      {a.name}
                    </span>
                    <span dir="auto" className="truncate text-small text-tertiary">
                      {t("agentsHome.edited", { when: ago(a.updatedAt, locale) })}
                    </span>
                  </span>
                </Link>
              </Td>
              <Td>
                {a.publishedVersionId ? (
                  <Badge tone="success">{t("agentsHome.status.live")}</Badge>
                ) : (
                  <Badge>{t("agentsHome.status.draft")}</Badge>
                )}
              </Td>
              <Td className="text-end tabular-nums">{formatNumber(weekStat(data?.messages).total)}</Td>
              <Td className="text-end tabular-nums">{formatNumber(weekStat(data?.errors).total)}</Td>
              <Td>
                <AgentRowActions agent={a} workspaceId={workspaceId} canManage={canManage} />
              </Td>
            </Tr>
          );
        })}
      </tbody>
    </Table>
  );
}

export function TableSkeleton() {
  return (
    <div className="flex flex-col gap-5 px-8 pb-8" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-5">
          <Skeleton className="size-tile-lg rounded-lg" />
          <Skeleton className="h-4 w-full" />
        </div>
      ))}
    </div>
  );
}
