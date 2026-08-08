import { NextRequest } from "next/server"
import { spawn } from "child_process"
import { getScriptPath } from "@/lib/utils"
import { killProcessTree } from "@/lib/process-kill"
import {
  tryAcquireBrowserLock,
  updateBrowserLockCancel,
  releaseBrowserLock,
} from "@/lib/browser-lock"
import { readFileSync, unlinkSync } from "fs"
import { join } from "path"

export const dynamic = "force-dynamic"

let runningProcess: { process: ReturnType<typeof spawn>; startTime: number } | null = null

function killCollectProcess() {
  if (!runningProcess) return
  killProcessTree(runningProcess.process)
  runningProcess = null
}

/* ── POST /api/instagram/collect ──
 * Spawns the Smart Collect script (alphabetical search in followers dialog).
 * Returns: SSE stream with log, progress, and done events.
 */
export async function POST(_req: NextRequest) {
  const lock = tryAcquireBrowserLock("collect", () => killCollectProcess())
  if (!lock.ok) {
    return new Response(
      JSON.stringify({ error: `Browser busy with ${lock.owner}. Stop that job first or wait.` }),
      { status: 409, headers: { "content-type": "application/json" } },
    )
  }

  // Kill any leftover collect process from a prior crash
  killCollectProcess()

  const child = spawn("node", [getScriptPath("collect-followers.mjs")], {
    cwd: process.cwd(),
    stdio: ["pipe", "pipe", "pipe"],
  })

  runningProcess = { process: child, startTime: Date.now() }
  updateBrowserLockCancel("collect", () => killCollectProcess())

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      const send = (type: string, data: any) => {
        try {
          controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {}
      }

      let buffer = ""
      child.stdout?.on("data", (chunk: Buffer) => {
        buffer += chunk.toString()
        const parts = buffer.split("\n\n")
        buffer = parts.pop() || ""

        for (const part of parts) {
          const lines = part.split("\n")
          let eventType = ""
          let eventData = ""

          for (const line of lines) {
            if (line.startsWith("event: ")) eventType = line.slice(7).trim()
            if (line.startsWith("data: ")) eventData = line.slice(6)
          }

          if (eventType && eventData) {
            try {
              const parsed = JSON.parse(eventData)

              if (eventType === "done" && parsed.file) {
                const scriptsDir = join(process.cwd(), "scripts")
                const filePath = join(scriptsDir, parsed.file)
                try {
                  const saved = readFileSync(filePath, "utf-8")
                  const followers = JSON.parse(saved)
                  send("done", {
                    followers,
                    count: followers.length,
                    truncated: !!parsed.truncated,
                  })
                  try { unlinkSync(filePath) } catch {}
                } catch (e) {
                  send("error", { message: `Failed to read collected data: ${e}` })
                }
              } else {
                send(eventType, parsed)
              }
            } catch {}
          }
        }
      })

      child.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString().trim()
        if (text) send("log", { text })
      })

      child.on("close", (code) => {
        runningProcess = null
        releaseBrowserLock("collect")
        if (code !== 0 && code !== null) {
          send("error", { message: `Script exited with code ${code}` })
        }
        try { controller.close() } catch {}
      })

      child.on("error", (err) => {
        runningProcess = null
        releaseBrowserLock("collect")
        send("error", { message: err.message })
        try { controller.close() } catch {}
      })

      // Client disconnect / Stop — kill the process tree so Brave/Chrome unlocks
      _req.signal.addEventListener("abort", () => {
        killCollectProcess()
        releaseBrowserLock("collect")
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
