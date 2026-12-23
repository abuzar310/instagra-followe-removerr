"use client";

import { Check, Copy, Download, Rocket, Terminal, UserMinus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { DailyCard, runDaily, useDaily } from "@/components/Daily";
import JobPanel, { ErrorNote } from "@/components/JobPanel";
import OfficialTip from "@/components/OfficialTip";
import { EmptyState, Loading, PageHeader, Stat } from "@/components/ui";
import { useData } from "@/hooks/useData";
import { startJob, useJob } from "@/hooks/useJob";
import { generateUnfollowScript } from "@/lib/ig-unfollow-script";
import { applyRemovals, clearDecision, getAccountsToRemove, isActive } from "@/lib/store";
import type { Follower } from "@/lib/types";
import { downloadFile, duration, people, shortDate } from "@/lib/utils";
import { PACES } from "../../../scripts/lib/limits.mjs";

type Pace = keyof typeof PACES;

const PACE_INFO: Record<Pace, { label: string; text: string }> = {
  safe: { label: "Safe", text: "One a minute" },
  normal: { label: "Normal", text: "Two a minute" },
  fast: { label: "Fast", text: "One every 9 seconds. Blocks are likely" },
  furious: { label: "Furious", text: "No waiting. Expect a block" },
};

export default function UnfollowPage() {
  return <Suspense fallback={<Loading />}><Content /></Suspense>;
}

interface Status { today: number; cooldownUntil: string | null }

function Content() {
  const { followers, loading } = useData();
  const job = useJob();
  const daily = useDaily();
  const [status, setStatus] = useState<Status>({ today: 0, cooldownUntil: null });

  // Refresh when a run ends, and pick up removals made from the terminal.
  useEffect(() => {
    let current = true;
    fetch("/api/unfollow/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!current || !data) return;
        setStatus({ today: data.today, cooldownUntil: data.cooldownUntil });
        applyRemovals(data.removals);
      })
      .catch(() => {});
    return () => { current = false; };
  }, [job.id, job.status]);

  const targets = useMemo(() => getAccountsToRemove(followers), [followers]);
  const removed = useMemo(
    () => followers.filter((f) => f.removal?.status === "removed").sort((a, b) => b.removal!.at.localeCompare(a.removal!.at)),
    [followers],
  );
  const failed = useMemo(() => targets.filter((f) => f.removal?.status === "failed"), [targets]);

  if (loading) return <Loading />;
  if (!followers.length) {
    return <EmptyState icon={<UserMinus size={48} />} title="No followers loaded yet" text="Load your list, choose who should go, then remove them here." />;
  }

  const active = followers.filter(isActive);
  const removing = job.status === "running" && job.kind === "remove";

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Remove followers"
        text={targets.length ? `${people(targets.length)} chosen. Nobody else will be removed.` : "Nobody is chosen for removal."}
      >
        <Link href="/cleanup" className="btn btn-ghost text-sm">Pick by score</Link>
        <Link href="/review" className="btn btn-ghost text-sm">Review one by one</Link>
      </PageHeader>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="To remove" value={targets.length} color="#ef4444" />
        <Stat label="Removed so far" value={removed.length} color="#22c55e" />
        <Stat label="Kept" value={active.filter((f) => f.approved === false).length} />
        <Stat label="Not decided" value={active.filter((f) => f.approved === null).length} />
      </div>

      <JobPanel kinds={["remove"]} />
      {daily && targets.length > 0 && <DailyCard plan={daily} left={targets.length} />}
      {!daily && !removing && targets.length > PACES.safe.perDay && <OfficialTip />}
      {!daily && !removing && targets.length > 0 && <StartCard targets={targets} status={status} busy={job.status === "running"} />}

      {failed.length > 0 && !removing && (
        <PeopleList title={`${failed.length} couldn't be removed`} note="They are tried again on the next run." people={failed} detail={(f) => f.removal?.error ?? ""} />
      )}
      {removed.length > 0 && (
        <PeopleList title="Removed" people={removed} detail={(f) => shortDate(f.removal!.at)} />
      )}
      {targets.length > 0 && !removing && <OtherWays targets={targets} />}
    </div>
  );
}

