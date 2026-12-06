"use client";

import clsx from "clsx";
import { Activity, BarChart3, Inbox, LayoutDashboard, Menu, PlusCircle, Search, Settings, Workflow, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useState, type FormEvent, type ReactNode } from "react";
import { ToastProvider } from "./toast";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/complaints", label: "Complaints", icon: Inbox },
  { href: "/submit", label: "Submit Complaint", icon: PlusCircle },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/automation", label: "Automation Status", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-2">
      <span className="flex size-8 items-center justify-center rounded-lg bg-accent text-white shadow-sm">
        <Workflow className="size-4.5" aria-hidden />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-ink">FlowOps AI</span>
        <span className="block text-[11px] text-ink-muted">Operations automation</span>
      </span>
    </Link>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Suspense fallback={<NavList pathname="" onNavigate={onNavigate} />}>
      <ActiveNavLinks onNavigate={onNavigate} />
    </Suspense>
  );
}

function ActiveNavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return <NavList pathname={usePathname()} onNavigate={onNavigate} />;
}

function CurrentPageLabel() {
  const pathname = usePathname();
  return <>{NAV.find((n) => isActive(pathname, n.href))?.label ?? "FlowOps AI"}</>;
}

function NavList({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-accent-soft text-accent-strong" : "text-ink-secondary hover:bg-surface-muted hover:text-ink",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const router = useRouter();

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    router.push(term ? `/complaints?q=${encodeURIComponent(term)}` : "/complaints");
  };

  return (
    <ToastProvider>
      <div className="min-h-screen">
        {/* Desktop sidebar */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface px-3 py-4 lg:flex">
          <Logo />
          <div className="mt-6 flex-1">
            <NavLinks />
          </div>
          <div className="rounded-lg border border-border bg-surface-muted p-3 text-xs text-ink-secondary">
            <p className="font-medium text-ink">Synthetic data only</p>
            <p className="mt-0.5">Demo customers use example.com addresses.</p>
          </div>
        </aside>

        {/* Mobile drawer */}
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <div className="absolute inset-0 bg-slate-900/30" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 flex w-64 flex-col bg-surface px-3 py-4 shadow-xl">
              <div className="flex items-center justify-between">
                <Logo />
                <button className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted" onClick={() => setOpen(false)} aria-label="Close navigation">
                  <X className="size-5" aria-hidden />
                </button>
              </div>
              <div className="mt-6">
                <NavLinks onNavigate={() => setOpen(false)} />
              </div>
            </div>
          </div>
        )}

        <div className="lg:pl-60">
          {/* Top bar */}
          <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur sm:px-6">
            <button className="rounded-md p-1.5 text-ink-secondary hover:bg-surface-muted lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu className="size-5" aria-hidden />
            </button>
            <p className="hidden text-sm font-medium text-ink-secondary sm:block"><Suspense fallback="FlowOps AI">
                <CurrentPageLabel />
              </Suspense></p>
            <form onSubmit={onSearch} className="ml-auto w-full max-w-xs" role="search">
              <label htmlFor="global-search" className="sr-only">
                Search complaints
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
                <input
                  id="global-search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search complaints…"
                  className="h-9 w-full rounded-lg border border-border bg-surface-muted pl-8 pr-3 text-sm placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>
            </form>
            <Link href="/submit" className="hidden h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-white shadow-sm hover:bg-accent-strong sm:inline-flex">
              <PlusCircle className="size-4" aria-hidden /> New complaint
            </Link>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-white" title="Operations Staff">
              OS
            </span>
          </header>
          <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>
        </div>
      </div>
    </ToastProvider>
  );
}
