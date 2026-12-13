import { Button, CATEGORY_CLASSES, EmptyState } from "@wakeel/ui";
import { Plus } from "lucide-react";
import { useT } from "../../i18n";
import { partIcon } from "../agent-icons";
import { partsOf } from "../build-model";
import { selectionId } from "../model";
import { useAgent } from "../store";

/** The canvas's Knowledge and Tools tabs: the same parts as a list, each opening the inspector. */
export function PartsList({ kind, onAdd }: { kind: "knowledge" | "tools"; onAdd: () => void }) {
  const spec = useAgent((s) => s.spec);
  const selection = useAgent((s) => s.selection);
  const select = useAgent((s) => s.select);
  const t = useT();
  const parts = partsOf(spec, kind);
  const tools = kind === "tools";
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-chat-column flex-col gap-5 px-7 py-7">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <h2 className="text-title font-semibold text-primary">
              {tools ? t("build.tab.tools") : t("build.tab.knowledge")}
            </h2>
            <p className="text-small text-secondary">
              {tools ? t("build.parts.toolsDetail") : t("build.parts.knowledgeDetail")}
            </p>
          </div>
          <Button icon={<Plus className="size-icon" />} onClick={onAdd}>
            {tools ? t("build.parts.addTool") : t("build.parts.addKnowledge")}
          </Button>
        </div>
        {parts.length === 0 ? (
          <EmptyState
            title={tools ? t("build.parts.noTools") : t("build.parts.noKnowledge")}
            detail={tools ? t("build.parts.noToolsDetail") : t("build.parts.noKnowledgeDetail")}
          />
        ) : (
          <ul className="wk-parts-table">
            {parts.map((p) => {
              const Glyph = partIcon(p.selection, spec);
              const on = selectionId(selection) === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="wk-parts-table-row"
                    aria-current={on ? "true" : undefined}
                    onClick={() => select(p.selection)}
                  >
                    <span className={`wk-node-tile ${CATEGORY_CLASSES[p.category].tile}`} aria-hidden="true">
                      <Glyph className="size-icon-lg" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span dir="auto" className="truncate text-body font-semibold text-primary">
                        {p.title}
                      </span>
                      <span dir="auto" className="truncate text-small text-tertiary">
                        {p.detail}
                      </span>
                    </span>
                    <span className="shrink-0 text-small text-secondary">{t(p.kindLabelKey)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
