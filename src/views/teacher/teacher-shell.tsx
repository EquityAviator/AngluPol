"use client";
// ============================================================================
// TeacherShell — teacher studio layout: collapsible sidebar (icons on md-),
// Sheet drawer on mobile, topbar with teacher identity + logout.
// Also hosts the small shared helpers used across the teacher views
// (PageHeader, useAsyncData, useDebounced, CopyButton, status chip helpers).
// ============================================================================

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Check,
  ClipboardList,
  Copy,
  Database,
  GraduationCap,
  LayoutDashboard,
  LibraryBig,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RadioTower,
  Settings,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { navigate } from "@/lib/hash-router";
import { useTeacherAuth } from "@/contexts/teacher-auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { STATUS_COLORS } from "@/lib/client-types";

// ---------------------------------------------------------------------------
// Shared building blocks used by the teacher views
// ---------------------------------------------------------------------------

/** Standard control height (40px touch target). */
export const CTRL = "h-10";

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

// ---- data fetching ---------------------------------------------------------

export interface AsyncData<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** Minimal fetch-state hook: loading / error / data + manual reload. */
export function useAsyncData<T>(fn: () => Promise<T>, deps: unknown[]): AsyncData<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let alive = true;
    fnRef
      .current()
      .then((d) => {
        if (alive) {
          setData(d);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (alive) {
          setError(e instanceof Error ? e.message : "Something went wrong");
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
     
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, reload };
}

/** Debounce a fast-changing value (search inputs). */
export function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

// ---- clipboard -------------------------------------------------------------

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function CopyButton({
  text,
  label = "Copy",
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const onClick = () => {
    void copyText(text).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      } else {
        toast({ title: "Copy failed", description: "Please copy the value manually.", variant: "destructive" });
      }
    });
  };
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(CTRL, "gap-2", className)}
      onClick={onClick}
      aria-label={copied ? "Copied" : `Copy: ${label}`}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

// ---- small formatting helpers ----------------------------------------------

/** Human-readable message from any thrown API error. */
export function apiErrorMessage(err: unknown): string {
  if (typeof err === "object" && err !== null && "status" in err && "message" in err) {
    const e = err as { status?: unknown; message?: unknown };
    if (typeof e.message === "string" && e.message.length > 0) return e.message;
    if (typeof e.status === "number") return `Request failed (${e.status})`;
  }
  if (err instanceof Error && err.message) return err.message;
  return "Something went wrong. Please try again.";
}

/** Accuracy as a percentage string, or "—" when there are no attempts. */
export function formatPct(part: number, total: number): string {
  if (!total) return "—";
  return `${Math.round((part / total) * 100)}%`;
}

/** Colored chip for an arbitrary workflow status (assignments, sessions, …). */
export function statusChipClass(status: string): string {
  const map: Record<string, string> = {
    ASSIGNED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    IN_PROGRESS: "bg-amber-50 text-amber-700 border-amber-200",
    ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    COMPLETED: "bg-teal-50 text-teal-700 border-teal-200",
    PAUSED: "bg-amber-50 text-amber-700 border-amber-200",
    ABANDONED: "bg-slate-100 text-slate-600 border-slate-200",
    EXPIRED: "bg-slate-100 text-slate-600 border-slate-200",
    CANCELLED: "bg-rose-50 text-rose-700 border-rose-200",
    PERMANENT: "bg-emerald-50 text-emerald-700 border-emerald-200",
    EXPIRING: "bg-amber-50 text-amber-700 border-amber-200",
    SINGLE_USE: "bg-violet-50 text-violet-700 border-violet-200",
  };
  return map[status] ?? "bg-slate-100 text-slate-700 border-slate-200";
}

