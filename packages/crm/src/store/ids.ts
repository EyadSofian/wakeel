import { currentWorkspace } from "@wakeel/db";

/** The workspace expression for inserts: always the one `withWorkspace` set, never a caller's id. */
export const workspaceNow = currentWorkspace;
