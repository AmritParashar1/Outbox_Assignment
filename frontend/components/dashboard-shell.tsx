"use client";

import { useAuth } from "@/components/auth-context";
import { Brand } from "@/components/brand";
import { Spinner } from "@/components/ui";
import { API_URL, apiFetch, DEMO_MODE } from "@/lib/api";
import { formatRelative, initials } from "@/lib/format";
import type { StatsResponse } from "@/lib/types";
import clsx from "clsx";
import {
  Activity,
  CalendarClock,
  ChevronDown,
  ExternalLink,
  Gauge,
  LogOut,
  Menu,
  PenSquare,
  Send,
  Slack as SlackIcon,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

function NavItem({
  href,
  label,
  icon: Icon,
  count,
  exact,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: typeof CalendarClock;
  count?: number;
  exact?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname.startsWith(href);

  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={clsx(
        "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition",
        active
          ? "bg-brand-50 text-brand-700"
          : "text-gray-700 hover:bg-gray-50 hover:text-gray-900",
      )}
    >
      <Icon className={clsx("h-[18px] w-[18px]", active ? "text-brand-600" : "text-gray-400")} />
      <span className="flex-1">{label}</span>
      {typeof count === "number" && count > 0 && (
        <span className={clsx("text-xs", active ? "text-brand-600" : "text-gray-400")}>
          {count}
        </span>
      )}
    </Link>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { me, logout } = useAuth();
  const pathname = usePathname();
  const [stats, setStats] = useState<StatsResponse | null>(null);

  const loadStats = useCallback(async () => {
    try {
      setStats(await apiFetch<StatsResponse>("/api/emails/stats"));
    } catch {
      /* keep last known stats */
    }
  }, []);

  useEffect(() => {
    void loadStats();
    const interval = setInterval(() => void loadStats(), 15_000);
    return () => clearInterval(interval);
  }, [loadStats, pathname]);

  const slackConnected = Boolean(me?.slack.connected);
  const scheduledCount = stats?.summary.scheduled;
  const sentCount = stats?.summary.sent;

  return (
    <div className="flex h-full flex-col">
      <div className="px-6 pb-4 pt-6">
        <Link href="/dashboard" onClick={onNavigate}>
          <Brand />
        </Link>
      </div>

      <div className="px-4">
        <div className="flex items-center gap-2.5 rounded-xl border border-gray-100 bg-gray-50/80 p-2.5">
          {me?.user.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={me.user.avatarUrl}
              alt={me.user.name}
              className="h-9 w-9 rounded-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
              {initials(me?.user.name ?? "Outbox")}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-gray-900">
              {me?.user.name ?? "Loading…"}
            </p>
            <p className="truncate text-[11px] text-gray-500">{me?.user.email ?? ""}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            title="Log out"
            className="icon-btn !h-7 !w-7"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-4 px-4">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-full border border-brand-500 bg-white text-sm font-semibold text-brand-600 transition hover:bg-brand-50"
        >
          <PenSquare className="h-4 w-4" />
          Compose
        </Link>
      </div>

      <nav className="mt-6 flex-1 overflow-y-auto px-3">
        <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400">
          Core
        </p>
        <div className="space-y-0.5">
          <NavItem
            href="/dashboard/scheduled"
            label="Scheduled"
            icon={CalendarClock}
            count={scheduledCount}
            onNavigate={onNavigate}
          />
          <NavItem
            href="/dashboard/sent"
            label="Sent"
            icon={Send}
            count={sentCount}
            onNavigate={onNavigate}
          />
          <NavItem
            href="/dashboard/slack"
            label="Slack alerts"
            icon={SlackIcon}
            onNavigate={onNavigate}
          />
        </div>

        {!DEMO_MODE && (
          <>
            <p className="mt-6 px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400">
              Tools
            </p>
            <a
              href={`${API_URL}/admin/queues`}
              target="_blank"
              rel="noreferrer"
              className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50 hover:text-gray-900"
            >
              <Activity className="h-[18px] w-[18px] text-gray-400" />
              <span className="flex-1">Queue dashboard</span>
              <ExternalLink className="h-3.5 w-3.5 text-gray-400" />
            </a>
          </>
        )}
      </nav>

      <div className="border-t border-gray-100 p-3">
        {DEMO_MODE && (
          <div className="mb-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-amber-700">
            Demo mode · mock data
          </div>
        )}
        <div className="rounded-xl border border-gray-100 bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
              <Gauge className="h-3 w-3" />
              Hourly limits
            </p>
          </div>
          <p className="mt-0.5 text-[9px] text-gray-400">
            resets {stats ? formatRelative(stats.windowEnd) : "—"}
          </p>
          <div className="mt-2.5 space-y-2">
            {!stats && <div className="skeleton h-8 w-full" />}
            {stats?.senders.length === 0 && (
              <p className="text-[10px] text-gray-400">No senders yet</p>
            )}
            {stats?.senders.slice(0, 2).map((sender) => {
              const percent = Math.min(100, (sender.used / Math.max(1, sender.limit)) * 100);
              return (
                <div key={sender.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-[10px] text-gray-600" title={sender.email}>
                      {sender.email}
                    </p>
                    <span className="shrink-0 text-[9px] font-semibold text-gray-400">
                      {sender.used}/{sender.limit}
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className={clsx(
                        "h-full rounded-full transition-all",
                        percent >= 90
                          ? "bg-red-500"
                          : percent >= 70
                            ? "bg-amber-500"
                            : "bg-brand-500",
                      )}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <Link
            href="/dashboard/slack"
            onClick={onNavigate}
            className="mt-3 flex items-center gap-1.5 border-t border-gray-100 pt-2.5 text-[10px] font-medium text-gray-500 hover:text-gray-800"
          >
            <span
              className={clsx(
                "h-1.5 w-1.5 rounded-full",
                slackConnected ? "bg-brand-500" : "bg-gray-300",
              )}
            />
            Slack {slackConnected ? "connected" : "not connected"}
            <ChevronDown className="ml-auto h-3 w-3 -rotate-90" />
          </Link>
        </div>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: ReactNode }) {
  const { status, error, refresh } = useAuth();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (status === "unauth") router.replace("/login");
  }, [status, router]);

  if (status === "loading" || status === "unauth") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-gray-500">
          <Spinner className="h-5 w-5 text-brand-600" />
          Loading your workspace…
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="card max-w-md p-8 text-center">
          <p className="text-lg font-semibold text-gray-900">Cannot load the workspace</p>
          <p className="mt-2 text-sm text-gray-500">{error}</p>
          <button type="button" className="btn-primary mt-5" onClick={() => void refresh()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] border-r border-gray-200 bg-white lg:block">
        <SidebarContent />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-gray-900/30 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[270px] overflow-y-auto border-r border-gray-200 bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 icon-btn"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-gray-100 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <Brand compact />
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="icon-btn"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
