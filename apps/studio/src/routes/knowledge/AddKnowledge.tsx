import { ArrowClockwise, CircleNotch, Globe, Plus, WarningCircle, X } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { FIRST_WEBSITE_CRAWL } from "@wakeel/contracts/browser";
import { Button, MotionScope, useMotionTokens } from "@wakeel/ui";
import { AnimatePresence, m } from "motion/react";
import { type FormEvent, useRef, useState } from "react";
import { normaliseWebsite, uploadKnowledgeFile } from "../../agents/create";
import { fileKind, formatSize, KnowledgeDrop, MAX_FILES } from "../../agents/KnowledgeDrop";
import { ApiError, api } from "../../api/client";
import { localiseProblem, type MessageKey, useLocale } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { createLimiter, UPLOAD_CONCURRENCY } from "./ingest";

/**
 * Adding knowledge (ADR-082): drop files or read a website. Files upload a few at a time; each has
 * its own row with what it is doing now, and a failed one can be retried without the others. A
 * file leaves the queue once its source exists, where its card takes over.
 */

type UploadStatus = "queued" | "uploading" | "adding" | "failed";
interface Upload {
  id: number;
  file: File;
  status: UploadStatus;
  error?: string;
}

const STATUS_LABEL: Record<UploadStatus, MessageKey> = {
  queued: "knowledge.upload.queued",
  uploading: "knowledge.upload.uploading",
  adding: "knowledge.upload.adding",
  failed: "knowledge.upload.failed",
};

export function AddKnowledge({
  workspaceId,
  botId,
  sourcesPath,
  compact,
  onMore,
}: {
  workspaceId: string;
  botId: string;
  sourcesPath: string;
  compact: boolean;
  onMore(): void;
}) {
  const tokens = useMotionTokens();
  const locale = useLocale();
  const { t } = locale;
  const client = useQueryClient();
  const limit = useRef(createLimiter(UPLOAD_CONCURRENCY));
  const nextId = useRef(0);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [website, setWebsite] = useState("");
  const [reading, setReading] = useState(false);
  const [siteError, setSiteError] = useState<unknown>();

  const patch = (id: number, next: Partial<Upload> | null) =>
    setUploads((list) =>
      next === null ? list.filter((u) => u.id !== id) : list.map((u) => (u.id === id ? { ...u, ...next } : u)),
    );

  const send = (item: Upload) =>
    limit
      .current(async () => {
        patch(item.id, { status: "uploading" });
        const fileId = await uploadKnowledgeFile(workspaceId, botId, item.file);
        patch(item.id, { status: "adding" });
        await api("POST", sourcesPath, { source: { kind: "file", fileId } });
        await client.invalidateQueries({ queryKey: ["knowledge"] });
        patch(item.id, null);
      })
      .catch((error: unknown) => {
        patch(item.id, {
          status: "failed",
          error:
            error instanceof ApiError
              ? localiseProblem(error.problem, locale.locale).title
              : t("knowledge.upload.failedFallback"),
        });
      });

  const add = (files: File[]) => {
    const fresh = files.slice(0, MAX_FILES).map((file) => ({ id: nextId.current++, file, status: "queued" as const }));
    setUploads((list) => [...list, ...fresh]);
    for (const item of fresh) void send(item);
  };

  const readSite = async (e: FormEvent) => {
    e.preventDefault();
    const url = normaliseWebsite(website);
    if (!url) return;
    setReading(true);
    setSiteError(undefined);
    try {
      await api("POST", sourcesPath, { source: { kind: "crawl", url, ...FIRST_WEBSITE_CRAWL } });
      await client.invalidateQueries({ queryKey: ["knowledge"] });
      setWebsite("");
    } catch (error) {
      setSiteError(error);
    } finally {
      setReading(false);
    }
  };

  return (
    <MotionScope>
      <section aria-label={t("knowledge.add.label")} className="wk-add-knowledge wk-glass-panel">
        <KnowledgeDrop files={[]} onAdd={add} onRemove={() => undefined} compact={compact} />

        <form onSubmit={readSite} className="flex flex-wrap items-center gap-4">
          <label className="wk-search wk-glow-focus flex min-w-0 flex-1 items-center gap-3">
            <Globe className="size-icon shrink-0 text-tertiary" aria-hidden="true" />
            <span className="sr-only">{t("knowledge.add.website")}</span>
            <input
              dir="ltr"
              inputMode="url"
              placeholder={t("knowledge.add.websitePlaceholder")}
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
            />
          </label>
          <Button type="submit" disabled={reading || !normaliseWebsite(website)}>
            {t("knowledge.add.read")}
          </Button>
          <Button variant="ghost" icon={<Plus className="size-icon" />} onClick={onMore}>
            {t("knowledge.add.more")}
          </Button>
        </form>
        {siteError ? <ProblemBanner error={siteError} /> : null}

        {uploads.length > 0 ? (
          <ul className="flex flex-col gap-2" aria-label={t("knowledge.add.uploads")}>
            <AnimatePresence initial={false}>
              {uploads.map((u, i) => {
                const kind = fileKind(u.file.name, t);
                const Glyph = kind.icon;
                const failed = u.status === "failed";
                return (
                  <m.li
                    key={u.id}
                    layout={!tokens.reduced}
                    initial={tokens.reduced ? false : { opacity: 0, y: tokens.liquid.rise }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={tokens.reduced ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                    transition={{
                      ...tokens.liquid.expressive,
                      delay: Math.min(i, tokens.liquid.maxItems) * tokens.liquid.cascade,
                    }}
                    className={`wk-file-row ${u.status === "uploading" || u.status === "adding" ? "wk-processing" : ""}`}
                  >
                    <span className={`wk-file-row-tile ${kind.tone}`} aria-hidden="true">
                      <Glyph className="size-icon-lg" weight="duotone" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body font-medium text-primary">
                        <bdi dir="auto">{u.file.name}</bdi>
                      </span>
                      <span className={`text-small ${failed ? "text-error" : "text-tertiary"}`} dir="auto">
                        {failed
                          ? (u.error ?? t(STATUS_LABEL.failed))
                          : `${t(STATUS_LABEL[u.status])} · ${formatSize(u.file.size, locale)}`}
                      </span>
                    </span>
                    {failed ? (
                      <>
                        <WarningCircle className="size-icon text-error" weight="fill" aria-hidden="true" />
                        <Button
                          size="compact"
                          icon={<ArrowClockwise className="size-icon" />}
                          onClick={() => void send(u)}
                        >
                          {t("knowledge.add.retry")}
                        </Button>
                        <button
                          type="button"
                          aria-label={t("knowledge.add.dismiss", { name: u.file.name })}
                          onClick={() => patch(u.id, null)}
                          className="flex size-control items-center justify-center rounded-md text-tertiary transition-colors hover:bg-subtle hover:text-primary"
                        >
                          <X className="size-icon" />
                        </button>
                      </>
                    ) : u.status === "queued" ? null : (
                      <CircleNotch
                        className="wk-spin size-icon text-accent-text"
                        weight="bold"
                        aria-label={t(STATUS_LABEL[u.status])}
                      />
                    )}
                  </m.li>
                );
              })}
            </AnimatePresence>
          </ul>
        ) : null}
      </section>
    </MotionScope>
  );
}
