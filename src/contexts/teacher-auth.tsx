"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { authApi } from "@/lib/api-client";
import type { TeacherInfo } from "@/lib/client-types";

interface TeacherAuthState {
  teacher: TeacherInfo | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<TeacherAuthState>({
  teacher: null,
  loading: true,
  login: async () => {},
  logout: async () => {},
  refresh: async () => {},
});

export function TeacherAuthProvider({ children }: { children: React.ReactNode }) {
  const [teacher, setTeacher] = useState<TeacherInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await authApi.me();
      setTeacher(res.authenticated ? (res.teacher ?? null) : null);
    } catch {
      setTeacher(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login(email, password);
    setTeacher(res.teacher);
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setTeacher(null);
  }, []);

  return <Ctx.Provider value={{ teacher, loading, login, logout, refresh }}>{children}</Ctx.Provider>;
}

export function useTeacherAuth() {
  return useContext(Ctx);
}
