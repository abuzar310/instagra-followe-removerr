"use client";

import { Eraser, Rocket, ShieldCheck, SlidersHorizontal, Undo2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import AiCard from "@/components/AiCard";
import Avatar from "@/components/Avatar";
import ScanCard from "@/components/ScanCard";
import ScoreChart from "@/components/ScoreChart";
import { EmptyState, Loading, PageHeader } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { approveAboveScore, getAccountsToRemove, getCleanupCandidates, getLastCleanupUndoIds, isActive, isProtected, markKeep, revertApprovals } from "@/lib/store";
import { people, scoreColor } from "@/lib/utils";

const THRESHOLD_KEY = "ifr_cleanup_threshold";
const DEFAULT_THRESHOLD = 40;

function savedThreshold(): number {
  const n = parseInt(localStorage.getItem(THRESHOLD_KEY) ?? "", 10);
  return n >= 0 && n <= 100 ? n : DEFAULT_THRESHOLD;
}

export default function CleanupPage() {
  const { followers, loading } = useData();
  if (loading) return <Loading />;
  if (!followers.length) {
    return <EmptyState icon={<Eraser size={48} />} title="No followers loaded yet" text="Load your list first. Then you can pick likely fakes here by score." />;
  }
  return <Cleanup />;
}

function Cleanup() {
  const { followers } = useData();
  const [threshold, setThreshold] = useState(savedThreshold);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState(12);

  const active = useMemo(() => followers.filter(isActive), [followers]);
  const candidates = useMemo(
    () => getCleanupCandidates(threshold, followers).sort((a, b) => b.suspicion_score - a.suspicion_score),
    [followers, threshold],
  );
  const chosen = useMemo(() => getAccountsToRemove(followers), [followers]);
  const protectedOnes = useMemo(() => active.filter((f) => f.suspicion_score >= threshold && isProtected(f)).length, [active, threshold]);
  const friendsUnknown = active.every((f) => f.you_follow === undefined);
  const guesses = candidates.filter((f) => f.detail !== "full").length;
  const canUndo = getLastCleanupUndoIds().length;

  const pick = (n: number) => {
    setThreshold(n);
    setPreview(12);
    localStorage.setItem(THRESHOLD_KEY, String(n));
  };
  const choose = () => setMessage(`${people(approveAboveScore(threshold).count)} chosen for removal. Nothing has been removed yet.`);
  const undo = () => setMessage(`Undone. Undecided again: ${people(revertApprovals(getLastCleanupUndoIds()))}.`);

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader title="Pick by score" text="A higher score means more signs of a fake account. Choose from which score people should go.">
        <Link href="/rules" className="btn btn-ghost text-sm"><SlidersHorizontal size={14} /> Scoring rules</Link>
      </PageHeader>

      <ScanCard followers={followers} />
      <AiCard followers={followers} />

      <section className="card p-6 space-y-5">
        <div className="flex items-end justify-between flex-wrap gap-3">
          <p className="text-2xl font-bold text-white">
            Score {threshold}+ <span className="text-base font-normal text-[#a1a1aa]">matches {people(candidates.length)}</span>
          </p>
          <div className="flex gap-2">
            {[30, 40, 50, 60].map((n) => (
              <button key={n} className={`btn text-xs ${threshold === n ? "btn-primary" : "btn-ghost"}`} onClick={() => pick(n)}>{n}</button>
            ))}
          </div>
        </div>
        <input type="range" min={5} max={100} value={threshold} aria-label="Lowest score" onChange={(e) => pick(Number(e.target.value))} className="w-full accent-[#6366f1]" />
        <ScoreChart followers={active} threshold={threshold} />

        <ul className="text-sm text-[#a1a1aa] space-y-1">
          <li className="flex gap-2">
            <ShieldCheck size={16} className="text-[#22c55e] shrink-0 mt-0.5" />
            People you follow, verified accounts and anyone you kept are never picked here{protectedOnes ? ` (${protectedOnes.toLocaleString()} left out now)` : ""}.
          </li>
          {friendsUnknown && <li className="text-[#eab308]">This list doesn&apos;t say who you follow, so friends can&apos;t be protected. Load your followers the automatic way to fix that.</li>}
          {guesses > 0 && <li className="text-[#eab308]">Judged on name and photo only: {people(guesses)}. Scan first to be surer.</li>}
        </ul>

        {candidates.length > 0 && (
          <div>
            <ul className="grid sm:grid-cols-2 gap-2">
              {candidates.slice(0, preview).map((f) => (
                <li key={f.id} className="flex items-center gap-2.5 bg-[#121214] rounded-lg p-2.5">
                  <Avatar src={f.profile_pic_url} username={f.username} size={30} />
                  <div className="min-w-0 flex-1">
                    <a href={`https://www.instagram.com/${f.username}/`} target="_blank" rel="noreferrer" className="block text-sm text-white truncate hover:underline">@{f.username}</a>
                    <span className="block text-xs text-[#a1a1aa] truncate" title={f.suspicion_reasons.join(", ")}>{f.suspicion_reasons.join(", ")}</span>
                  </div>
                  <span className="text-sm font-mono font-semibold" style={{ color: scoreColor(f.suspicion_score) }}>{f.suspicion_score}</span>
                  <button className="btn btn-ghost text-xs py-1 px-2" onClick={() => markKeep([f.id])}>Keep</button>
                </li>
              ))}
            </ul>
            {candidates.length > preview && (
              <button className="btn btn-ghost text-xs mt-2" onClick={() => setPreview(preview + 50)}>Show more ({(candidates.length - preview).toLocaleString()} left)</button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-primary" onClick={choose} disabled={!candidates.length}>
            <Eraser size={14} /> Choose these {candidates.length.toLocaleString()} for removal
          </button>
          {canUndo > 0 && <button className="btn btn-ghost" onClick={undo}><Undo2 size={14} /> Undo last choice</button>}
          {chosen.length > 0 && (
            <Link href="/unfollow" className="btn bg-[#dc2626] text-white hover:bg-[#b91c1c]">
              <Rocket size={14} /> Next: remove {chosen.length.toLocaleString()}
            </Link>
          )}
        </div>
        {message && <p role="status" className="text-sm text-white">{message}</p>}
      </section>
    </div>
  );
}
