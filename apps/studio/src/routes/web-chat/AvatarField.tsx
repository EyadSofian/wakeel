import { Button, Monogram } from "@wakeel/ui";
import { ImageUp, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useWebChatT as useT } from "./copy";

/** The side of the square the picture is cut to before it is sent: sharp on a 2x screen at 48 px. */
const SIDE = 256;

/**
 * ADR-125: the picture is cut to a centred square and drawn at 256 px in the browser, so what is
 * sent is a few kilobytes whatever the builder chose. WebP where the browser can write it, else PNG.
 */
export async function squarePicture(file: File): Promise<{ mime: "image/webp" | "image/png"; data: string }> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
  const out =
    blob && blob.type === "image/webp" ? blob : await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!out) throw new Error("no picture");
  const bytes = new Uint8Array(await out.arrayBuffer());
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return { mime: out.type === "image/webp" ? "image/webp" : "image/png", data: btoa(binary) };
}

/** The chat's picture: upload one from the computer, see it, or take it away. */
export function AvatarField({
  value,
  name,
  error,
  onUpload,
  onChange,
}: {
  value: string;
  name: string;
  error: string | undefined;
  onUpload: (file: File) => Promise<string>;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    try {
      onChange(await onUpload(file));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <fieldset className="wk-webchat__avatar" aria-labelledby={`${id}-label`}>
      <span className="wk-webchat__avatar-face">
        {value ? <img src={value} alt="" /> : <Monogram name={name || "?"} shape="round" />}
      </span>
      <span className="flex min-w-0 flex-col gap-2">
        <span id={`${id}-label`} className="text-body font-medium text-primary">
          {t("webChat.look.avatar")}
        </span>
        <span className="text-small text-secondary">{t("webChat.look.avatarHelp")}</span>
        <span className="flex flex-wrap items-center gap-4">
          <Button size="compact" disabled={busy} onClick={() => input.current?.click()}>
            <ImageUp className="size-icon" aria-hidden="true" />
            {busy ? t("webChat.look.uploading") : value ? t("webChat.look.replace") : t("webChat.look.upload")}
          </Button>
          {value ? (
            <Button size="compact" variant="ghost" disabled={busy} onClick={() => onChange("")}>
              <Trash2 className="size-icon" aria-hidden="true" />
              {t("webChat.look.removePicture")}
            </Button>
          ) : null}
        </span>
        {failed || error ? (
          <span className="text-small text-error" role="alert">
            {t("webChat.look.uploadFailed")}
          </span>
        ) : null}
      </span>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </fieldset>
  );
}
