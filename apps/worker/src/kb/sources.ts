import { createHash } from "node:crypto";
import { AppError, KbSourceConfig } from "@wakeel/contracts";
import {
  type Database,
  deleteDocument,
  getFile,
  listDocuments,
  type ObjectStore,
  updateDocument,
  updateSource,
  upsertDocument,
} from "@wakeel/db";
import {
  type CrawlClock,
  crawl,
  type DiscoveryResult,
  fromSitemap,
  type GraphHttp,
  type HttpGet,
  listSharePointFiles,
  Politeness,
  sharepointAccessGroups,
  sharepointToken,
} from "@wakeel/retrieval";
import type { Logger } from "@wakeel/telemetry";
import { type DatabaseDocMeta, type DatabaseSourcePort, failed, readRows, rowDocuments, rowKey } from "./database";
import type { IngestJob } from "./ingest";

/**
 * Syncing a source (task 8.5, ADR-042): turns a source into documents and starts their ingestion.
 * For sitemap and crawl sources, pages no longer discovered are deleted with their chunks; pages
 * that did not change cost one fetch and stop at the fetch stage (content hash).
 */
export interface SyncDeps {
  db: Database;
  /** HTTP through egress, bound to the workspace. */
  get(workspaceId: string): HttpGet;
  clock: CrawlClock;
  /** At least this long between two requests to one host (architecture §8.1: 1 request/second). */
  minIntervalMs: number;
  enqueueIngest(job: IngestJob): Promise<void>;
  logger: Logger;
  /** ADR-087 §6: Microsoft Graph through egress, and the workspace secret holding the app's secret. */
  sharepoint?: SharePointPort;
  /** ADR-137 §4: rows of a customer's database, staged in the object store for the pipeline. */
  databases?: DatabaseSourcePort & { objectStore: ObjectStore };
}

export interface SharePointPort {
  http(workspaceId: string): GraphHttp;
  clientSecret(workspaceId: string, name: string): Promise<string | undefined>;
}

/** What a SharePoint document remembers about its file, in `kb_documents.meta.sharepoint`. */
export interface SharePointDocMeta {
  driveId: string;
  itemId: string;
  cTag: string;
}

