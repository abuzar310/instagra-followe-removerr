"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Loading, PageHeader } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { AI_MODELS, DEFAULT_AI_URL, readAiSettings, saveAiSettings } from "@/lib/ai-settings";

export default function SettingsPage() {
  return useData().loading ? <Loading /> : <AiSettingsForm />;
}

function AiSettingsForm() {
  const [settings, setSettings] = useState(readAiSettings);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const change = (patch: Partial<typeof settings>) => { setSettings({ ...settings, ...patch }); setMessage(null); };

  const save = () => {
    saveAiSettings(settings);
    setMessage({ ok: true, text: "Saved in this browser." });
  };

  const test = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...settings, profile: { username: "test_account", full_name: "Test User", biography: "Just a test", followers_count: 150, following_count: 200, posts_count: 45, has_profile_pic: true } }),
      });
      const data = await res.json();
      setMessage(res.ok ? { ok: true, text: "It works." } : { ok: false, text: data.error || "The test failed." });
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-xl">
      <PageHeader title="AI settings" text="Optional. Adds an “Ask AI” button to each profile when you review. Everything else works without it." />
      <section className="card p-6 space-y-4">
        <label className="block text-sm text-[#a1a1aa]">
          Service address
          <input className="input w-full font-mono text-sm mt-1" value={settings.apiUrl} placeholder={DEFAULT_AI_URL} onChange={(e) => change({ apiUrl: e.target.value })} />
          <span className="block text-xs mt-1">Any service that works like OpenAI&apos;s chat API.</span>
        </label>
        <label className="block text-sm text-[#a1a1aa]">
          API key
          <span className="relative block mt-1">
            <input className="input w-full font-mono text-sm" style={{ paddingRight: 40 }} type={showKey ? "text" : "password"} autoComplete="off" value={settings.apiKey} onChange={(e) => change({ apiKey: e.target.value })} />
            <button type="button" aria-label={showKey ? "Hide key" : "Show key"} className="absolute right-2.5 top-1/2 -translate-y-1/2 hover:text-white" onClick={() => setShowKey(!showKey)}>
              {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </span>
        </label>
        <label className="block text-sm text-[#a1a1aa]">
          Model
          <input className="input w-full text-sm mt-1" list="ai-models" value={settings.model} onChange={(e) => change({ model: e.target.value })} />
          <datalist id="ai-models">{AI_MODELS.map((m) => <option key={m} value={m} />)}</datalist>
          <span className="block text-xs mt-1">Use a name your service lists.</span>
        </label>
        <div className="flex gap-2">
          <button className="btn btn-primary" onClick={save}>Save</button>
          <button className="btn btn-ghost" onClick={test} disabled={busy || !settings.apiKey}>{busy ? "Testing…" : "Test"}</button>
        </div>
        {message && <p role="status" className={`text-sm ${message.ok ? "text-[#22c55e]" : "text-[#ef4444]"}`}>{message.text}</p>}
      </section>
      <p className="text-xs text-[#a1a1aa]">
        When you ask, that person&apos;s public details (username, name, bio, counts) go to the service above. Your key is kept in this browser and passes through this app on your computer.
      </p>
    </div>
  );
}
