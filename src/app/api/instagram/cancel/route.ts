import { NextResponse } from "next/server"
import { cancelBrowserLock } from "@/lib/browser-lock"

/* ── POST /api/instagram/cancel ──
 * Cancels whatever Connect job holds the browser lock (auth or collect).
 */
export async function POST() {
  const result = cancelBrowserLock()
  return NextResponse.json({
    ok: result.cancelled,
    owner: result.owner,
    message: result.cancelled
      ? `Cancelled ${result.owner}`
      : "No active Connect job",
  })
}
