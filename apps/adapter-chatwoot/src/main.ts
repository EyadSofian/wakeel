import { loadConfig } from "./config";
import { fetchHttp } from "./http";
import { INACTIVITY_POLL_MS, runInactivity } from "./inactivity";
import { createAdapterServer } from "./server";
import { memoryStore, redisStore } from "./store";

const config = loadConfig(process.env);
const store = config.redisUrl ? redisStore(config.redisUrl) : memoryStore();
const log = (level: "info" | "warn" | "error", msg: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ level, time: new Date().toISOString(), service: "adapter-chatwoot", msg, ...data }));

const server = createAdapterServer({
  config,
  store,
  http: fetchHttp,
  now: Date.now,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  log,
});
server.listen(config.port, config.host, () =>
  log("info", "listening", {
    port: config.port,
    pairs: config.pairs.map((p) => p.id.slice(0, 4)),
    store: config.redisUrl ? "redis" : "memory",
  }),
);

// ADR-110 §2: router pairs' inactivity notes. A poll never throws; polls never overlap.
let polling = false;
const poller = setInterval(() => {
  if (polling) return;
  polling = true;
  void runInactivity({ config, store, http: fetchHttp, now: Date.now, log }).finally(() => {
    polling = false;
  });
}, INACTIVITY_POLL_MS);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    clearInterval(poller);
    server.close(() => process.exit(0));
  });
}
