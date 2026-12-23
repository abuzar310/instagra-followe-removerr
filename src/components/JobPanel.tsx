"use client";

import { AlertCircle, CheckCircle, Loader2, StopCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { type JobState, stopJob, useJob } from "@/hooks/useJob";
import type { JobKind } from "@/lib/job-types";

export const JOB_INFO: Record<JobKind, { running: string; page: string }> = {
  login: { running: "Waiting for login", page: "/connect" },
  collect: { running: "Loading your followers", page: "/connect" },
  scan: { running: "Scanning profiles", page: "/cleanup" },
  check: { running: "Checking who still follows you", page: "/cross-check" },
  remove: { running: "Removing followers", page: "/unfollow" },
};

const PHASE: Record<string, string> = {
  followers: "Followers loaded",
  following: "Accounts you follow loaded",
  gaps: "Finding followers Instagram left out",
  check: "Checked",
  scan: "Scanned",
  remove: "Handled",
};

function ending(job: JobState): string {
  const { counts, result } = job;
  const stopped = result?.stopped ? "Stopped. " : "";
  switch (job.kind) {
    case "login":
      return result?.username ? `Logged in as @${result.username}.` : "Stopped.";
    case "collect":
      return `${stopped}${job.imported
        ? `${job.imported.count.toLocaleString()} new followers added, ${job.imported.updated.toLocaleString()} already here and refreshed.`
        : result?.count ? "Your followers are loaded." : "Nothing was loaded."}`;
    case "scan":
      return `${stopped}${counts.scanned.toLocaleString()} profiles scanned. Their scores are up to date.`;
    case "check":
      return `${stopped}${counts.verified.toLocaleString()} still follow you, ${counts.unfollowed.toLocaleString()} no longer do.`;
    case "remove": {
      const why = result?.stoppedBy === "daily" ? " That's today's limit. Start again tomorrow and it continues from here."
        : result?.stoppedBy === "limit" ? " That's the number you chose for this run." : "";
      return `${stopped}${counts.removed.toLocaleString()} removed and double-checked.${why}`;
    }
    default:
      return "";
  }
}

function advice(job: JobState): string {
  switch (job.error?.kind) {
    case "blocked":
      return "Instagram put a temporary limit on your account. Everything done so far is saved. Leave it alone for at least 24 hours, then continue at a slower pace.";
    case "logged_out":
    case "challenge":
      return "Nothing is lost. Start again and sort it out in the Instagram window that opens.";
    case "network":
      return "Check your internet connection, then start again. It continues from where it stopped.";
    default:
      return "";
  }
}

/** Live progress, result and Stop button for the given kinds of job. */
export default function JobPanel({ kinds, children }: { kinds: JobKind[]; children?: React.ReactNode }) {
  const job = useJob();
  const logBox = useRef<HTMLDivElement>(null);
  const lines = job.logs.length;
  useEffect(() => {
    if (logBox.current) logBox.current.scrollTop = logBox.current.scrollHeight;
  }, [lines]);

  if (job.status === "idle" || !job.kind) return null;
  const running = job.status === "running";

  if (!kinds.includes(job.kind)) {
    if (!running) return null;
    const info = JOB_INFO[job.kind];
    return (
      <div className="card p-4 flex items-center gap-3 text-sm">
        <Loader2 size={16} className="animate-spin text-[#818cf8] shrink-0" />
        <span className="text-[#a1a1aa] flex-1">{info.running}. One thing runs at a time, so this has to finish first.</span>
        <Link href={info.page} className="btn btn-ghost text-sm">Show</Link>
      </div>
    );
  }

  const { progress, counts } = job;
  const percent = progress?.total ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : null;

  return (
    <section className="card p-5 space-y-4" aria-live="polite">
      <div className="flex items-start gap-3">
        {running ? <Loader2 size={20} className="animate-spin text-[#818cf8] shrink-0 mt-0.5" />
          : job.status === "done" ? <CheckCircle size={20} className="text-[#22c55e] shrink-0 mt-0.5" />
          : <AlertCircle size={20} className="text-[#ef4444] shrink-0 mt-0.5" />}
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-white">
            {running ? (job.stopping ? "Stopping after this step…" : `${JOB_INFO[job.kind].running}…`)
              : job.status === "done" ? "Done" : "Stopped early"}
          </h2>
          {job.status === "done" && <p className="text-sm text-[#a1a1aa] mt-0.5">{ending(job)}</p>}
          {job.error && (
            <p className="text-sm text-[#a1a1aa] mt-0.5">
              <span className="text-[#ef4444]">{job.error.message}</span> {advice(job)}
            </p>
          )}
          {job.imported && !job.imported.complete && (
            <p className="text-sm text-[#eab308] mt-1">
              Instagram didn&apos;t show the whole list this time. Load again later to fill in the rest; nobody is added twice.
            </p>
          )}
        </div>
        {running && (
          <button className="btn btn-danger text-sm shrink-0" onClick={stopJob} disabled={job.stopping}>
            <StopCircle size={14} /> Stop
          </button>
        )}
      </div>

      {progress && (
        <div>
          <div className="flex justify-between text-xs text-[#a1a1aa] mb-1">
            <span>
              {PHASE[progress.phase] ?? "Progress"}: {progress.current.toLocaleString()}
              {progress.total ? ` of ${progress.total.toLocaleString()}` : ""}
            </span>
            {percent !== null && <span>{percent}%</span>}
          </div>
          <div className="w-full h-2 rounded-full bg-[#27272a] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 bg-[#6366f1] ${percent === null ? "animate-pulse" : ""}`}
              style={{ width: `${percent ?? 40}%` }}
            />
          </div>
        </div>
      )}

      {job.kind === "remove" && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <Count label="Removed" value={counts.removed} color="#22c55e" />
          <Count label="Already gone" value={counts.gone} color="#818cf8" />
          <Count label="Failed" value={counts.failed} color={counts.failed ? "#ef4444" : "#71717a"} />
          <Count label="Today" value={progress?.today ?? 0} suffix={progress?.maxToday ? ` / ${progress.maxToday}` : ""} color="#a1a1aa" />
        </div>
      )}

      {job.logs.length > 0 && (
        <details open={running || job.status === "error"}>
          <summary className="text-xs text-[#a1a1aa] cursor-pointer hover:text-white">Details</summary>
          <div ref={logBox} className="mt-2 bg-black/50 rounded-lg max-h-52 overflow-y-auto p-3 space-y-0.5">
            {job.logs.slice(-100).map((line, i) => (
              <p key={i} className="text-[11px] font-mono text-[#a1a1aa] leading-relaxed break-words">{line.text}</p>
            ))}
          </div>
        </details>
      )}
      {!running && children}
    </section>
  );
}

function Count({ label, value, suffix = "", color }: { label: string; value: number; suffix?: string; color: string }) {
  return (
    <div className="bg-[#121214] rounded-lg p-2.5">
      <div className="text-lg font-bold" style={{ color }}>{value.toLocaleString()}<span className="text-xs font-normal">{suffix}</span></div>
      <div className="text-[11px] text-[#a1a1aa]">{label}</div>
    </div>
  );
}

/** Small reminder in the header while something runs. */
export function JobBadge() {
  const job = useJob();
  if (job.status !== "running" || !job.kind) return null;
  const { running, page } = JOB_INFO[job.kind];
  const { progress } = job;
  return (
    <Link href={page} className="ml-auto flex items-center gap-2 text-xs text-[#a1a1aa] hover:text-white">
      <Loader2 size={14} className="animate-spin text-[#818cf8]" />
      <span>{running}{progress ? ` · ${progress.current.toLocaleString()}${progress.total ? `/${progress.total.toLocaleString()}` : ""}` : ""}</span>
    </Link>
  );
}

/** A plain error line, for jobs that couldn't start. */
export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.2)] rounded-xl p-4 text-sm text-[#ef4444]">
      <AlertCircle size={16} className="shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  );
}
