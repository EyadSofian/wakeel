# ADR-137: A customer's own database as a source for an agent

**Status:** proposed. Eyad asked for it on 2026-12-25: agents that pull from PostgreSQL, any SQL, NoSQL and files, each where it fits. The decisions below are the proposal; the PR waits for his review because it opens a new way out of the platform.
**Changes:** adds a provider to ADR-120, an endpoint to the egress service (ADR-020) and a source kind to ADR-087 §6.
**Builds on:** ADR-120 (connectors), ADR-130 §5 (a raw connection made inside egress), ADR-087 (knowledge), ADR-041 (ingestion)

## Context

An agent can read files, websites, SharePoint, Odoo, Zoho and Sheets. Many customers keep the facts that matter, such as orders, stock, prices and bookings, in a database of their own. Today they must export it or build an API first.

Two different needs hide in the request:

- **A fact about one thing, now**: where is order 10482? It must be exact and current. Search is the wrong tool for it.
- **Text people ask about in their own words**: descriptions, policies, answers. It must be found by meaning, and ranked against everything else the agent knows.

## Options

1. **The model writes SQL.** Flexible, and what demos show. The model then decides what is read, a customer can talk it into another customer's rows, and a wrong join gives a confident wrong answer. Rejected.
2. **The builder writes the query and the model fills values.** Chosen for facts.
3. **Copy the rows into the knowledge base on a schedule.** Chosen for text.
4. **Replicate the whole database.** Heavy, and it copies data nobody asked about. Rejected.

## Decision

### 1. The connection
A new integration provider, `database`: PostgreSQL, MySQL or MariaDB, SQL Server, and MongoDB (including `mongodb+srv`). One provider with a type inside it, because everything after the form is the same. The password is sealed with the platform keyring like every other credential and never returned.

### 2. The way out
Only the egress service connects, through `POST /v1/query`, for platform services and never for tenant code. As with mail:
- the name is resolved and checked once by the same address policy, and the driver is given that address. Private networks are refused, so a database must be reachable from the internet or through the customer's own gateway;
- a server cannot send us elsewhere: MongoDB's discovery is off, SQL Server's redirect is ignored, and MySQL may not ask for a file;
- each lookup runs in a thread of its own, without the service's keys, and is stopped at its deadline. A driver reads whatever a stranger's server sends; a broken or hostile one can end its own lookup and nothing else;
- encryption is always on. The certificate must be valid for the name, or lead to one the customer pasted. With a pasted one the name is not compared, except by SQL Server's driver, which always does.

### 3. A lookup (`query_database`)
- The builder writes one `SELECT`, or a MongoDB filter as JSON, with values named `:phone`. Each value has a type and either a description for the model or a field of the customer's own record.
- **A value from the customer's record is filled by the platform and is not shown to the model.** That is how "my orders" cannot become someone else's.
- Values are bound by the driver. In MongoDB a value cannot carry an operator, and inside `$regex` it is taken literally.
- It runs in a read-only transaction that is always rolled back, with a time limit on the server. SQL Server has no read-only transaction, so there the query check and the rollback do the work. The form tells the builder to use an account that can only read, and that is the real protection on every engine.
- At most 50 rows and 200 KB go back to the model. Long cells are cut.
- Lookups need no approval, because they change nothing.

### 4. Rows as knowledge (source kind `database`)
- The builder writes a query and names the column that identifies a row and the one that titles it. Each row becomes a document, so it is searched, ranked, cited and tagged like a page.
- Unchanged rows cost nothing on the next sync, and rows that are gone are deleted. An empty answer is treated as a fault, never as "delete everything".
- At most 5,000 rows a source.

### 5. In the Studio
The connection form takes a pasted connection string. The card and the source form list the tables and columns and try the query with sample values, showing five rows. Both need `integration.manage`.

## Consequences

- Four drivers join the egress service: `pg`, `mysql2` and `tedious` (MIT) and `mongodb` (Apache-2.0). `mongodb` stays on version 7 until our Node reaches 22.24.
- A customer with a firewall must allow the address of our server. The connect form shows the address with a copy button. It comes from the api's `OUTBOUND_ADDRESS` through the connections list, so moving servers is one setting. Without the setting the form sends people to support.
- Text from a database is as untrusted as a web page. It reaches the model as a tool result or a passage, never as an instruction.
- Writing to a database is not offered. It would need approvals and receipts like the other write actions, and its own decision.
- One thread and one connection per lookup cost a start and a handshake. If it shows in the latency numbers, a small pool per connection is the next step.
