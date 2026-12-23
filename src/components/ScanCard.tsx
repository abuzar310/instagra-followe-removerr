"use client";

import { ScanSearch } from "lucide-react";
import { useMemo, useState } from "react";
import { startJob, useJob } from "@/hooks/useJob";
import { getScanQueue } from "@/lib/store";
import type { Follower } from "@/lib/types";
import { duration, people } from "@/lib/utils";
import JobPanel, { ErrorNote } from "./JobPanel";

const SECONDS_EACH = 6;

/** Loads post and follower counts, which most scoring rules need. */
export default function ScanCard({ followers }: { followers: Follower[] }) {
  const job = useJob();
  const [amount, setAmount] = useState(150);
  const [error, setError] = useState<string | null>(null);
  const queue = useMemo(() => getScanQueue(followers), [followers]);
  const running = job.status === "running";

  const start = async () => {
    const accounts = queue.slice(0, amount).map((f) => ({ id: f.id, username: f.username }));
    setError(await startJob("/api/instagram/scan", { accounts, limit: amount }));
  };

  if (running && job.kind === "scan") return <JobPanel kinds={["scan"]} />;
  const n = Math.min(amount, queue.length);
  return (
    <>
      <JobPanel kinds={["scan"]} />
      {queue.length > 0 && (
        <section className="card p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-white">Scan for better scores</h2>
            <p className="text-sm text-[#a1a1aa] mt-1">
              Instagram&apos;s follower list doesn&apos;t say how many posts or followers someone has.{" "}
              Scored on name and photo only so far: <strong className="text-white">{people(queue.length)}</strong>.
              A scan opens their details, starting with the most suspicious.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select className="select text-sm" aria-label="How many to scan" value={amount} onChange={(e) => setAmount(Number(e.target.value))}>
              {[50, 150, 300].map((v) => <option key={v} value={v}>{v} people</option>)}
            </select>
            <button className="btn btn-primary text-sm" onClick={start} disabled={running}>
              <ScanSearch size={14} /> Scan {n.toLocaleString()}
            </button>
            <span className="text-xs text-[#a1a1aa]">{duration((n * SECONDS_EACH) / 60)}. A few hundred a day is plenty.</span>
          </div>
          {error && <ErrorNote>{error}</ErrorNote>}
        </section>
      )}
    </>
  );
}
