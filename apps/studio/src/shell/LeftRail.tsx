import { Link } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { WakeelkIcon, type WakeelkIconName } from "@wakeel/ui";

const DESTINATIONS = [
  { label: "Workflows", icon: "workflows", to: "/w/$workspaceId/b/$botId" },
  { label: "Knowledge", icon: "knowledge", to: "/w/$workspaceId/b/$botId/knowledge" },
  { label: "Tables", icon: "tables", to: "/w/$workspaceId/b/$botId/tables" },
  { label: "Variables", icon: "variables", to: "/w/$workspaceId/b/$botId/variables" },
  { label: "Versions", icon: "versions", to: "/w/$workspaceId/b/$botId/versions" },
  { label: "Evals", icon: "evals", to: "/w/$workspaceId/b/$botId/evals" },
  { label: "Conversations", icon: "conversations", to: "/w/$workspaceId/b/$botId/conversations" },
  { label: "Connections", icon: "connections", to: "/w/$workspaceId/b/$botId/connections" },
] as const;

type RailRoute = (typeof DESTINATIONS)[number]["to"] | "/w/$workspaceId" | "/w/$workspaceId/settings/general";

function RailItem({
  label,
  icon,
  to,
  workspaceId,
  botId,
  active,
}: {
  label: string;
  icon: WakeelkIconName;
  to: RailRoute;
  workspaceId: string;
  botId?: string;
  active: boolean;
}) {
  return (
    <div className="wk-rail-item">
      <Link
        to={to}
        activeOptions={{ exact: true }}
        params={{ workspaceId, botId: botId ?? "" }}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className="wk-rail-link"
      >
        <WakeelkIcon name={icon} className="wk-rail-icon" />
      </Link>
      <span className="wk-rail-tooltip" aria-hidden="true">
        {label}
      </span>
    </div>
  );
}

/** Contextual destinations: bot sections only appear when a bot is actually open. */
export function LeftRail({ active, workspaceId, botId }: { active?: string; workspaceId?: string; botId?: string }) {
  const brand = <img src={BRAND.logo.mark} alt={BRAND.name} className="wk-rail-mark" />;
  return (
    <aside className="wk-rail">
      <div className="wk-rail-brand">
        {workspaceId ? (
          <Link
            to="/w/$workspaceId"
            params={{ workspaceId }}
            aria-label={`${BRAND.name} home`}
            className="wk-rail-brand-link"
          >
            {brand}
          </Link>
        ) : (
          brand
        )}
      </div>
      <nav aria-label="Studio" className="wk-rail-navigation">
        {workspaceId ? (
          <>
            <RailItem
              label="Home"
              icon="home"
              to="/w/$workspaceId"
              workspaceId={workspaceId}
              active={active === "Home"}
            />
            {botId ? (
              <>
                <span className="wk-rail-divider" aria-hidden="true" />
                <div className="wk-rail-sections">
                  {DESTINATIONS.map((item) => (
                    <RailItem
                      key={item.label}
                      {...item}
                      workspaceId={workspaceId}
                      botId={botId}
                      active={active === item.label}
                    />
                  ))}
                </div>
              </>
            ) : null}
            <div className="wk-rail-bottom">
              <RailItem
                label="Settings"
                icon="settings"
                to="/w/$workspaceId/settings/general"
                workspaceId={workspaceId}
                active={active === "Settings"}
              />
            </div>
          </>
        ) : null}
      </nav>
    </aside>
  );
}
