import { NextResponse } from "next/server"
import { existsSync, unlinkSync } from "fs"
import { getRunningProcess, clearRunningProcesses } from "../run/route"
import { killProcessTree } from "@/lib/process-kill"

/* ── POST /api/unfollow/stop ──
 * Kills the currently running unfollow process tree and cleans temp files.
 * Progress is saved by the script after each account.
 */
export async function POST() {
  const proc = getRunningProcess()
  if (!proc) {
    return NextResponse.json({ ok: false, message: "No running process" })
  }

  const filePath = proc.filePath
  try {
    killProcessTree(proc.process)
    // Also clear map + any leftovers
    clearRunningProcesses()
    try { if (existsSync(filePath)) unlinkSync(filePath) } catch {}
  } catch (err) {
    return NextResponse.json({ ok: false, message: String(err) })
  }

  return NextResponse.json({ ok: true, message: "Process stopped" })
}
