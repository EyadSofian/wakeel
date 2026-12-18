import { MAX_WIDGET_POPUPS } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Checkbox, EmptyState, Field, Input, Select, Textarea } from "@wakeel/ui";
import { ArrowDown, ArrowUp, Copy, Plus, Sparkles, Trash2 } from "lucide-react";
import { useStore } from "zustand";
import { type WebChatKey as MessageKey, useWebChatT as useT } from "./copy";
import {
  DEFAULT_POPUP_DELAY_MS,
  DEFAULT_POPUP_ROTATE_MS,
  type PopupDraft,
  popupTargets,
  SELECTOR_EXAMPLE,
  toMs,
  URL_PLACEHOLDER,
} from "./model";
import type { WidgetStore } from "./store";

const icon = (Icon: typeof Plus) => <Icon className="size-icon" strokeWidth={1.5} aria-hidden="true" />;

/** One address part, title word or pattern per line. */
const lines = (v: string[] | undefined) => (v ?? []).join("\n");
const fromLines = (v: string) => v.split("\n");

const WHERE: Record<ReturnType<typeof popupTargets>["where"], MessageKey> = {
  everywhere: "webChat.where.everywhere",
  pages: "webChat.where.pages",
  rules: "webChat.where.rules",
};
const WHO: Record<ReturnType<typeof popupTargets>["who"], MessageKey> = {
  everyone: "webChat.who.everyone",
  guests: "webChat.who.guests",
  signedIn: "webChat.who.signedIn",
};

/**
 * The Popups tab (ADR-124 §3): the list with its commands, the editor for the popup that is open,
 * the timing, and the way into "Draft with AI". Every change is a store command.
 */
