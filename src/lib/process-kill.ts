import { execSync, type ChildProcess } from "child_process"

/**
 * Kill a child process and its descendants (Windows-safe).
 * On Windows, `process.kill` only kills the node parent — Playwright browsers survive.
 */
export function killProcessTree(child: ChildProcess | null | undefined, signal: NodeJS.Signals = "SIGTERM") {
  if (!child?.pid) return

  try {
    if (process.platform === "win32") {
      // /T = tree, /F = force
      execSync(`taskkill /F /T /PID ${child.pid}`, { stdio: "pipe", windowsHide: true })
    } else {
      try { child.kill(signal) } catch {}
      try { process.kill(-child.pid, signal) } catch {
        try { child.kill("SIGKILL") } catch {}
      }
    }
  } catch {
    try { child.kill("SIGKILL") } catch {}
  }
}
