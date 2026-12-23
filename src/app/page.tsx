"use client";

import { ArrowRight, Database, Download, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import ScoreChart from "@/components/ScoreChart";
import { EmptyState, Loading, PageHeader, Stat } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { getAccountsToRemove, isActive } from "@/lib/store";
import { downloadFile, people, shortDate } from "@/lib/utils";

export default function DashboardPage() {
  const { followers, batches, stats, loading, clearAll, backup } = useData();
  const [clearing, setClearing] = useState(false);
  const active = useMemo(() => followers.filter(isActive), [followers]);
  const toRemove = useMemo(() => getAccountsToRemove(followers).length, [followers]);

  if (loading) return <Loading />;
  if (!followers.length) {
    return <EmptyState icon={<Database size={48} />} title="Clean up your followers" text="Load your follower list, see who looks fake, and remove only the people you choose." />;
  }

  const next = toRemove
    ? { href: "/unfollow", text: `${people(toRemove)} chosen for removal.`, button: "Remove them" }
    : { href: "/cleanup", text: stats.flagged ? `Suspicious followers (score 30+): ${stats.flagged.toLocaleString()}.` : "None of your followers look suspicious so far. Scanning more of them gives a better picture.", button: stats.flagged ? "Pick who should go" : "Scan more" };

  const save = () =>
    downloadFile(JSON.stringify(backup(), null, 2), `ifr-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json");

  const facts: [string, number][] = [
    ["Scanned in detail", stats.scanned],
    ["People you follow back", stats.friends],
    ["Private accounts", stats.privateCount],
    ["No profile photo", stats.noProfilePic],
    ["No posts (of those scanned)", stats.zeroPosts],
    ["Average score", stats.avgScore],
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" text="Your data stays in this browser. Save a backup before clearing browser data.">
        <button onClick={save} className="btn btn-ghost text-sm"><Download size={14} /> Save backup</button>
        <button onClick={() => setClearing(true)} className="btn btn-ghost text-sm"><Trash2 size={14} /> Clear data</button>
      </PageHeader>

      {clearing && (
        <div className="card p-4 flex items-center gap-2 flex-wrap text-sm">
          <span className="text-white">Clear all {followers.length.toLocaleString()} saved followers and your choices from this app? Nothing changes on Instagram. Kept accounts and rules stay.</span>
          <button className="btn btn-danger text-sm" onClick={() => { clearAll(); setClearing(false); }}>Clear</button>
          <button className="btn btn-ghost text-sm" onClick={() => setClearing(false)}>Cancel</button>
        </div>
      )}

      <div className="card p-5 flex items-center justify-between gap-4 flex-wrap">
        <p className="text-base text-white">{next.text}</p>
        <Link href={next.href} className="btn btn-primary">{next.button} <ArrowRight size={14} /></Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Followers" value={stats.total} />
        <Stat label="Suspicious (30+)" value={stats.flagged} color="#eab308" hint={stats.total ? `${Math.round((stats.flagged / stats.total) * 100)}% of followers` : undefined} />
        <Stat label="Very suspicious (60+)" value={stats.highRisk} color="#ef4444" />
        <Stat label="Removed so far" value={stats.removed} color="#22c55e" />
      </div>

      <section className="card p-5">
        <h2 className="text-sm font-semibold text-white mb-3">Followers by score</h2>
        <ScoreChart followers={active} />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-white mb-3">About your followers</h2>
          <dl className="space-y-2.5 text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex justify-between">
                <dt className="text-[#a1a1aa]">{label}</dt>
                <dd className="font-medium text-white">{value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-white mb-3">Recent imports</h2>
          <ul className="space-y-2.5 text-sm">
            {batches.slice(0, 6).map((b) => (
              <li key={b.id} className="flex justify-between gap-3">
                <span className="text-[#a1a1aa] truncate">{b.filename}</span>
                <span className="text-white shrink-0">{b.count.toLocaleString()} new <span className="text-[#a1a1aa]">{shortDate(b.created_at)}</span></span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
