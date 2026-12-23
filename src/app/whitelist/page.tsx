"use client";

import { Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import Avatar from "@/components/Avatar";
import { Loading, PageHeader } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { clearDecision, removeFromWhitelist } from "@/lib/store";

export default function WhitelistPage() {
  const { whitelist, followers, loading } = useData();
  const [search, setSearch] = useState("");
  const [clearing, setClearing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().replace(/^@/, "").toLowerCase();
    return q ? whitelist.filter((w) => w.username.toLowerCase().includes(q) || w.full_name.toLowerCase().includes(q)) : whitelist;
  }, [whitelist, search]);

  if (loading) return <Loading />;

  /** Back to undecided, both here and in the follower list. */
  const release = (ids: string[]) => {
    const wanted = new Set(whitelist.filter((w) => ids.includes(w.id)).map((w) => w.username.toLowerCase()));
    clearDecision(followers.filter((f) => f.approved === false && wanted.has(f.username.toLowerCase())).map((f) => f.id));
    removeFromWhitelist(ids);
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader title="Kept accounts" text="People you chose to keep. They are never picked for removal, even after a new import.">
        {whitelist.length > 0 && <button className="btn btn-ghost text-sm" onClick={() => setClearing(true)}>Clear list</button>}
      </PageHeader>

      {clearing && (
        <div className="card p-4 flex items-center gap-2 flex-wrap text-sm">
          <span className="text-white">Stop protecting all {whitelist.length.toLocaleString()} accounts?</span>
          <button className="btn btn-danger text-sm" onClick={() => { release(whitelist.map((w) => w.id)); setClearing(false); }}>Clear list</button>
          <button className="btn btn-ghost text-sm" onClick={() => setClearing(false)}>Cancel</button>
        </div>
      )}

      {whitelist.length === 0 ? (
        <div className="card p-12 text-center text-sm text-[#a1a1aa]">
          <ShieldCheck size={36} className="mx-auto mb-3 text-[#3f3f46]" />
          Nobody yet. Press Keep on someone in <Link href="/review" className="text-[#a5b4fc] hover:underline">Review</Link> and they appear here.
        </div>
      ) : (
        <>
          <div className="relative max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b8b94]" />
            <input className="input w-full" style={{ paddingLeft: 36 }} aria-label="Search" placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <ul className="card divide-y divide-[#27272a]/60">
            {filtered.slice(0, 500).map((w) => (
              <li key={w.id} className="px-4 py-3 flex items-center gap-3 text-sm">
                <Avatar src={w.profile_pic_url} username={w.username} size={30} />
                <span className="font-medium text-white">@{w.username}</span>
                <span className="text-[#a1a1aa] text-xs truncate flex-1">{w.full_name}</span>
                <button className="btn btn-ghost text-xs py-1" onClick={() => release([w.id])}>Stop keeping</button>
              </li>
            ))}
            {!filtered.length && <li className="p-8 text-center text-sm text-[#a1a1aa]">Nobody matches.</li>}
          </ul>
        </>
      )}
    </div>
  );
}
