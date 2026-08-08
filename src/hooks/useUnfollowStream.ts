"use client"

import { useState, useRef, useCallback } from "react"

export type UnfollowLog = {
  text: string
  stderr?: boolean
  lastAction?: "removed" | "skipped" | "error"
  current?: number
  total?: number
  session?: number
  blocked?: boolean
  username?: string
}

export type UnfollowState = {
  status: "idle" | "running" | "stopped" | "done" | "error"
  logs: UnfollowLog[]
  removed: number
  skipped: number
  alreadyUnfollowed: number
  errors: number
  current: number
  total: number
  session: number
  blocked: boolean
  message: string
  lastRemovedUsername?: string
}

export type StartFrom =
  | "first"
  | "resume"
  | { type: "username"; value: string }
  | { type: "number"; value: number }

const initialState: UnfollowState = {
  status: "idle",
  logs: [],
  removed: 0,
  skipped: 0,
  alreadyUnfollowed: 0,
  errors: 0,
  current: 0,
  total: 0,
  session: 1,
  blocked: false,
  message: "",
}

export function useUnfollowStream() {
  const [state, setState] = useState<UnfollowState>(initialState)
  const abortRef = useRef<AbortController | null>(null)

  const parseProgress = useCallback((text: string, parsed?: any) => {
    const updates: Partial<UnfollowState> = {}

    // Structured PROGRESS payload from script / SSE
    if (parsed && typeof parsed.removed === "number") {
      updates.removed = parsed.removed
      updates.skipped = parsed.skipped ?? 0
      updates.errors = parsed.errors ?? 0
      updates.alreadyUnfollowed = parsed.alreadyUnfollowed ?? 0
      if (parsed.current) updates.current = parsed.current
      if (parsed.total) updates.total = parsed.total
      if (parsed.session) updates.session = parsed.session
      return updates
    }

    // Summary lines: ✓ N removed
    const removedMatch = text.match(/[✓✅]\s*([\d,]+)\s*removed/)
    if (removedMatch) updates.removed = parseInt(removedMatch[1].replace(/,/g, ""))

    const skippedMatch = text.match(/⏭\s*([\d,]+)\s*skipped/)
    if (skippedMatch) updates.skipped = parseInt(skippedMatch[1].replace(/,/g, ""))

    const alreadyMatch = text.match(/↪️\s*([\d,]+)\s*already/)
    if (alreadyMatch) updates.alreadyUnfollowed = parseInt(alreadyMatch[1].replace(/,/g, ""))

    const errorsMatch = text.match(/[✗❌]\s*([\d,]+)\s*errors/)
    if (errorsMatch) updates.errors = parseInt(errorsMatch[1].replace(/,/g, ""))

    // Per-account counters from lastAction
    if (parsed?.lastAction === "removed") {
      // Increment locally if we don't have absolute counts yet
    }

    // [N/M] or (N/M)
    const progressMatch = text.match(/[\[(](\d+)\/(\d+)[\])]/)
    if (progressMatch) {
      updates.current = parseInt(progressMatch[1])
      updates.total = parseInt(progressMatch[2])
    }

    const sessionMatch = text.match(/SESSION #(\d+)/)
    if (sessionMatch) updates.session = parseInt(sessionMatch[1])

    const userMatch = text.match(/@([A-Za-z0-9._]+)/)
    if (userMatch && text.includes("removed")) {
      updates.lastRemovedUsername = userMatch[1]
    }

    return updates
  }, [])

  const start = useCallback(async (
    accounts: { username: string }[],
    furious = false,
    startFrom: StartFrom = "resume",
    skipAlreadyUnfollowed = false,
  ) => {
    if (abortRef.current) {
      abortRef.current.abort()
    }

    const abort = new AbortController()
    abortRef.current = abort

    setState({
      ...initialState,
      status: "running",
      total: accounts.length,
    })

    const wipeProgress = startFrom === "first"

    try {
      const response = await fetch("/api/unfollow/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accounts,
          furious,
          startFrom,
          skipAlreadyUnfollowed,
          wipeProgress,
        }),
        signal: abort.signal,
      })

      if (!response.ok) {
        let message = `HTTP ${response.status}`
        try {
          const j = await response.json()
          if (j?.error) message = j.error
        } catch {}
        setState((s) => ({ ...s, status: "error", message }))
        return
      }

      const reader = response.body?.getReader()
      if (!reader) {
        setState((s) => ({ ...s, status: "error", message: "No response body" }))
        return
      }

      const decoder = new TextDecoder()
      let buffer = ""

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split("\n\n")
        buffer = events.pop() || ""

        for (const event of events) {
          const lines = event.split("\n")
          let eventType = ""
          let eventData = ""

          for (const line of lines) {
            if (line.startsWith("event: ")) eventType = line.slice(7)
            if (line.startsWith("data: ")) eventData = line.slice(6)
          }

          if (!eventData) continue

          try {
            const parsed = JSON.parse(eventData)

            if (eventType === "progress") {
              setState((s) => ({
                ...s,
                removed: parsed.removed ?? s.removed,
                skipped: parsed.skipped ?? s.skipped,
                errors: parsed.errors ?? s.errors,
                alreadyUnfollowed: parsed.alreadyUnfollowed ?? s.alreadyUnfollowed,
                current: parsed.current ?? s.current,
                total: parsed.total ?? s.total,
                session: parsed.session ?? s.session,
              }))
            } else if (eventType === "log") {
              const updates = parseProgress(parsed.text || "", parsed)
              // Increment from lastAction when absolute counters aren't in the line
              setState((s) => {
                const next = { ...s, ...updates, blocked: parsed.blocked || s.blocked }
                if (!("removed" in updates) && parsed.lastAction === "removed") next.removed = s.removed + 1
                if (!("skipped" in updates) && parsed.lastAction === "skipped" && parsed.text?.includes("↪️")) {
                  next.alreadyUnfollowed = s.alreadyUnfollowed + 1
                } else if (!("skipped" in updates) && parsed.lastAction === "skipped") {
                  next.skipped = s.skipped + 1
                }
                if (!("errors" in updates) && parsed.lastAction === "error") next.errors = s.errors + 1
                next.logs = [...s.logs.slice(-200), { text: parsed.text, ...parsed }]
                return next
              })
            } else if (eventType === "done") {
              setState((s) => ({
                ...s,
                status: "done",
                message: parsed.message || "All done!",
              }))
            } else if (eventType === "error") {
              setState((s) => ({
                ...s,
                status: "error",
                message: parsed.message || "Unknown error",
              }))
            }
          } catch {}
        }
      }

      setState((s) => {
        if (s.status === "running") return { ...s, status: "done", message: "Process completed" }
        return s
      })
    } catch (err: any) {
      if (err.name === "AbortError") {
        setState((s) => ({ ...s, status: "stopped", message: "Stopped by user" }))
      } else {
        setState((s) => ({ ...s, status: "error", message: err.message }))
      }
    }
  }, [parseProgress])

  const stop = useCallback(async () => {
    try {
      await fetch("/api/unfollow/stop", { method: "POST" })
    } catch {}

    if (abortRef.current) {
      abortRef.current.abort()
    }

    setState((s) => ({
      ...s,
      status: "stopped",
      message: "Stopped — progress saved. Run Again will resume.",
      logs: [...s.logs, { text: "⏹️ Stopped by user. Progress saved — Run Again resumes." }],
    }))
  }, [])

  const reset = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
    }
    setState(initialState)
  }, [])

  return { state, start, stop, reset }
}
