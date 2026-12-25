import { readFileSync } from "node:fs";
import { type AddressInfo, createServer, type Server } from "node:net";
import { databaseServer, egressDatabasePort, prepareLookup } from "@wakeel/connectors";
import { DatabaseConnectionRequest } from "@wakeel/contracts";
import { createLogger } from "@wakeel/telemetry";
import { FakeClock } from "@wakeel/testing";
import type { StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createEgressServer } from "../../src/server";
import { CAPABILITY_KEY, PUBLIC_TLS, TestResolver, TLS_CERT, TOKEN, WORKSPACE } from "../harness";

/**
 * `POST /v1/query` (ADR-137) against a real server of each engine, with the certificate of the other
 * suites. The dialer sends the public test address to that server and every other address to a canary.
 */
export const TLS_KEY = readFileSync(new URL("../fixtures/secure-test.key", import.meta.url), "utf8");
export { TLS_CERT };
export const PASSWORD = "fixture-Db-password-9";
export const HOST = "secure.test";
/**
 * Four real servers start at once, and on a small runner a lookup that takes 0.2 s took over 2 s. Tests that ask
 * several things need more than the 10 s the rest of the service gets. The service's own deadlines
 * are tested separately and do not change.
 */
const REAL_SERVER = { timeout: 30_000 };

export interface Fixture {
  engine: "postgres" | "mysql" | "sqlserver" | "mongodb";
  database: string;
  username: string;
  start(): Promise<{ container: StartedTestContainer; port: number }>;
  /** Everything the shared tests ask, in the engine's own words. */
  queries: {
    byPhone: string;
    byCity: string;
    count: string;
    all: string;
    /** Each must be refused or change nothing. */
    writes: string[];
    slow?: string;
    broken: string;
    extra?: string[];
  };
}

export const ORDERS = [
  [1, "01012345678", "القاهرة", 1250.5, "2026-12-01"],
  [2, "01098765432", "Riyadh", 300, "2026-12-02"],
  [3, "01012345678", "القاهرة", 75, "2026-12-03"],
] as const;

type Body = Record<string, unknown>;

