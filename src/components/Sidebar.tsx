"use client";

import { Eraser, HeartPulse, LayoutDashboard, LogIn, Settings, ShieldCheck, SlidersHorizontal, Upload, UserMinus, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

// In the order you use them.
const NAV = [
  { title: "Clean up", links: [
    { href: "/", label: "Dashboard", icon: LayoutDashboard },
    { href: "/connect", label: "1. Load followers", icon: LogIn },
    { href: "/cleanup", label: "2. Pick by score", icon: Eraser },
    { href: "/review", label: "Review one by one", icon: Users },
    { href: "/unfollow", label: "3. Remove", icon: UserMinus },
  ] },
  { title: "Tools", links: [
    { href: "/import", label: "Import a file", icon: Upload },
    { href: "/cross-check", label: "Who still follows", icon: HeartPulse },
    { href: "/whitelist", label: "Kept accounts", icon: ShieldCheck },
    { href: "/rules", label: "Scoring rules", icon: SlidersHorizontal },
    { href: "/settings", label: "AI settings", icon: Settings },
  ] },
];

export default function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();

  return (
    <aside className="w-56 shrink-0 border-r border-white/5">
      <nav className="sticky top-0 py-4 px-2 space-y-5">
        {NAV.map((group) => (
          <div key={group.title} className="space-y-1">
            <p className="px-3 pb-1 text-xs font-medium text-white/40">{group.title}</p>
            {group.links.map((n) => {
              const active = path === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors relative ${
                    active ? "bg-[rgba(99,102,241,0.1)] text-[#a5b4fc]" : "text-white/60 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {active && <div className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-full bg-[#6366f1]" />}
                  <n.icon size={18} strokeWidth={active ? 2 : 1.5} />
                  <span>{n.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}
