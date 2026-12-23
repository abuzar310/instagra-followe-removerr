import { stopJob } from "@/lib/jobs";

/** POST: stop after the current removal. Everything done so far is saved. */
export async function POST() {
  return Response.json({ ok: stopJob() });
}
