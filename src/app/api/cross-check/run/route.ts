import { jobResponse, readAccountRows, startJob } from "@/lib/jobs";

/** POST { followers }: check who still follows you. Removes no one. */
export async function POST(req: Request) {
  const { followers } = await req.json();
  const rows = readAccountRows(followers);
  if (!rows.length) return Response.json({ error: "No followers provided." }, { status: 400 });
  return jobResponse(startJob("check", { accounts: rows }));
}
