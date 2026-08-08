"use client"

import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react"
import { useSearchParams } from "next/navigation"
import {
  getFollowers,
  getUnfollowQueue,
  saveUnfollowQueue,
  clearUnfollowQueue,
} from "@/lib/store"
import type { Follower, UnfollowEntry, UnfollowStatus } from "@/lib/types"
import { generateUnfollowScript } from "@/lib/ig-unfollow-script"
import { useUnfollowStream, type StartFrom } from "@/hooks/useUnfollowStream"
import { downloadFile } from "@/lib/utils"
import {
  UserMinus, Download, Trash2, AlertCircle, ArrowRight, CheckCircle,
  Copy, Check, Terminal, Rocket, X,
} from "lucide-react"
import Link from "next/link"

export default function UnfollowPage() {
  return (
    <Suspense fallback={<div className="text-sm text-[#a1a1aa] animate-pulse">Loading…</div>}>
      <UnfollowPageInner />
    </Suspense>
  )
}

function UnfollowPageInner() {
  const searchParams = useSearchParams()
  const [profiles, setProfiles] = useState<Follower[]>([])
  const [queue, setQueue] = useState<UnfollowEntry[]>([])
  const [copied, setCopied] = useState(false)
  const [cliCopied, setCliCopied] = useState(false)
  const [furiousMode, setFuriousMode] = useState(false)
  const [skipAlreadyUnfollowed, setSkipAlreadyUnfollowed] = useState(true)
  const [startFrom, setStartFrom] = useState<StartFrom>("resume")
  const [startFromUsername, setStartFromUsername] = useState("")
  const [startFromNumber, setStartFromNumber] = useState("")
  const [confirmFresh, setConfirmFresh] = useState(false)
  const [bgRunning, setBgRunning] = useState(false)
  const autostartDone = useRef(false)

  const { state: unfollowState, start: startUnfollow, stop: stopUnfollow, reset: resetUnfollow } = useUnfollowStream()

  const refresh = useCallback(() => {
    setProfiles(getFollowers())
    setQueue(getUnfollowQueue())
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // Detect background run after navigate-away
  useEffect(() => {
    fetch("/api/unfollow/status")
      .then((r) => r.json())
      .then((d) => setBgRunning(!!d.running))
      .catch(() => {})
  }, [])

  const toRemoveProfiles = useMemo(
    () => profiles.filter((p) => p.approved === true),
    [profiles],
  )
  const keptCount = profiles.filter((p) => p.approved === false).length
  const pendingCount = profiles.filter((p) => p.approved === null && !p.reviewed).length
  const doneCount = queue.filter((e) => e.status === "done").length
  const errorCount = queue.filter((e) => e.status === "error").length

  const unfollowAccounts = useMemo(
    () => toRemoveProfiles.map((p) => ({
      username: p.username,
      full_name: p.full_name,
      profile_pic_url: p.profile_pic_url,
    })),
    [toRemoveProfiles],
  )

  // Wire SSE removals into the local queue
  useEffect(() => {
    if (!unfollowState.lastRemovedUsername) return
    const username = unfollowState.lastRemovedUsername.toLowerCase()
    const profile = toRemoveProfiles.find((p) => p.username.toLowerCase() === username)
    if (!profile) return
    setQueue((prev) => {
      const exists = prev.find((e) => e.profileId === profile.id)
      let next: UnfollowEntry[]
      if (exists) {
        next = prev.map((e) =>
          e.profileId === profile.id
            ? { ...e, status: "done" as UnfollowStatus, unfollowedAt: new Date().toISOString() }
            : e,
        )
      } else {
        next = [
          ...prev,
          {
            profileId: profile.id,
            username: profile.username,
            fullName: profile.full_name,
            status: "done" as UnfollowStatus,
            unfollowedAt: new Date().toISOString(),
          },
        ]
      }
      saveUnfollowQueue(next)
      return next
    })
  }, [unfollowState.lastRemovedUsername, toRemoveProfiles])

  const exportList = () => {
    const data = toRemoveProfiles.map((p) => ({
      username: p.username,
      full_name: p.full_name,
      profile_pic_url: p.profile_pic_url,
      profileId: p.id,
    }))
    downloadFile(JSON.stringify(data, null, 2), "to-unfollow.json", "application/json")
  }

  const copyConsoleScript = () => {
    const entries = toRemoveProfiles.map((p) => ({ profileId: p.id, username: p.username }))
    const script = generateUnfollowScript(entries)
    navigator.clipboard.writeText(script).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 3000)
    }).catch(() => {})
  }

  const addToQueue = () => {
    const alreadyInQueue = new Set(queue.map((e) => e.profileId))
    const newEntries: UnfollowEntry[] = toRemoveProfiles
      .filter((p) => !alreadyInQueue.has(p.id))
      .map((p) => ({
        profileId: p.id,
        username: p.username,
        fullName: p.full_name,
        status: "queued" as UnfollowStatus,
      }))
    const newQueue = [...queue, ...newEntries]
    saveUnfollowQueue(newQueue)
    setQueue(newQueue)
  }

  const markDone = (id: string) => {
    const updated = queue.map((e) =>
      e.profileId === id
        ? { ...e, status: "done" as UnfollowStatus, unfollowedAt: new Date().toISOString() }
        : e,
    )
    saveUnfollowQueue(updated)
    setQueue(updated)
  }

  const clearQueue = () => {
    clearUnfollowQueue()
    setQueue([])
  }

  const resolveStartFrom = (): StartFrom => {
    if (startFrom === "first") return "first"
    if (startFrom === "resume") return "resume"
    if (typeof startFrom === "object" && startFrom.type === "username") {
      return { type: "username", value: startFromUsername.replace(/^@/, "").trim() }
    }
    if (typeof startFrom === "object" && startFrom.type === "number") {
      return { type: "number", value: parseInt(startFromNumber) || 1 }
    }
    return "resume"
  }

  const runAuto = () => {
    if (unfollowAccounts.length === 0) return
    if (startFrom === "first" && !confirmFresh) {
      setConfirmFresh(true)
      return
    }
    setConfirmFresh(false)
    addToQueue()
    startUnfollow(unfollowAccounts, furiousMode, resolveStartFrom(), skipAlreadyUnfollowed)
  }

  const runAgain = () => {
    resetUnfollow()
    // After stop/block, resume by default
    startUnfollow(unfollowAccounts, furiousMode, "resume", skipAlreadyUnfollowed)
  }

  // Autostart from Review deep-link
  useEffect(() => {
    if (autostartDone.current) return
    if (searchParams.get("autostart") !== "1") return
    if (unfollowAccounts.length === 0) return
    autostartDone.current = true
    runAuto()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unfollowAccounts.length, searchParams])

  const isEmpty = profiles.length === 0
  const hasNoneToRemove = toRemoveProfiles.length === 0
  const processed = unfollowState.removed + unfollowState.skipped + unfollowState.alreadyUnfollowed + unfollowState.errors

  if (isEmpty) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <UserMinus size={48} className="text-[#27272a] mb-4" />
        <h2 className="text-lg font-semibold text-white/60 mb-2">No data imported</h2>
        <p className="text-sm text-[#52525b] max-w-sm mb-6">
          Import your follower data first, then approve accounts in Review to remove them here.
        </p>
        <Link href="/connect" className="btn btn-primary">Connect Instagram</Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Remove Followers</h1>
          <p className="text-sm text-[#a1a1aa] mt-0.5">
            {toRemoveProfiles.length > 0
              ? `${toRemoveProfiles.length} accounts approved for removal`
              : "Approve accounts in Review to add them here"}
          </p>
        </div>
        <Link href="/review" className="btn btn-ghost text-sm">
          <ArrowRight size={14} /> Go to Review
        </Link>
      </div>

      {bgRunning && unfollowState.status !== "running" && (
        <div className="bg-[rgba(234,179,8,0.08)] border border-[rgba(234,179,8,0.2)] rounded-xl p-3 text-sm text-[#eab308]">
          A removal script may still be running in the background. Starting Auto-Run again will stop it first.
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#ef4444] mb-1">To Remove</div>
          <div className="text-2xl font-bold text-white">{toRemoveProfiles.length}</div>
        </div>
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#22c55e] mb-1">Kept (Safe)</div>
          <div className="text-2xl font-bold text-white">{keptCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#eab308] mb-1">Still to Review</div>
          <div className="text-2xl font-bold text-white">{pendingCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#52525b] mb-1">Queue Done</div>
          <div className="text-2xl font-bold text-white">{doneCount}</div>
        </div>
      </div>

      {hasNoneToRemove ? (
        <div className="card p-6 text-center">
          <p className="text-sm text-[#a1a1aa] mb-4">
            Go to Review, open accounts, and press <strong className="text-white">Approve to Unfollow</strong>.
            Approved accounts appear here for removal.
          </p>
          <Link href="/review" className="btn btn-primary">
            <ArrowRight size={14} /> Review Accounts
          </Link>
        </div>
      ) : (
        <>
          {/* ── Auto-Run (primary) ── */}
          <div className="card p-6">
            <div className="flex items-start gap-4 mb-5">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                unfollowState.status === "running" ? "bg-[#22c55e]" :
                unfollowState.blocked || unfollowState.status === "error" ? "bg-[#ef4444]" :
                unfollowState.status === "done" ? "bg-[#8b5cf6]" :
                "bg-gradient-to-br from-[#ec4899] to-[#8b5cf6]"
              }`}>
                {unfollowState.status === "running" ? (
                  <svg className="animate-spin h-6 w-6 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  <Rocket size={22} className="text-white" />
                )}
              </div>
              <div className="flex-1">
                <h2 className="text-base font-semibold text-white mb-1">
                  {unfollowState.status === "idle" && "Auto-Run (recommended)"}
                  {unfollowState.status === "running" && "Running..."}
                  {unfollowState.status === "done" && "All Done"}
                  {unfollowState.status === "stopped" && "Stopped — progress saved"}
                  {(unfollowState.status === "error" || unfollowState.blocked) && "Stopped"}
                </h2>
                <p className="text-sm text-[#a1a1aa]">
                  Opens Brave/Chrome, removes approved followers via the Followers dialog.
                  Progress resumes after Stop.
                </p>
              </div>
            </div>

            {(unfollowState.status === "running" || unfollowState.status === "done" || unfollowState.status === "stopped") && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                <div className="bg-[rgba(34,197,94,0.08)] border border-[rgba(34,197,94,0.15)] rounded-lg p-2.5 text-center">
                  <div className="text-lg font-bold text-[#22c55e]">{unfollowState.removed}</div>
                  <div className="text-[10px] text-[#22c55e]/70 uppercase tracking-wider">Removed</div>
                </div>
                <div className="bg-[rgba(129,140,248,0.08)] border border-[rgba(129,140,248,0.15)] rounded-lg p-2.5 text-center">
                  <div className="text-lg font-bold text-[#818cf8]">{unfollowState.alreadyUnfollowed}</div>
                  <div className="text-[10px] text-[#818cf8]/70 uppercase tracking-wider">Already gone</div>
                </div>
                <div className="bg-[rgba(234,179,8,0.08)] border border-[rgba(234,179,8,0.15)] rounded-lg p-2.5 text-center">
                  <div className="text-lg font-bold text-[#eab308]">{unfollowState.skipped}</div>
                  <div className="text-[10px] text-[#eab308]/70 uppercase tracking-wider">Skipped</div>
                </div>
                <div className={`rounded-lg p-2.5 text-center ${unfollowState.errors > 0 ? "bg-[rgba(239,68,68,0.08)] border border-[rgba(239,68,68,0.15)]" : "bg-[#121214]"}`}>
                  <div className={`text-lg font-bold ${unfollowState.errors > 0 ? "text-[#ef4444]" : "text-[#52525b]"}`}>{unfollowState.errors}</div>
                  <div className={`text-[10px] uppercase tracking-wider ${unfollowState.errors > 0 ? "text-[#ef4444]/70" : "text-[#52525b]"}`}>Errors</div>
                </div>
              </div>
            )}

            {unfollowState.status === "running" && unfollowState.total > 0 && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-[#a1a1aa]">{processed} / {unfollowState.total}</span>
                  <span className="text-xs text-[#a1a1aa]">{Math.round((processed / unfollowState.total) * 100)}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#27272a] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${(processed / unfollowState.total) * 100}%`,
                      background: unfollowState.blocked
                        ? "linear-gradient(90deg, #ef4444, #dc2626)"
                        : "linear-gradient(90deg, #8b5cf6, #6366f1)",
                    }}
                  />
                </div>
              </div>
            )}

            {unfollowState.blocked && (
              <div className="bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.2)] rounded-lg p-3 mb-4">
                <p className="text-xs font-semibold text-[#ef4444]">Instagram block / rate-limit detected</p>
                <p className="text-[11px] text-[#ef4444]/80 mt-0.5">
                  Wait a few hours, then Run Again — it will resume from progress.
                </p>
              </div>
            )}

            {(unfollowState.status === "running" || unfollowState.status === "done" || unfollowState.status === "stopped" || unfollowState.blocked) && (
              <div className="bg-black/60 rounded-lg mb-4 text-left max-h-[200px] overflow-y-auto">
                <div className="p-2.5 space-y-0.5">
                  {unfollowState.logs.slice(-30).map((log, i) => (
                    <p key={i} className={`text-[11px] font-mono leading-relaxed ${log.stderr ? "text-[#ef4444]/70" : "text-[#a1a1aa]/80"}`}>
                      {log.text}
                    </p>
                  ))}
                  {unfollowState.status === "running" && (
                    <p className="text-[11px] font-mono text-[#6366f1] animate-pulse">▌</p>
                  )}
                </div>
              </div>
            )}

            {unfollowState.status === "idle" && (
              <div className="bg-[#121214] rounded-lg p-3 mb-4 space-y-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#52525b]">Start From</p>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" className="accent-[#6366f1]" checked={startFrom === "resume"} onChange={() => { setStartFrom("resume"); setConfirmFresh(false) }} />
                  <span className="text-xs text-[#a1a1aa]">Resume progress (default)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" className="accent-[#6366f1]" checked={startFrom === "first"} onChange={() => setStartFrom("first")} />
                  <span className="text-xs text-[#a1a1aa]">First account (wipe progress)</span>
                </label>
                {confirmFresh && startFrom === "first" && (
                  <p className="text-[11px] text-[#eab308] ml-5">Click Start again to confirm wiping saved progress.</p>
                )}
                <label className="flex items-center gap-2 cursor-pointer flex-wrap">
                  <input
                    type="radio"
                    className="accent-[#6366f1]"
                    checked={typeof startFrom === "object" && startFrom.type === "username"}
                    onChange={() => setStartFrom({ type: "username", value: startFromUsername })}
                  />
                  <span className="text-xs text-[#a1a1aa]">From username</span>
                  <input
                    type="text"
                    placeholder="@username"
                    className="input text-xs py-1 px-2 w-32"
                    value={startFromUsername}
                    onClick={() => setStartFrom({ type: "username", value: startFromUsername })}
                    onChange={(e) => {
                      setStartFromUsername(e.target.value)
                      setStartFrom({ type: "username", value: e.target.value })
                    }}
                  />
                </label>
                <label className="flex items-center gap-2 cursor-pointer flex-wrap">
                  <input
                    type="radio"
                    className="accent-[#6366f1]"
                    checked={typeof startFrom === "object" && startFrom.type === "number"}
                    onChange={() => {
                      const n = parseInt(startFromNumber) || 1
                      setStartFrom({ type: "number", value: n })
                    }}
                  />
                  <span className="text-xs text-[#a1a1aa]">From account #</span>
                  <input
                    type="number"
                    min={1}
                    max={toRemoveProfiles.length}
                    className="input text-xs py-1 px-2 w-20"
                    value={startFromNumber}
                    onClick={() => {
                      const n = parseInt(startFromNumber) || 1
                      setStartFrom({ type: "number", value: n })
                    }}
                    onChange={(e) => {
                      setStartFromNumber(e.target.value)
                      setStartFrom({ type: "number", value: parseInt(e.target.value) || 1 })
                    }}
                  />
                  <span className="text-[10px] text-[#52525b]">/ {toRemoveProfiles.length}</span>
                </label>
              </div>
            )}

            <div className="flex flex-wrap gap-4 mb-4">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={furiousMode}
                  onChange={(e) => {
                    const newVal = e.target.checked
                    setFuriousMode(newVal)
                    if (unfollowState.status === "running") {
                      stopUnfollow().then(() => {
                        setTimeout(() => {
                          startUnfollow(unfollowAccounts, newVal, "resume", skipAlreadyUnfollowed)
                        }, 500)
                      })
                    }
                  }}
                />
                <div className={`w-9 h-5 rounded-full transition-colors ${furiousMode ? "bg-[#ec4899]" : "bg-[#27272a]"}`}>
                  <div className={`w-3.5 h-3.5 rounded-full bg-white transition-transform mt-0.5 ${furiousMode ? "translate-x-[18px]" : "translate-x-[3px]"}`} />
                </div>
                <span className={`text-xs font-medium ${furiousMode ? "text-[#ec4899]" : "text-[#52525b]"}`}>
                  Furious mode
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={skipAlreadyUnfollowed}
                  onChange={(e) => setSkipAlreadyUnfollowed(e.target.checked)}
                />
                <div className={`w-9 h-5 rounded-full transition-colors ${skipAlreadyUnfollowed ? "bg-[#818cf8]" : "bg-[#27272a]"}`}>
                  <div className={`w-3.5 h-3.5 rounded-full bg-white transition-transform mt-0.5 ${skipAlreadyUnfollowed ? "translate-x-[18px]" : "translate-x-[3px]"}`} />
                </div>
                <span className={`text-xs font-medium ${skipAlreadyUnfollowed ? "text-[#818cf8]" : "text-[#52525b]"}`}>
                  Skip already unfollowed
                </span>
              </label>
            </div>

            <div className="flex gap-2 flex-wrap">
              {unfollowState.status === "idle" && (
                <button
                  className="btn justify-center bg-gradient-to-r from-[#ec4899] to-[#8b5cf6] text-white hover:from-[#db2777] hover:to-[#7c3aed]"
                  onClick={runAuto}
                >
                  <Rocket size={14} /> Start Auto-Run ({toRemoveProfiles.length})
                </button>
              )}
              {unfollowState.status === "running" && (
                <button className="btn justify-center bg-[#ef4444] text-white hover:bg-[#dc2626]" onClick={stopUnfollow}>
                  <X size={14} /> Stop
                </button>
              )}
              {(unfollowState.status === "done" || unfollowState.status === "stopped" || unfollowState.status === "error" || unfollowState.blocked) && (
                <>
                  <button className="btn btn-primary justify-center" onClick={runAgain}>
                    <Rocket size={14} /> Run Again (resume)
                  </button>
                  <button className="btn btn-ghost" onClick={() => { resetUnfollow(); setConfirmFresh(false) }}>
                    Reset UI
                  </button>
                </>
              )}
            </div>
          </div>

          {/* ── Manual CLI ── */}
          <div className="card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Terminal size={16} className="text-[#22d3ee]" />
              <h3 className="text-sm font-semibold text-white">Manual CLI</h3>
            </div>
            <p className="text-sm text-[#a1a1aa]">
              Download the list and run from the project folder. Same Brave remover as Auto-Run.
            </p>
            <div className="flex gap-2 flex-wrap">
              <button className="btn btn-danger" onClick={exportList}>
                <Download size={14} /> Download to-unfollow.json
              </button>
              <button
                className="btn btn-ghost text-sm"
                onClick={() => {
                  navigator.clipboard.writeText("node scripts/unfollow-brave.mjs to-unfollow.json --resume")
                  setCliCopied(true)
                  setTimeout(() => setCliCopied(false), 2000)
                }}
              >
                <Copy size={14} /> {cliCopied ? "Copied!" : "Copy command"}
              </button>
            </div>
            <code className="block text-sm text-[#22d3ee] font-mono bg-black/40 rounded p-2 break-all">
              node scripts/unfollow-brave.mjs to-unfollow.json --resume
            </code>
          </div>

          {/* ── Console script (secondary) ── */}
          <details className="card p-5">
            <summary className="text-sm font-semibold text-white cursor-pointer flex items-center gap-2">
              <Terminal size={14} className="text-[#818cf8]" />
              Advanced: DevTools console script
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-xs text-[#a1a1aa]">
                Secondary method. Uses Instagram&apos;s friendships API from your logged-in tab.
                Prefer Auto-Run for removing followers via the Followers dialog.
              </p>
              <button className="btn btn-primary" onClick={copyConsoleScript}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copied!" : "Copy Console Script"}
              </button>
              <ol className="text-sm text-[#a1a1aa] space-y-1 ml-5 list-decimal">
                <li>Open instagram.com (logged in)</li>
                <li>F12 → Console → paste → Enter</li>
                <li>Keep the tab open until finished</li>
              </ol>
            </div>
          </details>

          {/* Queue */}
          <div className="flex gap-2 flex-wrap">
            <button className="btn btn-ghost text-sm" onClick={addToQueue}>Add approved to queue</button>
            {queue.length > 0 && (
              <button className="btn btn-ghost text-sm" onClick={clearQueue}>
                <Trash2 size={14} /> Clear queue
              </button>
            )}
          </div>

          {queue.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-white mb-3">Progress queue</h3>
              <div className="overflow-x-auto rounded-xl border border-[#27272a]">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#121214] border-b border-[#27272a]">
                      <th className="text-left px-4 py-3 text-xs font-medium text-[#52525b] uppercase tracking-wider">Username</th>
                      <th className="text-left px-4 py-3 text-xs font-medium text-[#52525b] uppercase tracking-wider">Status</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((entry) => (
                      <tr key={entry.profileId} className="border-b border-[#27272a]/50 last:border-0 hover:bg-white/[0.015]">
                        <td className="px-4 py-3">
                          <span className="font-medium text-white">@{entry.username}</span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`badge ${
                            entry.status === "done" ? "badge-green" :
                            entry.status === "error" ? "badge-red" : "badge-gray"
                          }`}>
                            {entry.status === "done" ? "Removed" :
                             entry.status === "error" ? "Failed" : "Queued"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {entry.status !== "done" && (
                            <button className="btn btn-ghost btn-sm p-1" onClick={() => markDone(entry.profileId)} title="Mark as done">
                              <CheckCircle size={14} className="text-[#22c55e]" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="text-center py-2 text-xs text-[#52525b]">
                  {queue.length} total · {doneCount} removed · {errorCount} errors
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {keptCount > 0 && (
        <div className="bg-[rgba(34,197,94,0.08)] border border-[rgba(34,197,94,0.15)] rounded-xl p-4">
          <div className="flex items-center gap-2">
            <CheckCircle size={16} className="text-[#22c55e]" />
            <p className="text-sm text-[#22c55e]">
              <strong>{keptCount}</strong> account{keptCount !== 1 ? "s" : ""} kept (rejected in Review) — won&apos;t be removed
            </p>
          </div>
        </div>
      )}

      <details className="card p-4">
        <summary className="text-sm font-medium text-[#a1a1aa] cursor-pointer hover:text-white transition-colors">
          How does this work?
        </summary>
        <div className="mt-3 text-sm text-[#52525b] space-y-2">
          <p><strong className="text-white">Step 1:</strong> Review page — Approve = remove, Keep = whitelist forever</p>
          <p><strong className="text-white">Step 2:</strong> Come here → Start Auto-Run (or download JSON for CLI)</p>
          <p><strong className="text-white">Step 3:</strong> Brave opens your Followers dialog and removes approved accounts</p>
          <p className="pt-2 text-[#a1a1aa]">Approved = to remove · Kept/Rejected = safe</p>
        </div>
      </details>

      {hasNoneToRemove && (
        <div className="flex items-start gap-2 text-xs text-[#52525b]">
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          Nothing to remove until you approve accounts in Review.
        </div>
      )}
    </div>
  )
}
