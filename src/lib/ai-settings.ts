/** Optional AI check, set on the Settings page and kept in this browser. */

export const DEFAULT_AI_URL = "https://api.kintio.com";
export const DEFAULT_AI_MODEL = "claude-haiku-5-5";
/** Suggestions only: any name your provider supports works. */
export const AI_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-6", "gpt-4o-mini", "gpt-4o"];

const KEYS = { apiKey: "ifr_ai_api_key", apiUrl: "ifr_ai_api_url", model: "ifr_ai_model" };
// Offered by older versions of this app, but no longer available anywhere.
const RETIRED = new Set(["claude-3-haiku-20240307", "claude-3-sonnet-20240229"]);

export interface AiSettings { apiKey: string; apiUrl: string; model: string }

export function readAiSettings(): AiSettings {
  const model = localStorage.getItem(KEYS.model) || "";
  return {
    apiKey: localStorage.getItem(KEYS.apiKey) || "",
    apiUrl: localStorage.getItem(KEYS.apiUrl) || DEFAULT_AI_URL,
    model: !model || RETIRED.has(model) ? DEFAULT_AI_MODEL : model,
  };
}

export function saveAiSettings(s: AiSettings) {
  localStorage.setItem(KEYS.apiKey, s.apiKey.trim());
  localStorage.setItem(KEYS.apiUrl, s.apiUrl.trim() || DEFAULT_AI_URL);
  localStorage.setItem(KEYS.model, s.model.trim() || DEFAULT_AI_MODEL);
}
