"use client";

import { Eraser, Sparkles, StopCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { askAi } from "@/lib/ai-client";
import { aiCost, dollars, guessUsage, modelName, readAiSettings } from "@/lib/ai-settings";
import { aiSaysReal, approveAiFakes, getAiFakes, getAiQueue, isActive, markKeep, saveAiAnswers } from "@/lib/store";
import type { Follower } from "@/lib/types";
import { people } from "@/lib/utils";
import Avatar from "./Avatar";
import { ErrorNote } from "./JobPanel";

const GROUP = 25;
const AT_ONCE = 3;

/** Lets the AI judge many followers in one go. It only gives an opinion: choosing is a separate step. */
export default function AiCard({ followers }: { followers: Follower[] }) {
  const [settings] = useState(readAiSettings);
  const [amount, setAmount] = useState(500);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [spent, setSpent] = useState<{ people: number; input: number; output: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState(0);
  const [shown, setShown] = useState(8);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const queue = useMemo(() => getAiQueue(followers), [followers]);
  const fakes = useMemo(() => getAiFakes(followers).sort((a, b) => b.ai_analysis!.confidence - a.ai_analysis!.confidence), [followers]);
  const judged = useMemo(() => followers.filter((f) => f.ai_analysis && isActive(f)), [followers]);
  const real = useMemo(() => judged.filter(aiSaysReal).length, [judged]);

  if (!settings.apiKey && !judged.length) {
    return (
      <section className="card p-5 flex items-center gap-4 flex-wrap">
        <div className="flex-1 min-w-60">
          <h2 className="text-base font-semibold text-white">Let Claude check them</h2>
          <p className="text-sm text-[#a1a1aa] mt-1">With your own Anthropic key, Claude reads each profile and says who looks fake. It doesn&apos;t use Instagram, so it can&apos;t get you limited.</p>
        </div>
        <Link href="/settings" className="btn btn-ghost text-sm"><Sparkles size={14} /> Add a key</Link>
      </section>
    );
  }

  const n = Math.min(amount, queue.length);
  const guess = aiCost(settings, guessUsage(n));
  const nameOnly = queue.slice(0, n).filter((f) => f.detail !== "full").length;

  const run = async () => {
    const control = new AbortController();
    running.current = control;
    const list = queue.slice(0, n);
    const total = { people: 0, input: 0, output: 0 };
    let next = 0, done = 0;
    setError(null);
    setSpent(null);
    setProgress({ done, total: list.length });
    const worker = async () => {
      while (next < list.length && !control.signal.aborted) {
        const group = list.slice(next, next += GROUP);
        const { answers, usage } = await askAi(settings, group, control.signal);
        saveAiAnswers(answers);
        total.people += answers.size;
        total.input += usage.input;
        total.output += usage.output;
        setProgress({ done: done += group.length, total: list.length });
      }
    };
    // One failure (a wrong key, no credit) would repeat for every group, so stop them all.
    const failed = (err: Error) => {
      if (!control.signal.aborted) setError(err.message);
      control.abort();
    };
    await Promise.all(Array.from({ length: AT_ONCE }, () => worker().catch(failed)));
    setProgress(null);
    setSpent(total);
  };

  const cost = spent && aiCost(settings, spent);
  return (
    <section className="card p-5 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-white">Let {settings.provider === "anthropic" ? "Claude" : "AI"} check them</h2>
        <p className="text-sm text-[#a1a1aa] mt-1">
          {queue.length ? `Not checked yet: ${people(queue.length)}, most suspicious first.` : "Everyone you haven’t decided about has been checked."}
          {" "}It gives an opinion and never removes anyone. It doesn’t use Instagram, so it can’t get you limited.
        </p>
      </div>

      {progress ? (
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <p className="text-xs text-[#a1a1aa] mb-1">Checked {progress.done.toLocaleString()} of {progress.total.toLocaleString()}</p>
            <div className="w-full h-2 rounded-full bg-[#27272a] overflow-hidden">
              <div className="h-full rounded-full bg-[#6366f1] transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          </div>
          <button className="btn btn-danger text-sm" onClick={() => running.current?.abort()}><StopCircle size={14} /> Stop checking</button>
        </div>
      ) : queue.length > 0 && (settings.apiKey ? (
        <div className="flex items-center gap-2 flex-wrap">
          <select className="select text-sm" aria-label="How many to check" value={amount} onChange={(e) => setAmount(Number(e.target.value))}>
            {[100, 500, 2000, 10_000].map((v) => <option key={v} value={v}>{v.toLocaleString()} people</option>)}
          </select>
          <button className="btn btn-primary text-sm" onClick={run}><Sparkles size={14} /> Check {n.toLocaleString()}</button>
          <span className="text-xs text-[#a1a1aa]">
            {modelName(settings)}{guess !== null ? `, ${guess < 0.01 ? "" : "about "}${dollars(guess)}` : ""}. <Link href="/settings" className="underline hover:text-white">Change</Link>
          </span>
        </div>
      ) : <Link href="/settings" className="btn btn-ghost text-sm"><Sparkles size={14} /> Add a key to check more</Link>)}
      {!progress && nameOnly > 0 && settings.apiKey && (
        <p className="text-xs text-[#eab308]">Known by name and photo only: {people(nameOnly)}. Scan them first and the answers get much better.</p>
      )}
      {error && <ErrorNote>{error} Everyone checked so far is saved.</ErrorNote>}
      {spent && spent.people > 0 && (
        <p role="status" className="text-sm text-white">{people(spent.people)} checked{cost !== null ? ` for ${dollars(cost)}` : ""}.</p>
      )}

      {judged.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm text-[#a1a1aa]">
            Looks fake: <strong className="text-[#ef4444]">{fakes.length.toLocaleString()}</strong>. Looks real: <strong className="text-[#22c55e]">{real.toLocaleString()}</strong>. People who look real aren’t picked by score below.
          </p>
          {fakes.length > 0 && (
            <>
              <ul className="grid sm:grid-cols-2 gap-2">
                {fakes.slice(0, shown).map((f) => (
                  <li key={f.id} className="flex items-center gap-2.5 bg-[#121214] rounded-lg p-2.5">
                    <Avatar src={f.profile_pic_url} username={f.username} size={30} />
                    <div className="min-w-0 flex-1">
                      <a href={`https://www.instagram.com/${f.username}/`} target="_blank" rel="noreferrer" className="block text-sm text-white truncate hover:underline">@{f.username}</a>
                      <span className="block text-xs text-[#a1a1aa]">{f.ai_analysis!.reasoning}</span>
                    </div>
                    <span className="text-xs text-[#a1a1aa]">{f.ai_analysis!.confidence}% sure</span>
                    <button className="btn btn-ghost text-xs py-1 px-2" onClick={() => markKeep([f.id])}>Keep</button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2 flex-wrap">
                <button className="btn btn-primary" onClick={() => setChosen(approveAiFakes().count)} disabled={progress !== null}>
                  <Eraser size={14} /> Choose the {fakes.length.toLocaleString()} that look fake
                </button>
                {fakes.length > shown && <button className="btn btn-ghost text-xs" onClick={() => setShown(shown + 50)}>Show more ({(fakes.length - shown).toLocaleString()} left)</button>}
              </div>
            </>
          )}
          {chosen > 0 && !fakes.length && (
            <p role="status" className="text-sm text-white">Chosen for removal: {people(chosen)}. Nothing has been removed yet. Next step or undo: at the bottom of this page.</p>
          )}
        </div>
      )}
    </section>
  );
}
