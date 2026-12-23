"use client";

import { useSyncExternalStore } from "react";
import type { JobErrorKind, JobEvent, JobKind } from "@/lib/job-types";
import { type ImportResult, applyRemovals, applyScans, batchUpdateCrossCheck, importFollowers } from "@/lib/store";

/**
 * Follows the job running on this computer and saves what it finds. There is one
 * connection for the whole app, so results are kept whichever page you're on, and
 * a reload picks up where it was.
 */

export interface JobState {
  id: string | null;
  kind: JobKind | null;
  status: "idle" | "running" | "done" | "error";
  stopping: boolean;
  startedAt: string | null;
  logs: { text: string; at: string }[];
  progress: { phase: string; current: number; total: number | null; today?: number; maxToday?: number } | null;
  counts: { removed: number; gone: number; failed: number; verified: number; unfollowed: number; scanned: number };
  result: Record<string, unknown> | null;
  error: { kind: JobErrorKind; message: string } | null;
  /** What the last follower download added to your data. */
  imported: (ImportResult & { complete: boolean }) | null;
}

const IDLE: JobState = {
  id: null, kind: null, status: "idle", stopping: false, startedAt: null, logs: [], progress: null,
  counts: { removed: 0, gone: 0, failed: 0, verified: 0, unfollowed: 0, scanned: 0 },
  result: null, error: null, imported: null,
};

let shown = IDLE; // what pages see
let next = IDLE; // being built from incoming events
const listeners = new Set<() => void>();

const waiting = {
  results: [] as Parameters<typeof applyRemovals>[0],
  checks: [] as Parameters<typeof batchUpdateCrossCheck>[0],
  profiles: [] as Parameters<typeof applyScans>[0],
};
let lastEvent: { job: string; seq: number } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

// ── Which events are already saved? Survives reloads, so nothing is applied twice. ──
const SAVED_KEY = "ifr_job_saved";

function isSaved(e: JobEvent): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || "null");
    return saved?.job === e.job && e.seq <= saved.seq;
  } catch {
    return false;
  }
}

function publish() {
  shown = next;
  for (const listener of listeners) listener();
}

/** Events come in bursts, so save and redraw at most a few times a second. */
function flush() {
  timer = null;
  try {
    applyRemovals(waiting.results.splice(0));
    batchUpdateCrossCheck(waiting.checks.splice(0));
    applyScans(waiting.profiles.splice(0));
    if (lastEvent) localStorage.setItem(SAVED_KEY, JSON.stringify(lastEvent));
  } catch (err) {
    next = { ...next, error: { kind: "error", message: err instanceof Error ? err.message : String(err) } };
  }
  publish();
}

/** Brings the last downloaded list into the app. */
export async function importDownloaded(): Promise<ImportResult & { complete: boolean }> {
  const res = await fetch("/api/instagram/collect");
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Could not read the downloaded list.");
  const result = importFollowers(data.followers, `@${data.username}`, data.fetchedAt);
  return { ...result, complete: data.complete === true };
}

function handle(e: JobEvent) {
  const saved = isSaved(e);
  switch (e.type) {
    case "start":
      next = { ...IDLE, id: e.job, kind: e.kind, status: "running", startedAt: e.at };
      break;
    case "stopping":
      next = { ...next, stopping: true };
      break;
    case "log":
      next = { ...next, logs: [...next.logs.slice(-300), { text: e.text, at: e.at }] };
      break;
    case "progress":
      next = { ...next, progress: e };
      break;
    case "result":
      next = { ...next, counts: { ...next.counts, [e.status]: next.counts[e.status] + 1 } };
      if (!saved) waiting.results.push({ username: e.username, status: e.status, at: e.at, error: e.error });
      break;
    case "checks": {
      const left = e.results.filter((r) => r.status === "unfollowed").length;
      const { counts } = next;
      next = { ...next, counts: { ...counts, unfollowed: counts.unfollowed + left, verified: counts.verified + e.results.length - left } };
      if (!saved) waiting.checks.push(...e.results);
      break;
    }
    case "profile":
      next = { ...next, counts: { ...next.counts, scanned: next.counts.scanned + 1 } };
      if (!saved) waiting.profiles.push({ username: e.username, profile: e.profile, missing: e.missing });
      break;
    case "error":
      next = { ...next, status: "error", stopping: false, error: { kind: e.kind, message: e.message } };
      break;
    case "done": {
      if (next.kind === "collect" && "count" in e && !saved) {
        // Stay "running" until the list is really in the app.
        const id = e.job;
        importDownloaded().then(
          (imported) => { if (next.id === id) next = { ...next, status: "done", stopping: false, result: e, imported }; },
          (err) => { if (next.id === id) next = { ...next, status: "error", stopping: false, result: e, error: { kind: "error", message: String(err?.message || err) } }; },
        ).then(publish);
      } else next = { ...next, status: "done", stopping: false, result: e };
      break;
    }
  }
  lastEvent = { job: e.job, seq: e.seq };
  timer ??= setTimeout(flush, 150);
}

let source: EventSource | null = null;

function connect() {
  if (source && source.readyState !== EventSource.CLOSED) return;
  source = new EventSource("/api/jobs/stream");
  source.onmessage = (m) => {
    try { handle(JSON.parse(m.data)); } catch (err) { console.error(err); }
  };
  // Short drops reconnect by themselves. This is for when the browser gives up.
  source.onerror = () => {
    if (source?.readyState === EventSource.CLOSED) setTimeout(connect, 10_000);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  connect();
  return () => { listeners.delete(listener); };
}

export function useJob(): JobState {
  return useSyncExternalStore(subscribe, () => shown, () => IDLE);
}

/** Starts a job. Returns its id, or a message to show if it couldn't start. */
export async function postJob(path: string, body?: object): Promise<{ id: string; error: null } | { id: null; error: string }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) return { id: data.id, error: null };
    return { id: null, error: data?.error || `The app answered with an error (${res.status}).` };
  } catch {
    return { id: null, error: "The app isn't answering. Is it still running in your terminal?" };
  }
}

/** Starts a job. Returns a message to show if it couldn't start. */
export const startJob = async (path: string, body?: object) => (await postJob(path, body)).error;

export async function stopJob() {
  await fetch("/api/unfollow/stop", { method: "POST" }).catch(() => {});
}
