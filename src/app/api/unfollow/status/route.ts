import { getJob, readRemovals } from "@/lib/jobs";
import { cooldownUntil, removedToday } from "../../../../../scripts/lib/limits.mjs";

export const dynamic = "force-dynamic";

/** GET: removal history, today's count, and whether Instagram asked us to wait. */
export async function GET() {
  const history = readRemovals();
  return Response.json({
    job: getJob(),
    today: removedToday(history),
    cooldownUntil: cooldownUntil(history)?.toISOString() ?? null,
    removals: Object.entries(history.accounts).map(([username, r]) => ({ username, ...r })),
  });
}
