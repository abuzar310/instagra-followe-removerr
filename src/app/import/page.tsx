"use client";

import { AlertTriangle, ArrowRight, Upload } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { ErrorNote } from "@/components/JobPanel";
import { PageHeader } from "@/components/ui";
import { type RawRow, parseFollowerHtml, parseFollowerJson, readRow } from "@/lib/import-data";
import { type AppBackup, type ImportResult, importBackup, importFollowers } from "@/lib/store";
import { count } from "@/lib/utils";

async function parseText(text: string): Promise<RawRow[]> {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) throw new Error("There is nothing in it.");
  if (body.startsWith("[") || body.startsWith("{")) {
    let data: unknown;
    try { data = JSON.parse(body); } catch { throw new Error("This JSON is incomplete or damaged."); }
    if (data && typeof data === "object" && "version" in data && "rules" in data) {
      throw new Error("This is a backup of this app. Use Restore a backup below.");
    }
    return parseFollowerJson(data);
  }
  if (body.startsWith("<")) return parseFollowerHtml(body);

  const Papa = (await import("papaparse")).default;
  const table = Papa.parse<RawRow>(body, { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim() });
  if (table.meta.fields?.some((h) => ["username", "user", "handle"].includes(h.toLowerCase()))) {
    return table.data.map((row) => ({ ...row, username: row.username ?? row.Username ?? row.user ?? row.handle }));
  }
  // No header: one username per line.
  if ((table.meta.fields?.length ?? 0) <= 1) return body.split(/\r?\n/).map((username) => ({ username }));
  throw new Error("This CSV needs a column called \"username\".");
}

export default function ImportPage() {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rows, setRows] = useState<RawRow[] | null>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const parsed = useMemo(() => (rows ?? []).map(readRow).filter((r) => r !== null), [rows]);

  const load = async (sources: { name: string; text: () => Promise<string> }[]) => {
    setError(null);
    setResult(null);
    const all: RawRow[] = [];
    for (const source of sources) {
      try {
        if (/\.zip$/i.test(source.name)) throw new Error("Unzip it first, then choose followers_1.json inside.");
        for (const row of await parseText(await source.text())) all.push(row);
      } catch (err) {
        setRows(null);
        setError(`${source.name}: ${(err as Error).message}`);
        return;
      }
    }
    setName(sources.map((s) => s.name).join(", "));
    setRows(all);
  };

  const save = () => {
    try {
      setResult(importFollowers(rows ?? [], name));
      setRows(null);
      setText("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Import a file" text="Instagram's own export, a file from this app's tools, a CSV, or a plain list of usernames." />
      {error && <ErrorNote>{error}</ErrorNote>}

      {result && (
        <section className="card p-5 space-y-3" role="status">
          <p className="text-sm text-white">
            {result.count.toLocaleString()} new followers added, {result.updated.toLocaleString()} already here and refreshed.
            {result.skippedWhitelisted > 0 && ` ${result.skippedWhitelisted.toLocaleString()} skipped because you kept them.`}
            {result.invalid > 0 && ` ${result.invalid.toLocaleString()} rows had no valid username.`}
          </p>
          <Link href="/cleanup" className="btn btn-primary text-sm">Next: scan and pick by score <ArrowRight size={14} /></Link>
        </section>
      )}

      {rows ? (
        <section className="card p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white">{parsed.length.toLocaleString()} accounts found</h2>
              <p className="text-sm text-[#a1a1aa] truncate">{name}</p>
            </div>
            <div className="flex gap-2">
              <button className="btn btn-ghost" onClick={() => setRows(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={!parsed.length} onClick={save}>Import {parsed.length.toLocaleString()}</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[#a1a1aa] border-b border-[#27272a]">
                  {["Username", "Name", "Followers", "Following", "Posts"].map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {parsed.slice(0, 15).map((r) => (
                  <tr key={r.username} className="border-b border-[#27272a]/50 last:border-0 text-[#a1a1aa]">
                    <td className="py-2 pr-4 text-white">@{r.username}</td>
                    <td className="py-2 pr-4">{r.fields.full_name || "—"}</td>
                    <td className="py-2 pr-4">{count(r.fields.followers_count)}</td>
                    <td className="py-2 pr-4">{count(r.fields.following_count)}</td>
                    <td className="py-2 pr-4">{count(r.fields.posts_count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.length > 15 && <p className="text-xs text-[#a1a1aa]">Showing the first 15. A dash means the file doesn&apos;t say, and that never counts against anyone.</p>}
        </section>
      ) : (
        <>
          <button
            type="button"
            className={`w-full border-2 border-dashed rounded-2xl p-12 text-center transition-colors ${dragging ? "border-[#6366f1] bg-[rgba(99,102,241,0.05)]" : "border-[#3f3f46] hover:border-[#71717a] bg-[#121214]"}`}
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) load([...e.dataTransfer.files]); }}
          >
            <Upload size={32} className="mx-auto mb-3 text-[#8b8b94]" />
            <span className="block text-base font-medium text-white">Drop files here, or click to choose</span>
            <span className="block text-sm text-[#a1a1aa] mt-1">JSON, HTML, CSV or TXT. You can pick followers_1, followers_2 and so on together.</span>
          </button>
          <input ref={input} type="file" multiple accept=".json,.html,.htm,.csv,.txt" className="hidden" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) load(files); }} />
          <details className="card p-4">
            <summary className="text-sm text-[#a1a1aa] cursor-pointer hover:text-white">Paste text instead</summary>
            <textarea aria-label="Text to import" className="input w-full min-h-32 resize-y font-mono text-sm mt-3" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn btn-primary mt-2" disabled={!text.trim()} onClick={() => load([{ name: "Pasted text", text: async () => text }])}>Read it</button>
          </details>
        </>
      )}

      <Restore />
    </div>
  );
}

function Restore() {
  const [backup, setBackup] = useState<AppBackup | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const choose = async (file: File) => {
    setMessage("");
    setError(null);
    setBackup(null);
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data?.followers) || !data.version) throw new Error();
      setBackup(data);
    } catch {
      setError("This isn't a backup from this app. Its name starts with ifr-backup.");
    }
  };

  const restore = () => {
    try {
      const r = importBackup(backup!);
      setMessage(`Restored ${r.followers.toLocaleString()} followers, ${r.whitelist.toLocaleString()} kept accounts and ${r.rules} rules.`);
    } catch (err) {
      setError((err as Error).message);
    }
    setBackup(null);
  };

  return (
    <section className="card p-5 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-white">Restore a backup</h2>
        <p className="text-sm text-[#a1a1aa] mt-0.5">Choose an ifr-backup file you saved from the Dashboard. It replaces everything in the app now.</p>
      </div>
      {backup ? (
        <div className="flex items-center gap-2 flex-wrap text-sm">
          <AlertTriangle size={16} className="text-[#eab308]" />
          <span className="text-white">Replace all current data with {backup.followers.length.toLocaleString()} followers from this backup?</span>
          <button className="btn btn-danger text-sm" onClick={restore}>Replace</button>
          <button className="btn btn-ghost text-sm" onClick={() => setBackup(null)}>Cancel</button>
        </div>
      ) : (
        <label className="btn btn-ghost text-sm">
          <Upload size={14} /> Choose backup
          <input type="file" accept=".json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) choose(f); }} />
        </label>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      {message && <p role="status" className="text-sm text-[#22c55e]">{message}</p>}
    </section>
  );
}
