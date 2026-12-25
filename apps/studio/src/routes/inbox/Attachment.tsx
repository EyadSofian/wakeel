import type { InboxAttachment, InboxMessage } from "@wakeel/contracts/browser";
import { formatBytes } from "@wakeel/ui";
import { CircleAlert, FileDown, LoaderCircle } from "lucide-react";
import { useAttachmentUrl, useDownloadAttachment } from "../../api/inbox-files";
import { useLocale } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { type FilesKey, useFilesT } from "./files-copy";

/** Shown in the page. Anything else, an SVG or HTML file included, is only ever downloaded. */
const PICTURES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const KIND: Partial<Record<InboxMessage["kind"], FilesKey>> = {
  image: "files.image",
  audio: "files.audio",
  video: "files.video",
  file: "files.file",
};

/** One file in a message: a picture, a player or a name to download, and what a reader made of it. */
export function Attachment({
  workspaceId,
  kind,
  file,
}: {
  workspaceId: string;
  kind: InboxMessage["kind"];
  file: InboxAttachment;
}) {
  const f = useFilesT();
  const { locale } = useLocale();
  const download = useDownloadAttachment(workspaceId);
  const name = file.fileName ?? f(KIND[kind] ?? "files.file");
  if (file.status !== "stored") {
    const waiting = file.status === "pending";
    return (
      <p className="wk-file__state" data-failed={waiting ? undefined : true} role="status">
        {waiting ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
        <span>
          <bdi dir="auto">{name}</bdi> ·{" "}
          {f(waiting ? "files.pending" : file.status === "too_large" ? "files.tooLarge" : "files.failed")}
        </span>
      </p>
    );
  }
  const type = file.mimeType.split("/")[0];
  const shown = PICTURES.includes(file.mimeType) || type === "audio" || type === "video";
  return (
    <div className="wk-file">
      {shown ? (
        <Media workspaceId={workspaceId} file={file} name={name} onOpen={() => download.mutate(file.id)} />
      ) : (
        <button
          type="button"
          className="wk-file__row"
          aria-label={f("files.download", { name })}
          disabled={download.isPending}
          onClick={() => download.mutate(file.id)}
        >
          <FileDown aria-hidden="true" />
          <bdi dir="auto" className="wk-file__name" title={name}>
            {name}
          </bdi>
          {file.sizeBytes !== null ? (
            <span className="wk-file__size">{formatBytes(file.sizeBytes, locale)}</span>
          ) : null}
        </button>
      )}
      {download.isError ? <ProblemBanner error={download.error} /> : null}
      {file.understanding ? (
        <details className="wk-file__read" open={type === "audio"}>
          <summary>{f(type === "audio" ? "files.transcript" : "files.description")}</summary>
          <p dir="auto">{file.understanding}</p>
        </details>
      ) : null}
    </div>
  );
}

function Media({
  workspaceId,
  file,
  name,
  onOpen,
}: {
  workspaceId: string;
  file: InboxAttachment;
  name: string;
  onOpen: () => void;
}) {
  const f = useFilesT();
  const link = useAttachmentUrl(workspaceId, file.id, true);
  if (link.isError) {
    return (
      <p className="wk-file__state" data-failed role="status">
        <CircleAlert aria-hidden="true" />
        <span>{f("files.linkFailed")}</span>
        <button type="button" className="wk-msg__retry" onClick={() => void link.refetch()}>
          {f("files.openAgain")}
        </button>
      </p>
    );
  }
  const type = file.mimeType.split("/")[0];
  // The link is short-lived: when it no longer loads, one new link is asked for.
  const renew = () => {
    if (link.data && Date.now() - link.dataUpdatedAt > 60_000) void link.refetch();
  };
  if (type === "audio") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: the words are shown under the player when they were read
      <audio className="wk-file__audio" controls preload="none" src={link.data} aria-label={name} onError={renew} />
    );
  }
  if (type === "video") {
    return (
      // biome-ignore lint/a11y/useMediaCaption: a customer's own video has no captions
      <video
        className="wk-file__picture"
        controls
        preload="metadata"
        src={link.data}
        aria-label={name}
        onError={renew}
      />
    );
  }
  return (
    <button type="button" className="wk-file__open" aria-label={f("files.download", { name })} onClick={onOpen}>
      {link.data ? (
        <img className="wk-file__picture" src={link.data} alt={file.understanding ?? name} onError={renew} />
      ) : null}
    </button>
  );
}