export function StatusChip({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
        statusChipClass(status),
        className,
      )}
    >
      {status === "IN_PROGRESS" ? "In progress" : status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

/** Compact count chip using the canonical learning-state colors. */
export function StateCountChip({ status, count }: { status: string; count: number }) {
  const labels: Record<string, string> = {
    ASSIGNED: "Assigned",
    ENCOUNTERED: "Encountered",
    LEARNING: "Learning",
    REVIEWING: "Reviewing",
    MASTERED: "Mastered",
    RETIRED: "Retired",
  };
  return (
    <span
      title={`${labels[status] ?? status}: ${count}`}
      className={cn(
        "inline-flex min-w-6 items-center justify-center rounded border px-1 py-0.5 text-[10px] font-semibold tabular-nums",
        count === 0 ? "border-slate-200 bg-slate-50 text-slate-400" : STATUS_COLORS[status],
      )}
    >
      {count}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  isActive: (route: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/teacher/dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    isActive: (r) => r === "/teacher" || r.startsWith("/teacher/dashboard"),
  },
  {
    href: "/teacher/students",
    label: "Students",
    icon: Users,
    isActive: (r) => r.startsWith("/teacher/students"),
  },
  {
    href: "/teacher/vocabulary",
    label: "Vocabulary",
    icon: BookOpen,
    isActive: (r) => r.startsWith("/teacher/vocabulary"),
  },
  {
    href: "/teacher/sets",
    label: "Word sets",
    icon: LibraryBig,
    isActive: (r) => r.startsWith("/teacher/sets"),
  },
  {
    href: "/teacher/activities",
    label: "Activities",
    icon: Sparkles,
    isActive: (r) => r.startsWith("/teacher/activities"),
  },
  {
    href: "/teacher/assignments",
    label: "Assignments",
    icon: ClipboardList,
    isActive: (r) => r.startsWith("/teacher/assignments"),
  },
  {
    href: "/teacher/monitor",
    label: "Live monitor",
    icon: RadioTower,
    isActive: (r) => r.startsWith("/teacher/monitor"),
  },
  {
    href: "/teacher/data",
    label: "Data",
    icon: Database,
    isActive: (r) => r.startsWith("/teacher/data"),
  },
  {
    href: "/teacher/settings",
    label: "Settings",
    icon: Settings,
    isActive: (r) => r.startsWith("/teacher/settings"),
  },
];

function NavList({
  route,
  collapsed,
  onNavigate,
}: {
  route: string;
  collapsed: boolean;
  onNavigate: (href: string) => void;
}) {
  return (
    <nav aria-label="Teacher studio navigation" className="flex flex-col gap-1 p-2">
      {NAV_ITEMS.map((item) => {
        const active = item.isActive(route);
        const Icon = item.icon;
        return (
          <button
            key={item.href}
            type="button"
            onClick={() => onNavigate(item.href)}
            title={collapsed ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-10 min-w-0 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
              collapsed && "justify-center px-0",
              active
                ? "bg-emerald-50 text-emerald-900"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <Icon className={cn("size-4 shrink-0", active && "text-emerald-600")} aria-hidden />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </button>
        );
      })}
    </nav>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={cn("flex h-14 items-center gap-2 border-b px-3", collapsed && "justify-center px-0")}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
        <GraduationCap className="size-5" aria-hidden />
      </span>
      {!collapsed && (
        <span className="truncate text-sm font-semibold leading-tight">
          English–Polish
          <span className="block text-xs font-normal text-muted-foreground">Teacher Studio</span>
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

export default function TeacherShell({ route, children }: { route: string; children: ReactNode }) {
  const { teacher, logout } = useTeacherAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem("elp_teacher_nav") === "collapsed") setCollapsed(true);
    } catch {
      // private mode — ignore
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        window.localStorage.setItem("elp_teacher_nav", next ? "collapsed" : "open");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const go = useCallback((href: string) => {
    navigate(href);
    setDrawerOpen(false);
  }, []);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate("/");
    } finally {
      setSigningOut(false);
    }
  };

  const initials = (teacher?.name ?? "T")
    .split(/\s+/)
    .map((p) => p.charAt(0).toUpperCase())
    .slice(0, 2)
    .join("");

  return (
    <div className="min-h-screen bg-slate-50/60">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden flex-col border-r bg-card lg:flex",
          collapsed ? "w-[72px]" : "w-60",
        )}
      >
        <Brand collapsed={collapsed} />
        <div className="flex-1 overflow-y-auto">
          <NavList route={route} collapsed={collapsed} onNavigate={go} />
        </div>
        <div className="border-t p-2">
          <Button
            variant="ghost"
            onClick={toggleCollapsed}
            className="h-10 w-full justify-center gap-2"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            {!collapsed && <span className="text-xs text-muted-foreground">Collapse</span>}
          </Button>
        </div>
      </aside>

      <div className={cn("flex min-h-screen flex-col", collapsed ? "lg:pl-[72px]" : "lg:pl-60")}>
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur lg:px-6">
          {/* Mobile drawer */}
          <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                className="size-10 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 p-0">
              <SheetHeader className="border-b">
                <SheetTitle className="flex items-center gap-2 text-sm">
                  <span className="flex size-7 items-center justify-center rounded-md bg-emerald-600 text-white">
                    <GraduationCap className="size-4" aria-hidden />
                  </span>
                  Teacher Studio
                </SheetTitle>
              </SheetHeader>
              <NavList route={route} collapsed={false} onNavigate={go} />
            </SheetContent>
          </Sheet>

          <div className="ml-auto flex items-center gap-1.5">
            <ThemeToggle />
            <Button
              variant="ghost"
              onClick={() => go("/teacher/dashboard")}
              className="h-10 gap-2 px-3"
              aria-label="Go to dashboard"
            >
              <LayoutDashboard className="size-4" />
              <span className="hidden sm:inline">Dashboard</span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-10 gap-2 px-2"
                  aria-label={`Account menu for ${teacher?.name ?? "teacher"}`}
                >
                  <span className="flex size-8 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
                    {initials}
                  </span>
                  <span className="hidden max-w-40 truncate md:inline">{teacher?.name ?? "Teacher"}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="flex flex-col">
                  <span className="truncate">{teacher?.name ?? "Teacher"}</span>
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    {teacher?.email ?? ""}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="h-10 cursor-pointer"
                  onSelect={() => void handleLogout()}
                  disabled={signingOut}
                >
                  <LogOut className="size-4" aria-hidden />
                  {signingOut ? "Signing out…" : "Sign out"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">{children}</main>

        <footer className="border-t px-4 py-3 text-xs text-muted-foreground lg:px-6">
          English–Polish Learning Platform · Teacher Studio
        </footer>
      </div>
    </div>
  );
}
