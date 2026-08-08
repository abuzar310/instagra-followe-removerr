"use client"

import { useState, useMemo, useCallback, useEffect } from "react"
import Link from "next/link"
import { useData } from "@/hooks/useData"
import {
  approveAboveScore,
  revertApprovals,
  countAboveScore,
  getLastCleanupUndoIds,
} from "@/lib/store"
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, ReferenceLine,
} from "recharts"
import {
  Eraser, Rocket, Undo2, ArrowRight, Database, AlertTriangle, SlidersHorizontal,
} from "lucide-react"

const THRESHOLD_KEY = "ifr_cleanup_threshold"
const DEFAULT_THRESHOLD = 40

const BUCKETS = [
  { range: "0–19", min: 0, max: 19, color: "#22c55e" },
  { range: "20–39", min: 20, max: 39, color: "#eab308" },
  { range: "40–59", min: 40, max: 59, color: "#f97316" },
  { range: "60–79", min: 60, max: 79, color: "#ef4444" },
  { range: "80–100", min: 80, max: 100, color: "#dc2626" },
]

export default function CleanupPage() {
  const { followers, loading, refresh, stats } = useData()
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [undoIds, setUndoIds] = useState<string[]>([])
  const [lastApproved, setLastApproved] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState("")
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    try {
      const saved = localStorage.getItem(THRESHOLD_KEY)
      if (saved != null) {
        const n = parseInt(saved, 10)
        if (!isNaN(n) && n >= 0 && n <= 100) setThreshold(n)
      }
    } catch {}
    setUndoIds(getLastCleanupUndoIds())
  }, [])

  const setThresholdPersist = (n: number) => {
    setThreshold(n)
    setConfirming(false)
    try { localStorage.setItem(THRESHOLD_KEY, String(n)) } catch {}
  }

  const willApprove = useMemo(() => {
    if (followers.length === 0) return 0
    return countAboveScore(threshold)
  }, [followers, threshold])

  const alreadyApproved = useMemo(
    () => followers.filter((f) => f.approved === true).length,
    [followers],
  )

  const pendingReview = useMemo(
    () => followers.filter((f) => !f.reviewed).length,
    [followers],
  )

  const chartData = useMemo(() => BUCKETS.map((b) => ({
    range: b.range,
    count: followers.filter((f) => f.suspicion_score >= b.min && f.suspicion_score <= b.max).length,
    color: b.color,
    above: b.min >= threshold,
  })), [followers, threshold])

  const handleApprove = useCallback(() => {
    if (!confirming) {
      setConfirming(true)
      return
    }
    const result = approveAboveScore(threshold)
    setLastApproved(result.count)
    setUndoIds(result.ids)
    setConfirming(false)
    setMessage(
      result.count === 0
        ? "Nothing new to approve at this threshold (already approved or empty)."
        : `Approved ${result.count.toLocaleString()} accounts for removal.`,
    )
    refresh()
  }, [confirming, threshold, refresh])

  const handleUndo = useCallback(() => {
    const ids = undoIds.length > 0 ? undoIds : getLastCleanupUndoIds()
    if (ids.length === 0) return
    const n = revertApprovals(ids)
    setUndoIds([])
    setLastApproved(0)
    setMessage(`Undid ${n.toLocaleString()} approvals.`)
    setConfirming(false)
    refresh()
  }, [undoIds, refresh])

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-48 bg-white/5 rounded-lg" />
        <div className="h-40 bg-white/5 rounded-xl" />
      </div>
    )
  }

  if (followers.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <Database size={48} className="text-[#27272a] mb-4" />
        <h2 className="text-lg font-semibold text-white/60 mb-2">No followers loaded</h2>
        <p className="text-sm text-[#52525b] max-w-sm mb-6">
          Connect Instagram or import your list first, then come back to bulk-approve junk by score.
        </p>
        <Link href="/connect" className="btn btn-primary">Connect Instagram</Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white flex items-center gap-2">
            <Eraser size={20} className="text-[#f97316]" />
            Cleanup
          </h1>
          <p className="text-sm text-[#a1a1aa] mt-0.5">
            Trust the score — bulk-approve junk above a threshold, then remove.
          </p>
        </div>
        <Link href="/rules" className="btn btn-ghost text-sm">
          <SlidersHorizontal size={14} /> Tune rules
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#52525b] mb-1">Total</div>
          <div className="text-2xl font-bold text-white">{followers.length.toLocaleString()}</div>
        </div>
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#ef4444] mb-1">Approved to remove</div>
          <div className="text-2xl font-bold text-white">{alreadyApproved.toLocaleString()}</div>
        </div>
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#eab308] mb-1">Still pending</div>
          <div className="text-2xl font-bold text-white">{pendingReview.toLocaleString()}</div>
        </div>
        <div className="card p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#f97316] mb-1">At this threshold</div>
          <div className="text-2xl font-bold text-[#f97316]">{willApprove.toLocaleString()}</div>
        </div>
      </div>

      {/* Threshold control */}
      <div className="card p-6 space-y-5">
        <div className="flex items-end justify-between flex-wrap gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#52525b] mb-1">Score threshold</p>
            <p className="text-3xl font-bold text-white">
              ≥ {threshold}
              <span className="text-base font-normal text-[#a1a1aa] ml-2">
                → {willApprove.toLocaleString()} accounts
              </span>
            </p>
          </div>
          <div className="flex gap-2">
            {[30, 40, 50, 60].map((n) => (
              <button
                key={n}
                type="button"
                className={`btn text-xs ${threshold === n ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setThresholdPersist(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={threshold}
          onChange={(e) => setThresholdPersist(parseInt(e.target.value, 10))}
          className="w-full accent-[#f97316]"
        />

        <p className="text-sm text-[#a1a1aa]">
          Drag until the count looks right for your cleanup
          {willApprove >= 1200 && willApprove <= 1800 ? (
            <span className="text-[#22c55e]"> — near your ~1.5k target</span>
          ) : (
            <span> (aim ~1.5k for a big junk purge)</span>
          )}.
        </p>

        <div className="h-48">
          {mounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <XAxis dataKey="range" tick={{ fill: "#52525b", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#52525b", fontSize: 11 }} axisLine={false} tickLine={false} width={36} />
                <Tooltip
                  contentStyle={{ background: "#18181b", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: "#a1a1aa" }}
                />
                <ReferenceLine y={0} stroke="transparent" />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {chartData.map((entry, i) => (
                    <Cell
                      key={i}
                      fill={entry.color}
                      fillOpacity={entry.above || (BUCKETS[i].max >= threshold) ? 1 : 0.35}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full bg-white/5 rounded-lg animate-pulse" />
          )}
        </div>
        <p className="text-[11px] text-[#52525b]">
          Brighter bars are at/above threshold (will be approved). Avg score: {stats.avgScore} · Flagged (≥30): {stats.flagged}
        </p>
      </div>

      {/* Actions */}
      <div className="card p-6 space-y-4">
        <div className="flex flex-wrap gap-2">
          <button
            className={`btn justify-center ${confirming ? "bg-[#ef4444] text-white hover:bg-[#dc2626]" : "btn-primary"}`}
            onClick={handleApprove}
            disabled={willApprove === 0 && !confirming}
          >
            <Eraser size={14} />
            {confirming
              ? `Confirm — approve ${willApprove.toLocaleString()}?`
              : `Approve all ≥ ${threshold}`}
          </button>
          {confirming && (
            <button className="btn btn-ghost" onClick={() => setConfirming(false)}>Cancel</button>
          )}
          {undoIds.length > 0 && (
            <button className="btn btn-ghost" onClick={handleUndo}>
              <Undo2 size={14} /> Undo last bulk ({undoIds.length.toLocaleString()})
            </button>
          )}
          {alreadyApproved > 0 && (
            <Link href="/unfollow" className="btn justify-center bg-gradient-to-r from-[#ec4899] to-[#8b5cf6] text-white hover:from-[#db2777] hover:to-[#7c3aed]">
              <Rocket size={14} /> Go remove them ({alreadyApproved.toLocaleString()})
            </Link>
          )}
        </div>

        {message && (
          <p className="text-sm text-[#a1a1aa]">{message}{lastApproved > 0 && confirming === false ? "" : ""}</p>
        )}

        <div className="flex items-start gap-2 text-xs text-[#52525b] bg-[#121214] rounded-lg p-3">
          <AlertTriangle size={14} className="text-[#eab308] shrink-0 mt-0.5" />
          <p>
            Pace tip: for ~1.5k removals, run Auto-Run in sessions of ~350/day and use{" "}
            <strong className="text-[#a1a1aa]">Resume</strong>. Furious mode stays off unless you turn it on.
          </p>
        </div>
      </div>

      <div className="flex gap-2 text-sm">
        <Link href="/review" className="btn btn-ghost text-sm">
          <ArrowRight size={14} /> Manual review (edge cases)
        </Link>
        <Link href="/unfollow" className="btn btn-ghost text-sm">
          <ArrowRight size={14} /> Unfollow control room
        </Link>
      </div>
    </div>
  )
}
