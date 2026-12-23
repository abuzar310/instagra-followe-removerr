"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { DailyRunner } from "@/components/Daily";
import { JobBadge } from "@/components/JobPanel";
import Sidebar from "@/components/Sidebar";
import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <html lang="en">
      <body className="bg-[#0a0a0b] text-white/80 antialiased min-h-dvh flex">
        <title>Instagram Follower Remover</title>
        <DailyRunner />
        {mobileOpen && (
          <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setMobileOpen(false)} />
        )}
        <div className="hidden lg:flex">
          <Sidebar />
        </div>
        <div
          className={`fixed inset-y-0 left-0 z-50 flex bg-[#0a0a0b] lg:hidden transition-transform ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
          inert={!mobileOpen}
        >
          <Sidebar onNavigate={() => setMobileOpen(false)} />
        </div>
        <div className="flex-1 min-w-0 flex flex-col min-h-dvh">
          <header className="h-14 flex items-center gap-3 px-4 border-b border-white/5 bg-[#0a0a0b]/80 backdrop-blur-lg sticky top-0 z-30">
            <button className="lg:hidden p-1.5 text-white/60 hover:text-white" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
              <Menu size={20} />
            </button>
            <span className="text-sm font-medium text-white/50">Instagram Follower Remover</span>
            <JobBadge />
          </header>
          <main className="flex-1 p-4 lg:p-6">{children}</main>
        </div>
      </body>
    </html>
  );
}
