import { GenericContainer, Wait } from "testcontainers";
import { databaseSuite, ORDERS, PASSWORD, TLS_CERT, TLS_KEY } from "./suite";

const docs = ORDERS.map(([id, phone, city, amount, day]) => ({ id, phone, city, amount, placed: `D${day}` }));

databaseSuite({
  engine: "mongodb",
  database: "shop",
  username: "shop",
  async start() {
    const container = await new GenericContainer("mongo:8")
      .withEnvironment({
        MONGO_INITDB_ROOT_USERNAME: "root",
        MONGO_INITDB_ROOT_PASSWORD: PASSWORD,
        MONGO_INITDB_DATABASE: "shop",
      })
      .withCopyContentToContainer([
        { content: `${TLS_CERT.trim()}\n${TLS_KEY}`, target: "/tls/server.pem", mode: 0o644 },
        {
          // The account lives in the database itself, as on many small servers.
          content: `db.createUser({ user: "shop", pwd: "${PASSWORD}", roles: ["readWrite"] });
            db.orders.insertMany(${JSON.stringify(docs)}.map((d) => ({ ...d, placed: new Date(d.placed.slice(1)) })));`,
          target: "/docker-entrypoint-initdb.d/orders.js",
        },
      ])
      .withCommand([
        "--tlsMode",
        "preferTLS",
        "--tlsCertificateKeyFile",
        "/tls/server.pem",
        "--tlsCAFile",
        "/tls/server.pem",
        "--tlsAllowConnectionsWithoutCertificates",
      ])
      .withExposedPorts(27017)
      .withWaitStrategy(Wait.forLogMessage(/Waiting for connections/, 2))
      .start();
    return { container, port: container.getMappedPort(27017) };
  },
  queries: {
    byPhone: '{"collection": "orders", "filter": {"phone": ":phone"}, "sort": {"id": 1}}',
    byCity: '{"collection": "orders", "filter": {"city": {"$regex": ":city"}}}',
    count: '{"collection": "orders"}',
    all: '{"collection": "orders", "projection": {"_id": 0, "id": 1, "city": 1}}',
    writes: [
      '{"collection": "orders", "filter": {"$where": "db.orders.drop()"}}',
      '{"collection": "orders", "filter": {"$expr": {"$function": {"body": "x", "args": [], "lang": "js"}}}}',
      '{"delete": "orders"}',
      '{"collection": "system.users"}',
    ],
    broken: '{"collection": "orders", "filter": ',
  },
});
