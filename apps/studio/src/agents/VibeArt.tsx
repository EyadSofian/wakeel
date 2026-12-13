import { FileSpreadsheet, FileText, FileType } from "lucide-react";

/** The "reading your documents" drawing: three pages, the front one being scanned. */
export function FileStackArt() {
  return (
    <div className="wk-stage-art" aria-hidden="true">
      <span className="wk-stage-page wk-stage-page-back bg-cat-trigger-subtle text-cat-trigger">
        <FileSpreadsheet className="size-icon-lg" />
      </span>
      <span className="wk-stage-page wk-stage-page-mid bg-cat-logic-subtle text-cat-logic">
        <FileText className="size-icon-lg" />
      </span>
      <span className="wk-stage-page wk-scan bg-cat-human-subtle text-cat-human">
        <FileType className="size-tile" />
        <span className="wk-stage-lines">
          <span />
          <span />
          <span />
        </span>
      </span>
    </div>
  );
}
