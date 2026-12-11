import { FileDoc, FilePdf, FileXls } from "@phosphor-icons/react";

/** The "reading your documents" drawing: three pages, the front one being scanned. */
export function FileStackArt() {
  return (
    <div className="wk-stage-art" aria-hidden="true">
      <span className="wk-stage-page wk-stage-page-back bg-cat-trigger-subtle text-cat-trigger">
        <FileXls className="size-icon-lg" weight="duotone" />
      </span>
      <span className="wk-stage-page wk-stage-page-mid bg-cat-logic-subtle text-cat-logic">
        <FileDoc className="size-icon-lg" weight="duotone" />
      </span>
      <span className="wk-stage-page wk-scan bg-cat-human-subtle text-cat-human">
        <FilePdf className="size-tile" weight="duotone" />
        <span className="wk-stage-lines">
          <span />
          <span />
          <span />
        </span>
      </span>
    </div>
  );
}
