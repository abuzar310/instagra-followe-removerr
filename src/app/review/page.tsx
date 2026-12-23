"use client";

import { ArrowUpDown, ChevronLeft, ChevronRight, Download, ExternalLink, Rocket, Search, ShieldCheck, Sparkles, UserMinus, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { EmptyState, Loading, PageHeader, Stat } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { readAiSettings } from "@/lib/ai-settings";
import { applyFilters, clearDecision, exportCSV, exportJSON, getAccountsToRemove, getDefaultFilters, isActive, markForRemoval, markKeep, updateFollower } from "@/lib/store";
import type { Follower, ReviewFilters } from "@/lib/types";
import { count, downloadFile, people, scoreColor, shortDate } from "@/lib/utils";

const PER_PAGE = 50;

const SORTS: { value: ReviewFilters["sortField"]; label: string }[] = [
  { value: "suspicion_score", label: "Score" },
  { value: "followers_count", label: "Followers" },
  { value: "following_count", label: "Following" },
  { value: "posts_count", label: "Posts" },
  { value: "username", label: "Username" },
  { value: "created_at", label: "Date added" },
];

const SHOW: { value: ReviewFilters["decision"]; label: string }[] = [
  { value: "undecided", label: "Not decided" },
  { value: "remove", label: "Chosen to remove" },
  { value: "keep", label: "Kept" },
  { value: "all", label: "All followers" },
  { value: "removed", label: "No longer following" },
];

export default function ReviewPage() {
  const { followers, loading } = useData();
  if (loading) return <Loading />;
  if (!followers.length) {
    return <EmptyState icon={<Users size={48} />} title="Nobody to review yet" text="Load your list first. Then go through it here one by one." />;
  }
  return <Review followers={followers} />;
}

function Review({ followers }: { followers: Follower[] }) {
  const [filters, setFilters] = useState<ReviewFilters>(getDefaultFilters);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [last, setLast] = useState<{ ids: string[]; text: string } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => applyFilters(followers, filters), [followers, filters]);
  const active = useMemo(() => followers.filter(isActive), [followers]);
  const toRemove = useMemo(() => getAccountsToRemove(followers).length, [followers]);
  const undecided = active.filter((f) => f.approved === null).length;

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const current = Math.min(page, pages - 1);
  const rows = filtered.slice(current * PER_PAGE, (current + 1) * PER_PAGE);
  const open = openId ? followers.find((f) => f.id === openId) ?? null : null;

  const filter = (patch: Partial<ReviewFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
    setSelected(new Set());
  };

  const decide = (ids: string[], choice: "remove" | "keep") => {
    if (choice === "remove") markForRemoval(ids);
    else markKeep(ids);
    const who = ids.length === 1 ? `@${followers.find((f) => f.id === ids[0])?.username}` : people(ids.length);
    setLast({ ids, text: choice === "remove" ? `${who} chosen for removal` : `Keeping ${who}` });
    setSelected(new Set());
  };

  const neighbour = (id: string, step: 1 | -1) => {
    const i = filtered.findIndex((f) => f.id === id);
    return i < 0 ? null : filtered[i + step]?.id ?? null;
  };

  /** Decide and go straight to the next person. */
  const decideOpen = (choice: "remove" | "keep") => {
    if (!open) return;
    const next = neighbour(open.id, 1) ?? neighbour(open.id, -1);
    decide([open.id], choice);
    setOpenId(next);
  };

  const undo = () => {
    if (!last) return;
    clearDecision(last.ids);
    if (openId !== null && last.ids.length === 1) setOpenId(last.ids[0]);
    setLast(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
      const key = e.key.toLowerCase();
      if (open) {
        if (key === "x" && isActive(open)) decideOpen("remove");
        else if (key === "k" && isActive(open)) decideOpen("keep");
        else if (key === "z") undo();
        else if (key === "arrowright") setOpenId(neighbour(open.id, 1) ?? open.id);
        else if (key === "arrowleft") setOpenId(neighbour(open.id, -1) ?? open.id);
        else if (key === "escape") setOpenId(null);
        else return;
      } else if (key === "s" || key === "/") searchRef.current?.focus();
      else if (key === "z") undo();
      else if (key === "arrowright") setPage(Math.min(current + 1, pages - 1));
      else if (key === "arrowleft") setPage(Math.max(current - 1, 0));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const allOnPage = rows.length > 0 && rows.every((f) => selected.has(f.id));
  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) if (on) next.add(id); else next.delete(id);
      return next;
    });

  return (
    <div className="space-y-4">
      <PageHeader title="Review one by one" text="Open someone to see why they scored high, then remove or keep them.">
        <details className="relative">
          <summary className="btn btn-ghost text-sm list-none"><Download size={14} /> Export</summary>
          <div className="absolute right-0 top-full mt-1.5 z-20 card p-1.5 min-w-44 shadow-xl">
            <button className="btn btn-ghost text-sm w-full" onClick={() => downloadFile(exportCSV(filtered), "followers.csv", "text/csv")}>This view as CSV</button>
            <button className="btn btn-ghost text-sm w-full mt-1" onClick={() => downloadFile(exportJSON(filtered), "followers.json", "application/json")}>This view as JSON</button>
          </div>
        </details>
        {toRemove > 0 && (
          <Link href="/unfollow" className="btn text-sm bg-[#dc2626] text-white hover:bg-[#b91c1c]"><Rocket size={14} /> Next: remove {toRemove.toLocaleString()}</Link>
        )}
      </PageHeader>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Followers" value={active.length} />
        <Stat label="Not decided" value={undecided} />
        <Stat label="Chosen to remove" value={toRemove} color="#ef4444" />
        <Stat label="Kept" value={active.length - undecided - toRemove} color="#22c55e" />
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-48 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b8b94]" />
          <input ref={searchRef} className="input w-full" style={{ paddingLeft: 36 }} aria-label="Search" placeholder="Search by name" value={filters.search} onChange={(e) => filter({ search: e.target.value })} />
        </div>
        <select className="select text-sm" aria-label="Show" value={filters.decision} onChange={(e) => filter({ decision: e.target.value as ReviewFilters["decision"] })}>
          {SHOW.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <select className="select text-sm" aria-label="Lowest score" value={filters.minScore} onChange={(e) => filter({ minScore: Number(e.target.value) })}>
          <option value={0}>Any score</option>
          {[20, 30, 40, 60].map((n) => <option key={n} value={n}>Score {n}+</option>)}
        </select>
        <select className="select text-sm" aria-label="Sort by" value={filters.sortField} onChange={(e) => filter({ sortField: e.target.value as ReviewFilters["sortField"] })}>
          {SORTS.map((o) => <option key={o.value} value={o.value}>Sort: {o.label}</option>)}
        </select>
        <button className="btn btn-ghost text-sm" onClick={() => filter({ sortOrder: filters.sortOrder === "asc" ? "desc" : "asc" })}>
          <ArrowUpDown size={14} /> {filters.sortOrder === "asc" ? "Low to high" : "High to low"}
        </button>
      </div>

      {selected.size > 0 && (
        <div className="card p-3 flex items-center gap-2 flex-wrap text-sm sticky top-16 z-20">
          <span className="text-white mr-2">{selected.size.toLocaleString()} selected</span>
          <button className="btn btn-danger text-sm" onClick={() => decide([...selected], "remove")}><UserMinus size={14} /> Remove</button>
          <button className="btn text-sm bg-[rgba(34,197,94,0.12)] text-[#22c55e] hover:bg-[rgba(34,197,94,0.2)]" onClick={() => decide([...selected], "keep")}><ShieldCheck size={14} /> Keep</button>
          {allOnPage && selected.size < filtered.length && (
            <button className="btn btn-ghost text-sm" onClick={() => setSelected(new Set(filtered.map((f) => f.id)))}>Select all {filtered.length.toLocaleString()}</button>
          )}
          <button className="btn btn-ghost text-sm" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="card p-12 text-center text-sm text-[#a1a1aa]">
          {filters.decision === "undecided" && !filters.search && !filters.minScore ? "Everyone has been decided." : "Nobody matches these filters."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#27272a]">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#121214] border-b border-[#27272a] text-left text-xs text-[#a1a1aa]">
                <th className="w-10 px-2 sm:px-3 py-3">
                  <input type="checkbox" aria-label="Select this page" className="accent-[#6366f1]" checked={allOnPage} onChange={() => toggle(rows.map((f) => f.id), !allOnPage)} />
                </th>
                <th className="px-2 sm:px-3 py-3 font-medium">Account</th>
                <th className="px-2 sm:px-3 py-3 font-medium hidden sm:table-cell">Followers</th>
                <th className="px-2 sm:px-3 py-3 font-medium hidden md:table-cell">Following</th>
                <th className="px-2 sm:px-3 py-3 font-medium hidden md:table-cell">Posts</th>
                <th className="px-2 sm:px-3 py-3 font-medium">Score</th>
                <th className="px-2 sm:px-3 py-3 font-medium hidden sm:table-cell">Status</th>
                <th className="px-2 sm:px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className={`border-b border-[#27272a]/50 last:border-0 hover:bg-white/[0.02] cursor-pointer ${selected.has(f.id) ? "bg-[rgba(99,102,241,0.06)]" : ""}`} onClick={() => setOpenId(f.id)}>
                  <td className="px-2 sm:px-3 py-3" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`Select ${f.username}`} className="accent-[#6366f1]" checked={selected.has(f.id)} onChange={() => toggle([f.id], !selected.has(f.id))} />
                  </td>
                  <td className="px-2 sm:px-3 py-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar src={f.profile_pic_url} username={f.username} size={30} />
                      <button className="font-medium text-white text-left hover:underline break-all" onClick={(e) => { e.stopPropagation(); setOpenId(f.id); }}>@{f.username}</button>
                      {f.full_name && <span className="text-[#a1a1aa] text-xs hidden lg:inline">{f.full_name}</span>}
                      {f.you_follow && <span className="hidden sm:inline"><span className="badge badge-blue">You follow</span></span>}
                    </div>
                  </td>
                  <td className="px-2 sm:px-3 py-3 text-[#a1a1aa] hidden sm:table-cell">{count(f.followers_count)}</td>
                  <td className="px-2 sm:px-3 py-3 text-[#a1a1aa] hidden md:table-cell">{count(f.following_count)}</td>
                  <td className="px-2 sm:px-3 py-3 text-[#a1a1aa] hidden md:table-cell">{count(f.posts_count)}</td>
                  <td className="px-2 sm:px-3 py-3 font-mono font-semibold" style={{ color: scoreColor(f.suspicion_score) }}>{f.suspicion_score}</td>
                  <td className="px-2 sm:px-3 py-3 hidden sm:table-cell"><StatusBadge f={f} /></td>
                  <td className="px-2 sm:px-3 py-3" onClick={(e) => e.stopPropagation()}>
                    {isActive(f) && (
                      <div className="flex gap-1 justify-end">
                        {f.approved !== true && <button className="btn btn-ghost btn-icon" title="Remove" aria-label={`Remove ${f.username}`} onClick={() => decide([f.id], "remove")}><UserMinus size={14} className="text-[#ef4444]" /></button>}
                        {f.approved !== false && <button className="btn btn-ghost btn-icon" title="Keep" aria-label={`Keep ${f.username}`} onClick={() => decide([f.id], "keep")}><ShieldCheck size={14} className="text-[#22c55e]" /></button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-center gap-3 text-sm text-[#a1a1aa]">
        {pages > 1 && <button className="btn btn-ghost p-2" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft size={14} /></button>}
        <span>{people(filtered.length)}{pages > 1 ? `, page ${current + 1} of ${pages}` : ""}</span>
        {pages > 1 && <button className="btn btn-ghost p-2" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight size={14} /></button>}
      </div>

      {open && <ProfileCard key={open.id} f={open} onDecide={decideOpen} onClose={() => setOpenId(null)} />}

      {last && (
        <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] card px-4 py-2.5 flex items-center gap-3 text-sm text-white shadow-xl">
          {last.text}
          <button className="text-[#a5b4fc] font-medium hover:underline" onClick={undo}>Undo (Z)</button>
          <button aria-label="Close" onClick={() => setLast(null)}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ f }: { f: Follower }) {
  if (f.removal?.status === "removed") return <span className="badge badge-gray">Removed</span>;
  if (!isActive(f)) return <span className="badge badge-gray">Left</span>;
  if (f.approved === true) return <span className="badge badge-red">To remove</span>;
  if (f.approved === false) return <span className="badge badge-green">Kept</span>;
  return f.suspicion_score >= 30 ? <span className="badge badge-yellow">Suspicious</span> : <span className="badge badge-gray">Not decided</span>;
}

function ProfileCard({ f, onDecide, onClose }: { f: Follower; onDecide: (choice: "remove" | "keep") => void; onClose: () => void }) {
  const [notes, setNotes] = useState(f.notes);
  const saveNotes = () => { if (notes !== f.notes) updateFollower(f.id, { notes }); };
  const close = () => { saveNotes(); onClose(); };
  const website = f.external_url && /^https?:\/\//i.test(f.external_url) ? f.external_url : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label={`@${f.username}`} className="bg-[#18181b] border border-[#27272a] rounded-xl w-full max-w-lg max-h-[88vh] overflow-y-auto">
        <div className="p-6 pb-4 text-center relative border-b border-[#27272a]">
          <button className="absolute top-3 right-3 btn btn-ghost p-1.5" aria-label="Close" onClick={close}><X size={16} /></button>
          <div className="flex justify-center mb-3"><Avatar src={f.profile_pic_url} username={f.username} size={80} /></div>
          <h2 className="text-lg font-bold text-white">{f.full_name || `@${f.username}`}</h2>
          <a href={`https://www.instagram.com/${f.username}/`} target="_blank" rel="noreferrer" className="text-sm text-[#a5b4fc] hover:underline inline-flex items-center gap-1">
            @{f.username} <ExternalLink size={12} />
          </a>
          <div className="flex items-center gap-1.5 mt-2 flex-wrap justify-center">
            {f.you_follow && <span className="badge badge-blue">You follow them</span>}
            {f.is_private && <span className="badge badge-gray">Private</span>}
            {f.is_verified && <span className="badge badge-blue">Verified</span>}
            {f.is_business && <span className="badge badge-gray">Business</span>}
            {f.detail !== "name" && !f.has_profile_pic && <span className="badge badge-yellow">No photo</span>}
            {f.missing && <span className="badge badge-red">Account no longer exists</span>}
          </div>
          <div className="grid grid-cols-3 mt-4">
            {([["Posts", f.posts_count], ["Followers", f.followers_count], ["Following", f.following_count]] as const).map(([label, n]) => (
              <div key={label}>
                <div className="text-base font-bold text-white">{count(n)}</div>
                <div className="text-xs text-[#a1a1aa]">{label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-2 rounded-full bg-[#27272a] overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${f.suspicion_score}%`, background: scoreColor(f.suspicion_score) }} />
              </div>
              <span className="text-sm font-bold font-mono" style={{ color: scoreColor(f.suspicion_score) }}>{f.suspicion_score}/100</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {f.suspicion_reasons.map((r) => <span key={r} className="badge badge-orange">{r}</span>)}
              {!f.suspicion_reasons.length && <span className="text-sm text-[#a1a1aa]">No warning signs in what we know.</span>}
            </div>
            {f.detail !== "full" && !f.missing && (
              <p className="text-xs text-[#a1a1aa] mt-2">Not scanned yet, so this uses {f.detail === "name" ? "the username" : "the name and photo"} only.</p>
            )}
          </div>

          {f.detail === "full" && <p className="text-sm text-[#d4d4d8] whitespace-pre-line break-words">{f.biography || <span className="text-[#a1a1aa]">Empty bio</span>}</p>}
          {website && <a href={website} target="_blank" rel="noopener noreferrer" className="block text-sm text-[#a5b4fc] hover:underline truncate">{website}</a>}
          {f.followed_at && <p className="text-xs text-[#a1a1aa]">Follows you since {new Date(f.followed_at).toLocaleDateString()}</p>}
          {f.removal && <p className="text-xs text-[#a1a1aa]">{{ removed: "Removed", gone: "Had already left", failed: "Removal failed" }[f.removal.status]} {shortDate(f.removal.at)}{f.removal.error ? `: ${f.removal.error}` : ""}</p>}

          <AiCheck f={f} />

          <label className="block text-xs text-[#a1a1aa]">
            Notes
            <textarea className="input w-full resize-y min-h-14 text-sm mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} />
          </label>

          {isActive(f) && (
            <>
              <div className="flex gap-2">
                <button className={`btn flex-1 justify-center ${f.approved === true ? "bg-[#dc2626] text-white" : "btn-danger"}`} onClick={() => onDecide("remove")}><UserMinus size={14} /> Remove (X)</button>
                <button className={`btn flex-1 justify-center ${f.approved === false ? "bg-[#16a34a] text-white" : "bg-[rgba(34,197,94,0.12)] text-[#22c55e] hover:bg-[rgba(34,197,94,0.2)]"}`} onClick={() => onDecide("keep")}><ShieldCheck size={14} /> Keep (K)</button>
              </div>
              <p className="text-xs text-[#a1a1aa] text-center">Nobody is removed until you start it on the Remove page. Arrow keys move between people.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const VERDICT = {
  bot: { text: "Looks like a bot", color: "#ef4444" },
  suspicious: { text: "Suspicious", color: "#eab308" },
  real: { text: "Looks like a real person", color: "#22c55e" },
  unknown: { text: "Not sure", color: "#a1a1aa" },
} as const;

function AiCheck({ f }: { f: Follower }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settings = readAiSettings();
  if (!settings.apiKey && !f.ai_analysis) return null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const { username, full_name, biography, followers_count, following_count, posts_count, is_private, is_verified, is_business, account_age_days, external_url } = f;
      const res = await fetch("/api/ai/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...settings,
          profile: {
            username, full_name, biography, followers_count, following_count, posts_count, is_private, is_verified, is_business, account_age_days, external_url,
            has_profile_pic: f.detail === "name" ? null : f.has_profile_pic,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.verdict) throw new Error(data.error || "The AI check failed.");
      updateFollower(f.id, { ai_analysis: { verdict: data.verdict, confidence: data.confidence, reasoning: data.reasoning, analyzed_at: new Date().toISOString() } });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const result = f.ai_analysis;
  const verdict = result ? VERDICT[result.verdict] ?? VERDICT.unknown : null;
  return (
    <div className="rounded-lg bg-[#121214] p-3 text-sm">
      {result && verdict && (
        <div className="mb-2">
          <p className="font-medium" style={{ color: verdict.color }}>{verdict.text} <span className="text-[#a1a1aa] font-normal">({result.confidence}% sure)</span></p>
          {result.reasoning && <p className="text-xs text-[#a1a1aa] mt-1">{result.reasoning}</p>}
        </div>
      )}
      {error && <p className="text-xs text-[#ef4444] mb-2">{error}</p>}
      <button className="btn btn-ghost text-xs" onClick={run} disabled={busy}><Sparkles size={12} /> {busy ? "Asking…" : result ? "Ask AI again" : "Ask AI about this account"}</button>
    </div>
  );
}
