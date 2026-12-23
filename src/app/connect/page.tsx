"use client";

import { ArrowRight, Check, Copy, FileDown, LogIn, Terminal, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import JobPanel, { ErrorNote } from "@/components/JobPanel";
import OfficialTip from "@/components/OfficialTip";
import { PageHeader, Steps } from "@/components/ui";
import { startJob, useJob } from "@/hooks/useJob";
import { generateScraperScript } from "@/lib/ig-scraper-script";
import { parseFollowerJson } from "@/lib/import-data";
import { importFollowers } from "@/lib/store";

type Method = "auto" | "export" | "script";

const METHODS: { key: Method; icon: typeof LogIn; label: string }[] = [
  { key: "auto", icon: LogIn, label: "Automatic" },
  { key: "export", icon: FileDown, label: "Instagram's own export" },
  { key: "script", icon: Terminal, label: "Console script" },
];

export default function ConnectPage() {
  const [method, setMethod] = useState<Method>("auto");
  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Load your followers" text="Nothing is removed in this step. It only reads your list." />
      <OfficialTip />
      <div className="flex gap-1.5 bg-[#121214] p-1 rounded-xl" role="tablist">
        {METHODS.map((m) => (
          <button
            key={m.key}
            role="tab"
            aria-selected={method === m.key}
            onClick={() => setMethod(m.key)}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              method === m.key ? "bg-[rgba(99,102,241,0.15)] text-[#a5b4fc]" : "text-[#a1a1aa] hover:text-white hover:bg-white/5"
            }`}
          >
            <m.icon size={16} className="shrink-0" /> {m.label}
          </button>
        ))}
      </div>
      {method === "auto" && <Automatic />}
      {method === "export" && <OfficialExport />}
      {method === "script" && <ConsoleScript />}
    </div>
  );
}

function NextSteps() {
  return (
    <div className="flex gap-2 flex-wrap">
      <Link href="/cleanup" className="btn btn-primary text-sm">Next: pick by score <ArrowRight size={14} /></Link>
      <Link href="/review" className="btn btn-ghost text-sm">Review one by one</Link>
    </div>
  );
}

function Automatic() {
  const job = useJob();
  const [error, setError] = useState<string | null>(null);
  const running = job.status === "running";
  const start = async (path: string) => setError(await startJob(path));

  return (
    <>
      <JobPanel kinds={["login", "collect"]}>
        {job.kind === "collect" && job.status === "done" && <NextSteps />}
      </JobPanel>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!running && (
        <section className="card p-6 space-y-4">
          <Steps>
            <>Press <strong className="text-white">Load my followers</strong>. A separate Chrome, Brave or Edge window opens. Your normal browser stays as it is.</>
            <>The first time, log in to Instagram in that window. Two-factor codes work as usual. This app never sees your password.</>
            <>Leave the window open while your list loads. It also notes who you follow back, so friends stay protected.</>
          </Steps>
          <div className="flex gap-2 flex-wrap">
            <button className="btn btn-primary" onClick={() => start("/api/instagram/collect")}>
              <Users size={16} /> Load my followers
            </button>
            <button className="btn btn-ghost" onClick={() => start("/api/instagram/auth")}>
              <LogIn size={16} /> Only log in
            </button>
          </div>
          <p className="text-xs text-[#a1a1aa]">
            Your login stays in a separate browser profile on this computer, in{" "}
            <code className="bg-[#1f1f23] px-1 rounded">.instagram-follower-remover</code> in your home folder. Delete that folder to log out for good.
          </p>
        </section>
      )}
    </>
  );
}

function OfficialExport() {
  return (
    <section className="card p-6 space-y-4">
      <p className="text-sm text-[#a1a1aa]">
        The safest way to get your list: Instagram sends it to you, and nothing automatic touches your account.
        It takes a few minutes to a few hours to arrive.
      </p>
      <Steps>
        <>In Instagram, open <strong className="text-white">Settings → Accounts Center → Your information and permissions</strong>.</>
        <>Choose <strong className="text-white">Export your information</strong> (or Download your information), then only <strong className="text-white">Followers and following</strong>.</>
        <>Pick <strong className="text-white">All time</strong> and format <strong className="text-white">JSON</strong>. HTML works too.</>
        <>When it arrives, unzip it and import <strong className="text-white">followers_1.json</strong>, plus followers_2 and so on if there are more.</>
      </Steps>
      <p className="text-sm text-[#a1a1aa]">The file only has usernames, so scan people afterwards to get real scores.</p>
      <Link href="/import" className="btn btn-primary">Import the file <ArrowRight size={14} /></Link>
    </section>
  );
}

function ConsoleScript() {
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const script = generateScraperScript();

  const copy = async () => {
    await navigator.clipboard.writeText(script);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const importText = () => {
    setError(null);
    try {
      const r = importFollowers(parseFollowerJson(JSON.parse(text)), "console script");
      setDone(`${r.count.toLocaleString()} new followers added, ${r.updated.toLocaleString()} refreshed.`);
      setText("");
    } catch (err) {
      setError(err instanceof SyntaxError ? "That isn't the complete text. Copy all of it and paste again." : (err as Error).message);
    }
  };

  return (
    <section className="card p-6 space-y-4">
      <p className="text-sm text-[#a1a1aa]">For when the automatic way doesn&apos;t work. It runs in your own logged-in Instagram tab.</p>
      <Steps>
        <>Copy the script, then open <strong className="text-white">instagram.com</strong> while logged in.</>
        <>Press <strong className="text-white">F12</strong>, open <strong className="text-white">Console</strong>, paste, press Enter. If pasting is blocked, type <code className="bg-[#1f1f23] px-1 rounded">allow pasting</code> first.</>
        <>When it says it&apos;s finished, a file downloads and the same text is copied. Paste it below, or import the file.</>
      </Steps>
      <button className="btn btn-primary" onClick={copy}>
        {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy script"}
      </button>
      <details>
        <summary className="text-sm text-[#a1a1aa] cursor-pointer hover:text-white">Show the script</summary>
        <pre className="mt-3 p-3 bg-black/50 rounded-lg text-xs text-[#a1a1aa] overflow-auto max-h-72 font-mono">{script}</pre>
      </details>
      <textarea
        aria-label="Data from the script"
        placeholder="Paste the result here"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="input w-full min-h-32 resize-y font-mono text-sm"
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {done && <p className="text-sm text-[#22c55e]">{done}</p>}
      {done ? <NextSteps /> : (
        <button className="btn btn-primary" onClick={importText} disabled={!text.trim()}>Import</button>
      )}
    </section>
  );
}
