import { stopJob } from "@/lib/jobs";

/** POST: stop whatever is running, after its current step. */
export async function POST() {
  return Response.json({ ok: stopJob() });
}
