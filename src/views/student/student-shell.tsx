"use client";
// ============================================================================
// StudentShell — mobile-friendly chrome for the student workspace.
// Top bar: logo + student chip + logout. Bottom tab bar on small screens.
// Content is centered (max-w-3xl), large readable base font, emerald accent.
// ============================================================================

import { cn } from "@/lib/utils";
import { LogOut, LayoutDashboard, BookOpenText, Sparkles } from "lucide-react";
import { ThemeToggle } from "@/components/shared/theme-toggle";

export type StudentTab = "dashboard" | "words";

interface StudentShellProps {
  name: string;
  tab: StudentTab;
  dueCount?: number;
  onTabChange: (tab: StudentTab) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const TABS: { key: StudentTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "words", label: "My words", icon: BookOpenText },
];

export default function StudentShell({ name, tab, dueCount = 0, onTabChange, onLogout, children }: StudentShellProps) {
  const firstName = name.split(" ")[0] || name;

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-white to-emerald-50/40 dark:from-[#111815] dark:to-[#13261e]/40 text-[16px]">
      {/* top bar */}
      <header className="sticky top-0 z-40 border-b border-emerald-100 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2" aria-hidden="true">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-base font-bold text-white shadow-sm">
              A
            </span>
            <span className="text-lg font-bold tracking-tight text-emerald-900">
              Anglu<span className="text-emerald-600">Pol</span>
            </span>
          </div>

          {/* desktop tabs */}
          <nav className="hidden items-center gap-1 sm:flex" aria-label="Student navigation">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => onTabChange(t.key)}
                aria-current={tab === t.key ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                  tab === t.key
                    ? "bg-emerald-100 text-emerald-900"
                    : "text-muted-foreground hover:bg-emerald-50 hover:text-emerald-800",
                )}
              >
                <t.icon className="h-4 w-4" />
                {t.label}
                {t.key === "words" && dueCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[11px] font-bold text-white">
                    {dueCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <span
              className="hidden max-w-[10rem] items-center gap-1.5 truncate rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-900 sm:inline-flex"
              title={`Signed in as ${name}`}
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              {firstName}
            </span>
            <ThemeToggle />
            <button
              type="button"
              onClick={onLogout}
              aria-label="Log out"
              title="Log out"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-50 hover:text-rose-600"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* content */}
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-28 pt-5 sm:pb-10">{children}</main>

      {/* footer */}
      <footer className="border-t border-emerald-100 bg-white/60 px-4 py-4 pb-[calc(4.75rem+env(safe-area-inset-bottom))] text-center text-xs text-muted-foreground sm:pb-4">
        Your private link is personal — keep it safe.
      </footer>

      {/* mobile bottom tab bar */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-emerald-100 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
        aria-label="Student navigation"
      >
        <div className="mx-auto grid max-w-md grid-cols-2">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onTabChange(t.key)}
              aria-current={tab === t.key ? "page" : undefined}
              className={cn(
                "relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors",
                tab === t.key ? "text-emerald-700" : "text-muted-foreground",
              )}
            >
              <t.icon className="h-5 w-5" />
              {t.label}
              {t.key === "words" && dueCount > 0 && (
                <span className="absolute right-6 top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                  {dueCount}
                </span>
              )}
              {tab === t.key && <span className="absolute inset-x-8 top-0 h-0.5 rounded-full bg-emerald-500" />}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