function StartCard({ targets, status, busy }: { targets: Follower[]; status: Status; busy: boolean }) {
  // Links from other pages open the confirmation, but never start by themselves.
  const asked = useSearchParams().get("autostart") === "1";
  const [pace, setPace] = useState<Pace>("safe");
  const [perDay, setPerDay] = useState("");
  const [limit, setLimit] = useState("");
  const [everyDay, setEveryDay] = useState(false);
  const [confirming, setConfirming] = useState(asked);
  const [error, setError] = useState<string | null>(null);

  const { perHour, perDay: paceMax } = PACES[pace];
  const dailyLimit = Number(perDay) > 0 ? Math.floor(Number(perDay)) : paceMax;
  const runLimit = Number(limit) > 0 ? Math.floor(Number(limit)) : Infinity;
  const leftToday = Math.max(0, dailyLimit - status.today);
  const thisRun = Math.min(targets.length, runLimit, leftToday);
  const minutes = thisRun * (Number.isFinite(perHour) ? 60 / perHour : 0.1);

  const days = Math.ceil((targets.length + status.today) / dailyLimit);
  const takesDays = targets.length > leftToday && !Number.isFinite(runLimit);
  const daily = everyDay && takesDays;

  const start = async () => {
    setConfirming(false);
    if (daily) return setError(await runDaily({ pace, perDay: dailyLimit, limited: false }, Boolean(status.cooldownUntil)));
    setError(await startJob("/api/unfollow/run", {
      accounts: targets.map((f) => ({ id: f.id, username: f.username, seen_at: f.seen_at })),
      pace,
      dailyLimit,
      ...(Number.isFinite(runLimit) ? { limit: runLimit } : {}),
      force: Boolean(status.cooldownUntil),
    }));
  };

  return (
    <section className="card p-6 space-y-5">
      <fieldset>
        <legend className="text-sm font-medium text-white mb-2">Speed</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {(Object.keys(PACE_INFO) as Pace[]).map((key) => (
            <label
              key={key}
              className={`rounded-lg border p-3 cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#6366f1] ${
                pace === key ? "border-[#6366f1] bg-[rgba(99,102,241,0.1)]" : "border-[#27272a] hover:border-[#3f3f46]"
              }`}
            >
              <input type="radio" name="pace" className="sr-only" checked={pace === key} onChange={() => setPace(key)} />
              <span className={`block text-sm font-medium ${key === "fast" || key === "furious" ? "text-[#eab308]" : "text-white"}`}>{PACE_INFO[key].label}</span>
              <span className="block text-xs text-[#a1a1aa] mt-0.5">{PACE_INFO[key].text}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex gap-4 flex-wrap">
        <label className="text-sm text-[#a1a1aa]">
          Most per day
          <input type="number" min={1} className="input block w-32 mt-1" placeholder={String(paceMax)} value={perDay} onChange={(e) => setPerDay(e.target.value)} />
        </label>
        <label className="text-sm text-[#a1a1aa]">
          Only this many now
          <input type="number" min={1} className="input block w-32 mt-1" placeholder="All" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </label>
      </div>

      <p className="text-sm text-[#a1a1aa]">
        {thisRun > 0 ? (
          <>
            This run: <strong className="text-white">{people(thisRun)}</strong>, {duration(minutes)}.
            {takesDays && ` All ${targets.length.toLocaleString()} take about ${days} days.`}
          </>
        ) : `You've reached today's limit (${status.today} removed). Continue tomorrow, or raise the daily number.`}
        {" "}First time? Try it with 3 people and check your account.
      </p>

      {takesDays && (
        <label className="flex items-start gap-2.5 text-sm text-[#a1a1aa] cursor-pointer">
          <input type="checkbox" className="mt-0.5 accent-[#6366f1]" checked={everyDay} onChange={(e) => setEveryDay(e.target.checked)} />
          <span><strong className="text-white font-medium">Continue every day by itself</strong> until everyone chosen is removed. Otherwise, press Start once a day.</span>
        </label>
      )}

      {status.cooldownUntil && (
        <div className="bg-[rgba(234,179,8,0.08)] border border-[rgba(234,179,8,0.25)] rounded-xl p-4 text-sm text-[#eab308]">
          Instagram limited your account recently. It&apos;s best to wait until {shortDate(status.cooldownUntil)}. Starting sooner can make the limit longer.
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}

      {confirming ? (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.06)] p-4 space-y-3">
          <p className="text-sm text-white">
            Remove {people(thisRun)}{" "}
            from your followers{daily ? ` today, then up to ${dailyLimit.toLocaleString()} a day until all ${targets.length.toLocaleString()} are gone` : ""}? This is permanent: to come back, they would have to follow you again.
            Instagram doesn&apos;t notify them.
          </p>
          <div className="flex gap-2 flex-wrap">
            <button className="btn bg-[#dc2626] text-white hover:bg-[#b91c1c]" onClick={start} disabled={busy || thisRun === 0}>
              {daily ? "Yes, start the daily clean-up" : `Yes, remove ${thisRun.toLocaleString()}`}{status.cooldownUntil ? " anyway" : ""}
            </button>
            <button className="btn btn-ghost" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn btn-primary" onClick={() => setConfirming(true)} disabled={busy || thisRun === 0}>
          <Rocket size={14} /> Start removing
        </button>
      )}
    </section>
  );
}

function PeopleList({ title, note, people, detail }: { title: string; note?: string; people: Follower[]; detail: (f: Follower) => string }) {
  const [all, setAll] = useState(false);
  const shown = all ? people.slice(0, 1000) : people.slice(0, 8);
  return (
    <section className="card p-5">
      <h2 className="text-sm font-semibold text-white">{title}</h2>
      {note && <p className="text-xs text-[#a1a1aa] mt-0.5">{note}</p>}
      <ul className="mt-3 divide-y divide-[#27272a]/60 text-sm">
        {shown.map((f) => (
          <li key={f.id} className="py-2 flex items-center justify-between gap-4">
            <a href={`https://www.instagram.com/${f.username}/`} target="_blank" rel="noreferrer" className="text-white hover:underline truncate">@{f.username}</a>
            <span className="text-xs text-[#a1a1aa] text-right">{detail(f)}</span>
            {f.removal?.status === "failed" && (
              <button className="btn btn-ghost text-xs py-1" onClick={() => clearDecision([f.id])}>Don&apos;t remove</button>
            )}
          </li>
        ))}
      </ul>
      {people.length > shown.length && !all && (
        <button className="btn btn-ghost text-xs mt-3" onClick={() => setAll(true)}>Show all {people.length.toLocaleString()}</button>
      )}
    </section>
  );
}

function OtherWays({ targets }: { targets: Follower[] }) {
  const [copied, setCopied] = useState("");
  const command = "node scripts/unfollow-brave.mjs to-unfollow.json --pace safe";
  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(""), 2500);
  };
  const list = targets.map((f) => ({ id: f.id, username: f.username, full_name: f.full_name, seen_at: f.seen_at }));
  return (
    <details className="card p-5">
      <summary className="text-sm font-medium text-[#a1a1aa] cursor-pointer hover:text-white">Other ways to run it</summary>
      <div className="mt-4 space-y-5 text-sm text-[#a1a1aa]">
        <div className="space-y-2">
          <h3 className="font-medium text-white flex items-center gap-2"><Terminal size={14} /> From the terminal</h3>
          <p>Same remover, same history. Save the list in the project folder, then run the command.</p>
          <div className="flex gap-2 flex-wrap">
            <button className="btn btn-ghost text-sm" onClick={() => downloadFile(JSON.stringify(list, null, 2), "to-unfollow.json", "application/json")}>
              <Download size={14} /> Download to-unfollow.json
            </button>
            <button className="btn btn-ghost text-sm" onClick={() => copy("command", command)}>
              {copied === "command" ? <Check size={14} /> : <Copy size={14} />} {copied === "command" ? "Copied" : "Copy command"}
            </button>
          </div>
          <code className="block font-mono bg-black/40 rounded p-2 break-all text-[#67e8f9]">{command}</code>
        </div>
        <div className="space-y-2">
          <h3 className="font-medium text-white flex items-center gap-2"><Terminal size={14} /> In your own Instagram tab</h3>
          <p>Paste this in the console (F12) on instagram.com and keep the tab open. It stops at the first sign of a limit. Afterwards, use &quot;Who still follows&quot; so this app knows who left.</p>
          <button className="btn btn-ghost text-sm" onClick={() => copy("script", generateUnfollowScript(targets))}>
            {copied === "script" ? <Check size={14} /> : <Copy size={14} />} {copied === "script" ? "Copied" : "Copy console script"}
          </button>
        </div>
      </div>
    </details>
  );
}
