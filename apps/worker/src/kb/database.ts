import { type DatabasePort, databaseServer, storedRequest } from "@wakeel/connectors";
import { AppError, type DatabaseRows, type KbSourceConfig } from "@wakeel/contracts";
import { type Database, getIntegration, type Keyring, openIntegrationSecrets } from "@wakeel/db";

type DatabaseSource = Extract<KbSourceConfig, { kind: "database" }>;

/** ADR-137 §4: a database's rows through egress, with the connection's sealed password. */
export interface DatabaseSourcePort {
  keyring: Keyring;
  open(workspaceId: string): DatabasePort;
}

/** What a row's document remembers, in `kb_documents.meta.database`. */
export interface DatabaseDocMeta {
  /** The hash of the text made from the row, so an unchanged row is skipped. */
  hash: string;
}

export interface RowDocument {
  uri: string;
  title: string;
  text: string;
}

const SYNC = { timeoutMs: 60_000, maxBytes: 20_000_000, maxCell: 100_000 };

/** Reads every row the source asks for. */
export async function readRows(
  db: Database,
  port: DatabaseSourcePort,
  workspaceId: string,
  config: DatabaseSource,
): Promise<DatabaseRows> {
  const { connection, opened } = await db.withWorkspace(workspaceId, async (tx) => {
    const connection = await getIntegration(tx, config.connectionId);
    return { connection, opened: await openIntegrationSecrets(tx, port.keyring, connection.id) };
  });
  const creds = storedRequest(connection.provider, connection.name, opened.settings, opened.secrets);
  if (creds?.provider !== "database") throw new AppError("not_found");
  return port.open(workspaceId)(databaseServer(creds), {
    query: { text: config.query, values: {} },
    maxRows: config.maxRows,
    ...SYNC,
  });
}

/** Text this long is prose: it gets a heading and paragraphs instead of one line. */
const LONG = 160;

/**
 * Turns rows into documents: the title column names each, and every other column is written with its
 * name, because "price: 300" can be found and quoted where a bare "300" cannot.
 */
export function rowDocuments(config: DatabaseSource, { columns, rows }: DatabaseRows): RowDocument[] {
  const at = (name: string) => {
    const i = columns.findIndex((c) => c.toLowerCase() === name.toLowerCase());
    if (i < 0) throw failed(config, `the query returned no column named ${name}`);
    return i;
  };
  const key = at(config.keyColumn);
  const title = at(config.titleColumn);
  const documents = new Map<string, RowDocument>();
  for (const row of rows) {
    const id = row[key];
    if (id === null || id === undefined || id === "") throw failed(config, `a row has no ${config.keyColumn}`);
    const uri = `row:${String(id)}`.slice(0, 500);
    // Two rows with one key would replace each other on every sync.
    if (documents.has(uri)) throw failed(config, `${config.keyColumn} is the same in more than one row`);
    const name = String(row[title] ?? id).slice(0, 300);
    const short: string[] = [];
    const long: string[] = [];
    columns.forEach((column, i) => {
      const value = row[i];
      if (i === title || value === null || value === undefined || value === "") return;
      const text = String(value);
      if (text.length > LONG || text.includes("\n")) long.push(`## ${column}\n\n${text}`);
      else short.push(`- ${column}: ${text}`);
    });
    const text = [`# ${name}`, short.join("\n"), ...long].filter(Boolean).join("\n\n");
    documents.set(uri, { uri, title: name, text });
  }
  return [...documents.values()];
}

export const failed = (config: DatabaseSource, message: string) =>
  new AppError("source_fetch_failed", { url: config.name, message });

/** Where a row's text waits between the sync that read it and the pipeline that indexes it. */
export const rowKey = (workspaceId: string, kbId: string, documentId: string) =>
  `ws/${workspaceId}/kb/${kbId}/${documentId}/row.md`;
