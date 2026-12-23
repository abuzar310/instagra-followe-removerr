import { AiError, MAX_PER_REQUEST, type AiProfile, askClaude, askOther } from "@/lib/ai-check";
import { CLAUDE_MODELS } from "@/lib/ai-settings";

/**
 * POST { provider, apiKey, apiUrl?, model, profiles }: do these accounts look fake?
 * Answers { results: [{ username, verdict, confidence, reasoning }], usage }.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const profiles: AiProfile[] = Array.isArray(body?.profiles) ? body.profiles.filter((p: AiProfile) => typeof p?.username === "string" && p.username) : [];
  if (!profiles.length || profiles.length > MAX_PER_REQUEST) {
    return Response.json({ error: `Send between 1 and ${MAX_PER_REQUEST} profiles.` }, { status: 400 });
  }

  const apiKey = String(body.apiKey || "").trim();
  const model = String(body.model || "").trim();
  try {
    if (body.provider !== "other") {
      if (!apiKey) throw new AiError("Add your Anthropic key in AI settings first.", 400);
      return Response.json(await askClaude(profiles, { apiKey, model: model || CLAUDE_MODELS[0].id, signal: req.signal, baseURL: process.env.IFR_ANTHROPIC_URL }));
    }
    const ownUrl = process.env.KINTIO_API_URL || "https://api.kintio.com";
    const apiUrl = String(body.apiUrl || "").trim() || ownUrl;
    // The key from .env only ever goes to the service it belongs to.
    const key = apiKey || (apiUrl === ownUrl ? process.env.KINTIO_API_KEY : "") || "";
    if (!key) throw new AiError("Add your key in AI settings first.", 400);
    return Response.json(await askOther(profiles, { apiKey: key, apiUrl, model: model || process.env.KINTIO_MODEL || "gpt-4o-mini", signal: req.signal }));
  } catch (err) {
    const status = err instanceof AiError ? err.status : 500;
    return Response.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status });
  }
}
