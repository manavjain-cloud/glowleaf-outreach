"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Menu, X, LogOut } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/utils";
import { Wordmark } from "./logo";
import { logoutAction } from "@/app/actions";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/creators", label: "Creators" },
  { href: "/escalations", label: "Escalations" },
  { href: "/activity", label: "Activity" },
  { href: "/settings", label: "Settings" },
];
const MORE = [
  { href: "/reports", label: "Reports" },
  { href: "/readiness", label: "Nine Checks" },
  { href: "/architecture", label: "Component map" },
];

export interface SystemStatus {
  tone: "ready" | "attention" | "down";
  label: string;
  detail: string;
}

export function TopNav({ email, status, demo, pendingEscalations, loginEnabled }: { email: string; status: SystemStatus; demo: boolean; pendingEscalations: number; loginEnabled: boolean }) {
  const path = usePathname();
  // The menu is open for the path it was opened on, so navigating closes it without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const setOpen = (fn: (o: boolean) => boolean) => setOpenOn(fn(open) ? path : null);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const dot = status.tone === "ready" ? "bg-accent animate-pulse-dot" : status.tone === "attention" ? "bg-amber" : "bg-danger";

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-line bg-bg/70 backdrop-blur-[8px]">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="mix-blend-difference text-white" aria-label="Glowleaf overview">
          <Wordmark />
        </Link>
        <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={cn("relative rounded-full px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.18em] transition-colors duration-200", active(n.href) ? "bg-white/[0.07] text-fg" : "text-muted hover:text-fg")}>
              {n.label}
              {n.href === "/escalations" && pendingEscalations > 0 && (
                <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber px-1 text-[9px] text-bg">{pendingEscalations}</span>
              )}
            </Link>
          ))}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger className={cn("flex items-center gap-1 rounded-full px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.18em] outline-none transition-colors", MORE.some((m) => active(m.href)) ? "bg-white/[0.07] text-fg" : "text-muted hover:text-fg")}>
              More <ChevronDown className="h-3 w-3" />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={8} className="z-[60] min-w-48 rounded-2xl border border-line bg-surface/95 p-1.5 backdrop-blur-[8px]">
                {MORE.map((n) => (
                  <DropdownMenu.Item key={n.href} asChild>
                    <Link href={n.href} className="block rounded-xl px-3 py-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-muted outline-none data-[highlighted]:bg-white/[0.06] data-[highlighted]:text-fg">{n.label}</Link>
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </nav>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-line px-3 py-1.5 sm:flex" title={status.detail}>
            <span className={cn("h-2 w-2 rounded-full", dot)} />
            <span className="text-[10px] font-bold uppercase tracking-[0.2em]">{status.label}</span>
            <span className={cn("text-[10px] font-bold uppercase tracking-[0.2em]", demo ? "text-info" : "text-danger")}>· {demo ? "Demo" : "Live"}</span>
          </span>
          {loginEnabled && <form action={logoutAction} className="hidden lg:block">
            <button className="flex items-center gap-2 rounded-full px-3 py-2 text-xs text-muted hover:bg-white/5 hover:text-fg" title={`Signed in as ${email}`}>
              <span className="hidden max-w-40 truncate 2xl:inline">{email}</span>
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </form>}
          <button className="rounded-full p-2 text-fg hover:bg-white/5 lg:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Menu">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-line bg-bg/95 px-4 pb-6 pt-3 lg:hidden">
          <div className="mb-3 flex items-center gap-2">
            <span className={cn("h-2 w-2 rounded-full", dot)} />
            <span className="gl-label">{status.label} · {demo ? "Demo" : "Live"}</span>
          </div>
          <nav className="grid gap-1" aria-label="Mobile">
            {[...NAV, ...MORE].map((n) => (
              <Link key={n.href} href={n.href} className={cn("rounded-xl px-3 py-3 text-sm font-bold uppercase tracking-[0.16em]", active(n.href) ? "bg-white/[0.07]" : "text-muted")}>
                {n.label}
              </Link>
            ))}
          </nav>
          {loginEnabled && <form action={logoutAction} className="mt-4">
            <button className="flex w-full items-center justify-between rounded-xl border border-line px-3 py-3 text-sm text-muted">
              <span className="truncate">{email}</span> <span className="flex items-center gap-1.5">Sign out <LogOut className="h-4 w-4" /></span>
            </button>
          </form>}
        </div>
      )}
    </header>
  );
}
