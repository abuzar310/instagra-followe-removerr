"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Loading, PageHeader } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { type AiProvider, CLAUDE_MODELS, DEFAULT_OTHER_URL, aiCost, dollars, guessUsage, modelName, readAiSettings, saveAiSettings } from "@/lib/ai-settings";

export default function SettingsPage() {
  return useData().loading ? <Loading /> : <AiSettingsForm />;
}

const SAMPLE = { username: "test_account", full_name: "Test User", biography: "Just a test", followers_count: 150, following_count: 200, posts_count: 45, has_profile_pic: true };

const choice = (on: boolean) =>
  `rounded-lg border p-3 cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#6366f1] ${on ? "border-[#6366f1] bg-[rgba(99,102,241,0.1)]" : "border-[#27272a] hover:border-[#3f3f46]"}`;

function AiSettingsForm() {
  const [settings, setSettings] = useState(readAiSettings);
  const [otherModel, setOtherModel] = useState(() => !CLAUDE_MODELS.some((m) => m.id === readAiSettings().model));
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const claude = settings.provider === "anthropic";
  const change = (patch: Partial<typeof settings>) => { setSettings({ ...settings, ...patch }); setMessage(null); };

  // A key belongs to one service, so it must not follow you to the other.
  const pickProvider = (provider: AiProvider) => {
    if (provider === settings.provider) return;
    change({ provider, apiKey: "", model: provider === "anthropic" ? CLAUDE_MODELS[0].id : "" });
    setOtherModel(false);
  };

  const save = async () => {
    saveAiSettings(settings);
    const saved = readAiSettings();
    setSettings(saved);
    if (!saved.apiKey) return setMessage({ ok: true, text: "Saved, without a key. The AI check is off." });
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...saved, profiles: [SAMPLE] }),
      });
      const data = await res.json();
      setMessage(res.ok ? { ok: true, text: `Saved, and ${modelName(saved)} answered. You can use it on Pick by score.` } : { ok: false, text: data.error || "The test failed." });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-xl">
      <PageHeader title="AI settings" text="Optional. Claude can read your followers' profiles and say who looks fake. Everything else works without it." />
      <section className="card p-6 space-y-5">
        <fieldset>
          <legend className="text-sm text-[#a1a1aa] mb-1">Service</legend>
          <div className="grid grid-cols-2 gap-2">
            {([["anthropic", "Anthropic (Claude)"], ["other", "Another service"]] as const).map(([id, label]) => (
              <label key={id} className={choice(settings.provider === id)}>
                <input type="radio" name="provider" className="sr-only" checked={settings.provider === id} onChange={() => pickProvider(id)} />
                <span className="text-sm font-medium text-white">{label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {!claude && (
          <label className="block text-sm text-[#a1a1aa]">
            Service address
            <input className="input w-full font-mono text-sm mt-1" value={settings.apiUrl} placeholder={DEFAULT_OTHER_URL} onChange={(e) => change({ apiUrl: e.target.value })} />
            <span className="block text-xs mt-1">Any service that works like OpenAI&apos;s chat API.</span>
          </label>
        )}

        <div>
          <label className="block text-sm text-[#a1a1aa]">
            API key
            <span className="relative block mt-1">
              <input className="input w-full font-mono text-sm" style={{ paddingRight: 40 }} type={showKey ? "text" : "password"} autoComplete="off" placeholder={claude ? "sk-ant-…" : ""} value={settings.apiKey} onChange={(e) => change({ apiKey: e.target.value })} />
              <button type="button" aria-label={showKey ? "Hide key" : "Show key"} className="absolute right-2.5 top-1/2 -translate-y-1/2 hover:text-white" onClick={() => setShowKey(!showKey)}>
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </span>
          </label>
          {claude && (
            <p className="text-xs text-[#a1a1aa] mt-1">
              Make one at <a className="underline hover:text-white" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>. It needs API credit there, which is separate from a Claude subscription.
            </p>
          )}
        </div>

        {claude ? (
          <fieldset>
            <legend className="text-sm text-[#a1a1aa] mb-1">Model</legend>
            <div className="space-y-2">
              {CLAUDE_MODELS.map((m) => (
                <label key={m.id} className={`block ${choice(!otherModel && settings.model === m.id)}`}>
                  <input type="radio" name="model" className="sr-only" checked={!otherModel && settings.model === m.id} onChange={() => { setOtherModel(false); change({ model: m.id }); }} />
                  <span className="flex justify-between gap-3 text-sm">
                    <span className="font-medium text-white">{m.name}</span>
                    <span className="text-[#a1a1aa] text-right">about {dollars(aiCost({ ...settings, model: m.id }, guessUsage(1000))!)} per 1,000 people</span>
                  </span>
                  <span className="block text-xs text-[#a1a1aa] mt-0.5">{m.note}.</span>
                </label>
              ))}
              <label className={`block ${choice(otherModel)}`}>
                <input type="radio" name="model" className="sr-only" checked={otherModel} onChange={() => { setOtherModel(true); change({ model: "" }); }} />
                <span className="text-sm font-medium text-white">Another Claude model</span>
              </label>
              {otherModel && <input className="input w-full font-mono text-sm" aria-label="Model name" placeholder="claude-…" value={settings.model} onChange={(e) => change({ model: e.target.value })} />}
            </div>
          </fieldset>
        ) : (
          <label className="block text-sm text-[#a1a1aa]">
            Model
            <input className="input w-full font-mono text-sm mt-1" placeholder="A name your service lists" value={settings.model} onChange={(e) => change({ model: e.target.value })} />
          </label>
        )}

        <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Testing…" : settings.apiKey.trim() ? "Save and test" : "Save"}</button>
        {message && <p role="status" className={`text-sm ${message.ok ? "text-[#22c55e]" : "text-[#ef4444]"}`}>{message.text}</p>}
      </section>
      <p className="text-xs text-[#a1a1aa]">
        When you ask, the public details of those people (username, name, bio, counts) go to the service above. Your key is kept in this browser and passes through this app on your computer.
      </p>
    </div>
  );
}
