/** Optional AI check, set on the AI settings page and kept in this browser. */

export type AiProvider = "anthropic" | "other";

export interface AiSettings {
  provider: AiProvider;
  apiKey: string;
  /** Only used for "other". */
  apiUrl: string;
  model: string;
}

/** Prices are dollars per million tokens (platform.claude.com pricing, December 2026). */
export const CLAUDE_MODELS = [
  { id: "claude-haiku-5-5", name: "Haiku", note: "Cheapest and quick. Fine for most lists", input: 0.1, output: 0.5 },
  { id: "claude-sonnet-5-6", name: "Sonnet", note: "More careful, costs about 20 times more", input: 2, output: 10 },
  { id: "claude-opus-5-6", name: "Opus", note: "The most careful, about 40 times more", input: 4, output: 20 },
] as const;

export const DEFAULT_OTHER_URL = "https://api.kintio.com";

const KEYS = { provider: "ifr_ai_provider", apiKey: "ifr_ai_api_key", apiUrl: "ifr_ai_api_url", model: "ifr_ai_model" };
// Offered by older versions of this app, but no longer available anywhere.
const RETIRED = new Set(["claude-3-haiku-20240307", "claude-3-sonnet-20240229"]);

export function readAiSettings(): AiSettings {
  const apiKey = localStorage.getItem(KEYS.apiKey) || "";
  const model = localStorage.getItem(KEYS.model) || "";
  // Settings saved before there was a choice belong to the other service, unless the key says otherwise.
  const provider = localStorage.getItem(KEYS.provider) || (apiKey && !apiKey.startsWith("sk-ant-") ? "other" : "anthropic");
  return {
    provider: provider === "other" ? "other" : "anthropic",
    apiKey,
    apiUrl: localStorage.getItem(KEYS.apiUrl) || DEFAULT_OTHER_URL,
    model: !model || RETIRED.has(model) ? CLAUDE_MODELS[0].id : model,
  };
}

export function saveAiSettings(s: AiSettings) {
  localStorage.setItem(KEYS.provider, s.provider);
  localStorage.setItem(KEYS.apiKey, s.apiKey.trim());
  localStorage.setItem(KEYS.apiUrl, s.apiUrl.trim() || DEFAULT_OTHER_URL);
  localStorage.setItem(KEYS.model, s.model.trim() || CLAUDE_MODELS[0].id);
}

export function modelName(s: AiSettings): string {
  const known = CLAUDE_MODELS.find((m) => m.id === s.model);
  return s.provider === "anthropic" && known ? `Claude ${known.name}` : s.model;
}

/** What it costs in dollars, or null if we don't know this model's price. */
export function aiCost(s: AiSettings, usage: { input: number; output: number }): number | null {
  const price = s.provider === "anthropic" ? CLAUDE_MODELS.find((m) => m.id === s.model) : undefined;
  return price ? (usage.input * price.input + usage.output * price.output) / 1e6 : null;
}

/** A careful guess before starting: the question itself, one line per person, and the answers with some thinking. */
export function guessUsage(people: number) {
  return { input: people * 200, output: people * 120 };
}

export function dollars(n: number): string {
  return n < 0.01 ? "less than $0.01" : `$${n.toFixed(2)}`;
}
