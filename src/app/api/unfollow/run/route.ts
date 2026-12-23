import { jobResponse, readAccountRows, startJob } from "@/lib/jobs";
import { PACES } from "../../../../../scripts/lib/limits.mjs";

/** POST { accounts, pace?, dailyLimit?, limit?, force? }: remove these followers. */
export async function POST(req: Request) {
  const { accounts, pace = "safe", dailyLimit, limit, force } = await req.json();
  const rows = readAccountRows(accounts);
  if (!rows.length) return Response.json({ error: "No accounts provided." }, { status: 400 });
  if (!Object.hasOwn(PACES, pace)) return Response.json({ error: "Unknown pace." }, { status: 400 });

  const args = ["--pace", pace];
  for (const [flag, value] of [["--daily-limit", dailyLimit], ["--limit", limit]] as const) {
    if (value === undefined || value === null) continue;
    const n = Math.floor(Number(value));
    if (!(n > 0)) return Response.json({ error: "Limits must be 1 or more." }, { status: 400 });
    args.push(flag, String(n));
  }
  if (force === true) args.push("--force");
  return jobResponse(startJob("remove", { accounts: rows, args }));
}
