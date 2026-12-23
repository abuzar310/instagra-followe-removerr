import { jobResponse, readAccountRows, startJob } from "@/lib/jobs";

const MAX_PER_RUN = 300;

/** POST { accounts, limit? }: load counts and bios for some followers. */
export async function POST(req: Request) {
  const { accounts, limit } = await req.json();
  const rows = readAccountRows(accounts);
  if (!rows.length) return Response.json({ error: "No accounts to scan." }, { status: 400 });
  const max = Math.min(MAX_PER_RUN, Math.max(1, Math.floor(Number(limit)) || 150));
  return jobResponse(startJob("scan", { accounts: rows.slice(0, max), args: ["--limit", String(max)] }));
}
