import { fileURLToPath } from "node:url";
import { demoConfig } from "./config";
import { createLimiter } from "./limiter";
import { createDemoServer } from "./server";

const config = demoConfig();
const log = (level: "info" | "warn" | "error", message: string, meta: Record<string, unknown> = {}) =>
  console[level === "info" ? "log" : level](JSON.stringify({ level, message, ...meta, at: new Date().toISOString() }));

const server = createDemoServer({
  config,
  limiter: createLimiter({ perMinute: config.perMinute, perDay: config.perDay, now: Date.now }),
  staticDir: fileURLToPath(new URL("../../dist/", import.meta.url)),
  fetch,
  log,
});
server.listen(config.port, config.host, () => log("info", "Demo chat listening", { port: config.port }));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.close(() => process.exit(0)));
