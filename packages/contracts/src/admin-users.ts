import { z } from "zod";
import { UserId, WorkspaceId } from "./common";

/**
 * Users in the Back Office (ADR-098 §5): one person's account facts, and the reasons an
 * administrator gives for suspending, restoring or signing them out. Nothing here is secret: no
 * password material, token, two-factor secret or session id is ever part of these shapes.
 */

export const SignInMethod = z.enum(["password", "google", "other"]);
export type SignInMethod = z.infer<typeof SignInMethod>;

export const AdminUserDetail = z.object({
  id: UserId,
  email: z.string(),
  name: z.string(),
  emailVerified: z.boolean(),
  twoFactorEnabled: z.boolean(),
  createdAt: z.coerce.date(),
  lastSignInAt: z.coerce.date().nullable(),
  suspendedAt: z.coerce.date().nullable(),
  suspendedReason: z.string().nullable(),
  /** Holds a live platform administrator grant: such a person cannot be suspended here. */
  isAdmin: z.boolean(),
  signInMethods: z.array(SignInMethod),
  /** Sessions that have not expired. Their ids and tokens are never returned. */
  liveSessions: z.number().int().min(0),
  workspaces: z.array(
    z.object({ id: WorkspaceId, name: z.string(), slug: z.string(), role: z.string(), plan: z.string() }),
  ),
});
export type AdminUserDetail = z.infer<typeof AdminUserDetail>;

export const UserReasonRequest = z.object({
  reason: z.string().trim().min(8, "Give a reason of at least 8 characters").max(500),
});
export type UserReasonRequest = z.infer<typeof UserReasonRequest>;

/** What suspending or signing a person out answers: how many sessions were ended. */
export const SessionsEnded = z.object({ sessionsEnded: z.number().int().min(0) });
export type SessionsEnded = z.infer<typeof SessionsEnded>;
