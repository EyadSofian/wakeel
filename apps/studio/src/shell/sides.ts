import type { WorkspaceRole } from "@wakeel/contracts/browser";
import { useEffect } from "react";

/**
 * The two sides of a workspace (ADR-135): building the agents (`build`, shown as Studio) and serving
 * the customers (`serve`, shown as Diwan). The names people read live in the messages only. A side is
 * navigation, never permission: the API decides what a member may do.
 */
export type Side = "build" | "serve";

export const SIDE_HOME = {
  build: "/w/$workspaceId",
  serve: "/w/$workspaceId/inbox",
} as const satisfies Record<Side, string>;

const SERVE = /^\/w\/[^/]+\/(inbox|contacts|deals|tasks|channels|pipelines)(\/|$)/;
const SHARED = /^\/w\/[^/]+\/settings(\/|$)/;

/** The side a page is on, or null for settings and the team, which belong to both. */
export function sideOf(path: string): Side | null {
  if (SHARED.test(path)) return null;
  return SERVE.test(path) ? "serve" : "build";
}

/** Where to start: the side used last; with none yet, Diwan for staff who answer customers. */
export function landingSide(last: Side | null, role: WorkspaceRole | null | undefined): Side {
  return last ?? (role === "agent" ? "serve" : "build");
}

const STORAGE_KEY = "wakeel-studio-side";

/** The side used last in this browser. */
export function lastSide(): Side | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "build" || value === "serve" ? value : null;
  } catch {
    return null;
  }
}

function keepSide(side: Side): void {
  try {
    localStorage.setItem(STORAGE_KEY, side);
  } catch {
    // Without storage a shared page falls back to the member's default side.
  }
}

/** The side the column shows on `path`: the page's own, or on a shared page the one just left. */
export function useSide(path: string, role: WorkspaceRole | null | undefined): Side {
  const own = sideOf(path);
  useEffect(() => {
    if (own) keepSide(own);
  }, [own]);
  return own ?? landingSide(lastSide(), role);
}

export interface Place {
  pathname: string;
  search: Record<string, unknown>;
}

/** Where each side of each workspace was left, for this tab only: a reload starts from the homes. */
const places = new Map<string, Place>();

export function rememberPlace(workspaceId: string, { pathname, search }: Place): void {
  const side = sideOf(pathname);
  if (!side) return;
  // `?connect=` opens the connect dialog (channelsRoute); coming back must not open it again.
  places.set(`${workspaceId}:${side}`, { pathname, search: "connect" in search ? {} : search });
}

export function placeOf(workspaceId: string, side: Side): Place | undefined {
  return places.get(`${workspaceId}:${side}`);
}
