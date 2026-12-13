import type { ModelSummary } from "@wakeel/contracts/browser";
import { Select } from "@wakeel/ui";
import type { SelectHTMLAttributes } from "react";

export const PROVIDER_LABELS = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  "openai-compatible": "OpenAI-compatible server",
  cohere: "Cohere",
  tei: "Rerank server",
} as const;

/** Which plans include a tier (ADR-088 §3.3), as the Studio says it. */
export const TIER_PLANS = {
  standard: "Every plan",
  advanced: "Business and Agency",
  premium: "Agency",
} as const;

/** Why a model cannot be chosen, or undefined when it can (ADR-088). Never "add a key". */
export function unavailableReason(m: ModelSummary): string | undefined {
  if (!m.inPlan) return m.tier === "premium" ? "Agency plan" : "Business plan";
  if (!m.available) return "not available right now";
  return undefined;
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
  const chat = models.filter((m) => m.kind === kind);
  const providers = [...new Set(chat.map((m) => m.provider))];
  return (
    <Select
      {...rest}
      value={value ?? ""}
      onChange={(e) => onValueChange(e.target.value === "" ? null : e.target.value)}
    >
      {allowNone !== undefined || value === null ? <option value="">{allowNone ?? "Choose a model"}</option> : null}
      {providers.map((p) => (
        <optgroup key={p} label={PROVIDER_LABELS[p]}>
          {chat
            .filter((m) => m.provider === p)
            .map((m) => (
              <option key={m.id} value={m.id} disabled={unavailableReason(m) !== undefined && m.id !== value}>
                {m.id}
                {unavailableReason(m) ? ` (${unavailableReason(m)})` : ""}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}
