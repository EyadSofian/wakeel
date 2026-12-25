import { GenericContainer, Wait } from "testcontainers";
import { databaseSuite, ORDERS, PASSWORD, TLS_CERT, TLS_KEY } from "./suite";

const rows = ORDERS.map(([id, phone, city, amount, day]) => `(${id}, '${phone}', N'${city}', ${amount}, '${day}')`);
const SETUP = `create database shop;
go
use shop;
create table orders (id int, phone varchar(20), city nvarchar(60), amount decimal(10,2), placed date);
insert into orders values ${rows.join(", ")};
create login shop with password = '${PASSWORD}';
create user shop for login shop;
alter role db_owner add member shop;
go
`;

databaseSuite({
  engine: "sqlserver",
  database: "shop",
  username: "shop",
  async start() {
    const container = await new GenericContainer("mcr.microsoft.com/mssql/server:2022-latest")
      .withPlatform("linux/amd64")
      .withEnvironment({ ACCEPT_EULA: "Y", MSSQL_SA_PASSWORD: PASSWORD, MSSQL_PID: "Developer" })
      .withCopyContentToContainer([
        { content: TLS_CERT, target: "/tls/server.crt", mode: 0o644 },
        { content: TLS_KEY, target: "/tls/server.key", mode: 0o644 },
        { content: SETUP, target: "/tls/setup.sql", mode: 0o644 },
        {
          content: "[network]\ntlscert = /tls/server.crt\ntlskey = /tls/server.key\ntlsprotocols = 1.2\n",
          target: "/var/opt/mssql/mssql.conf",
          mode: 0o644,
        },
      ])
      .withExposedPorts(1433)
      .withWaitStrategy(Wait.forLogMessage(/Recovery is complete/))
      .start();
    const made = await container.exec([
      "/opt/mssql-tools18/bin/sqlcmd",
      "-C",
      "-f",
      "65001",
      "-S",
      "localhost",
      "-U",
      "sa",
      "-P",
      PASSWORD,
      "-b",
      "-i",
      "/tls/setup.sql",
    ]);
    if (made.exitCode !== 0) throw new Error(made.output);
    return { container, port: container.getMappedPort(1433) };
  },
  queries: {
    byPhone: "select id, city, amount, placed from orders where phone = :phone order by id",
    byCity: "select id from orders where city = :city",
    count: "select id from orders",
    all: "select * from orders order by id",
    writes: [
      "delete from orders",
      "select 1; delete from orders",
      "with x as (select * from orders) delete from x",
      "select * into copy from orders",
      "exec sp_who",
    ],
    broken: "select nope from orders",
  },
});
