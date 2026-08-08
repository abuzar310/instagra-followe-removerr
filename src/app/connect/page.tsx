"use client"

import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import { generateScraperScript } from "@/lib/ig-scraper-script"
import { getFollowers } from "@/lib/store"
import {
  Terminal, Copy, Check, AlertCircle, ArrowRight,
  ChevronDown, ChevronUp, Zap, LogIn, Users, Loader2,
  Play, StopCircle, Search,
} from "lucide-react"

type Method = "quick" | "manual" | "script"
type QuickMode = "api" | "collect"
type ScriptStep = "script" | "paste" | "done"
type ConnectStatus = "idle" | "auth" | "fetch" | "import" | "done" | "error"

export default function ConnectPage() {
  const router = useRouter()
  const [method, setMethod] = useState<Method>("quick")
  const [quickMode, setQuickMode] = useState<QuickMode>("api")

  // ── DevTools script state ──
  const [scriptStep, setScriptStep] = useState<ScriptStep>("script")
  const [jsonInput, setJsonInput] = useState("")
  const [copied, setCopied] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState("")
  const [showCookieTab, setShowCookieTab] = useState(false)
  const pasteRef = useRef<HTMLTextAreaElement>(null)

  // ── Quick / Manual login state ──
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [connectStatus, setConnectStatus] = useState<ConnectStatus>("idle")
  const [logs, setLogs] = useState<string[]>([])
  const [fetchProgress, setFetchProgress] = useState({ phase: "", count: 0 })
  const [result, setResult] = useState<{
    followersCount: number
    followingCount: number
    skippedWhitelisted: number
  } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const script = generateScraperScript()

  // ── Clear ──
  const resetAll = (opts?: { resetMode?: boolean }) => {
    if (abortRef.current) abortRef.current.abort()
    setConnectStatus("idle")
    setLogs([])
    setFetchProgress({ phase: "", count: 0 })
    setError("")
    if (opts?.resetMode) setQuickMode("api")
  }

  const stopConnect = async () => {
    abortRef.current?.abort()
    try {
      await fetch("/api/instagram/cancel", { method: "POST" })
    } catch {}
    setConnectStatus("error")
    setError("Stopped by user")
    setLogs((prev) => [...prev, "⏹ Stopped — browser/process cleanup requested"])
  }

  // ── Read SSE stream ──
  const readStream = async (response: Response, onEvent: (type: string, data: any) => void) => {
    const reader = response.body?.getReader()
    if (!reader) return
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
        let type = "", data = ""
        for (const line of lines) {
          if (line.startsWith("event: ")) type = line.slice(7)
          if (line.startsWith("data: ")) data = line.slice(6)
        }
        if (data) {
          try { onEvent(type, JSON.parse(data)) } catch {}
        }
      }
    }
  }

  // ── Start auth + fetch + import ──
  const handleConnect = async (loginMethod: "quick" | "manual") => {
    resetAll()
    setConnectStatus("auth")
    setError("")

    const abort = new AbortController()
    abortRef.current = abort
    let authErrorMsg = ""

    try {
      // Step 1: Auth
      setLogs(["🔄 Starting authentication..."])
      const authBody: any = { method: loginMethod }
      if (loginMethod === "manual") {
        authBody.username = username
        authBody.password = password
      }

      let cookies: any = null
      let myUsername = ""

      const authRes = await fetch("/api/instagram/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(authBody),
        signal: abort.signal,
      })

      if (!authRes.ok) {
        let msg = `Auth failed: HTTP ${authRes.status}`
        try {
          const j = await authRes.json()
          if (j?.error) msg = j.error
        } catch {}
        setError(msg)
        setConnectStatus("error")
        return
      }

      await readStream(authRes, (type, data) => {
        if (type === "log") {
          setLogs((prev) => [...prev.slice(-50), data.text])
        } else if (type === "cookies") {
          cookies = data
          myUsername = data.username
          setLogs((prev) => [...prev, `✅ Authenticated as @${myUsername}`])
        } else if (type === "error") {
          authErrorMsg = data.message
          setError(data.message)
          setConnectStatus("error")
        }
      })

      if (!cookies) {
        if (abort.signal.aborted) return
        // Keep the specific SSE error if we already got one
        if (!authErrorMsg) {
          setError("Authentication failed — no session received. Instagram may have blocked the request or the browser closed too quickly.")
          setLogs((prev) => [...prev, "❌ Authentication stream ended without receiving session cookies."])
        }
        setConnectStatus("error")
        return
      }

      // Step 2: Fetch followers only
      setConnectStatus("fetch")
      setLogs((prev) => [...prev, "📡 Fetching followers..."])

      const fetchRes = await fetch("/api/instagram/fetch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cookies }),
        signal: abort.signal,
      })

      if (!fetchRes.ok) {
        setError(`Fetch failed: HTTP ${fetchRes.status}`)
        setConnectStatus("error")
        return
      }

      let fetchData: any = null

      await readStream(fetchRes, (type, data) => {
        if (type === "log") {
          setLogs((prev) => [...prev.slice(-50), data.text])
        } else if (type === "progress") {
          setFetchProgress({ phase: data.phase, count: data.count })
        } else if (type === "done") {
          fetchData = data
        } else if (type === "error") {
          setError(data.message)
          setConnectStatus("error")
        }
      })

      if (!fetchData) {
        if (abort.signal.aborted) return
        return
      }

      // Step 3: Import
      setConnectStatus("import")
      setLogs((prev) => [...prev, "📦 Importing data..."])

      const followers = fetchData.followers || []

      if (followers.length === 0) {
        setError("Instagram returned 0 followers. Your session may have expired.")
        setConnectStatus("error")
        return
      }

      if (fetchData.truncated) {
        setLogs((prev) => [...prev, "⚠️ List was truncated — import may be incomplete."])
      }

      // Use the store's proven import function (handles whitelist, scoring, duplicates)
      const { importFollowers } = await import("@/lib/store")
      const importResult = importFollowers(followers, `instagram-${loginMethod}`)

      setResult({ followersCount: followers.length, followingCount: 0, skippedWhitelisted: importResult.skippedWhitelisted })
      setConnectStatus("done")
      setLogs((prev) => [
        ...prev,
        `✅ Done! ${importResult.count} new profiles imported` +
          (importResult.deduped ? ` (${importResult.deduped} duplicates skipped)` : "") +
          ".",
      ])
    } catch (err: any) {
      if (err.name !== "AbortError") {
        setError(err.message || "Connection failed")
        setConnectStatus("error")
      }
    }
  }

  // ── DevTools handlers ──
  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(script)
      setCopied(true)
      setTimeout(() => setCopied(false), 3000)
    } catch {
      if (pasteRef.current) pasteRef.current.select()
    }
  }

  // ── Smart Collect handler ──
  const handleSmartCollect = async () => {
    // Preserve collect mode — do not flip back to API
    resetAll()
    setQuickMode("collect")
    setConnectStatus("auth")
    setError("")
    setLogs(["🔄 Starting Smart Collect..."])

    const abort = new AbortController()
    abortRef.current = abort

    try {
      const res = await fetch("/api/instagram/collect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
        signal: abort.signal,
      })

      if (!res.ok) {
        let msg = `Smart Collect failed: HTTP ${res.status}`
        try {
          const j = await res.json()
          if (j?.error) msg = j.error
        } catch {}
        setError(msg)
        setConnectStatus("error")
        return
      }

      let collectedData: any = null
      let collectError = ""

      await readStream(res, (type, data) => {
        if (type === "log") {
          setLogs((prev) => [...prev.slice(-50), data.text])
        } else if (type === "progress") {
          setFetchProgress({ phase: data.letter || "collect", count: data.count })
        } else if (type === "done") {
          collectedData = data
        } else if (type === "error") {
          collectError = data.message
          setError(data.message)
          setConnectStatus("error")
        }
      })

      if (!collectedData || !collectedData.followers) {
        if (abort.signal.aborted) return
        if (!collectError) setError("Smart Collect returned no data.")
        setConnectStatus("error")
        return
      }

      // Import collected followers
      setConnectStatus("import")
      setLogs((prev) => [...prev, `📦 Importing ${collectedData.followers.length} followers...`])
      if (collectedData.truncated) {
        setLogs((prev) => [...prev, "⚠️ Collect hit a page cap — list may be incomplete."])
      }

      const { importFollowers } = await import("@/lib/store")
      const result = importFollowers(collectedData.followers, "smart-collect")

      setResult({
        followersCount: collectedData.count,
        followingCount: 0,
        skippedWhitelisted: result.skippedWhitelisted,
      })
      setConnectStatus("done")
      setLogs((prev) => [
        ...prev,
        `✅ Done! ${result.count} followers imported` +
          (result.deduped ? ` (${result.deduped} duplicates skipped)` : "") +
          ".",
      ])
    } catch (err: any) {
      if (err.name !== "AbortError") {
        setError(err.message || "Smart Collect failed")
        setConnectStatus("error")
      }
    }
  }

  const handlePasteData = async () => {
    setError("")
    setImporting(true)
    const text = jsonInput.trim()
    if (!text) { setError("Paste the data first."); setImporting(false); return }

    let data: any
    try { data = JSON.parse(text) } catch { setError("Invalid JSON."); setImporting(false); return }
    if (!data.followers) { setError("Not Instagram followers data."); setImporting(false); return }

    const followers = data.followers || []
    if (followers.length === 0) { setError("0 followers."); setImporting(false); return }

    // Use the store's proven import function (handles whitelist, scoring, duplicates)
    const { importFollowers } = await import("@/lib/store")
    const importResult = importFollowers(followers, "instagram-connect")

    setResult({ followersCount: followers.length, followingCount: 0, skippedWhitelisted: importResult.skippedWhitelisted })
    setScriptStep("done")
    setImporting(false)
  }

  const goToReview = () => router.push("/review")

  const flaggedCount = result
    ? (() => { const all = getFollowers(); return all.filter(f => f.suspicion_score >= 30).length })()
    : 0

  const isBusy = connectStatus === "auth" || connectStatus === "fetch" || connectStatus === "import"

  // ── Render ──
  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-semibold text-white">Connect Instagram</h1>
        <p className="text-sm text-[#a1a1aa] mt-0.5">
          Import your followers to review and clean up.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.2)] rounded-xl p-4 text-sm text-[#ef4444]">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* ════ Method Tabs ════ */}
      <div className="flex gap-1.5 bg-[#121214] p-1 rounded-xl">
        {[
          { key: "quick" as Method, icon: Zap, label: "Quick Connect", desc: "One click" },
          { key: "manual" as Method, icon: LogIn, label: "Manual Login", desc: "Credentials" },
          { key: "script" as Method, icon: Terminal, label: "DevTools Script", desc: "Advanced" },
        ].map((m) => {
          const Icon = m.icon
          const active = method === m.key
          return (
            <button
              key={m.key}
              onClick={() => { setMethod(m.key); resetAll() }}
              disabled={isBusy}
              className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                active
                  ? "bg-[rgba(99,102,241,0.15)] text-[#818cf8] shadow-sm"
                  : "text-[#52525b] hover:text-[#a1a1aa] hover:bg-white/5"
              } disabled:opacity-50`}
            >
              <Icon size={16} />
              <span className="hidden sm:inline">{m.label}</span>
              <span className="text-[10px] opacity-60 hidden sm:inline">{m.desc}</span>
            </button>
          )
        })}
      </div>

      {/* ════════════════════════════════════════════════════════
         METHOD: Quick Connect
         ════════════════════════════════════════════════════════ */}
      {method === "quick" && (
        <div className="space-y-4">
          <div className="card p-6">
            {connectStatus === "idle" || connectStatus === "error" ? (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-[rgba(99,102,241,0.15)] flex items-center justify-center">
                    <Zap size={20} className="text-[#818cf8]" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white">Quick Connect</h3>
                    <p className="text-sm text-[#a1a1aa]">Two modes — pick what works for you</p>
                  </div>
                </div>

                {/* Mode selector */}
                <div className="flex gap-2 mb-4">
                  <button
                    onClick={() => setQuickMode("api")}
                    className={`flex-1 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                      quickMode === "api"
                        ? "bg-[rgba(99,102,241,0.15)] text-[#818cf8] ring-1 ring-[rgba(99,102,241,0.3)]"
                        : "bg-[#121214] text-[#52525b] hover:text-[#a1a1aa]"
                    }`}
                  >
                    <Zap size={18} />
                    <div className="text-left">
                      <div className="text-sm font-medium">API Mode</div>
                      <div className="text-[11px] opacity-60">Fast — may hit rate limits</div>
                    </div>
                  </button>
                  <button
                    onClick={() => setQuickMode("collect")}
                    className={`flex-1 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                      quickMode === "collect"
                        ? "bg-[rgba(99,102,241,0.15)] text-[#818cf8] ring-1 ring-[rgba(99,102,241,0.3)]"
                        : "bg-[#121214] text-[#52525b] hover:text-[#a1a1aa]"
                    }`}
                  >
                    <Search size={18} />
                    <div className="text-left">
                      <div className="text-sm font-medium">Collect Mode</div>
                      <div className="text-[11px] opacity-60">Search a–z — no scroll, no rate limits</div>
                    </div>
                  </button>
                </div>

                <div className="bg-[#121214] rounded-xl p-4 mb-4 space-y-2 text-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">1</div>
                    <div><span className="text-white">Click "Start"</span><span className="text-[#a1a1aa]"> below</span></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">2</div>
                    <div><span className="text-white">A browser window opens briefly</span><span className="text-[#a1a1aa]">{quickMode === "collect" ? " — searches a–z / 0–9 in the followers search box (no scroll)" : " — captures your Instagram session"}</span></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">3</div>
                    <div><span className="text-[#22c55e]">Data loads automatically</span><span className="text-[#a1a1aa]"> — review and unfollow!</span></div>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    className="btn btn-primary"
                    onClick={() => quickMode === "collect" ? handleSmartCollect() : handleConnect("quick")}
                  >
                    {quickMode === "collect" ? <Search size={16} /> : <Zap size={16} />}
                    {quickMode === "collect" ? "Start Collecting" : "Quick Connect"}
                  </button>
                  {connectStatus === "error" && (
                    <button className="btn btn-ghost" onClick={() => resetAll()}>Dismiss</button>
                  )}
                </div>
              </>
            ) : (
              <ConnectProgress
                status={connectStatus}
                logs={logs}
                fetchProgress={fetchProgress}
                onStop={stopConnect}
              />
            )}
          </div>

          {connectStatus !== "done" && (
            <div className="card p-4">
              <p className="text-xs text-[#52525b]">
                <strong>Requirements:</strong> Brave or Chrome browser with Instagram logged in.
                Your browser will briefly close and reopen — save your work first!
              </p>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════
         METHOD: Manual Login
         ════════════════════════════════════════════════════════ */}
      {method === "manual" && (
        <div className="space-y-4">
          <div className="card p-6">
            {connectStatus === "idle" || connectStatus === "error" ? (
              <>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-[rgba(99,102,241,0.15)] flex items-center justify-center">
                    <LogIn size={20} className="text-[#818cf8]" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-white">Manual Login</h3>
                    <p className="text-sm text-[#a1a1aa]">Enter your credentials — we'll log in automatically</p>
                  </div>
                </div>

                <div className="space-y-3 mb-4">
                  <div>
                    <label className="block text-xs text-[#a1a1aa] mb-1">Username or Email</label>
                    <input
                      type="text"
                      placeholder="yourusername"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="input w-full"
                      disabled={isBusy}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#a1a1aa] mb-1">Password</label>
                    <input
                      type="password"
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="input w-full"
                      disabled={isBusy}
                    />
                  </div>
                </div>

                <div className="bg-[rgba(234,179,8,0.08)] border border-[rgba(234,179,8,0.15)] rounded-xl p-3 mb-4 text-xs text-[#eab308]">
                  <strong>⚠️ Security note:</strong> Your credentials stay on YOUR machine.
                  They are sent to Instagram via the browser that opens on your computer — never to any server.
                  If you have 2FA enabled, complete the challenge in the browser window that opens.
                </div>

                <div className="flex gap-3">
                  <button
                    className="btn btn-primary"
                    disabled={!username.trim() || !password.trim() || isBusy}
                    onClick={() => handleConnect("manual")}
                  >
                    <LogIn size={16} />
                    Login & Fetch
                  </button>
                  {connectStatus === "error" && (
                    <button className="btn btn-ghost" onClick={() => resetAll({ resetMode: true })}>Dismiss</button>
                  )}
                </div>
              </>
            ) : (
              <ConnectProgress
                status={connectStatus}
                logs={logs}
                fetchProgress={fetchProgress}
                onStop={stopConnect}
              />
            )}
          </div>

          {connectStatus !== "done" && (
            <div className="card p-4">
              <p className="text-xs text-[#a1a1aa]">
                A browser window will open briefly. If you have 2FA, complete it in that window.
                Your password is <strong>never stored</strong> — it's typed directly into Instagram's login page.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════════
         METHOD: DevTools Script
         ════════════════════════════════════════════════════════ */}
      {method === "script" && (
        <>
          {/* Step indicator */}
          <div className="flex gap-2 items-center text-sm">
            {["script", "paste", "done"].map((s, i) => {
              const curIdx = ["script", "paste", "done"].indexOf(scriptStep)
              const done = curIdx > i
              const active = curIdx === i
              return (
                <div key={s} className="flex items-center gap-2">
                  {i > 0 && <div className="w-6 h-px bg-[#27272a]" />}
                  <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium ${
                    done ? "bg-[rgba(34,197,94,0.1)] text-[#22c55e]" : active ? "bg-[rgba(99,102,241,0.1)] text-[#818cf8]" : "bg-[#121214] text-[#52525b]"
                  }`}>
                    {done ? "✓" : active ? "●" : `${i + 1}`} {["Copy Script", "Run & Paste", "Review"][i]}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Step 1: Copy Script */}
          {scriptStep === "script" && (
            <div className="space-y-4">
              <div className="card p-6">
                <h3 className="text-base font-semibold text-white mb-1">Step 1: Copy the script</h3>
                <p className="text-sm text-[#a1a1aa] mb-4">Fetches your followers using your live Instagram session.</p>

                <div className="bg-[#121214] rounded-xl p-4 mb-4 space-y-2 text-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">1</div>
                    <div><span className="text-white">Copy the script</span><span className="text-[#a1a1aa]"> below</span></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">2</div>
                    <div><span className="text-white">Go to instagram.com</span><span className="text-[#a1a1aa]"> (must be logged in)</span></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">3</div>
                    <div><span className="text-white">Open DevTools (F12) → Console</span><span className="text-[#a1a1aa]">, paste & press Enter</span></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.1)] text-[#818cf8] flex items-center justify-center text-xs font-bold shrink-0">4</div>
                    <div><span className="text-[#22c55e]">Wait for "📋 COPIED!"</span><span className="text-[#a1a1aa]"> — then paste the data here</span></div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button className={`btn ${copied ? 'bg-[#22c55e] text-white' : 'btn-primary'}`} onClick={handleCopyScript}>
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? "Copied!" : "Copy Script"}
                  </button>
                  <button className="btn btn-ghost" onClick={() => setScriptStep("paste")}>
                    I have the data <ArrowRight size={14} />
                  </button>
                </div>
              </div>

              <details className="card p-4">
                <summary className="text-sm font-medium text-[#a1a1aa] cursor-pointer flex items-center gap-2">
                  <Terminal size={14} /> Show script
                </summary>
                <pre className="mt-3 p-3 bg-[#0a0a0b] rounded-lg text-xs text-[#a1a1aa] overflow-x-auto max-h-[300px] overflow-y-auto font-mono leading-relaxed">{script}</pre>
              </details>

              <div className="card p-5">
                <h3 className="text-sm font-semibold text-white/80 mb-2">Troubleshooting</h3>
                <ul className="text-sm text-[#a1a1aa] space-y-1.5 leading-relaxed">
                  <li>• <strong>Can't paste in console?</strong> Type <code className="text-xs bg-[#1f1f23] px-1.5 py-0.5 rounded text-white/60">allow pasting</code> then paste</li>
                  <li>• <strong>Nothing copied?</strong> The script logs the output — right-click and copy manually</li>
                  <li>• <strong>Still not working?</strong> Make sure you're on <strong>instagram.com</strong> and logged in</li>
                </ul>
              </div>
            </div>
          )}

          {/* Step 2: Paste Data */}
          {scriptStep === "paste" && (
            <div className="space-y-4">
              <div className="card p-6">
                <h3 className="text-base font-semibold text-white mb-1">Step 2: Paste the data</h3>
                <p className="text-sm text-[#a1a1aa] mb-4">Paste the JSON that was copied to your clipboard.</p>
                <textarea
                  ref={pasteRef}
                  placeholder="Paste data here (Ctrl+V)..."
                  value={jsonInput}
                  onChange={e => setJsonInput(e.target.value)}
                  className="input w-full min-h-[200px] resize-y font-mono text-sm"
                />
                <div className="flex items-center gap-3 mt-3">
                  <button className="btn btn-primary" onClick={handlePasteData} disabled={importing || !jsonInput.trim()}>
                    {importing ? "Importing..." : "Import & Analyze"}
                  </button>
                  <button className="btn btn-ghost text-sm" onClick={() => setScriptStep("script")}>← Back</button>
                </div>
                {jsonInput.trim() && <p className="text-xs text-[#52525b] mt-2">~{Math.round(jsonInput.length / 1024)} KB</p>}
              </div>

              <div className="card p-4">
                <button className="flex items-center justify-between w-full text-sm text-[#a1a1aa]" onClick={() => setShowCookieTab(!showCookieTab)}>
                  <span>Using Cookie-Editor instead?</span>
                  {showCookieTab ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {showCookieTab && (
                  <div className="mt-4 pt-4 border-t border-[#27272a] space-y-3">
                    <p className="text-sm text-[#a1a1aa]">Install Cookie-Editor, export from instagram.com, paste below.</p>
                    <textarea placeholder='[{"name":"sessionid","value":"..."}, ...]' className="input w-full min-h-[60px] font-mono text-sm" />
                    <p className="text-xs text-[#eab308]">The DevTools script method is more reliable.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* ════ DONE (shared across all methods) ════ */}
      {(method === "script" && scriptStep === "done" && result) ||
       (method !== "script" && connectStatus === "done" && result) ? (
        <div className="card p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-[rgba(34,197,94,0.1)] flex items-center justify-center mx-auto mb-4">
            <Users size={32} className="text-[#22c55e]" />
          </div>
          <h3 className="text-lg font-semibold text-white mb-1">Data Imported!</h3>
          <p className="text-sm text-[#a1a1aa] mb-6">
            Fetched <strong>{result!.followersCount}</strong> followers —{" "}
            <strong>{flaggedCount}</strong> flagged as suspicious
            {result!.skippedWhitelisted > 0 && (
              <span className="block mt-1 text-[#22c55e]">
                {result!.skippedWhitelisted} whitelisted skipped
              </span>
            )}
          </p>
          <div className="flex gap-3 justify-center flex-wrap">
            <button className="btn btn-primary" onClick={goToReview}>
              Review Queue ({flaggedCount} flagged)
            </button>
            <button className="btn btn-ghost" onClick={() => {
              if (method === "script") { setScriptStep("script"); setJsonInput(""); }
              resetAll()
              setResult(null)
            }}>
              Import another
            </button>
          </div>
        </div>
      ) : null}

      {/* Info card */}
      <div className="card p-5">
        <h3 className="text-sm font-semibold text-white/80 mb-2">🔒 How it works</h3>
        <ul className="text-sm text-[#a1a1aa] space-y-1.5 leading-relaxed">
          <li>• <strong>Quick Connect:</strong> Two modes — API (fast) or Collect (search a–z in followers box, no scroll)</li>
          <li>• <strong>Manual Login:</strong> Fills your credentials in a browser window — handles 2FA automatically</li>
          <li>• <strong>DevTools Script:</strong> Runs in your browser console — most reliable for large accounts</li>
          <li>• Nothing is stored on any server — all data stays in your browser's localStorage</li>
        </ul>
      </div>
    </div>
  )
}

// ── Progress display sub-component ──
function ConnectProgress({
  status, logs, fetchProgress, onStop,
}: {
  status: ConnectStatus
  logs: string[]
  fetchProgress: { phase: string; count: number }
  onStop: () => void
}) {
  const phaseLabel: Record<string, string> = {
    auth: "🔐 Authenticating...",
    fetch: "📡 Fetching data...",
    import: "📦 Importing...",
    done: "✅ Complete!",
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {status !== "done" && status !== "error" ? (
          <Loader2 size={20} className="text-[#818cf8] animate-spin" />
        ) : status === "done" ? (
          <Check size={20} className="text-[#22c55e]" />
        ) : (
          <AlertCircle size={20} className="text-[#ef4444]" />
        )}
        <div>
          <p className="text-sm font-medium text-white">{phaseLabel[status] || status}</p>
          {fetchProgress.phase && (
            <p className="text-xs text-[#a1a1aa]">
              {fetchProgress.phase === "followers" ? "👥" : "🔁"} {fetchProgress.phase}: {fetchProgress.count.toLocaleString()} loaded
            </p>
          )}
        </div>
      </div>

      {/* Progress bar for fetching */}
      {(status === "fetch" || status === "import") && (
        <div className="w-full bg-[#1f1f23] rounded-full h-1.5 overflow-hidden">
          <div className="h-full bg-[#818cf8] rounded-full animate-pulse transition-all duration-500"
            style={{ width: status === "import" ? "90%" : "50%" }}
          />
        </div>
      )}

      {/* Logs */}
      <div className="bg-[#0a0a0b] rounded-xl max-h-[200px] overflow-y-auto p-3 space-y-1">
        {logs.map((log, i) => (
          <p key={i} className="text-xs text-[#a1a1aa] font-mono leading-relaxed">{log}</p>
        ))}
        {status === "auth" && logs.length === 0 && (
          <p className="text-xs text-[#52525b] animate-pulse">Waiting...</p>
        )}
      </div>

      {/* Stop button */}
      {status === "auth" || status === "fetch" ? (
        <button className="btn btn-ghost text-sm text-[#ef4444] flex items-center gap-2" onClick={onStop}>
          <StopCircle size={14} /> Stop
        </button>
      ) : null}
    </div>
  )
}
