"use client";

import { CalendarClock } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { postJob, useJob } from "@/hooks/useJob";
import { type DailyPlan, afterRun, dayAfter } from "@/lib/daily";
import { getAccountsToRemove, getDaily, saveDaily, subscribe } from "@/lib/store";
import { people, shortDate } from "@/lib/utils";

export function useDaily(): DailyPlan | null {
  return useSyncExternalStore(subscribe, getDaily, () => null);
}

/** Starts today's part. Uses the choices as they are now, so anyone you kept since yesterday is safe. */
export async function runDaily(plan: Pick<DailyPlan, "pace" | "perDay" | "limited">, force = false): Promise<string | null> {
  const targets = getAccountsToRemove();
  if (!targets.length) {
    saveDaily(null);
    return null;
  }
  const { id, error } = await postJob("/api/unfollow/run", {
    accounts: targets.map((f) => ({ id: f.id, username: f.username, seen_at: f.seen_at })),
    pace: plan.pace,
    dailyLimit: plan.perDay,
    force,
  });
  if (!id) return error;
  saveDaily({ pace: plan.pace, perDay: plan.perDay, limited: plan.limited, job: id, nextAt: dayAfter() });
  return null;
}

/** Runs on every page, so the next day starts wherever you left the app open. */
export function DailyRunner() {
  const plan = useDaily();
  const job = useJob();

  useEffect(() => {
    if (!plan?.job || plan.job !== job.id || (job.status !== "done" && job.status !== "error")) return;
    saveDaily(afterRun(plan, { error: job.error?.kind, stopped: job.result?.stopped, stoppedBy: job.result?.stoppedBy }));
  }, [plan, job]);

  const waiting = plan !== null && job.status !== "running";
  useEffect(() => {
    if (!waiting) return;
    // If another tab or job is first, this one is refused and simply looks again later.
    const look = () => {
      const now = getDaily();
      if (now && Date.now() >= Date.parse(now.nextAt)) runDaily(now);
    };
    // The first look waits a moment, until we know how the last run ended.
    const first = setTimeout(look, 5000);
    const timer = setInterval(look, 30_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [waiting]);

  return null;
}

export function DailyCard({ plan, left }: { plan: DailyPlan; left: number }) {
  const running = useJob().status === "running";
  return (
    <section className="card p-5 flex items-start gap-3 flex-wrap">
      <CalendarClock size={20} className="text-[#818cf8] shrink-0 mt-0.5" />
      <div className="flex-1 min-w-60 text-sm text-[#a1a1aa] space-y-1">
        <h2 className="text-base font-semibold text-white">Daily clean-up is on</h2>
        <p>
          Up to {plan.perDay.toLocaleString()} a day. Still to go: {people(left)}.
          {!running && <> Next run: <strong className="text-white">{shortDate(plan.nextAt)}</strong>.</>}
        </p>
        {plan.limited && <p className="text-[#eab308]">Instagram set a limit, so it waits a day and then does half as many. If that happens twice in a row, it stops.</p>}
        <p>Keep the app running and leave it open in a browser tab. If your computer was asleep, it continues when you&apos;re back. You can still change your mind about anyone in between.</p>
      </div>
      <button className="btn btn-ghost text-sm" onClick={() => saveDaily(null)}>Turn off</button>
    </section>
  );
}
