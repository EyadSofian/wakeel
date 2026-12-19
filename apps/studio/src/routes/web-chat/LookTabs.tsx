import { MAX_WIDGET_STARTERS } from "@wakeel/contracts/browser";
import { Field, Input, Select, Textarea } from "@wakeel/ui";
import { useStore } from "zustand";
import { AvatarField } from "./AvatarField";
import { useWebChatT as useT } from "./copy";
import { DEFAULT_WIDGET_ACCENT, DEFAULT_WIDGET_COLOR } from "./model";
import type { WidgetStore } from "./store";

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The Identity page (ADR-125): who the chat is, its picture, and what it says first. */
export function IdentityTab({
  store,
  errors,
  onUpload,
}: {
  store: WidgetStore;
  errors: Record<string, string>;
  onUpload: (file: File) => Promise<string>;
}) {
  const t = useT();
  const s = useStore(store);
  const d = s.draft;
  const err = (path: string) => (errors[path] ? t("webChat.fieldInvalid") : undefined);
  const starters = [...(d.starters ?? [])];
  while (starters.length < MAX_WIDGET_STARTERS) starters.push("");

  return (
    <div className="flex flex-col gap-7">
      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.look.header")}</legend>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.look.name")} help={t("webChat.look.nameHelp")} error={err("title")}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                maxLength={60}
                value={d.title ?? ""}
                onChange={(e) => s.setField("title", e.target.value)}
              />
            )}
          </Field>
          <Field label={t("webChat.look.subtitle")} error={err("subtitle")}>
            {(c) => (
              <Input
                {...c}
                dir="auto"
                maxLength={80}
                value={d.subtitle ?? ""}
                onChange={(e) => s.setField("subtitle", e.target.value)}
              />
            )}
          </Field>
        </div>
        <AvatarField
          value={d.avatarUrl ?? ""}
          name={d.title ?? ""}
          error={err("avatarUrl")}
          onUpload={onUpload}
          onChange={(v) => s.setField("avatarUrl", v)}
        />
      </fieldset>

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.look.opening")}</legend>
        <Field label={t("webChat.look.greeting")} help={t("webChat.look.greetingHelp")} error={err("greeting")}>
          {(c) => (
            <Textarea
              {...c}
              dir="auto"
              rows={2}
              maxLength={300}
              value={d.greeting ?? ""}
              onChange={(e) => s.setField("greeting", e.target.value)}
            />
          )}
        </Field>
        <div className="wk-webchat__pair">
          {starters.map((value, i) => (
            <Field
              // biome-ignore lint/suspicious/noArrayIndexKey: the four starter slots are fixed places.
              key={i}
              label={t("webChat.look.starter", { n: i + 1 })}
              error={err(`starters[${i}]`)}
            >
              {(c) => (
                <Input
                  {...c}
                  dir="auto"
                  maxLength={80}
                  value={value}
                  onChange={(e) => {
                    const next = [...starters];
                    next[i] = e.target.value;
                    s.setField("starters", next);
                  }}
                />
              )}
            </Field>
          ))}
        </div>
        <Field label={t("webChat.look.cardLink")} help={t("webChat.look.cardLinkHelp")} error={err("cardLinkLabel")}>
          {(c) => (
            <Input
              {...c}
              dir="auto"
              maxLength={40}
              value={d.cardLinkLabel ?? ""}
              onChange={(e) => s.setField("cardLinkLabel", e.target.value)}
            />
          )}
        </Field>
      </fieldset>
    </div>
  );
}

/** The Appearance page (ADR-125): the brand's two colours, light or dark, and where the chat sits. */
export function AppearanceTab({ store, errors }: { store: WidgetStore; errors: Record<string, string> }) {
  const t = useT();
  const s = useStore(store);
  const d = s.draft;
  const err = (path: string) => (errors[path] ? t("webChat.fieldInvalid") : undefined);
  const theme = d.theme ?? "light";

  return (
    <div className="flex flex-col gap-7">
      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.look.colours")}</legend>
        <div className="wk-webchat__pair">
          <ColourField
            label={t("webChat.look.colour")}
            help={t("webChat.look.colourHelp")}
            pick={t("webChat.look.colourPick")}
            error={err("color")}
            value={d.color ?? ""}
            fallback={DEFAULT_WIDGET_COLOR}
            onChange={(v) => s.setField("color", v)}
          />
          <ColourField
            label={t("webChat.look.accent")}
            help={t("webChat.look.accentHelp")}
            pick={t("webChat.look.accentPick")}
            error={err("accentColor")}
            value={d.accentColor ?? ""}
            fallback={DEFAULT_WIDGET_ACCENT}
            onChange={(v) => s.setField("accentColor", v)}
          />
        </div>
      </fieldset>

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.look.theme")}</legend>
        <p className="text-small text-secondary">{t("webChat.look.themeHelp")}</p>
        <div className="wk-webchat__choices">
          {(["light", "dark"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className="wk-webchat__choice"
              aria-pressed={theme === mode}
              onClick={() => s.setField("theme", mode)}
            >
              <span className={`wk-webchat__mini wk-webchat__mini--${mode}`} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              {t(mode === "light" ? "webChat.look.light" : "webChat.look.dark")}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="wk-webchat__group">
        <legend className="text-title text-primary">{t("webChat.look.layout")}</legend>
        <div className="wk-webchat__pair">
          <Field label={t("webChat.look.language")} help={t("webChat.look.languageHelp")}>
            {(c) => (
              <Select
                {...c}
                value={d.language ?? "ar"}
                onChange={(e) => s.setField("language", e.target.value === "en" ? "en" : "ar")}
              >
                <option value="ar">{t("webChat.look.arabic")}</option>
                <option value="en">{t("webChat.look.english")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("webChat.look.position")}>
            {(c) => (
              <Select
                {...c}
                value={d.position ?? (d.language === "en" ? "right" : "left")}
                onChange={(e) => s.setField("position", e.target.value === "right" ? "right" : "left")}
              >
                <option value="left">{t("webChat.look.left")}</option>
                <option value="right">{t("webChat.look.right")}</option>
              </Select>
            )}
          </Field>
        </div>
      </fieldset>
    </div>
  );
}

/** A brand colour: the browser's picker beside the hex, so a builder can paste their brand's code. */
function ColourField({
  label,
  help,
  pick,
  error,
  value,
  fallback,
  onChange,
}: {
  label: string;
  help: string;
  pick: string;
  error: string | undefined;
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} help={help} error={error}>
      {(c) => (
        <span className="flex items-center gap-4">
          <input
            type="color"
            className="wk-webchat__swatch"
            aria-label={pick}
            value={HEX.test(value) ? value : fallback}
            onChange={(e) => onChange(e.target.value)}
          />
          <Input
            {...c}
            dir="ltr"
            maxLength={7}
            placeholder={fallback}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </span>
      )}
    </Field>
  );
}
