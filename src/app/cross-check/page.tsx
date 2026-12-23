"use client";

import { HeartPulse, Play, RotateCcw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import Avatar from "@/components/Avatar";
import JobPanel, { ErrorNote } from "@/components/JobPanel";
import { EmptyState, Loading, PageHeader, Stat } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { startJob, useJob } from "@/hooks/useJob";
import { clearCrossCheckStatus } from "@/lib/store";
import type { Follower } from "@/lib/types";
import { shortDate } from "@/lib/utils";

const PER_PAGE = 100;
type Show = "all" | "unfollowed" | "verified" | "unchecked";

const statusOf = (f: Follower): Show =>
  f.cross_check_status === "unfollowed" ? "unfollowed" : f.cross_check_status === "verified" ? "verified" : "unchecked";

export default function CrossCheckPage() {
  const { followers, loading } = useData();
  const job = useJob();
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [shown, setShown] = useState(PER_PAGE);
  const [error, setError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c = { all: followers.length, unfollowed: 0, verified: 0, unchecked: 0 };
    for (const f of followers) c[statusOf(f)]++;
    return c;
  }, [followers]);

  const filtered = useMemo(() => {
    const q = search.trim().replace(/^@/, "").toLowerCase();
    return followers.filter((f) =>
      (show === "all" || statusOf(f) === show) &&
      (!q || f.username.includes(q) || f.full_name.toLowerCase().includes(q)));
  }, [followers, search, show]);

  if (loading) return <Loading />;
  if (!followers.length) {
    return <EmptyState icon={<HeartPulse size={48} />} title="No followers to check" text="Load your list first. Then you can see who left since." />;
  }

  const running = job.status === "running";
  const start = async () =>
    setError(await startJob("/api/cross-check/run", { followers: followers.map((f) => ({ id: f.id, username: f.username })) }));

  return (
    <div className="space-y-5">
      <PageHeader title="Who still follows you" text="Compares your saved list with Instagram right now. Removes no one.">
        {counts.unchecked < counts.all && !running && (
          <button className="btn btn-ghost text-sm" onClick={clearCrossCheckStatus}><RotateCcw size={14} /> Clear results</button>
        )}
        {!running && <button className="btn btn-primary text-sm" onClick={start}><Play size={14} /> Check now</button>}
      </PageHeader>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="In your saved list" value={counts.all} />
        <Stat label="Still follow you" value={counts.verified} color="#22c55e" />
        <Stat label="No longer follow you" value={counts.unfollowed} color="#ef4444" />
        <Stat label="Not checked" value={counts.unchecked} />
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      <JobPanel kinds={["check"]} />

      <div className="flex gap-2 flex-wrap">
        <div className="relative w-full max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b8b94]" />
          <input className="input w-full" style={{ paddingLeft: 36 }} aria-label="Search" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PER_PAGE); }} />
        </div>
        <select className="select text-sm" aria-label="Show" value={show} onChange={(e) => { setShow(e.target.value as Show); setShown(PER_PAGE); }}>
          <option value="all">Everyone</option>
          <option value="unfollowed">No longer follow you</option>
          <option value="verified">Still follow you</option>
          <option value="unchecked">Not checked</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="card p-12 text-center text-sm text-[#a1a1aa]">Nobody matches.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#27272a]">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#121214] border-b border-[#27272a] text-left text-xs text-[#a1a1aa]">
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium hidden md:table-cell">Checked</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, shown).map((f) => {
                const s = statusOf(f);
                return (
                  <tr key={f.id} className="border-b border-[#27272a]/50 last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar src={f.profile_pic_url} username={f.username} size={28} />
                        <span className="font-medium text-white">@{f.username}</span>
                        {f.full_name && <span className="text-[#a1a1aa] text-xs hidden lg:inline">{f.full_name}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${s === "verified" ? "badge-green" : s === "unfollowed" ? "badge-red" : "badge-gray"}`}>
                        {s === "verified" ? "Follows you" : s === "unfollowed" ? "Left" : "Not checked"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#a1a1aa] text-xs hidden md:table-cell">{f.cross_checked_at ? shortDate(f.cross_checked_at) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > shown && (
        <button className="btn btn-ghost text-sm mx-auto" onClick={() => setShown(shown + PER_PAGE)}>
          Show more ({(filtered.length - shown).toLocaleString()} left)
        </button>
      )}
    </div>
  );
}
