import type { PopupDraftResponse } from "@wakeel/contracts/browser";
import { Button, Dialog } from "@wakeel/ui";
import { useEffect, useState } from "react";
import { useWebChatT as useT } from "./copy";
import { type PopupDraft, popupTargets } from "./model";

/**
 * Review of the AI's proposed popups (ADR-124 §4): each with the model's reason and a checkbox.
 * Nothing reaches the saved widget from here: chosen popups join the unsaved draft, and the builder
 * still presses Save.
 */
export function DraftReview({
  result,
  onClose,
  onAdd,
  onReplace,
}: {
  result: PopupDraftResponse | undefined;
  onClose: () => void;
  onAdd: (popups: PopupDraft[]) => void;
  onReplace: (popups: PopupDraft[]) => void;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<boolean[]>([]);
  useEffect(() => setChosen(result?.popups.map(() => true) ?? []), [result]);
  const picked = (result?.popups ?? []).filter((_, i) => chosen[i]).map((p) => p.popup);

  return (
    <Dialog
      open={result !== undefined}
      onOpenChange={(o) => !o && onClose()}
      size="wide"
      title={t("webChat.draft.title")}
      description={result ? t("webChat.draft.description", { pages: result.pagesRead }) : undefined}
      footer={
        <>
          <Button size="large" onClick={onClose}>
            {t("webChat.draft.cancel")}
          </Button>
          <Button size="large" disabled={picked.length === 0} onClick={() => onReplace(picked)}>
            {t("webChat.draft.replace")}
          </Button>
          <Button variant="primary" size="large" disabled={picked.length === 0} onClick={() => onAdd(picked)}>
            {t("webChat.draft.add", { count: picked.length })}
          </Button>
        </>
      }
    >
      {result && result.popups.length === 0 ? (
        <p className="text-body text-secondary">{t("webChat.draft.none")}</p>
      ) : (
        <ul className="wk-draft-list">
          {result?.popups.map((p, i) => {
            const target = popupTargets(p.popup);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: proposals have no id.
              <li key={i} className="wk-draft-item">
                {/* Model-written text: dir="auto" on each line, so Arabic and English lay out on their own. */}
                <label className="flex cursor-pointer items-start gap-4">
                  <input
                    type="checkbox"
                    className="mt-1 size-icon shrink-0 accent-accent"
                    checked={chosen[i] ?? false}
                    onChange={(e) => setChosen((c) => c.map((x, j) => (j === i ? e.target.checked : x)))}
                  />
                  <span className="flex flex-col items-start gap-1">
                    <span className="text-body text-primary" dir="auto">
                      {p.popup.text}
                    </span>
                    <span className="text-small text-secondary" dir="auto">
                      {p.why}
                    </span>
                  </span>
                </label>
                <p className="text-small text-tertiary" dir="ltr">
                  {[...(p.popup.showOn ?? []), p.popup.showOnHome ? "/" : ""].filter(Boolean).join("  ·  ") ||
                    t("webChat.where.everywhere")}
                  {target.who === "everyone"
                    ? ""
                    : `  ·  ${t(target.who === "guests" ? "webChat.who.guests" : "webChat.who.signedIn")}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {result?.notes ? (
        <p className="mt-5 text-small text-secondary" dir="auto">
          {result.notes}
        </p>
      ) : null}
    </Dialog>
  );
}
