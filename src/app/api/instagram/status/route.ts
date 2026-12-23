import { getJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** GET: which job is running, if any. */
export async function GET() {
  return Response.json({ job: getJob() });
}
