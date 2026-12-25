import type { ModelSummary } from "@wakeel/contracts/browser";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type LocaleContextValue, useT } from "../../i18n";
import { providerLabel, unavailableReasonKey } from "../../routes/settings/models/ModelPicker";
import { providerLogo } from "../../routes/settings/models/model-look";
import { logoSrc } from "../../shell/Logo";
import { planModels } from "../build-model";

/** A provider's own logo on a small white tile (ADR-143; an initial until then). */
export function ProviderMark({ provider }: { provider: ModelSummary["provider"] }) {
  const t = useT();
  const name = providerLabel(provider, t);
  return (
    <span className="wk-provider-mark" aria-hidden="true" title={name}>
      <img src={logoSrc(providerLogo(provider))} alt="" width="16" height="16" decoding="async" />
    </span>
  );
}

/**
 * The Model field (ADR-088, ADR-089): the chosen model with its provider's mark, and a list of only
 * the chat models the plan includes. One the platform cannot serve right now is listed but disabled
 * with the reason. There is never a key to enter.
 */
export function ModelMenu({
  id,
  models,
  loading,
  value,
  onChange,
}: {
  id: string;
  models: readonly ModelSummary[];
  loading: boolean;
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const options = planModels(models, value);
  const current = models.find((m) => m.id === value);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // The list opens in the flow of the form, under the field: the inspector scrolls, and a floating
  // list inside it would be cut off at its edge.
  return (
    <div ref={box} className="flex flex-col gap-2">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("inspector.model.trigger", { model: value })}
        onClick={() => setOpen((o) => !o)}
        className="wk-model-trigger"
      >
        {current ? <ProviderMark provider={current.provider} /> : null}
        <span dir="ltr" className="min-w-0 flex-1 truncate text-start text-body text-primary">
          {value}
        </span>
        <ChevronDown
          className={`size-icon shrink-0 text-tertiary transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div className="wk-model-list wk-menu-enter" role="listbox" aria-label={t("inspector.model.list")}>
          {loading ? <p className="px-4 py-3 text-small text-tertiary">{t("inspector.model.loading")}</p> : null}
          {!loading && options.length === 0 ? (
            <p className="px-4 py-3 text-small text-tertiary">{t("inspector.model.empty")}</p>
          ) : null}
          {options.map(({ model: m, disabled }) => (
            <button
              key={m.id}
              type="button"
              role="option"
              aria-selected={m.id === value}
              disabled={disabled !== undefined && m.id !== value}
              onClick={() => {
                setOpen(false);
                onChange(m.id);
              }}
              className="wk-model-option"
            >
              <ProviderMark provider={m.provider} />
              <span className="flex min-w-0 flex-1 flex-col text-start">
                <span className="truncate text-body text-primary">{m.id}</span>
                <span className="truncate text-small text-tertiary">
                  {disabled ? `${providerLabel(m.provider, t)} · ${t(disabled)}` : providerLabel(m.provider, t)}
                </span>
              </span>
              {m.id === value ? <Check className="size-icon shrink-0 text-accent-text" aria-hidden="true" /> : null}
            </button>
          ))}
          <p className="border-t border-hairline px-4 pt-3 pb-2 text-small text-tertiary">
            {t("inspector.model.footer")}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What the Model field says about the chosen model (ADR-088). Wakeelk provides every model, so this
 * is about the plan or a platform outage, never a key to add.
 */
export function modelHelp(m: ModelSummary | undefined, t: LocaleContextValue["t"]): string | undefined {
  if (!m) return undefined;
  const reason = unavailableReasonKey(m);
  if (!m.inPlan && reason) return t("inspector.model.notInPlan", { plan: t(reason) });
  if (!m.available) return t("inspector.model.unavailable");
  return undefined;
}
