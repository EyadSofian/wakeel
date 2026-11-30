import { z } from "zod";

/**
 * The demo server's environment (ADR-061). It holds one bridge key and nothing else: no database,
 * Redis or object-store credentials. A missing or invalid variable stops the process with its name.
 */
const Env = z.object({
  DEMO_API_URL: z.url().transform((u) => u.replace(/\/+$/u, "")),
  DEMO_BRIDGE_KEY: z.string().startsWith("wk_bridge_", "must be a bridge key (wk_bridge_…)"),
  /** The secret path segment: /try/<token>. The only gate, so it must be long and random. */
  DEMO_PATH_TOKEN: z.string().regex(/^[A-Za-z0-9_-]{24,128}$/u, "must be 24–128 letters, digits, - or _"),
  DEMO_TITLE: z.string().min(1).max(80).default("إنجوسوفت"),
  DEMO_HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4700),
  /** Per visitor address. */
  DEMO_MESSAGES_PER_MINUTE: z.coerce.number().int().min(1).default(20),
  DEMO_MESSAGES_PER_DAY: z.coerce.number().int().min(1).default(300),
});

export type DemoConfig = {
  apiUrl: string;
  bridgeKey: string;
  pathToken: string;
  title: string;
  host: string;
  port: number;
  perMinute: number;
  perDay: number;
};

export function demoConfig(env: NodeJS.ProcessEnv = process.env): DemoConfig {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Demo configuration: ${issue?.path.join(".") ?? "environment"} ${issue?.message ?? "is invalid"}.`);
  }
  const e = parsed.data;
  return {
    apiUrl: e.DEMO_API_URL,
    bridgeKey: e.DEMO_BRIDGE_KEY,
    pathToken: e.DEMO_PATH_TOKEN,
    title: e.DEMO_TITLE,
    host: e.DEMO_HOST,
    port: e.PORT,
    perMinute: e.DEMO_MESSAGES_PER_MINUTE,
    perDay: e.DEMO_MESSAGES_PER_DAY,
  };
}