export function databaseSuite(fixture: Fixture) {
  let running: Awaited<ReturnType<Fixture["start"]>>;
  let server: Server;
  let canary: Server;
  let canaryHits = 0;
  let resolver: TestResolver;
  let url = "";
  let logs = "";

  beforeAll(async () => {
    running = await fixture.start();
  }, 240_000);
  afterAll(() => running?.container.stop());

  beforeEach(async () => {
    canaryHits = 0;
    logs = "";
    canary = createServer((s) => {
      canaryHits++;
      s.destroy();
    });
    await new Promise<void>((r) => canary.listen(0, "127.0.0.1", r));
    resolver = new TestResolver();
    resolver.set(HOST, [PUBLIC_TLS]);
    const http = createEgressServer({
      token: TOKEN,
      capabilityKey: CAPABILITY_KEY,
      resolver,
      clock: new FakeClock(),
      rate: { perMinute: 600, burst: 100 },
      logger: createLogger({
        service: "egress",
        level: "info",
        destination: {
          write: (l: string) => {
            logs += l;
          },
        },
      }),
      dial: (address) =>
        address === PUBLIC_TLS
          ? { host: "127.0.0.1", port: running.port }
          : { host: "127.0.0.1", port: (canary.address() as AddressInfo).port },
      tls: { ca: [TLS_CERT] },
    });
    server = http;
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/v1/query`;
  });

  afterEach(async () => {
    expect(canaryHits, "an unchecked address was dialled").toBe(0);
    expect(logs).not.toContain(PASSWORD);
    expect(logs).not.toContain("01012345678");
    await Promise.all([server, canary].map((s) => new Promise((r) => s.close(r))));
  });

  const ask = async (body: Body = {}, over: Body = {}) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({
        workspaceId: WORKSPACE,
        server: {
          engine: fixture.engine,
          host: HOST,
          port: 1,
          database: fixture.database,
          username: fixture.username,
          password: PASSWORD,
          ...over,
        },
        ...body,
      }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: a test reads whichever of the two shapes came back.
    return { status: res.status, body: (await res.json()) as any };
  };
  const query = (text: string, values: Body = {}, body: Body = {}) => ask({ query: { text, values }, ...body });
  const { queries } = fixture;

  describe(`${fixture.engine}: signing in`, REAL_SERVER, () => {
    test("the right details are accepted, and nothing is read", async () => {
      expect(await ask()).toEqual({ status: 200, body: { columns: [], rows: [], more: false } });
    });

    test("a wrong password says so", async () => {
      const res = await ask({}, { password: "not-the-password-1A" });
      expect(res.body.code).toBe("database_login_rejected");
    });

    test("a certificate nobody vouches for is refused, and the customer's own is accepted", async () => {
      resolver.set("other-name.test", [PUBLIC_TLS]);
      const wrong = await ask({}, { host: "other-name.test" });
      expect(wrong.body.code).toBe("fetch_failed");
      expect(JSON.stringify(wrong.body)).toContain("certificate");
      if (fixture.engine !== "sqlserver") {
        const pinned = await ask({}, { host: "other-name.test", certificate: TLS_CERT.trim() });
        expect(pinned.status, JSON.stringify(pinned.body)).toBe(200);
      }
    });

    test("a private address is refused before anything is dialled", async () => {
      resolver.set("inside.test", ["10.0.0.5"]);
      expect((await ask({}, { host: "inside.test" })).body.code).toBe("fetch_blocked");
      expect((await ask({}, { host: "127.0.0.1" })).body.code).toBe("fetch_blocked");
      expect((await ask({}, { host: "169.254.169.254" })).body.code).toBe("fetch_blocked");
    });
  });

  describe(`${fixture.engine}: reading`, REAL_SERVER, () => {
    const cell = (body: { columns: string[]; rows: unknown[][] }, row: number, name: string) =>
      body.rows[row]?.[body.columns.findIndex((c) => c.toLowerCase() === name)];

    test("finds rows by a value, with Arabic text and numbers intact", async () => {
      const res = await query(queries.byPhone, { phone: "01012345678" });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.rows).toHaveLength(2);
      expect(cell(res.body, 0, "city")).toBe("القاهرة");
      expect(Number(cell(res.body, 0, "amount"))).toBe(1250.5);
      expect(String(cell(res.body, 0, "placed"))).toMatch(/^2026-12-01/);
      const city = await query(queries.byCity, { city: "القاهرة" });
      expect(city.body.rows).toHaveLength(2);
    });

    test("the client the worker and the api use gets the same rows", async () => {
      const port = egressDatabasePort({ egressUrl: url, egressToken: TOKEN, workspaceId: WORKSPACE });
      const server = databaseServer(
        DatabaseConnectionRequest.parse({
          provider: "database",
          name: "Shop",
          engine: fixture.engine,
          host: HOST,
          port: 1,
          database: fixture.database,
          username: fixture.username,
          password: PASSWORD,
        }),
      );
      const parameters = [{ name: "phone", type: "text" as const, description: "", endUser: "phone" }];
      const lookup = prepareLookup(
        fixture.engine,
        { query: queries.byPhone, parameters },
        { phone: "01098765432" },
        { phone: "٠١٠١٢٣٤٥٦٧٨" },
      );
      expect((await port(server, { query: lookup, maxRows: 5, maxCell: 500 })).rows).toHaveLength(2);
      await expect(port({ ...server, password: "wrong-Password-1" })).rejects.toMatchObject({
        code: "database_login_rejected",
      });
    });

    test("a value stays a value, whatever it says", async () => {
      for (const phone of ["' or '1'='1", "x'; drop table orders; --", '{"$ne": null}', "$ne", "\\' or 1=1 #"])
        expect((await query(queries.byPhone, { phone })).body.rows, phone).toEqual([]);
      expect((await query(queries.count)).body.rows).toHaveLength(ORDERS.length);
    });

    test("stops at the row limit and says there was more", async () => {
      const cut = await query(queries.all, {}, { maxRows: 2 });
      expect(cut.body.rows).toHaveLength(2);
      expect(cut.body.more).toBe(true);
      const whole = await query(queries.all, {}, { maxRows: 3 });
      expect(whole.body).toMatchObject({ more: false });
    });

    test("no way to change anything", async () => {
      for (const text of queries.writes) {
        const res = await query(text);
        expect(["database_query_refused", "database_query_failed"], text).toContain(res.body.code);
      }
      expect((await query(queries.count)).body.rows).toHaveLength(ORDERS.length);
    });

    test("a mistake in the query comes back in the database's words", async () => {
      const res = await query(queries.broken);
      if (fixture.engine === "mongodb") expect(res.body.code).toBe("database_query_refused");
      else {
        expect(res.body.code).toBe("database_query_failed");
        expect(res.body.detail).toMatch(/nope/);
      }
    });

    test("lists the tables and their columns", async () => {
      const res = await ask({ tables: true, maxRows: 3000 });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const mine = (res.body.rows as string[][]).filter((r) => r[0] === "orders").map((r) => r[1]);
      expect(mine).toEqual(expect.arrayContaining(["phone", "city", "amount"]));
    });

    if (queries.slow) {
      test("a query that takes too long is stopped by the server", async () => {
        const res = await query(queries.slow ?? "", {}, { timeoutMs: 1_000 });
        expect(res.body.code, JSON.stringify(res.body)).toBe("database_timeout");
      });
    }
  });
}
