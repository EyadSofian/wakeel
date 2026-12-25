import { BSON, MongoClient } from "mongodb";
import { APP_NAME, type Driver, Failure, TABLE_LIMIT, tlsOf } from "./driver.ts";

/** Collections described for the builder. */
const MAX_COLLECTIONS = 60;
const MAX_COLUMNS = 200;
const TIMED_OUT = 50;

/** How a server, or Atlas in front of it, answers a wrong user, password or database. */
const isLogin = (error: unknown) => {
  const e = error as { code?: number; codeName?: string };
  return e.code === 18 || e.code === 8000 || e.codeName === "AuthenticationFailed" || e.codeName === "AtlasError";
};

export const mongodb: Driver = async (target, ask, sink) => {
  // This driver has no setting for the lowest version; Node's own is TLS 1.2, as asked for elsewhere.
  const { minVersion: _, ...tls } = tlsOf(target);
  const host = target.address.host.includes(":") ? `[${target.address.host}]` : target.address.host;
  const open = async (authSource: string) => {
    const client = new MongoClient(`mongodb://${host}:${target.address.port}/`, {
      auth: { username: target.username, password: target.password },
      authSource,
      tls: true,
      ...tls,
      servername: target.serverName,
      // Without this the driver would follow whatever addresses the server lists.
      directConnection: true,
      readPreference: "secondaryPreferred",
      maxPoolSize: 1,
      retryReads: false,
      appName: APP_NAME,
      connectTimeoutMS: target.timeoutMs,
      socketTimeoutMS: target.timeoutMs,
      serverSelectionTimeoutMS: target.timeoutMs,
    } as never);
    // There is one server to try, so its first refusal is the answer; the driver would keep trying.
    const refused = new Promise<never>((_resolve, reject) => {
      client.once("serverHeartbeatFailed", (event) => reject(event.failure));
    });
    await Promise.race([client.db(target.database).command({ ping: 1 }), refused]);
    refused.catch(() => undefined);
    return client;
  };
  // Accounts usually live in `admin`; a small server may keep one in the database itself.
  const client = await open("admin").catch((error: unknown) => {
    if (!isLogin(error)) throw error;
    return open(target.database).catch((second: unknown) => {
      throw isLogin(second) ? new Failure("login", second) : second;
    });
  });
  sink.signedIn();
  const leave = () => client.close();
  const db = client.db(target.database);

  if (ask.kind === "tables") {
    sink.columns(["table", "column", "type"]);
    const names = (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((c) => c.name)
      .filter((name) => !name.startsWith("system."))
      .sort();
    let left = TABLE_LIMIT;
    for (const name of names.slice(0, MAX_COLLECTIONS)) {
      // One document shows the usual fields. Only their names and types leave this thread.
      const sample = await db.collection(name).findOne({}, { maxTimeMS: 2_000 });
      for (const [field, value] of Object.entries(sample ?? { _id: "" }))
        if (left-- <= 0 || !sink.row([name, field, typeName(value)])) return leave;
    }
    return leave;
  }

  if (ask.kind === "find") {
    // Documents need not share fields, so the columns are known only at the end.
    const columns = Object.keys(ask.projection ?? {}).filter((k) => ask.projection?.[k]);
    const cursor = db.collection(ask.collection).find(BSON.EJSON.deserialize(ask.filter as never) as never, {
      ...(ask.projection ? { projection: ask.projection } : {}),
      ...(ask.sort ? { sort: ask.sort as never } : {}),
      maxTimeMS: Math.ceil(target.timeoutMs),
      batchSize: 200,
    });
    try {
      for await (const document of cursor) {
        const fields = document as Record<string, unknown>;
        for (const key of Object.keys(fields))
          if (!columns.includes(key) && columns.length < MAX_COLUMNS) columns.push(key);
        if (!sink.row(columns.map((c) => plain(fields[c])))) break;
      }
    } catch (error) {
      throw (error as { code?: number }).code === TIMED_OUT ? new Failure("timeout", error) : error;
    }
    sink.columns(columns);
  }
  return leave;
};

const bsonType = (value: unknown) => (value as { _bsontype?: string } | null)?._bsontype;

function typeName(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (value instanceof Date) return "date";
  if (Array.isArray(value)) return "array";
  return bsonType(value)?.toLowerCase() ?? typeof value;
}

/** MongoDB's own types as text; a nested document as JSON. */
function plain(value: unknown): unknown {
  if (value === null || typeof value !== "object" || value instanceof Date) return value;
  const type = bsonType(value);
  if (type) return type === "Binary" ? new Uint8Array() : String(value);
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && bsonType(v) ? String(v) : v,
  );
}
