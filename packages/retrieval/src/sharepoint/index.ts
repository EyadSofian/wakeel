import { AppError } from "@wakeel/contracts";

/**
 * SharePoint as a knowledge source (ADR-087 §6, build-plan 8.20). The customer registers an app in
 * Microsoft Entra ID with the Graph application permission `Sites.Read.All` (or `Sites.Selected`)
 * and gives us its tenant id, client id and a client secret, which lives in the workspace's secrets.
 * Every request goes through egress (ADR-020) via the `http` port; this module never reaches the
 * network itself and never puts the secret or a token in an error, a log or a document.
 */

export interface GraphRequest {
  method: "GET" | "POST";
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface GraphResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}

export type GraphHttp = (request: GraphRequest) => Promise<GraphResponse>;

export interface SharePointConfig {
  siteUrl: string;
  library: string;
  folder?: string | undefined;
  tenantId: string;
  clientId: string;
  syncPermissions: boolean;
  maxFiles: number;
}

/** One file found in the library. */
export interface SharePointFile {
  driveId: string;
  itemId: string;
  name: string;
  webUrl: string;
  /** Changes when the file's content changes; an unchanged file is not downloaded again. */
  cTag: string;
  /** The folder path inside the library, `/` for the root, used as a tag. */
  folder: string;
  size: number;
  modifiedAt: string;
}

export interface SharePointListing {
  files: SharePointFile[];
  skipped: { name: string; reason: "too_large" | "unsupported_type" | "over_limit" }[];
}

const GRAPH = "https://graph.microsoft.com/v1.0";

/** Egress returns at most 5 MB of a response; larger files are skipped with a reason, not failed. */
export const SHAREPOINT_MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Types the parse stage reads: the parser service handles office formats and PDF. */
export const SHAREPOINT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  html: "text/html",
  htm: "text/html",
};

/** A listing larger than this many pages of 200 is refused rather than walked forever. */
const MAX_PAGES = 500;

/** The group every file restricted to named people gets, so it is hidden unless a user holds it. */
export const SHAREPOINT_RESTRICTED_GROUP = "sharepoint:restricted";

const dec = new TextDecoder();

function failed(url: string, message: string): AppError {
  return new AppError("source_fetch_failed", { url, message });
}

