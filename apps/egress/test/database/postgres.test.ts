import { GenericContainer, Wait } from "testcontainers";
import { databaseSuite, ORDERS, PASSWORD, TLS_CERT, TLS_KEY } from "./suite";

const rows = ORDERS.map(([id, phone, city, amount, day]) => `(${id}, '${phone}', '${city}', ${amount}, '${day}')`);

databaseSuite({
  engine: "postgres",
  database: "shop",
  username: "shop",
  async start() {
    const container = await new GenericContainer("postgres:16-alpine")
      .withEnvironment({ POSTGRES_USER: "shop", POSTGRES_PASSWORD: PASSWORD, POSTGRES_DB: "shop" })
      .withCopyContentToContainer([
        { content: TLS_CERT, target: "/tls/server.crt" },
        { content: TLS_KEY, target: "/tls/server.key" },
        {
          content: `create table orders (id int, phone text, city text, amount numeric(10,2), placed date);
            insert into orders values ${rows.join(", ")};`,
          target: "/docker-entrypoint-initdb.d/orders.sql",
        },
      ])
      .withEntrypoint(["sh", "-c"])
      .withCommand([
        "mkdir -p /run/tls && cp /tls/* /run/tls/ && chown -R postgres /run/tls && chmod 600 /run/tls/server.key && exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/run/tls/server.crt -c ssl_key_file=/run/tls/server.key",
      ])
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/ready to accept connections/, 2))
      .start();
    return { container, port: container.getMappedPort(5432) };
  },
  queries: {
    byPhone: "select id, city, amount, placed from orders where phone = :phone order by id",
    byCity: "select id from orders where city = :city",
    count: "select id from orders",
    all: "select * from orders order by id",
    writes: [
      "delete from orders",
      "with gone as (delete from orders returning id) select * from gone",
      "select 1; delete from orders",
      "select * into copy from orders",
      "select setval(pg_get_serial_sequence('orders', 'id'), 1), lo_create(0)",
      "select set_config('transaction_read_only', 'off', false), lo_create(0)",
    ],
    slow: "select pg_sleep(20)",
    broken: "select nope from orders",
  },
});
