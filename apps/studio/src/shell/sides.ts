import type { MemberAccess, WorkspaceRole } from "@wakeel/contracts/browser";
import { useEffect } from "react";

/**
 * The two sides of a workspace (ADR-135): building the agents (`build`, shown as Studio) and serving
 * the customers (`serve`, shown as Desk). The names people read live in the messages only. The column
 * follows what the member may open (ADR-136); the API is what refuses.
 */
export type Side = "build" | "serve";

export const SIDE_HOME = {
  build: "/w/$workspaceId",
  serve: "/w/$workspaceId/inbox",
} as const satisfies Record<Side, string>;

const SERVE = /^\/w\/[^/]+\/(inbox|contacts|deals|tasks|tickets|channels|pipelines)(\/|$)/;
const SHARED = /^\/w\/[^/]+\/settings(\/|$)/;

/** The side a page is on, or null for settings and the team, which belong to both. */
export function sideOf(path: string): Side | null {
  if (SHARED.test(path)) return null;
  return SERVE.test(path) ? "serve" : "build";
}

/**
 * The sides a member may open, from what they hold. Before that is known, both: an owner's column
 * must not grow a switch a moment after it appears.
 */
export function sidesOpen(permissions: readonly string[] | undefined): readonly Side[] {
  if (!permissions) return ["build", "serve"];
  return [
    ...(permissions.includes("bot.read") ? (["build"] as const) : []),
    ...(permissions.includes("inbox.read") ? (["serve"] as const) : []),
  ];
}

/**
 * Where to start: the only side a member may open; else the side used last; with none yet, Desk for
 * staff who answer customers.
 */
export function landingSide(
  last: Side | null,
  role: WorkspaceRole | null | undefined,
  access: MemberAccess = "all",
): Side {
  if (access !== "all") return access === "desk" ? "serve" : "build";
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
export function useSide(
  path: string,
  role: WorkspaceRole | null | undefined,
  permissions: readonly string[] | undefined,
): Side {
  const own = sideOf(path);
  const open = sidesOpen(permissions);
  useEffect(() => {
    if (own) keepSide(own);
  }, [own]);
  const side = own ?? landingSide(lastSide(), role);
  return open.length === 1 && open[0] ? open[0] : side;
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