/** An app-only Graph token for a SharePoint source; the secret is read here and goes nowhere else. */
export async function sharepointSession(
  port: SharePointPort,
  workspaceId: string,
  config: Extract<KbSourceConfig, { kind: "sharepoint" }>,
): Promise<{ http: GraphHttp; token: string }> {
  const secret = await port.clientSecret(workspaceId, config.clientSecret);
  if (!secret)
    throw new AppError("source_fetch_failed", {
      url: config.siteUrl,
      message: `the workspace secret "${config.clientSecret}" is not set`,
    });
  const http = port.http(workspaceId);
  return { http, token: await sharepointToken(http, config, secret) };
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export interface SyncResult {
  documents: number;
  removed: number;
  skipped: DiscoveryResult["skipped"];
}

export async function syncSource(deps: SyncDeps, workspaceId: string, sourceId: string): Promise<SyncResult> {
  const source = await deps.db.withWorkspace(workspaceId, (tx) => updateSource(tx, sourceId, { status: "syncing" }));
  try {
    const config = KbSourceConfig.parse({ kind: source.kind, ...(source.config as object) });
    const result = await discoverAndStore(config);
    await deps.db.withWorkspace(workspaceId, (tx) =>
      updateSource(tx, sourceId, { status: "ready", lastSyncedAt: new Date(deps.clock.now()), error: null }),
    );
    return result;
  } catch (error) {
    const e = error instanceof AppError ? error : undefined;
    await deps.db.withWorkspace(workspaceId, (tx) =>
      updateSource(tx, sourceId, {
        status: "failed",
        error: { code: e?.code ?? "internal_error", title: e?.message ?? "The source could not be synced" },
      }),
    );
    throw error;
  }

  async function discoverAndStore(config: KbSourceConfig): Promise<SyncResult> {
    const kbId = source.kbId;
    const store = async (uris: string[]) => {
      const docs = await deps.db.withWorkspace(workspaceId, async (tx) => {
        const out = [];
        for (const uri of uris) out.push(await upsertDocument(tx, { kbId, sourceId, uri }));
        return out;
      });
      for (const d of docs) await deps.enqueueIngest({ workspaceId, documentId: d.id, stage: "fetch" });
      return docs.length;
    };

    switch (config.kind) {
      case "file": {
        const file = await deps.db.withWorkspace(workspaceId, (tx) => getFile(tx, config.fileId));
        return { documents: await store([file.name]), removed: 0, skipped: [] };
      }
      case "text":
        return { documents: await store([config.title]), removed: 0, skipped: [] };
      case "url": {
        const p = new Politeness(deps.get(workspaceId), deps.clock, deps.minIntervalMs);
        if (!(await p.robotsFor(config.url)).isAllowed(config.url)) {
          throw new AppError("source_fetch_failed", {
            url: config.url,
            message: "the site's robots.txt does not allow it",
          });
        }
        return { documents: await store([config.url]), removed: 0, skipped: [] };
      }
      case "sharepoint": {
        if (!deps.sharepoint)
          throw new AppError("source_fetch_failed", {
            url: config.siteUrl,
            message: "SharePoint is not available here",
          });
        const { http, token } = await sharepointSession(deps.sharepoint, workspaceId, config);
        const listing = await listSharePointFiles(http, token, config);
        // As with sitemaps: an empty answer is more likely a lost permission than an empty library,
        // and deleting the whole knowledge base on it would be the worst outcome.
        if (listing.files.length === 0)
          throw new AppError("source_fetch_failed", { url: config.siteUrl, message: "no readable files found" });
        const existing = new Map(
          (await deps.db.withWorkspace(workspaceId, (tx) => listDocuments(tx, { sourceId }))).map((d) => [d.uri, d]),
        );
        const toIngest: string[] = [];
        for (const file of listing.files) {
          const groups = config.syncPermissions ? await sharepointAccessGroups(http, token, file) : [];
          const tags = [`sharepoint:${config.library}${file.folder === "/" ? "" : file.folder}`];
          const prev = existing.get(file.webUrl);
          const prevMeta = (prev?.meta as { sharepoint?: SharePointDocMeta } | undefined)?.sharepoint;
          const contentChanged = !prev || prevMeta?.cTag !== file.cTag || prev.status === "failed";
          if (!contentChanged && sameList(prev.tags, tags) && sameList(prev.accessGroups, groups)) continue;
          // Groups and tags apply to search at once; only new content needs the pipeline.
          const doc = await deps.db.withWorkspace(workspaceId, async (tx) => {
            const d = prev ?? (await upsertDocument(tx, { kbId, sourceId, uri: file.webUrl, title: file.name }));
            const meta: SharePointDocMeta = { driveId: file.driveId, itemId: file.itemId, cTag: file.cTag };
            return updateDocument(tx, d.id, {
              title: file.name,
              tags,
              accessGroups: groups,
              meta: { ...(d.meta as object), sharepoint: meta },
            });
          });
          if (contentChanged) toIngest.push(doc.id);
        }
        for (const id of toIngest) await deps.enqueueIngest({ workspaceId, documentId: id, stage: "fetch" });
        const keep = new Set(listing.files.map((f) => f.webUrl));
        const removed = await deps.db.withWorkspace(workspaceId, async (tx) => {
          let n = 0;
          for (const d of existing.values()) {
            if (keep.has(d.uri)) continue;
            await deleteDocument(tx, d.id);
            n++;
          }
          return n;
        });
        if (removed > 0) deps.logger.info({ sourceId, removed }, "removed files no longer in SharePoint");
        return {
          documents: listing.files.length,
          removed,
          skipped: listing.skipped.map((x) => ({
            url: x.name,
            reason: x.reason === "over_limit" ? "limit" : x.reason,
          })),
        };
      }
      case "database": {
        const { databases } = deps;
        if (!databases) throw failed(config, "databases are not available here");
        const answer = await readRows(deps.db, databases, workspaceId, config);
        // As with SharePoint: no rows is more likely a wrong filter or a lost permission than an empty table.
        if (answer.rows.length === 0) throw failed(config, "the query returned no rows");
        const rows = rowDocuments(config, answer);
        const existing = new Map(
          (await deps.db.withWorkspace(workspaceId, (tx) => listDocuments(tx, { sourceId }))).map((d) => [d.uri, d]),
        );
        for (const row of rows) {
          const hash = createHash("sha256").update(row.text).digest("hex");
          const prev = existing.get(row.uri);
          const known = (prev?.meta as { database?: DatabaseDocMeta } | undefined)?.database;
          if (prev && known?.hash === hash && prev.status !== "failed") continue;
          const doc =
            prev ??
            (await deps.db.withWorkspace(workspaceId, (tx) =>
              upsertDocument(tx, { kbId, sourceId, uri: row.uri, title: row.title }),
            ));
          await databases.objectStore.put(
            rowKey(workspaceId, kbId, doc.id),
            new TextEncoder().encode(row.text),
            "text/markdown",
          );
          await deps.enqueueIngest({ workspaceId, documentId: doc.id, stage: "fetch" });
          // Remembered last: a sync that stops half way sends the row again instead of skipping it.
          const meta: DatabaseDocMeta = { hash };
          await deps.db.withWorkspace(workspaceId, (tx) =>
            updateDocument(tx, doc.id, { title: row.title, meta: { ...(doc.meta as object), database: meta } }),
          );
        }
        // Past the limit we have not seen every row, so a missing one may still be there.
        const keep = new Set(rows.map((r) => r.uri));
        const gone = answer.more ? [] : [...existing.values()].filter((d) => !keep.has(d.uri));
        await deps.db.withWorkspace(workspaceId, async (tx) => {
          for (const d of gone) await deleteDocument(tx, d.id);
        });
        if (gone.length > 0) deps.logger.info({ sourceId, removed: gone.length }, "removed rows no longer returned");
        return {
          documents: rows.length,
          removed: gone.length,
          skipped: answer.more ? [{ url: config.name, reason: "limit" }] : [],
        };
      }
      case "sitemap":
      case "crawl": {
        const p = new Politeness(deps.get(workspaceId), deps.clock, deps.minIntervalMs);
        // Each page is stored and queued for reading the moment it is found, so reading runs
        // alongside the walk and the source's page count climbs on screen from the first page.
        const stored = new Set<string>();
        const onPage = async (page: { url: string }) => {
          if (stored.has(page.url)) return;
          stored.add(page.url);
          await store([page.url]);
        };
        const found =
          config.kind === "sitemap"
            ? await fromSitemap(
                p,
                { sitemapUrl: config.url, maxPages: config.maxPages, maxSitemaps: 50, sameOriginOnly: true },
                onPage,
              )
            : await crawl(
                p,
                {
                  start: config.url,
                  maxDepth: config.maxDepth,
                  maxPages: config.maxPages,
                  sameOriginOnly: config.sameOriginOnly,
                },
                onPage,
              );
        // Nothing found because the site is down or blocks us is a failure, not "every page was
        // removed": deleting the whole knowledge base on an outage would be the worst outcome.
        if (found.pages.length === 0) {
          const reason = found.skipped[0]?.reason ?? "empty";
          throw new AppError("source_fetch_failed", { url: config.url, message: `no pages found (${reason})` });
        }
        const urls = found.pages.map((x) => x.url);
        // Every page was stored as it was found; this only catches one the callback did not see.
        const documents = stored.size + (await store(urls.filter((u) => !stored.has(u))));
        const keep = new Set(urls);
        const removed = await deps.db.withWorkspace(workspaceId, async (tx) => {
          let n = 0;
          for (const d of await listDocuments(tx, { sourceId })) {
            if (keep.has(d.uri)) continue;
            await deleteDocument(tx, d.id);
            n++;
          }
          return n;
        });
        if (removed > 0) deps.logger.info({ sourceId, removed }, "removed pages no longer on the site");
        return { documents, removed, skipped: found.skipped };
      }
    }
  }
}

/** The scheduled re-sync (architecture §11 `kb-sync`): run by the maintenance job's lookup. */
export async function enqueueDueSyncs(
  deps: { db: Database; enqueueSync(job: { workspaceId: string; sourceId: string }): Promise<void> },
  now: Date,
  limit = 200,
): Promise<number> {
  const due = await deps.db.lookup.kbSourcesDue(now, limit);
  for (const row of due) await deps.enqueueSync({ workspaceId: row.workspaceId, sourceId: row.sourceId });
  return due.length;
}
