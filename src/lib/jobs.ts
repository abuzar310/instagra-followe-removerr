import { type ChildProcess, spawn } from "child_process";
import { randomUUID } from "crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import type { RemovalHistory } from "../../scripts/lib/limits.mjs";
import type { JobEvent, JobEventData, JobKind } from "./job-types";
import { killProcessTree } from "./process-kill";
import { getScriptPath } from "./utils";

/**
 * Runs one script at a time (they share one browser) and remembers everything it
 * reports, so a page can be closed or reloaded and still pick up where it was.
 */

const SCRIPTS: Record<JobKind, string> = {
  login: "login.mjs",
  collect: "collect-followers.mjs",
  scan: "scan-profiles.mjs",
  check: "check-followers.mjs",
  remove: "unfollow-brave.mjs",
};

/** Time to finish the current step and save the login before we force it. */
const STOP_GRACE_MS = 25_000;
const MAX_EVENTS = 4000;

interface Job {
  id: string;
  kind: JobKind;
  running: boolean;
  child: ChildProcess;
  seq: number;
  events: JobEvent[];
}

interface State {
  job: Job | null;
  listeners: Set<(event: JobEvent) => void>;
}

// Next can load this file once per route, so the state has to live outside it.
const holder = globalThis as typeof globalThis & { __ifrJobs?: State };
const state: State = (holder.__ifrJobs ??= { job: null, listeners: new Set() });

export function getDataDir(): string {
  // Joined as text, not path.join, so the bundler doesn't try to trace the folder.
  return process.env.IFR_DATA_DIR || process.cwd() + "/.ifr-data";
}

function push(job: Job, data: JobEventData) {
  const event = { ...data, job: job.id, seq: job.seq++, at: new Date().toISOString() } as JobEvent;
  // Only the newest progress matters. Results are always kept: pages need them.
  if (data.type === "progress") job.events = job.events.filter((e) => e.type !== "progress");
  job.events.push(event);
  if (job.events.length > MAX_EVENTS) {
    const oldestLog = job.events.findIndex((e) => e.type === "log");
    if (oldestLog >= 0) job.events.splice(oldestLog, 1);
  }
  for (const listener of state.listeners) listener(event);
}

export function startJob(kind: JobKind, options: { args?: string[]; accounts?: object[] } = {}) {
  if (state.job?.running) {
    return { ok: false as const, error: `Already busy with another job (${state.job.kind}). Stop it first or wait.` };
  }
  const id = randomUUID();
  const args = [getScriptPath(SCRIPTS[kind])];
  let listFile = "";
  if (options.accounts) {
    mkdirSync(getDataDir(), { recursive: true });
    listFile = `${getDataDir()}/job-${id}.json`;
    writeFileSync(listFile, JSON.stringify(options.accounts));
    args.push(listFile);
  }
  args.push(...(options.args ?? []), "--json");

  const child = spawn(process.execPath, args, {
    cwd: process.cwd(),
    env: { ...process.env, IFR_DATA_DIR: getDataDir() },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const job: Job = { id, kind, running: true, child, seq: 0, events: [] };
  state.job = job;
  push(job, { type: "start", kind, total: options.accounts?.length ?? 0 });

  // The last word is held back until the browser has really closed,
  // so "done" always means the next job can start.
  let ending: JobEventData | null = null;
  let errors = "";
  let buffer = "";

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("@@ifr ")) continue;
      try {
        const data = JSON.parse(line.slice(6)) as JobEventData;
        if (data.type === "done" || data.type === "error") {
          ending = data;
          setTimeout(() => { if (job.running) killProcessTree(child); }, STOP_GRACE_MS).unref();
        } else push(job, data);
      } catch {}
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => { errors = (errors + chunk).slice(-2000); });
  child.stdin.on("error", () => {}); // it may already be gone when we ask it to stop

  let finished = false;
  const finish = (fallback: string) => {
    if (finished) return;
    finished = true;
    job.running = false;
    if (listFile) try { unlinkSync(listFile); } catch {}
    const wasStopped = job.events.some((e) => e.type === "stopping");
    push(job, ending ?? (wasStopped
      ? { type: "done", stopped: true }
      : { type: "error", kind: "error", message: fallback }));
  };
  child.on("error", (err) => finish(`Could not start the script: ${err.message}`));
  child.on("close", (code) => {
    if (errors.trim()) console.error(`[${kind}] ${errors.trim()}`);
    finish(`The script stopped unexpectedly (code ${code}). ${errors.trim().split("\n").at(-1) ?? ""}`.trim());
  });

  return { ok: true as const, id };
}

export function stopJob(): boolean {
  const job = state.job;
  if (!job?.running) return false;
  if (!job.events.some((e) => e.type === "stopping")) {
    push(job, { type: "stopping" });
    job.child.stdin?.write("stop\n");
    setTimeout(() => { if (job.running) killProcessTree(job.child); }, STOP_GRACE_MS).unref();
  }
  return true;
}

export function getJob() {
  const job = state.job;
  return job ? { id: job.id, kind: job.kind, running: job.running } : null;
}

/** Sends everything after `lastId` ("job:seq"), then whatever happens next. */
export function followJob(lastId: string | null, listener: (event: JobEvent) => void): () => void {
  const [jobId, seq] = (lastId ?? "").split(":");
  const job = state.job;
  if (job) {
    const after = jobId === job.id ? Number(seq) : -1;
    for (const event of job.events) if (event.seq > after) listener(event);
  }
  state.listeners.add(listener);
  return () => { state.listeners.delete(listener); };
}

// ── Files the scripts leave behind ──

export function readCollected(): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(`${getDataDir()}/followers.json`, "utf8"));
  } catch {
    return null;
  }
}

export function readRemovals(): RemovalHistory {
  try {
    const saved = JSON.parse(readFileSync(`${getDataDir()}/removals.json`, "utf8"));
    return { accounts: saved?.accounts ?? {}, block: saved?.block ?? null };
  } catch {
    return { accounts: {}, block: null };
  }
}

// ── Shared by the routes ──

export interface AccountRow { username: string; id?: string; seen_at?: string }

/** Keep only what the scripts need. */
export function readAccountRows(value: unknown): AccountRow[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((a) => typeof a?.username === "string" && a.username)
    .map((a) => ({
      username: a.username,
      ...(/^\d+$/.test(String(a.id ?? "")) ? { id: String(a.id) } : {}),
      ...(typeof a.seen_at === "string" ? { seen_at: a.seen_at } : {}),
    }));
}

export function jobResponse(result: ReturnType<typeof startJob>) {
  return Response.json(result, { status: result.ok ? 200 : 409 });
}
