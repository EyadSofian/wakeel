import { Plus } from "@phosphor-icons/react";
import { Banner, Button } from "@wakeel/ui";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../shell/AppShell";
import { AddComponentDialog, type AddTab } from "./AddComponent";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { ArchitectPanel } from "./Architect";
import { Breadcrumb } from "./Breadcrumb";
import { Inspector } from "./Inspector";
import type { Selection } from "./model";
import { useAgent } from "./store";

/**
 * Build (ADR-086): two zones. Wakeelk Architect on the start side, where a builder describes a
 * change in plain words, and the agent as a graph in the rest. A part's settings open in a drawer
 * over the graph only once the part is clicked, and close with the drawer's button or Escape.
 */
export function BuildScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const spec = useAgent((s) => s.spec);
  const selection = useAgent((s) => s.selection);
  const select = useAgent((s) => s.select);
  const [adding, setAdding] = useState<AddTab | null>(null);
  const [inspecting, setInspecting] = useState(false);
  // Bumped when the Architect applies a change, so the graph plays its build sequence again.
  const [build, setBuild] = useState(0);

  const open = useCallback(
    (s: Selection) => {
      select(s);
      setInspecting(true);
    },
    [select],
  );
  const close = useCallback(() => setInspecting(false), []);

  useEffect(() => {
    if (!inspecting) return;
    const onKey = (e: KeyboardEvent) => {
      // A dialog above the drawer handles its own Escape.
      if (e.key === "Escape" && adding === null) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inspecting, adding, close]);

  return (
    <AppShell
      title={<Breadcrumb workspaceId={workspaceId} page="Build" />}
      workspaceId={workspaceId}
      botId={botId}
      active="Build"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      panel={<ArchitectPanel workspaceId={workspaceId} botId={botId} onApplied={() => setBuild((n) => n + 1)} />}
    >
      <div className="flex h-full flex-col">
        <ConflictBanner />
        <IssuesBanner onOpen={() => setInspecting(true)} open={inspecting} />
        <div className="relative min-h-0 flex-1 overflow-hidden">
          <AgentGraph
            key={build}
            spec={spec}
            {...(inspecting ? { selection } : {})}
            onSelect={open}
            minFitZoom={0.6}
            cascade
          />
          <div className="wk-graph-toolbar">
            <Button
              variant="secondary"
              size="compact"
              icon={<Plus className="size-icon" weight="bold" />}
              onClick={() => setAdding("all")}
            >
              Add component
            </Button>
          </div>
          {inspecting ? (
            <div className="wk-drawer">
              <Inspector workspaceId={workspaceId} botId={botId} onClose={close} />
            </div>
          ) : null}
        </div>
      </div>
      <AddComponentDialog
        workspaceId={workspaceId}
        botId={botId}
        spec={spec}
        open={adding !== null}
        tab={adding ?? "all"}
        onTab={setAdding}
        onClose={() => setAdding(null)}
        onSelect={open}
      />
    </AppShell>
  );
}

/** With the drawer closed the highlighted field is out of sight, so the banner opens it. */
function IssuesBanner({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const issues = useAgent((s) => s.issues);
  if (issues.length === 0) return null;
  return (
    <div className="px-6 pt-6">
      <Banner
        tone="warning"
        title={
          issues.length === 1
            ? "One field needs attention before the draft saves"
            : `${issues.length} fields need attention before the draft saves`
        }
      >
        <span className="flex items-center justify-between gap-6">
          <span dir="auto">{issues[0]?.message}</span>
          {open ? null : (
            <Button size="compact" onClick={onOpen}>
              Show the field
            </Button>
          )}
        </span>
      </Banner>
    </div>
  );
}
