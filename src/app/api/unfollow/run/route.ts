import { NextRequest } from "next/server"
import { spawn } from "child_process"
import { writeFileSync, unlinkSync, existsSync } from "fs"
import { join } from "path"
import { randomUUID } from "crypto"
import { getScriptPath } from "@/lib/utils"
import { killProcessTree } from "@/lib/process-kill"

// ── In-memory process tracker (single-user dev mode) ──
const runningProcesses = new Map<string, {
  process: ReturnType<typeof spawn>
  filePath: string
  startTime: number
}>()

type ProcessInfo = { process: ReturnType<typeof spawn>; filePath: string; startTime: number }

export function getRunningProcess(): ProcessInfo | null {
  let latest: ProcessInfo | null = null
  let latestTime = 0
  for (const proc of runningProcesses.values()) {
    if (proc.startTime > latestTime) {
      latestTime = proc.startTime
      latest = proc
    }
  }
  return latest
}

export function clearRunningProcesses() {
  for (const [id, proc] of runningProcesses) {
    killProcessTree(proc.process)
    try { if (existsSync(proc.filePath)) unlinkSync(proc.filePath) } catch {}
    runningProcesses.delete(id)
  }
}

/* ── POST /api/unfollow/run ──
 * Accepts: {
 *   accounts,
 *   furious?,
 *   startFrom?: "first" | "resume" | { type: "username", value } | { type: "number", value },
 *   skipAlreadyUnfollowed?,
 *   wipeProgress?: boolean  // only when startFrom === "first"
 * }
 */
export async function POST(req: NextRequest) {
  const body = await req.json()
  const {
    accounts,
    furious = false,
    startFrom = "resume",
    skipAlreadyUnfollowed = false,
    wipeProgress = false,
  } = body

  if (!Array.isArray(accounts) || accounts.length === 0) {
    return new Response(JSON.stringify({ error: "No accounts provided" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    })
  }

  // Kill any existing process + clean their temps
  clearRunningProcesses()

  // Write temp JSON file
  const tmpId = randomUUID().slice(0, 8)
  const scriptsDir = join(process.cwd(), "scripts")
  const tmpFile = join(scriptsDir, `.unfollow-tmp-${tmpId}.json`)

  const data = accounts.map((a: any) => ({
    username: a.username,
    full_name: a.full_name || "",
    profile_pic_url: a.profile_pic_url || "",
  }))
  writeFileSync(tmpFile, JSON.stringify(data, null, 2))

  // Spawn the unfollow script — always non-interactive for Auto-Run
  const args = [getScriptPath("unfollow-brave.mjs"), tmpFile, "--non-interactive"]
  if (furious) args.push("-f")
  if (skipAlreadyUnfollowed) args.push("--skip-not-following")

  const progressFile = getScriptPath(".brave-unfollow-progress.json")

  if (startFrom?.type === "username" && startFrom.value) {
    args.push("-u", startFrom.value)
  } else if (startFrom?.type === "number" && startFrom.value > 0) {
    args.push("-n", String(startFrom.value))
  } else if (startFrom === "first" && wipeProgress) {
    // Explicit fresh start — delete progress
    try { if (existsSync(progressFile)) unlinkSync(progressFile) } catch {}
  } else {
    // Default: resume if progress exists
    if (existsSync(progressFile)) {
      args.push("--resume")
    }
  }

  const child = spawn("node", args, {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
  })

  const processId = randomUUID()
  runningProcesses.set(processId, {
    process: child,
    filePath: tmpFile,
    startTime: Date.now(),
  })

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      const send = (type: string, data: any) => {
        try {
          controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {}
      }

      let outputBuffer = ""
      const onData = (chunk: Buffer) => {
        outputBuffer += chunk.toString()
        const lines = outputBuffer.split("\n")
        outputBuffer = lines.pop() || ""

        for (const line of lines) {
          if (!line.trim()) continue

          // Structured progress line from script
          if (line.startsWith("PROGRESS ")) {
            try {
              const stats = JSON.parse(line.slice(9))
              send("progress", stats)
              send("log", { text: line, ...stats, lastAction: undefined })
              continue
            } catch {}
          }

          const stats: Record<string, any> = {}
          if (line.includes("✅") && line.includes("removed")) stats.lastAction = "removed"
          else if (line.includes("↪️")) stats.lastAction = "skipped"
          else if (line.includes("⏭") && line.includes("skipped")) stats.lastAction = "skipped"
          else if (line.includes("❌") && !line.includes("Fatal")) stats.lastAction = "error"

          const bracketProgress = line.match(/\[(\d+)\/(\d+)\]/)
          if (bracketProgress) {
            stats.current = parseInt(bracketProgress[1])
            stats.total = parseInt(bracketProgress[2])
          }

          if (line.includes("BLOCKED") || line.includes("rate-limited") || line.includes("STOPPED AUTOMATICALLY")) {
            stats.blocked = true
          }

          const sessionMatch = line.match(/SESSION #(\d+)/)
          if (sessionMatch) stats.session = parseInt(sessionMatch[1])

          send("log", { text: line, ...stats })
        }
      }

      child.stdout?.on("data", onData)
      child.stderr?.on("data", onData)

      child.on("close", (code) => {
        try { if (existsSync(tmpFile)) unlinkSync(tmpFile) } catch {}
        runningProcesses.delete(processId)

        send("done", {
          code,
          message: code === 0 ? "All done!" : `Exited with code ${code}`,
        })
        try { controller.close() } catch {}
      })

      child.on("error", (err) => {
        try { if (existsSync(tmpFile)) unlinkSync(tmpFile) } catch {}
        runningProcesses.delete(processId)
        send("error", { message: err.message })
        try { controller.close() } catch {}
      })

      // Client disconnect: keep script running (progress file). Stop via /api/unfollow/stop.
      req.signal.addEventListener("abort", () => {
        try { controller.close() } catch {}
      })
    },
  })

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  })
}
