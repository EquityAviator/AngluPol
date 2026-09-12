"use client";
// Tiny hash-based router (single-page deployment: the sandbox exposes only `/`).
// SSR-safe via useSyncExternalStore: the server snapshot is always "/" and the
// client snapshot re-syncs right after hydration — no hydration mismatches.
import { useMemo, useSyncExternalStore } from "react";

export interface HashRoute {
  path: string; // e.g. "/teacher/students/abc"
  segments: string[];
  ready: boolean; // true after the client snapshot applies
}

function subscribe(callback: () => void): () => void {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function getSnapshot(): string {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function getServerSnapshot(): string {
  return "/";
}

export function useHashRoute(): HashRoute {
  const path = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return useMemo(
    () => ({
      path,
      segments: path.split("/").filter(Boolean),
      ready: true,
    }),
    [path],
  );
}

export function navigate(to: string) {
  const clean = to.startsWith("/") ? to : `/${to}`;
  if (window.location.hash === `#${clean}`) return;
  window.location.hash = clean;
}

export function useNavigate(): (to: string) => void {
  return (to: string) => navigate(to);
}
