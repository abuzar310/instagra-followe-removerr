import { COOLDOWN_HOURS, PACES } from "../../scripts/lib/limits.mjs";

/**
 * A clean-up that takes several days: each day's limit, then a pause until the next
 * day. It never works around a limit from Instagram. After one it stays away for a
 * day and continues with half as many. After a second one in a row it ends.
 */
export interface DailyPlan {
  pace: keyof typeof PACES;
  perDay: number;
  nextAt: string;
  /** The run going on now, or the last one we haven't looked at yet. */
  job: string | null;
  /** The last run ended with a limit from Instagram. */
  limited: boolean;
}

export interface RunEnd {
  error?: string | null;
  stopped?: unknown;
  stoppedBy?: unknown;
}

const HOUR = 3600_000;
const inHours = (hours: number, now: number) => new Date(now + hours * HOUR).toISOString();

export function dayAfter(now = Date.now()): string {
  return inHours(24, now);
}

/** What to do when a day's run has ended. null = the plan is over. */
export function afterRun(plan: DailyPlan, end: RunEnd, now = Date.now()): DailyPlan | null {
  const wait = { job: null, nextAt: inHours(COOLDOWN_HOURS + 1, now) };
  if (end.error === "blocked" && !plan.limited) {
    const perDay = Math.max(1, Math.min(PACES.safe.perDay, Math.floor(plan.perDay / 2)));
    return { ...plan, ...wait, pace: "safe", perDay, limited: true };
  }
  if (end.error === "cooldown") return { ...plan, ...wait };
  if (!end.error && !end.stopped && end.stoppedBy === "daily") return { ...plan, job: null, limited: false };
  return null; // finished, stopped by hand, or something that needs a person
}
