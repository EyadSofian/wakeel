import { grantAdmin, sql } from "@wakeel/db";
import { type Browser, type Stack, signUp } from "./stack";

/**
 * A signed-up person made a Back Office administrator with a built-in role: verified, two-factor
 * on, and granted directly in the database (no route can mint an administrator from nothing).
 */
export async function adminWith(stack: Stack, roleKey: string): Promise<Browser> {
  const browser = await signUp(stack.app);
  await stack.db.platform.execute(
    sql`update users set email_verified = true, two_factor_enabled = true where id = ${browser.userId}`,
  );
  await grantAdmin(stack.db.platform, { userId: browser.userId, roleKey, grantedBy: browser.userId });
  return browser;
}

/** A signed-up customer with a verified address and a workspace of their own. */
export async function customerWorkspace(stack: Stack): Promise<{ owner: Browser; workspaceId: string }> {
  const owner = await signUp(stack.app);
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${owner.userId}`);
  const slug = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const res = await owner.send("POST", "/v1/workspaces", { name: "Customer", slug });
  if (res.statusCode !== 201) throw new Error(`workspace: ${res.statusCode} ${res.body}`);
  return { owner, workspaceId: res.json().id as string };
}
