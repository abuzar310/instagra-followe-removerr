import Link from "next/link";

export function PageHeader({ title, text, children }: { title: string; text: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between flex-wrap gap-3">
      <div>
        <h1 className="text-xl font-semibold text-white">{title}</h1>
        <p className="text-sm text-[#a1a1aa] mt-0.5">{text}</p>
      </div>
      {children && <div className="flex gap-2 flex-wrap">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, color = "#fafafa" }: { label: string; value: number; hint?: string; color?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-[#a1a1aa] mb-1">{label}</div>
      <div className="text-2xl font-bold" style={{ color }}>{value.toLocaleString()}</div>
      {hint && <div className="text-xs text-[#8b8b94] mt-0.5">{hint}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <div className="text-[#3f3f46] mb-4">{icon}</div>
      <h1 className="text-lg font-semibold text-white/80 mb-2">{title}</h1>
      <p className="text-sm text-[#a1a1aa] max-w-sm mb-6">{text}</p>
      <div className="flex gap-3">
        <Link href="/connect" className="btn btn-primary">Load my followers</Link>
        <Link href="/import" className="btn btn-ghost">Import a file</Link>
      </div>
    </div>
  );
}

export function Loading() {
  return (
    <div className="space-y-4 animate-pulse" aria-label="Loading">
      <div className="h-8 w-48 bg-white/5 rounded-lg" />
      <div className="h-40 bg-white/5 rounded-xl" />
    </div>
  );
}

export function Steps({ children }: { children: React.ReactNode[] }) {
  return (
    <ol className="bg-[#121214] rounded-xl p-4 space-y-2.5 text-sm text-[#a1a1aa]">
      {children.map((step, i) => (
        <li key={i} className="flex items-start gap-3">
          <span className="w-6 h-6 rounded-full bg-[rgba(99,102,241,0.15)] text-[#a5b4fc] flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</span>
          <span className="pt-0.5">{step}</span>
        </li>
      ))}
    </ol>
  );
}