async function json(http: GraphHttp, request: GraphRequest): Promise<Record<string, unknown>> {
  const res = await http(request);
  // The URL in the message is Graph's, never one with a token; the body is not echoed.
  if (res.status === 401 || res.status === 403)
    throw failed(
      request.url.split("?")[0] ?? request.url,
      "SharePoint refused the app; check its permissions and secret",
    );
  if (res.status === 404) throw failed(request.url.split("?")[0] ?? request.url, "not found in SharePoint");
  if (res.status < 200 || res.status >= 300)
    throw failed(request.url.split("?")[0] ?? request.url, `SharePoint answered ${res.status}`);
  try {
    return JSON.parse(dec.decode(res.body)) as Record<string, unknown>;
  } catch {
    throw failed(request.url.split("?")[0] ?? request.url, "SharePoint sent a response that is not JSON");
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** An app-only token for Microsoft Graph (client credentials). The secret goes only in the form body. */
export async function sharepointToken(
  http: GraphHttp,
  config: SharePointConfig,
  clientSecret: string,
): Promise<string> {
  const url = `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: config.clientId,
    client_secret: clientSecret,
    scope: "https://graph.microsoft.com/.default",
  }).toString();
  const token = str(
    (await json(http, { method: "POST", url, headers: { "content-type": "application/x-www-form-urlencoded" }, body }))[
      "access_token"
    ],
  );
  if (!token) throw failed(url, "Microsoft did not return a token");
  return token;
}

/** `https://contoso.sharepoint.com/sites/HR` → Graph's `contoso.sharepoint.com:/sites/HR`. */
export function siteKey(siteUrl: string): string {
  const u = new URL(siteUrl);
  if (u.protocol !== "https:" || !/\.sharepoint\.com$/i.test(u.hostname))
    throw new AppError(
      "validation_failed",
      {},
      {
        errors: [
          {
            path: "siteUrl",
            code: "not_sharepoint",
            message: "Use your SharePoint site address, https://….sharepoint.com/sites/…",
          },
        ],
      },
    );
  const path = u.pathname.replace(/\/+$/, "");
  return path ? `${u.hostname}:${path}` : u.hostname;
}

const auth = (token: string) => ({ authorization: `Bearer ${token}`, accept: "application/json" });

/** The library's files under `folder`, newest state, with what was left out and why. */
export async function listSharePointFiles(
  http: GraphHttp,
  token: string,
  config: SharePointConfig,
): Promise<SharePointListing> {
  const site = await json(http, {
    method: "GET",
    url: `${GRAPH}/sites/${siteKey(config.siteUrl)}?$select=id`,
    headers: auth(token),
  });
  const siteId = str(site["id"]);
  const drives = await json(http, {
    method: "GET",
    url: `${GRAPH}/sites/${encodeURIComponent(siteId)}/drives?$select=id,name`,
    headers: auth(token),
  });
  const wanted = config.library.trim().toLowerCase();
  const drive = ((drives["value"] as Record<string, unknown>[] | undefined) ?? []).find(
    (d) => str(d["name"]).toLowerCase() === wanted,
  );
  if (!drive) throw failed(config.siteUrl, `the site has no library named "${config.library}"`);
  const driveId = str(drive["id"]);
  const prefix = normaliseFolder(config.folder);

  const files: SharePointFile[] = [];
  const skipped: SharePointListing["skipped"] = [];
  let next: string | undefined =
    `${GRAPH}/drives/${encodeURIComponent(driveId)}/root/delta?$top=200&$select=id,name,file,size,webUrl,cTag,deleted,parentReference,lastModifiedDateTime`;
  for (let page = 0; next; page++) {
    if (page >= MAX_PAGES) throw failed(config.siteUrl, "the library is too large to list");
    const body = await json(http, { method: "GET", url: next, headers: auth(token) });
    for (const item of (body["value"] as Record<string, unknown>[] | undefined) ?? []) {
      if (!item["file"] || item["deleted"]) continue;
      const folder = folderOf(str((item["parentReference"] as Record<string, unknown> | undefined)?.["path"]));
      if (!(folder === prefix || folder.startsWith(prefix === "/" ? "/" : `${prefix}/`))) continue;
      const name = str(item["name"]);
      const ext = name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "";
      if (!SHAREPOINT_TYPES[ext]) {
        skipped.push({ name, reason: "unsupported_type" });
        continue;
      }
      const size = typeof item["size"] === "number" ? item["size"] : 0;
      if (size > SHAREPOINT_MAX_FILE_BYTES) {
        skipped.push({ name, reason: "too_large" });
        continue;
      }
      if (files.length >= config.maxFiles) {
        skipped.push({ name, reason: "over_limit" });
        continue;
      }
      files.push({
        driveId,
        itemId: str(item["id"]),
        name,
        webUrl: str(item["webUrl"]),
        cTag: str(item["cTag"]),
        folder,
        size,
        modifiedAt: str(item["lastModifiedDateTime"]),
      });
    }
    next = str(body["@odata.nextLink"]) || undefined;
  }
  return { files, skipped };
}

/** `/drive/root:/HR/Policies` → `/HR/Policies`; the root → `/`. */
function folderOf(parentPath: string): string {
  const at = parentPath.indexOf("root:");
  const rest = at < 0 ? "" : decodeURIComponent(parentPath.slice(at + 5));
  return normaliseFolder(rest);
}

function normaliseFolder(folder: string | undefined): string {
  const parts = (folder ?? "")
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? `/${parts.join("/")}` : "/";
}

/**
 * The groups that may see a file (ADR-087 §4), from its SharePoint permissions. Entra groups become
 * `entra:<group id>` and SharePoint site groups `sharepoint:<group name>`. A file shared with an
 * organisation-wide link is open (no groups). A file shared only with named people gets
 * SHAREPOINT_RESTRICTED_GROUP, so it is hidden rather than opened to everyone: fail closed.
 */
export async function sharepointAccessGroups(http: GraphHttp, token: string, file: SharePointFile): Promise<string[]> {
  const body = await json(http, {
    method: "GET",
    url: `${GRAPH}/drives/${encodeURIComponent(file.driveId)}/items/${encodeURIComponent(file.itemId)}/permissions`,
    headers: auth(token),
  });
  const groups = new Set<string>();
  let open = false;
  for (const p of (body["value"] as Record<string, unknown>[] | undefined) ?? []) {
    const roles = (p["roles"] as string[] | undefined) ?? [];
    if (!roles.some((r) => r === "read" || r === "write" || r === "owner")) continue;
    const link = p["link"] as Record<string, unknown> | undefined;
    if (link && (link["scope"] === "organization" || link["scope"] === "anonymous")) open = true;
    const grants = [p["grantedToV2"], ...((p["grantedToIdentitiesV2"] as unknown[]) ?? [])] as (
      | Record<string, Record<string, unknown> | undefined>
      | undefined
    )[];
    for (const g of grants) {
      const entra = str(g?.["group"]?.["id"]);
      if (entra) groups.add(`entra:${entra}`);
      const site = str(g?.["siteGroup"]?.["displayName"]);
      if (site) groups.add(`sharepoint:${site}`);
    }
  }
  if (open) return [];
  return groups.size ? [...groups].sort() : [SHAREPOINT_RESTRICTED_GROUP];
}

/** The file's bytes. Egress follows Graph's redirect to the download host and drops the token there. */
export async function downloadSharePointFile(
  http: GraphHttp,
  token: string,
  file: Pick<SharePointFile, "driveId" | "itemId" | "name">,
): Promise<{ body: Uint8Array; mime: string; name: string }> {
  const url = `${GRAPH}/drives/${encodeURIComponent(file.driveId)}/items/${encodeURIComponent(file.itemId)}/content`;
  const res = await http({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });
  if (res.status < 200 || res.status >= 300) throw failed(url, `SharePoint answered ${res.status}`);
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  return { body: res.body, mime: SHAREPOINT_TYPES[ext] ?? "application/octet-stream", name: file.name };
}
