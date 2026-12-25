import type { ModelProvider, ModelSummary } from "@wakeel/contracts/browser";
import { Select } from "@wakeel/ui";
import type { SelectHTMLAttributes } from "react";
import { type LocaleContextValue, type MessageKey, useT } from "../../../i18n";
import { en } from "../../../i18n/messages/en";
import { modelName } from "./model-look";

/** Providers whose name is a brand: shown as they are in every language. */
const PROVIDER_BRANDS = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  cohere: "Cohere",
} as const;

/** Providers named by what they are, so the name is translated. */
const PROVIDER_KINDS = {
  "openai-compatible": "workspace.models.provider.openaiCompatible",
  tei: "workspace.models.provider.tei",
} as const satisfies Record<Exclude<ModelProvider, keyof typeof PROVIDER_BRANDS>, MessageKey>;

/** A provider's name in the reader's language. */
export function providerLabel(provider: ModelProvider, t: LocaleContextValue["t"]): string {
  return provider in PROVIDER_KINDS
    ? t(PROVIDER_KINDS[provider as keyof typeof PROVIDER_KINDS])
    : PROVIDER_BRANDS[provider as keyof typeof PROVIDER_BRANDS];
}

/**
 * English provider names, for callers that do not translate yet (the agent Inspector). The two
 * translated names are read from the English catalogue so the copy lives in one place; new code
 * uses `providerLabel`.
 */
export const PROVIDER_LABELS: Record<ModelProvider, string> = {
  ...PROVIDER_BRANDS,
  "openai-compatible": en[PROVIDER_KINDS["openai-compatible"]],
  tei: en[PROVIDER_KINDS.tei],
};

/** Which plans include a tier (ADR-088 §3.3), as the Studio says it. */
export const TIER_PLANS = {
  standard: "workspace.models.tier.standard",
  advanced: "workspace.models.tier.advanced",
  premium: "workspace.models.tier.premium",
} as const satisfies Record<ModelSummary["tier"], MessageKey>;

/** Why a model cannot be chosen, as a message, or undefined when it can (ADR-088). Never "add a key". */
export function unavailableReasonKey(m: ModelSummary): MessageKey | undefined {
  if (!m.inPlan)
    return m.tier === "premium" ? "workspace.models.reason.agencyPlan" : "workspace.models.reason.businessPlan";
  if (!m.available) return "workspace.models.reason.unavailable";
  return undefined;
}

/**
 * Why a model cannot be chosen, in English, or undefined when it can. Kept for callers that do not
 * translate yet (the agent Inspector, build-model); new code uses `unavailableReasonKey`.
 */
export function unavailableReason(m: ModelSummary): string | undefined {
  const key = unavailableReasonKey(m);
  return key === undefined ? undefined : en[key];
}

/**
 * Picks a model from the registry (task 6.2), grouped by provider. Wakeelk provides every model
 * (ADR-088): a model outside the workspace's plan, or one the platform cannot serve right now, is
 * listed but cannot be chosen, and says why.
 */
export function ModelPicker({
  models,
  value,
  onValueChange,
  allowNone,
  kind = "chat",
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange"> & {
  models: readonly ModelSummary[];
  value: string | null;
  onValueChange: (id: string | null) => void;
  /** Label of the "none" choice, when one is allowed. */
  allowNone?: string;
  kind?: ModelSummary["kind"];
}) {
  const t = useT();
  const chat = models.filter((m) => m.kind === kind);
  const providers = [...new Set(chat.map((m) => m.provider))];
  return (
    <Select
      {...rest}
      value={value ?? ""}
      onChange={(e) => onValueChange(e.target.value === "" ? null : e.target.value)}
    >
      {allowNone !== undefined || value === null ? (
        <option value="">{allowNone ?? t("workspace.models.choose")}</option>
      ) : null}
      {providers.map((p) => (
        <optgroup key={p} label={providerLabel(p, t)}>
          {chat
            .filter((m) => m.provider === p)
            .map((m) => {
              const reason = unavailableReasonKey(m);
              return (
                <option key={m.id} value={m.id} disabled={reason !== undefined && m.id !== value}>
                  {modelName(m.id)}
                  {reason ? ` (${t(reason)})` : ""}
                </option>
              );
            })}
        </optgroup>
      ))}
    </Select>
  );
}
