import { GenericContainer, Wait } from "testcontainers";
import { databaseSuite, ORDERS, PASSWORD, TLS_CERT, TLS_KEY } from "./suite";

const rows = ORDERS.map(([id, phone, city, amount, day]) => `(${id}, '${phone}', '${city}', ${amount}, '${day}')`);

databaseSuite({
  engine: "mysql",
  database: "shop",
  username: "shop",
  async start() {
    const container = await new GenericContainer("mysql:8.4")
      .withEnvironment({
        MYSQL_ROOT_PASSWORD: PASSWORD,
        MYSQL_USER: "shop",
        MYSQL_PASSWORD: PASSWORD,
        MYSQL_DATABASE: "shop",
      })
      .withCopyContentToContainer([
        { content: TLS_CERT, target: "/tls/server.crt", mode: 0o644 },
        { content: TLS_KEY, target: "/tls/server.key", mode: 0o644 },
        {
          content: `set names utf8mb4; create table orders (id int, phone varchar(20), city varchar(60), amount decimal(10,2), placed date);
            insert into orders values ${rows.join(", ")};`,
          target: "/docker-entrypoint-initdb.d/orders.sql",
        },
      ])
      .withCommand(["--ssl-cert=/tls/server.crt", "--ssl-key=/tls/server.key", "--ssl-ca=/tls/server.crt"])
      .withExposedPorts(3306)
      .withWaitStrategy(Wait.forLogMessage(/ready for connections.*port: 3306/))
      .start();
    return { container, port: container.getMappedPort(3306) };
  },
  queries: {
    byPhone: "select id, city, amount, placed from orders where phone = :phone order by id",
    byCity: "select id from orders where city = :city",
    count: "select id from orders",
    all: "select * from orders order by id",
    writes: [
      "delete from orders",
      "select 1; delete from orders",
      "select * from orders into outfile '/tmp/out'",
      "select id from orders for update",
      "update orders set city = 'x'",
    ],
    slow: "select count(*) from information_schema.columns a, information_schema.columns b, information_schema.columns c",
    broken: "select nope from orders",
  },
});
