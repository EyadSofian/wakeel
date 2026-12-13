import {
  File,
  FileCsv,
  FileDoc,
  FilePdf,
  FilePpt,
  FileText,
  FileXls,
  type Icon,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { Button, MotionScope, useMotionTokens } from "@wakeel/ui";
import { AnimatePresence, m } from "motion/react";
import { type DragEvent, useRef, useState } from "react";

/**
 * The knowledge drop zone (ADR-081 §2, ADR-082): a stack of file cards that fans out when files
 * are dragged over it, a keyboard path through Choose files, and the chosen files as a list with
 * their type, size and a remove button. Nothing here uploads; the build does.
 */

export const ACCEPT = ".pdf,.docx,.doc,.pptx,.xlsx,.csv,.txt,.md,.html";
export const MAX_FILES = 20;

interface FileKind {
  icon: Icon;
  label: string;
  /** Category tile classes from the design system, so each type keeps one colour. */
  tone: string;
}

const KINDS: Record<string, FileKind> = {
  pdf: { icon: FilePdf, label: "PDF", tone: "bg-cat-human-subtle text-cat-human" },
  doc: { icon: FileDoc, label: "Word", tone: "bg-cat-logic-subtle text-cat-logic" },
  docx: { icon: FileDoc, label: "Word", tone: "bg-cat-logic-subtle text-cat-logic" },
  xlsx: { icon: FileXls, label: "Excel", tone: "bg-cat-trigger-subtle text-cat-trigger" },
  csv: { icon: FileCsv, label: "CSV", tone: "bg-cat-trigger-subtle text-cat-trigger" },
  pptx: { icon: FilePpt, label: "PowerPoint", tone: "bg-cat-tool-subtle text-cat-tool" },
  md: { icon: FileText, label: "Markdown", tone: "bg-cat-ai-subtle text-cat-ai" },
  txt: { icon: FileText, label: "Text", tone: "bg-cat-ai-subtle text-cat-ai" },
  html: { icon: FileText, label: "HTML", tone: "bg-cat-ai-subtle text-cat-ai" },
};

/** The kind of a file from its extension; unknown types get a plain file. */
export function fileKind(name: string): FileKind {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return KINDS[ext] ?? { icon: File, label: ext.toUpperCase() || "File", tone: "bg-muted text-secondary" };
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("en")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The three cards of the illustration, and where each goes when files are dragged over. */
const STACK = [
  { kind: KINDS["csv"] as FileKind, rest: { x: -44, rotate: -12 }, open: { x: -78, rotate: -18, y: -6 } },
  { kind: KINDS["docx"] as FileKind, rest: { x: 44, rotate: 12 }, open: { x: 78, rotate: 18, y: -6 } },
  { kind: KINDS["pdf"] as FileKind, rest: { x: 0, rotate: 0 }, open: { x: 0, rotate: 0, y: -14 } },
] as const;

function FileStack({ open }: { open: boolean }) {
  const tokens = useMotionTokens();
  return (
    <MotionScope>
      <div className="wk-file-stack" aria-hidden="true">
        {STACK.map(({ kind, rest, open: spread }, i) => {
          const Glyph = kind.icon;
          return (
            <m.span
              key={kind.label}
              className="wk-file-card"
              initial={false}
              animate={tokens.reduced ? { x: rest.x, rotate: rest.rotate, y: 0 } : open ? spread : { ...rest, y: 0 }}
              transition={tokens.liquid.expressive}
            >
              <span className={`wk-file-card-tile ${kind.tone}`}>
                <Glyph className="size-icon-lg" weight="duotone" />
              </span>
              {i === STACK.length - 1 ? (
                <span className="text-micro font-semibold text-secondary">{kind.label}</span>
              ) : null}
            </m.span>
          );
        })}
      </div>
    </MotionScope>
  );
}

export function KnowledgeDrop({
  files,
  onAdd,
  onRemove,
  disabled = false,
  compact = false,
}: {
  files: File[];
  onAdd(list: File[]): void;
  onRemove(index: number): void;
  disabled?: boolean;
  /** One row without the illustration, for a screen that already has knowledge. */
  compact?: boolean;
}) {
  const tokens = useMotionTokens();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState(false);
  const add = (list: FileList | null) => {
    if (list) onAdd(Array.from(list));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    add(e.dataTransfer.files);
  };

  return (
    <MotionScope>
      <div className="flex flex-col gap-4">
        {/* The drop zone; Choose files and the hidden input are the keyboard path to the same files. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is a pointer-only shortcut for Choose files. */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          className={`wk-drop ${compact ? "wk-drop-compact" : ""} ${dragging ? "wk-drop-active wk-glow" : ""}`}
        >
          {compact ? (
            <span className="wk-file-row-tile bg-accent-subtle text-accent-text" aria-hidden="true">
              <UploadSimple className="size-icon-lg" weight="bold" />
            </span>
          ) : (
            <FileStack open={dragging || hover} />
          )}
          <div className={`flex flex-col gap-2 ${compact ? "min-w-0 flex-1" : "items-center text-center"}`}>
            <p className="text-title font-semibold text-primary">
              {dragging ? "Drop to add them" : "Drop your knowledge here"}
            </p>
            <p className="text-body text-secondary">
              Catalogues, price lists, policies, FAQs. Up to {MAX_FILES} files.
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            icon={<UploadSimple className="size-icon-lg" weight="bold" />}
            onClick={() => picker.current?.click()}
            disabled={disabled}
          >
            Choose files
          </Button>
          {compact ? null : (
            <p className="text-small text-tertiary">PDF, Word, Excel, PowerPoint, CSV, Markdown, text, HTML</p>
          )}
          <input
            ref={picker}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {files.length > 0 ? (
          <ul className="flex flex-col gap-2" aria-label="Chosen files">
            <AnimatePresence initial={false}>
              {files.map((f, i) => {
                const kind = fileKind(f.name);
                const Glyph = kind.icon;
                return (
                  <m.li
                    key={`${f.name}-${f.size}-${f.lastModified}`}
                    layout={!tokens.reduced}
                    initial={tokens.reduced ? false : { opacity: 0, y: tokens.liquid.rise }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: tokens.liquid.rise }}
                    transition={{
                      ...tokens.liquid.expressive,
                      delay: Math.min(i, tokens.liquid.maxItems) * tokens.liquid.cascade,
                    }}
                    className="wk-file-row"
                  >
                    <span className={`wk-file-row-tile ${kind.tone}`} aria-hidden="true">
                      <Glyph className="size-icon-lg" weight="duotone" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-body font-medium text-primary">
                        <bdi dir="auto">{f.name}</bdi>
                      </span>
                      <span className="text-small text-tertiary">
                        {kind.label} · {formatSize(f.size)}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${f.name}`}
                      disabled={disabled}
                      onClick={() => onRemove(i)}
                      className="flex size-control items-center justify-center rounded-md text-tertiary transition-colors hover:bg-subtle hover:text-primary"
                    >
                      <X className="size-icon" />
                    </button>
                  </m.li>
                );
              })}
            </AnimatePresence>
          </ul>
        ) : null}
      </div>
    </MotionScope>
  );
}
