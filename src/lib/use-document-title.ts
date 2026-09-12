"use client";
// ============================================================================
// useDocumentTitle (round 11) — per-view browser-tab titles for the hash-routed
// SPA. The App Router metadata API only covers the root route (the whole app is
// mounted at "/" by sandbox constraint), so client views set document.title
// directly.
//
// Model: last writer wins. Passing null/undefined is a no-op (the view does not
// own the tab title). Views that own a title always pass an explicit string;
// the top-level Router passes the landing default so titles never go stale
// after navigating back home.
// ============================================================================

import { useEffect } from "react";

export const DEFAULT_DOCUMENT_TITLE = "AngluPol — Learn English for Polish speakers";

export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
