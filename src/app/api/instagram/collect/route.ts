import { jobResponse, readCollected, startJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** GET: the last downloaded follower list. */
export async function GET() {
  const data = readCollected();
  return data ? Response.json(data) : Response.json({ error: "No downloaded list yet." }, { status: 404 });
}

/** POST: download your follower list. */
export async function POST() {
  return jobResponse(startJob("collect"));
}
