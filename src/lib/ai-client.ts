import type { AiAnswer, AiProfile } from "./ai-check";
import type { AiSettings } from "./ai-settings";
import type { AiAnalysis, Follower } from "./types";

/** Only what's public on their profile, and only what we really know. */
function toProfile(f: Follower): AiProfile {
  const { username, full_name, biography, followers_count, following_count, posts_count, is_verified, is_business, external_url } = f;
  const nameOnly = f.detail === "name";
  return {
    username, full_name, biography, followers_count, following_count, posts_count, is_verified, is_business, external_url,
    has_profile_pic: nameOnly ? null : f.has_profile_pic,
    is_private: nameOnly ? null : f.is_private,
  };
}

/** Asks the AI about up to 25 people. Anyone it didn't answer about is missing from `answers`. */
export async function askAi(settings: AiSettings, people: Follower[], signal?: AbortSignal) {
  const res = await fetch("/api/ai/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...settings, profiles: people.map(toProfile) }),
    signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.results) throw new Error(data?.error || `The app answered with an error (${res.status}).`);
  const { results, usage } = data as AiAnswer;
  const byName = new Map(people.map((f) => [f.username, f]));
  const answers = new Map<string, AiAnalysis>();
  for (const { username, ...verdict } of results) {
    const f = byName.get(username);
    if (f) answers.set(f.id, { ...verdict, analyzed_at: new Date().toISOString(), detail: f.detail });
  }
  return { answers, usage };
}