export function PopupsTab({
  store,
  errors,
  onDraft,
  drafting,
}: {
  store: WidgetStore;
  /** Field errors from the last save, by path (`popups[1].link`). */
  errors: Record<string, string>;
  onDraft: () => void;
  drafting: boolean;
}) {
  const t = useT();
  const s = useStore(store);
  const popups = s.draft.popups ?? [];
  const failed = (i: number) => Object.keys(errors).some((p) => p.startsWith(`popups[${i}]`));

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-body text-secondary">
          {t("webChat.popups.count", { count: popups.length, max: MAX_WIDGET_POPUPS })}
        </p>
        <div className="flex gap-4">
          <Button icon={icon(Sparkles)} onClick={onDraft} disabled={drafting} aria-busy={drafting}>
            {drafting ? t("webChat.draft.working") : t("webChat.draft.open")}
          </Button>
          <Button variant="primary" icon={icon(Plus)} onClick={() => s.addPopup()} disabled={!s.canAddPopup}>
            {t("webChat.popups.add")}
          </Button>
        </div>
      </div>

      {s.removed ? (
        <Banner tone="info" title={t("webChat.popups.removed")}>
          <Button size="compact" onClick={() => s.undoRemove()}>
            {t("webChat.popups.undo")}
          </Button>
        </Banner>
      ) : null}

      {popups.length === 0 ? (
        <EmptyState
          title={t("webChat.popups.empty.title")}
          detail={t("webChat.popups.empty.detail")}
          action={
            <Button variant="primary" icon={icon(Plus)} onClick={() => s.addPopup()}>
              {t("webChat.popups.add")}
            </Button>
          }
        />
      ) : (
        <ol className="wk-popup-list" aria-label={t("webChat.popups.list")}>
          {popups.map((p, i) => {
            const target = popupTargets(p);
            const open = s.selected === i;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: popups have no id; their place is their identity.
              <li key={i} className="wk-popup-row" data-open={open || undefined} data-invalid={failed(i) || undefined}>
                <button
                  type="button"
                  className="wk-popup-row__main"
                  aria-expanded={open}
                  aria-controls="webchat-popup-editor"
                  onClick={() => s.select(open ? undefined : i)}
                >
                  <span className="wk-popup-row__text" dir="auto">
                    {p.text.trim() || t("webChat.popups.untitled")}
                  </span>
                  <span className="flex flex-wrap gap-3">
                    <Badge>{t(WHERE[target.where])}</Badge>
                    <Badge>{t(WHO[target.who])}</Badge>
                    {target.scheduled ? <Badge>{t("webChat.popups.scheduled")}</Badge> : null}
                    {p.priority ? <Badge tone="info">{t("webChat.popups.priority")}</Badge> : null}
                    {failed(i) ? <Badge tone="error">{t("webChat.popups.fix")}</Badge> : null}
                  </span>
                </button>
                <span className="wk-popup-row__actions">
                  <Button
                    variant="ghost"
                    size="compact"
                    aria-label={t("webChat.popups.moveUp", { n: i + 1 })}
                    disabled={i === 0}
                    onClick={() => s.movePopup(i, -1)}
                  >
                    {icon(ArrowUp)}
                  </Button>
                  <Button
                    variant="ghost"
                    size="compact"
                    aria-label={t("webChat.popups.moveDown", { n: i + 1 })}
                    disabled={i === popups.length - 1}
                    onClick={() => s.movePopup(i, 1)}
                  >
                    {icon(ArrowDown)}
                  </Button>
                  <Button
                    variant="ghost"
                    size="compact"
                    aria-label={t("webChat.popups.duplicate", { n: i + 1 })}
                    disabled={!s.canAddPopup}
                    onClick={() => s.duplicatePopup(i)}
                  >
                    {icon(Copy)}
                  </Button>
                  <Button
                    variant="ghost"
                    size="compact"
                    aria-label={t("webChat.popups.delete", { n: i + 1 })}
                    onClick={() => s.removePopup(i)}
                  >
                    {icon(Trash2)}
                  </Button>
                </span>
                {open ? (
                  <PopupEditor popup={p} index={i} errors={errors} onChange={(patch) => s.updatePopup(i, patch)} />
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.timing.title")}</legend>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.timing.delay")} help={t("webChat.timing.delayHelp")}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={0}
                max={120}
                step={0.5}
                dir="ltr"
                value={String((s.draft.popupDelayMs ?? DEFAULT_POPUP_DELAY_MS) / 1000)}
                onChange={(e) => s.setField("popupDelayMs", toMs(e.target.value))}
              />
            )}
          </Field>
          <Field label={t("webChat.timing.rotate")} help={t("webChat.timing.rotateHelp")}>
            {(c) => (
              <Input
                {...c}
                type="number"
                min={3}
                max={120}
                step={1}
                dir="ltr"
                value={String((s.draft.popupRotateMs ?? DEFAULT_POPUP_ROTATE_MS) / 1000)}
                onChange={(e) => s.setField("popupRotateMs", toMs(e.target.value))}
              />
            )}
          </Field>
        </div>
      </fieldset>
    </div>
  );
}

function PopupEditor({
  popup,
  index,
  errors,
  onChange,
}: {
  popup: PopupDraft;
  index: number;
  errors: Record<string, string>;
  onChange: (patch: Partial<PopupDraft>) => void;
}) {
  const t = useT();
  const err = (field: string) => (errors[`popups[${index}].${field}`] ? t("webChat.fieldInvalid") : undefined);
  const en = popup.en ?? {};
  const setEn = (patch: Partial<NonNullable<PopupDraft["en"]>>) => onChange({ en: { ...en, ...patch } });
  const who = popup.guestOnly ? "guests" : popup.loggedInOnly ? "signedIn" : "everyone";

  return (
    <div id="webchat-popup-editor" className="wk-popup-editor">
      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.editor.message")}</legend>
        <Field label={t("webChat.editor.text")} help={t("webChat.editor.textHelp")} error={err("text")}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={3}
              value={popup.text}
              onChange={(e) => onChange({ text: e.target.value })}
            />
          )}
        </Field>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.editor.ask")} help={t("webChat.editor.askHelp")} error={err("ask")}>
            {(c) => (
              <Input {...c} dir="auto" value={popup.ask ?? ""} onChange={(e) => onChange({ ask: e.target.value })} />
            )}
          </Field>
          <Field label={t("webChat.editor.askLabel")} error={err("askLabel")}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                value={popup.askLabel ?? ""}
                onChange={(e) => onChange({ askLabel: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.editor.link")} help={t("webChat.editor.linkHelp")} error={err("link")}>
            {(c) => (
              <Input
                {...c}
                dir="ltr"
                type="url"
                placeholder={URL_PLACEHOLDER}
                value={popup.link ?? ""}
                onChange={(e) => onChange({ link: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.editor.linkLabel")} error={err("linkLabel")}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                value={popup.linkLabel ?? ""}
                onChange={(e) => onChange({ linkLabel: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.editor.code")} help={t("webChat.editor.codeHelp")} error={err("code")}>
            {(c) => (
              <Input {...c} dir="ltr" value={popup.code ?? ""} onChange={(e) => onChange({ code: e.target.value })} />
            )}
          </Field>
          <Field label={t("webChat.editor.codeLabel")} error={err("codeLabel")}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                value={popup.codeLabel ?? ""}
                onChange={(e) => onChange({ codeLabel: e.target.value })}
              />
            )}
          </Field>
        </div>
      </fieldset>

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.editor.where")}</legend>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.editor.showOn")} help={t("webChat.editor.linesHelp")} error={err("showOn")}>
            {(c) => (
              <Textarea
                {...c}
                dir="ltr"
                rows={3}
                value={lines(popup.showOn)}
                onChange={(e) => onChange({ showOn: fromLines(e.target.value) })}
              />
            )}
          </Field>
          <Field label={t("webChat.editor.excludeOn")} help={t("webChat.editor.excludeHelp")} error={err("excludeOn")}>
            {(c) => (
              <Textarea
                {...c}
                dir="ltr"
                rows={3}
                value={lines(popup.excludeOn)}
                onChange={(e) => onChange({ excludeOn: fromLines(e.target.value) })}
              />
            )}
          </Field>
          <Field
            label={t("webChat.editor.showOnText")}
            help={t("webChat.editor.showOnTextHelp")}
            error={err("showOnText")}
          >
            {(c) => (
              <Textarea
                {...c}
                dir="auto"
                rows={2}
                value={lines(popup.showOnText)}
                onChange={(e) => onChange({ showOnText: fromLines(e.target.value) })}
              />
            )}
          </Field>
          <Field
            label={t("webChat.editor.selector")}
            help={t("webChat.editor.selectorHelp")}
            error={err("showOnSelector")}
          >
            {(c) => (
              <Input
                {...c}
                dir="ltr"
                value={popup.showOnSelector ?? ""}
                placeholder={SELECTOR_EXAMPLE}
                onChange={(e) => onChange({ showOnSelector: e.target.value })}
              />
            )}
          </Field>
        </div>
        <Checkbox
          label={t("webChat.editor.home")}
          checked={Boolean(popup.showOnHome)}
          onChange={(v) => onChange({ showOnHome: v })}
        />
        <Field label={t("webChat.editor.who")} error={err("loggedInOnly")}>
          {(c) => (
            <Select
              {...c}
              value={who}
              onChange={(e) =>
                onChange({ guestOnly: e.target.value === "guests", loggedInOnly: e.target.value === "signedIn" })
              }
            >
              <option value="everyone">{t("webChat.who.everyone")}</option>
              <option value="guests">{t("webChat.who.guests")}</option>
              <option value="signedIn">{t("webChat.who.signedIn")}</option>
            </Select>
          )}
        </Field>
      </fieldset>

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.editor.when")}</legend>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.editor.from")} error={err("activeFrom")}>
            {(c) => (
              <Input
                {...c}
                type="date"
                dir="ltr"
                value={(popup.activeFrom ?? "").slice(0, 10)}
                onChange={(e) => onChange({ activeFrom: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.editor.until")} error={err("activeUntil")}>
            {(c) => (
              <Input
                {...c}
                type="date"
                dir="ltr"
                value={(popup.activeUntil ?? "").slice(0, 10)}
                onChange={(e) => onChange({ activeUntil: e.target.value })}
              />
            )}
          </Field>
        </div>
        <Checkbox
          label={t("webChat.editor.priority")}
          help={t("webChat.editor.priorityHelp")}
          checked={Boolean(popup.priority)}
          onChange={(v) => onChange({ priority: v })}
        />
      </fieldset>

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.editor.english")}</legend>
        <p className="text-small text-secondary">{t("webChat.editor.englishHelp")}</p>
        <Field label={t("webChat.editor.text")} error={err("en.text")}>
          {(c) => (
            <Textarea
              {...c}
              dir="ltr"
              rows={2}
              value={en.text ?? ""}
              onChange={(e) => setEn({ text: e.target.value })}
            />
          )}
        </Field>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.editor.ask")} error={err("en.ask")}>
            {(c) => <Input {...c} dir="ltr" value={en.ask ?? ""} onChange={(e) => setEn({ ask: e.target.value })} />}
          </Field>
          <Field label={t("webChat.editor.askLabel")} error={err("en.askLabel")}>
            {(c) => (
              <Input {...c} dir="ltr" value={en.askLabel ?? ""} onChange={(e) => setEn({ askLabel: e.target.value })} />
            )}
          </Field>
          <Field label={t("webChat.editor.linkLabel")} error={err("en.linkLabel")}>
            {(c) => (
              <Input
                {...c}
                dir="ltr"
                value={en.linkLabel ?? ""}
                onChange={(e) => setEn({ linkLabel: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("webChat.editor.codeLabel")} error={err("en.codeLabel")}>
            {(c) => (
              <Input
                {...c}
                dir="ltr"
                value={en.codeLabel ?? ""}
                onChange={(e) => setEn({ codeLabel: e.target.value })}
              />
            )}
          </Field>
        </div>
      </fieldset>
    </div>
  );
}
