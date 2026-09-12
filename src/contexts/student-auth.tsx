"use client";
// Student auth: the private-URL token (from `#/s/<token>`) is validated against
// the API and kept in sessionStorage; API calls carry it as a Bearer header.

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { studentApi, setStudentToken, clearStudentToken, getStudentToken } from "@/lib/api-client";
import { navigate } from "@/lib/hash-router";
import type { StudentMe } from "@/lib/client-types";

interface StudentAuthState {
  me: StudentMe | null;
  loading: boolean;
  error: string | null;
  enter: (token: string) => Promise<void>;
  leave: () => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<StudentAuthState>({
  me: null,
  loading: true,
  error: null,
  enter: async () => {},
  leave: () => {},
  refresh: async () => {},
});

export function StudentAuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<StudentMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!getStudentToken()) {
      setLoading(false);
      return;
    }
    try {
      const res = await studentApi.me();
      setMe(res);
      setError(null);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enter = useCallback(async (token: string) => {
    setLoading(true);
    // recovery anchor: a mangled deep link (e.g. stale bookmark `#/s/dashboard`)
    // must not evict a still-valid session stored in this tab
    const previousToken = getStudentToken();
    setStudentToken(token);
    try {
      const res = await studentApi.me();
      setMe(res);
      setError(null);
    } catch {
      let recovered = false;
      if (previousToken && previousToken !== token) {
        // try the previously validated token from this tab before giving up
        setStudentToken(previousToken);
        try {
          const res = await studentApi.me();
          setMe(res);
          setError(null);
          recovered = true;
          navigate(`/s/${previousToken}`);
        } catch {
          clearStudentToken();
        }
      } else {
        clearStudentToken();
      }
      if (!recovered) {
        setMe(null);
        setError("This private link is invalid, revoked, or the student has been deactivated.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const leave = useCallback(() => {
    clearStudentToken();
    setMe(null);
  }, []);

  return <Ctx.Provider value={{ me, loading, error, enter, leave, refresh }}>{children}</Ctx.Provider>;
}

export function useStudentAuth() {
  return useContext(Ctx);
}
