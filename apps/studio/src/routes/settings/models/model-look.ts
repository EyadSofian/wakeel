import type { ModelSummary } from "@wakeel/contracts/browser";

/** How a model is shown to a person (ADR-143): its name as its maker writes it, and its maker's logo. */

const PROVIDER_LOGO = {
  anthropic: "anthropic",
  openai: "openai",
  google: "google-gemini",
  cohere: "cohere",
  "openai-compatible": "openai",
  tei: "huggingface",
} as const satisfies Record<ModelSummary["provider"], string>;

export const providerLogo = (provider: ModelSummary["provider"]): string => PROVIDER_LOGO[provider];

/** The model's own mark where it has one apart from its maker's: Claude is not Anthropic's logo. */
export const modelLogo = (m: Pick<ModelSummary, "id" | "provider">): string =>
  m.id.startsWith("claude-") ? "claude" : providerLogo(m.provider);

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * "claude-opus-5-5" as "Claude Opus 5.5", "gpt-6.1-sol" as "GPT-6.1 Sol". A shape it does not know is
 * left exactly as it is: a wrong name is worse than a technical one.
 */
export function modelName(id: string): string {
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(id);
  if (claude) return `Claude ${capital(claude[1] ?? "")} ${[claude[2], claude[3]].filter(Boolean).join(".")}`;
  const gpt = /^gpt-(\d+(?:\.\d+)?)(?:-([a-z]+))?$/.exec(id);
  if (gpt)
    return `GPT-${gpt[1]}${gpt[2] ? ` ${gpt[2] === "mini" || gpt[2] === "nano" ? gpt[2] : capital(gpt[2])}` : ""}`;
  const gemini = /^gemini-(\d+(?:\.\d+)?)-([a-z]+)$/.exec(id);
  if (gemini) return `Gemini ${gemini[1]} ${capital(gemini[2] ?? "")}`;
  return id;
}

const TIERS = ["premium", "advanced", "standard"] as const;

/** Models under the company that makes them, in the order the platform lists them; the strongest first in each. */
export function byProvider(
  models: readonly ModelSummary[],
): { provider: ModelSummary["provider"]; models: ModelSummary[] }[] {
  return [...new Set(models.map((m) => m.provider))].map((provider) => ({
    provider,
    models: models.filter((m) => m.provider === provider).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier)),
  }));
}
