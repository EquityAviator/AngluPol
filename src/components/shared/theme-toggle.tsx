"use client";
// Theme toggle — light / dark / system via next-themes (class strategy).
// Persisted in localStorage. Three-state cycle with distinct icons:
//   Sun (light) → Moon (dark) → Monitor (system preference)
// SSR-safe via useSyncExternalStore (no setState-in-effect).
import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/** SSR-safe "are we on the client" (no setState-in-effect). */
const emptySubscribe = () => () => {};
function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

type ThemeChoice = "light" | "dark" | "system";
const NEXT: Record<ThemeChoice, ThemeChoice> = { light: "dark", dark: "system", system: "light" };

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();

  const choice: ThemeChoice = mounted && (theme === "light" || theme === "dark" || theme === "system") ? theme : "light";
  const isDark = mounted && resolvedTheme === "dark";

  const meta: Record<ThemeChoice, { icon: typeof Sun; label: string; next: string; aria: string }> = {
    light: { icon: Sun, label: "Light theme", next: "Switch to dark theme", aria: "Switch to dark theme" },
    dark: { icon: Moon, label: "Dark theme", next: "Follow system theme", aria: "Switch to system theme" },
    system: { icon: Monitor, label: "System theme", next: "Switch to light theme", aria: "Switch to light theme" },
  };
  const current = meta[choice];
  const Icon = current.icon;

  return (
    <button
      type="button"
      onClick={() => setTheme(NEXT[choice])}
      className={cn(
        "group relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-slate-100 hover:text-foreground dark:hover:bg-slate-100/10",
        className,
      )}
      aria-label={current.aria}
      title={`${current.label} — click: ${current.next.toLowerCase()}`}
    >
      {mounted ? (
        <>
          <Icon className={cn("h-5 w-5 transition-transform duration-300 group-hover:scale-110", choice === "system" && isDark && "text-slate-300")} aria-hidden="true" />
          {choice === "system" && (
            <span
              className="absolute -bottom-0.5 right-0.5 size-1.5 rounded-full bg-emerald-500"
              aria-hidden
              title="Following the system preference"
            />
          )}
        </>
      ) : (
        <Moon className="h-5 w-5 opacity-0" aria-hidden="true" />
      )}
    </button>
  );
}
