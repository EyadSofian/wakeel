import { type AddressInfo, createServer, type Server, type Socket } from "node:net";
import { createLogger } from "@wakeel/telemetry";
import { FakeClock } from "@wakeel/testing";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createEgressServer } from "../../src/server";
import { CAPABILITY_KEY, PUBLIC_TLS, TestResolver, TOKEN, WORKSPACE } from "../harness";

/** Servers that are not databases, or mean harm. The service must answer, and go on answering. */
let hostile: Server;
let service: Server;
let clock: FakeClock;
let resolver: TestResolver;
let dialled: { address: string; port: number }[];
let answer: (socket: Socket) => void;
const sockets = new Set<Socket>();

const listen = (server: Server) =>
  new Promise<number>((r) => server.listen(0, "127.0.0.1", () => r((server.address() as AddressInfo).port)));

let port = 0;
beforeEach(async () => {
  dialled = [];
  answer = (socket) => socket.end();
  hostile = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
    answer(socket);
  });
  const target = await listen(hostile);
  clock = new FakeClock();
  resolver = new TestResolver();
  resolver.set("db.test", [PUBLIC_TLS]);
  service = createEgressServer({
    token: TOKEN,
    capabilityKey: CAPABILITY_KEY,
    resolver,
    clock,
    rate: { perMinute: 600, burst: 100 },
    logger: createLogger({ service: "egress", level: "silent" }),
    dial: (address, p) => {
      dialled.push({ address, port: p });
      return { host: "127.0.0.1", port: target };
    },
  });
  port = await listen(service);
});
afterEach(async () => {
  for (const s of sockets) s.destroy();
  sockets.clear();
  await Promise.all([hostile, service].map((s) => new Promise((r) => s.close(r))));
});

const ask = async (server: Record<string, unknown> = {}, body: Record<string, unknown> = {}, token = TOKEN) => {
  const res = await fetch(`http://127.0.0.1:${port}/v1/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      workspaceId: WORKSPACE,
      server: {
        engine: "postgres",
        host: "db.test",
        port: 5432,
        database: "d",
        username: "u",
        password: "pw-secret",
        ...server,
      },
      ...body,
    }),
  });
  return { status: res.status, text: await res.text() };
};

const ENGINES = ["postgres", "mysql", "sqlserver", "mongodb"] as const;

test("a server that hangs up, and one that sends noise, end only their own lookup", async () => {
  const noises: ((socket: Socket) => void)[] = [
    (socket) => socket.end(),
    (socket) => socket.write(Buffer.alloc(4_096, 0xff)),
    (socket) => socket.once("data", () => socket.write(Buffer.from("S".repeat(500)))),
    (socket) => socket.once("data", () => socket.end("HTTP/1.1 400 Bad Request\r\n\r\n")),
  ];
  for (const noise of noises) {
    answer = noise;
    const all = await Promise.all(ENGINES.map((engine) => ask({ engine }, { timeoutMs: 1_000 })));
    for (const [i, res] of all.entries()) {
      expect(res.text, ENGINES[i]).toContain("fetch_failed");
      expect(res.text).not.toContain("pw-secret");
    }
  }
  expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
}, 30_000);

test("a server that offers no encryption never gets the password", async () => {
  let seen = "";
  answer = (socket) =>
    socket.on("data", (d) => {
      seen += d.toString("latin1");
      socket.write("N");
    });
  expect((await ask()).text).toContain("certificate");
  expect(seen).not.toContain("pw-secret");
});

test("a silent server is given up on at the deadline", async () => {
  const arrived = new Promise<void>((r) => {
    answer = () => r();
  });
  const pending = ask({}, { timeoutMs: 60_000 });
  await arrived;
  clock.advance(61_000);
  expect((await pending).text).toContain("did not answer in time");
});

test("tenant code cannot use it, and the password is never echoed back", async () => {
  expect((await ask({}, {}, "not-the-token")).status).toBe(401);
  const bad = await ask({ host: "not a host" });
  expect(bad.status).toBe(400);
  expect(bad.text).not.toContain("pw-secret");
  expect(dialled).toEqual([]);
});

test("a query that writes is refused before the server is even looked up", async () => {
  const res = await ask({}, { query: { text: "delete from orders" } });
  expect(res.text).toContain("database_query_refused");
  expect(resolver.calls).toEqual([]);
});

test("a cluster's record may only name servers of its own domain, each checked again", async () => {
  resolver.srv.set("_mongodb._tcp.shop.cluster.test", [
    { name: "elsewhere.evil.test", port: 27017 },
    { name: "one.cluster.test", port: 27018 },
    { name: "two.cluster.test", port: 27019 },
  ]);
  resolver.set("elsewhere.evil.test", [PUBLIC_TLS]);
  resolver.set("one.cluster.test", [PUBLIC_TLS]);
  resolver.set("two.cluster.test", [PUBLIC_TLS]);
  const server = { engine: "mongodb", host: "shop.cluster.test", port: 27017, srv: true };
  expect((await ask(server, { timeoutMs: 1_000 })).text).toContain("fetch_failed");
  expect(dialled.map((d) => d.port)).toEqual([27018, 27019]);

  dialled.length = 0;
  resolver.set("two.cluster.test", ["10.1.2.3"]);
  expect((await ask(server)).text).toContain("fetch_blocked");
  resolver.srv.set("_mongodb._tcp.shop.cluster.test", [{ name: "elsewhere.evil.test", port: 27017 }]);
  expect((await ask(server)).text).toContain("could not be found");
  expect(dialled.filter((d) => d.port === 27017)).toEqual([]);
});
