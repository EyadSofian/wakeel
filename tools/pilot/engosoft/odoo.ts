/**
 * A read-only Odoo JSON-RPC client for the Engosoft pilot tools. It authenticates with an API key
 * and refuses every method that could write, so a typo in a script cannot change the company's data.
 */

/** The only model methods the pilot scripts may call. */
const READ_METHODS = new Set(["search_read", "read", "search_count", "fields_get", "name_search"]);

export interface OdooConfig {
  url: string;
  db: string;
  login: string;
  apiKey: string;
}

export interface Odoo {
  uid: number;
  call<T>(model: string, method: string, args: unknown[], kwargs?: Record<string, unknown>): Promise<T>;
}

/** Reads ODOO_URL, ODOO_DB, ODOO_LOGIN and ODOO_API_KEY; names the first one missing. */
export function odooConfigFromEnv(env: NodeJS.ProcessEnv = process.env): OdooConfig {
  const read = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is not set. Put it in the pilot's private env file.`);
    return value;
  };
  return { url: read("ODOO_URL"), db: read("ODOO_DB"), login: read("ODOO_LOGIN"), apiKey: read("ODOO_API_KEY") };
}

async function rpc<T>(url: string, service: string, method: string, args: unknown[]): Promise<T> {
  // The Odoo host closes large responses early now and then; three attempts keep a full export going.
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${url}/jsonrpc`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args } }),
      });
      const body = (await res.json()) as { result?: T; error?: { message?: string; data?: { message?: string } } };
      if (body.error) throw new Error(`Odoo ${service}.${method}: ${body.error.data?.message ?? body.error.message}`);
      return body.result as T;
    } catch (error) {
      last = error;
      if (error instanceof Error && error.message.startsWith("Odoo ")) throw error;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

export async function connectOdoo(config: OdooConfig): Promise<Odoo> {
  const uid = await rpc<number | false>(config.url, "common", "authenticate", [
    config.db,
    config.login,
    config.apiKey,
    {},
  ]);
  if (!uid) throw new Error("Odoo refused the login: check ODOO_DB, ODOO_LOGIN and ODOO_API_KEY.");
  return {
    uid,
    call<T>(model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}) {
      if (!READ_METHODS.has(method))
        throw new Error(`Odoo method ${method} is not a read; the pilot scripts only read.`);
      return rpc<T>(config.url, "object", "execute_kw", [config.db, uid, config.apiKey, model, method, args, kwargs]);
    },
  };
}
