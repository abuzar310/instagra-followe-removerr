"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Follower } from "@/lib/types";

const BUCKETS = [
  { range: "0–19", min: 0, max: 19, color: "#22c55e" },
  { range: "20–39", min: 20, max: 39, color: "#eab308" },
  { range: "40–59", min: 40, max: 59, color: "#f97316" },
  { range: "60–79", min: 60, max: 79, color: "#ef4444" },
  { range: "80–100", min: 80, max: 100, color: "#dc2626" },
];

/** How many followers fall in each score range. Ranges below `threshold` are dimmed. */
export default function ScoreChart({ followers, threshold = 0 }: { followers: Follower[]; threshold?: number }) {
  const data = BUCKETS.map((b) => ({
    ...b,
    count: followers.filter((f) => f.suspicion_score >= b.min && f.suspicion_score <= b.max).length,
  }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <XAxis dataKey="range" tick={{ fill: "#a1a1aa", fontSize: 12 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: "#a1a1aa", fontSize: 12 }} axisLine={false} tickLine={false} allowDecimals={false} width={40} />
        <Tooltip
          cursor={false}
          formatter={(value) => [Number(value).toLocaleString(), "Followers"]}
          labelFormatter={(range) => `Score ${range}`}
          contentStyle={{ background: "#18181b", border: "1px solid #27272a", borderRadius: 8, fontSize: 13 }}
          labelStyle={{ color: "#a1a1aa" }}
          itemStyle={{ color: "#fafafa" }}
        />
        <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={60}>
          {data.map((b) => <Cell key={b.range} fill={b.color} fillOpacity={b.max >= threshold ? 1 : 0.3} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
