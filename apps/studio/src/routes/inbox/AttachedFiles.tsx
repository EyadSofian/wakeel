import { formatBytes } from "@wakeel/ui";
import { FileText, LoaderCircle, RotateCw, X } from "lucide-react";
import { type Upload, uploads } from "../../api/uploads";
import { useLocale, useProblemText } from "../../i18n";
import { type FilesKey, useFilesT } from "./files-copy";

const REASONS = new Set(["type_not_allowed", "too_large", "not_supported"]);

/** The files a reply will carry, each with its own state, above the text. */
export function AttachedFiles({
  workspaceId,
  threadId,
  files,
}: {
  workspaceId: string;
  threadId: string;
  files: readonly Upload[];
}) {
  const f = useFilesT();
  const { locale } = useLocale();
  const say = useProblemText();
  if (files.length === 0) return null;
  return (
    <ul className="wk-attached" aria-label={f("files.attached")}>
      {files.map((u) => {
        const reason = u.reason && REASONS.has(u.reason) ? u.reason : "failed";
        return (
          <li key={u.key} className="wk-attached__item" data-failed={u.state === "failed" || undefined}>
            {u.state === "uploading" ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <FileText aria-hidden="true" />
            )}
            <span className="wk-attached__text">
              <bdi dir="auto" className="wk-file__name" title={u.file.name}>
                {u.file.name}
              </bdi>
              <span className="wk-attached__state" role="status">
                {u.state === "failed"
                  ? u.problem && reason === "failed"
                    ? say(u.problem).title
                    : f(`files.error.${reason}` as FilesKey)
                  : `${f(u.state === "ready" ? "files.ready" : "files.uploading")} · ${formatBytes(u.file.size, locale)}`}
              </span>
            </span>
            {u.state === "failed" && reason === "failed" ? (
              <button
                type="button"
                className="wk-attached__act"
                aria-label={f("files.retry")}
                onClick={() => uploads.retry(workspaceId, threadId, u.key)}
              >
                <RotateCw aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              className="wk-attached__act"
              aria-label={f("files.remove", { name: u.file.name })}
              onClick={() => uploads.remove(threadId, [u.key])}
            >
              <X aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
