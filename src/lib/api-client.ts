"use client";
// ============================================================================
// Typed API client — single fetch wrapper with auth handling.
// Teacher: cookie-based + X-Requested-With header (CSRF defense).
// Student: Bearer token from the private URL (held in memory/sessionStorage).
// ============================================================================

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

// ---- student token store ----
const TOKEN_KEY = "elp_student_token";
export function getStudentToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(TOKEN_KEY);
}
export function setStudentToken(token: string) {
  window.sessionStorage.setItem(TOKEN_KEY, token);
}
export function clearStudentToken() {
  window.sessionStorage.removeItem(TOKEN_KEY);
}

async function request<T>(
  path: string,
  opts: {
    method?: string;
    body?: unknown;
    student?: boolean;
    formData?: FormData;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "XMLHttpRequest" };
  if (opts.student && getStudentToken()) headers["Authorization"] = `Bearer ${getStudentToken()}`;
  if (!opts.formData && opts.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(path, {
    method: opts.method ?? (opts.body !== undefined || opts.formData ? "POST" : "GET"),
    headers,
    body: opts.formData ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    credentials: "same-origin",
    cache: "no-store",
  });

  if (!res.ok) {
    let code = "ERROR";
    let message = `Request failed (${res.status})`;
    let extra: Record<string, unknown> | undefined;
    try {
      const data = (await res.json()) as { error?: { code: string; message: string; [k: string]: unknown } };
      if (data.error) {
        code = data.error.code;
        message = data.error.message;
        extra = data.error;
      }
    } catch { /* not json */ }
    throw new ApiClientError(res.status, code, message, extra);
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export const authApi = {
  me: () => request<{ authenticated: boolean; teacher?: { id: string; email: string; name: string; role: string } }>("/api/auth/me"),
  login: (email: string, password: string) =>
    request<{ ok: boolean; teacher: { id: string; email: string; name: string; role: string } }>("/api/auth/login", { body: { email, password } }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { body: {} }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>("/api/auth/change-password", { body: { currentPassword, newPassword } }),
};

// ---------------------------------------------------------------------------
// Teacher: students
// ---------------------------------------------------------------------------
export interface StudentCreateResult {
  student: { id: string; name: string; tokenHint: string };
  privateToken: string;
}

export const studentsApi = {
  list: (params: { q?: string; status?: string; page?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set("q", params.q);
    if (params.status) sp.set("status", params.status);
    sp.set("page", String(params.page ?? 1));
    return request<{ students: import("./client-types").StudentRow[]; total: number; page: number; pageSize: number }>(`/api/teacher/students?${sp}`);
  },
  get: (id: string) =>
    request<{
      student: import("./client-types").StudentRow & { notes: string | null };
      counts: Record<string, number>;
      dueCount: number;
      activeSessions: { id: string; type: string; status: string }[];
      assignmentCount: number;
    }>(`/api/teacher/students/${id}`),
  create: (name: string, notes?: string, level?: string) =>
    request<StudentCreateResult>("/api/teacher/students", { body: { name, notes, level } }),
  update: (id: string, patch: { name?: string; notes?: string | null; level?: string | null }) =>
    request<{ student: { id: string } }>(`/api/teacher/students/${id}`, { method: "PATCH", body: patch }),
  action: (id: string, action: "ACTIVATE" | "DEACTIVATE") =>
    request<{ student: { id: string; active: boolean } }>(`/api/teacher/students/${id}`, { body: { action } }),
  token: (id: string, action: "REGENERATE" | "REVOKE") =>
    request<{ ok: boolean; privateToken?: string; student?: { tokenHint?: string } }>(`/api/teacher/students/${id}/token`, { body: { action } }),
  profile: (id: string) => request<import("./client-types").StudentProfileResponse>(`/api/teacher/students/${id}/profile`),
  states: (id: string, params: { filter?: string; q?: string; cefr?: string; categoryId?: string; page?: number; pageSize?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.filter) sp.set("filter", params.filter);
    if (params.q) sp.set("q", params.q);
    if (params.cefr) sp.set("cefr", params.cefr);
    if (params.categoryId) sp.set("categoryId", params.categoryId);
    sp.set("page", String(params.page ?? 1));
    if (params.pageSize) sp.set("pageSize", String(params.pageSize));
    return request<{ total: number; page: number; pageSize: number; states: (import("./client-types").LearningStateRow & { sense: NonNullable<import("./client-types").LearningStateRow["sense"]> })[] }>(`/api/teacher/students/${id}/states?${sp}`);
  },
  statesBulk: (id: string, body: { action: string; senseIds: string[]; status?: string; note?: string }) =>
    request<{ ok: boolean; affected: number }>(`/api/teacher/students/${id}/states`, { body }),
  statePatch: (id: string, senseId: string, patch: { status?: string; note?: string }) =>
    request<{ state: import("./client-types").LearningStateRow }>(`/api/teacher/students/${id}/states/${senseId}`, { method: "PATCH", body: patch }),
};

// ---------------------------------------------------------------------------
// Teacher: dashboard / vocabulary / taxonomy / stats
// ---------------------------------------------------------------------------
export const dashboardApi = {
  overview: () => request<import("./client-types").TeacherDashboardResponse>("/api/teacher/dashboard"),
  distributions: () =>
    request<{ cefr: { key: string; count: number }[]; pos: { key: string; count: number }[]; categories: { id: string; name: string; namePl: string; count: number }[] }>("/api/teacher/stats/distributions"),
  heatmap: (days = 7) =>
    request<import("./client-types").ClassHeatmapResponse>(`/api/teacher/heatmap?days=${days}`),
  leaderboard: (days = 7) =>
    request<import("./client-types").LeaderboardResponse>(`/api/teacher/leaderboard?days=${days}`),
  attention: (studentId?: string) =>
    request<import("./client-types").AttentionResponse>(
      studentId ? `/api/teacher/attention?studentId=${encodeURIComponent(studentId)}` : "/api/teacher/attention",
    ),
  closeSession: (id: string) =>
    request<{ ok: boolean; session: { id: string; status: string } }>(`/api/teacher/sessions/${id}/close`, { body: {} }),
  attentionSettings: () =>
    request<import("./client-types").AttentionSettingsResponse>("/api/teacher/settings/attention"),
  saveAttentionSettings: (config: import("./client-types").AttentionThresholds) =>
    request<{ ok: boolean; config: import("./client-types").AttentionThresholds }>("/api/teacher/settings/attention", {
      method: "PUT",
      body: config,
    }),
  digestUrl: (days = 7) => `/api/teacher/digest?days=${days}`,
  digestJson: (days = 7) =>
    request<{
      generatedAt: string;
      days: number;
      students: {
        name: string; level: string | null; active: boolean; answers: number; correct: number;
        accuracyPct: number | null; sessionsCompleted: number; xp: number; streakDays: number;
        studiedToday: boolean; assigned: number; encountered: number; learning: number;
        reviewing: number; mastered: number; dueNow: number; dueNext7Days: number;
        badgesUnlocked: number; badgesTotal: number; strongestActivity: string | null;
        strongestActivityAccuracyPct: number | null;
      }[];
      totals: {
        answers: number; correct: number; accuracyPct: number | null; sessionsCompleted: number;
        xp: number; assigned: number; encountered: number; learning: number; reviewing: number;
        mastered: number; dueNow: number; dueNext7Days: number;
      };
    }>(`/api/teacher/digest?days=${days}&format=json`),
};

export const vocabularyApi = {
  search: (params: { q?: string; cefr?: string[]; pos?: string[]; categoryId?: string; studentId?: string; studentFilter?: string; page?: number; pageSize?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set("q", params.q);
    if (params.cefr?.length) sp.set("cefr", params.cefr.join(","));
    if (params.pos?.length) sp.set("pos", params.pos.join(","));
    if (params.categoryId) sp.set("categoryId", params.categoryId);
    if (params.studentId) sp.set("studentId", params.studentId);
    if (params.studentFilter) sp.set("studentFilter", params.studentFilter);
    sp.set("page", String(params.page ?? 1));
    if (params.pageSize) sp.set("pageSize", String(params.pageSize));
    return request<{ total: number; page: number; pageSize: number; senses: import("./client-types").SenseRow[] }>(`/api/teacher/vocabulary/search?${sp}`);
  },
  sense: (id: string) => request<{ sense: Record<string, unknown>; learners: number }>(`/api/teacher/vocabulary/senses/${id}`),
};

export const taxonomyApi = {
  tree: (withCounts = false) =>
    request<{ categories: import("./client-types").TaxonomyNode[]; total: number }>(`/api/teacher/taxonomy${withCounts ? "?withCounts=1" : ""}`),
};

// ---------------------------------------------------------------------------
// Teacher: sets / activities / assignments
// ---------------------------------------------------------------------------
export const setsApi = {
  list: () => request<{ sets: { id: string; name: string; description: string | null; createdAt: string; updatedAt: string; itemCount: number }[] }>("/api/teacher/sets"),
  get: (id: string) =>
    request<{ set: { id: string; name: string; description: string | null; itemCount: number; items: { senseId: string; lemma: string; display: string; pos: string; cefr: string; definition: string; polish: string }[] } }>(`/api/teacher/sets/${id}`),
  create: (name: string, description?: string, senseIds?: string[]) =>
    request<{ set: { id: string; name: string; itemCount: number } }>("/api/teacher/sets", { body: { name, description, senseIds } }),
  update: (id: string, patch: { name?: string; description?: string | null }) =>
    request<{ set: { id: string } }>(`/api/teacher/sets/${id}`, { method: "PATCH", body: patch }),
  delete: (id: string) => request<{ ok: boolean }>(`/api/teacher/sets/${id}`, { method: "DELETE" }),
  addItems: (id: string, senseIds: string[]) =>
    request<{ added: number; skipped: number }>(`/api/teacher/sets/${id}/items`, { body: { senseIds } }),
  removeItems: (id: string, senseIds: string[]) =>
    request<{ removed: number }>(`/api/teacher/sets/${id}/items`, { method: "DELETE", body: { senseIds } }),
};

export const activitiesApi = {
  list: () =>
    request<{
      modules: import("./client-types").ActivityModuleInfo[];
      activities: import("./client-types").ActivityRow[];
    }>("/api/teacher/activities"),
  get: (id: string) =>
    request<{
      activity: {
        id: string; type: import("./client-types").ActivityTypeValue; title: string;
        config: Record<string, unknown>; senseCount: number; createdAt: string;
        assignments: { id: string; status: string; studentId: string; studentName: string; dueAt: string | null; createdAt: string; completedAt: string | null; score: number | null }[];
        recentSessions: { id: string; studentId: string; type: string; status: string; startedAt: string; score: number | null }[];
      };
    }>(`/api/teacher/activities/${id}`),
  create: (body: {
    type: string;
    title: string;
    config?: Record<string, unknown>;
    source: Record<string, unknown>;
    preview?: boolean;
  }) => request<{ activity?: { id: string; type: string; title: string }; senseCount?: number; preview?: boolean; totalAvailable?: number; warnings?: string[]; config?: Record<string, unknown> }>(
    "/api/teacher/activities",
    { body }
  ),
  update: (id: string, patch: { title?: string }) => request<{ activity: { id: string } }>(`/api/teacher/activities/${id}`, { method: "PATCH", body: patch }),
  delete: (id: string) => request<{ ok: boolean }>(`/api/teacher/activities/${id}`, { method: "DELETE" }),
};

export const assignmentsApi = {
  list: (params: { studentId?: string; status?: string } = {}) => {
    const sp = new URLSearchParams();
    if (params.studentId) sp.set("studentId", params.studentId);
    if (params.status) sp.set("status", params.status);
    return request<{ assignments: import("./client-types").AssignmentRow[] }>(`/api/teacher/assignments?${sp}`);
  },
  create: (body: {
    activityId: string;
    studentIds: string[];
    dueAt?: string | null;
    instructions?: string | null;
    linkType: "PERMANENT" | "EXPIRING" | "SINGLE_USE";
    linkExpiresInHours?: number;
  }) =>
    request<{ ok: boolean; created: Array<{ assignmentId?: string; studentId: string; studentName: string; activityLinkToken?: string; linkType?: string; expiresAt?: string | null; error?: string }> }>(
      "/api/teacher/assignments",
      { body }
    ),
  patch: (id: string, body: { action: "CANCEL" | "REOPEN" | "EXTEND"; dueAt?: string | null }) =>
    request<{ assignment: { id: string; status: string } }>(`/api/teacher/assignments/${id}`, { method: "PATCH", body }),
};

// ---------------------------------------------------------------------------
// Teacher: monitor / events / reviews
// ---------------------------------------------------------------------------
export const monitorApi = {
  sessions: () =>
    request<{ sessions: import("./client-types").MonitorSessionRow[]; serverTime: string }>("/api/teacher/monitor/sessions"),
  snapshot: (id: string) =>
    request<{
      session: {
        id: string; student: { id: string; name: string }; type: import("./client-types").ActivityTypeValue;
        status: string; title: string; startedAt: string;
        correctCount: number; incorrectCount: number; currentIndex: number; mirrorVersion: number;
        mirror: Record<string, unknown> | null;
      };
      recentEvents: { sequence: number; type: string; lemma: string | null; correct: boolean | null; direction: string | null; createdAt: string }[];
    }>(`/api/teacher/monitor/sessions/${id}`),
};

export const eventsApi = {
  list: (params: { studentId?: string; sessionId?: string; type?: string; activityType?: string; before?: string; limit?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.studentId) sp.set("studentId", params.studentId);
    if (params.sessionId) sp.set("sessionId", params.sessionId);
    if (params.type) sp.set("type", params.type);
    if (params.activityType) sp.set("activityType", params.activityType);
    if (params.before) sp.set("before", params.before);
    sp.set("limit", String(params.limit ?? 50));
    return request<{
      nextCursor: string | null;
      events: {
        id: string; sequence: number; type: string; activityType: string;
        student: { id: string; name: string }; lemma: string | null; polish: string | null;
        direction: string | null; response: string | null; correct: boolean | null;
        responseTimeMs: number | null; createdAt: string;
      }[];
    }>(`/api/teacher/events?${sp}`);
  },
  reviews: (params: { studentId?: string; senseId?: string; limit?: number; page?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.studentId) sp.set("studentId", params.studentId);
    if (params.senseId) sp.set("senseId", params.senseId);
    sp.set("limit", String(params.limit ?? 50));
    if (params.page) sp.set("page", String(params.page));
    return request<{
      total: number;
      reviews: { id: string; lemma: string | null; rating: number; correct: boolean; activityType: string; elapsedMs: number | null; reviewedAt: string; stateBefore: Record<string, unknown>; stateAfter: Record<string, unknown> }[];
    }>(`/api/teacher/reviews?${sp}`);
  },
};

// ---------------------------------------------------------------------------
// Teacher: import / export
// ---------------------------------------------------------------------------
export const dataApi = {
  exportUrl: (format: "csv" | "xlsx" | "json") => `/api/teacher/export?format=${format}`,
  importValidate: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", "VALIDATE");
    return request<{ ok: boolean; totalRows: number; validRows: number; errors: { row: number; message: string }[]; sample: Record<string, unknown>[] }>("/api/teacher/import", { formData: fd });
  },
  importCommit: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", "COMMIT");
    return request<{ ok: boolean; created: number; updated: number; totalRows: number }>("/api/teacher/import", { formData: fd });
  },
};

// ---------------------------------------------------------------------------
// Student
// ---------------------------------------------------------------------------
export const studentApi = {
  me: () => request<import("./client-types").StudentMe>("/api/student/me", { student: true }),
  dashboard: () => request<import("./client-types").StudentDashboard>("/api/student/dashboard", { student: true }),
  createSession: (source: Record<string, unknown>) =>
    request<{ sessionId: string; items: unknown[]; config: Record<string, unknown>; type: import("./client-types").ActivityTypeValue }>(
      "/api/student/sessions",
      { body: { source }, student: true }
    ),
  session: (id: string) =>
    request<{
      session: {
        id: string; type: import("./client-types").ActivityTypeValue; status: string; title: string;
        items: unknown[]; config: Record<string, unknown>;
        currentIndex: number; correctCount: number; incorrectCount: number; score: number | null;
        startedAt: string; endedAt: string | null;
      };
    }>(`/api/student/sessions/${id}`, { student: true }),
  abandonSession: (id: string) => request<{ ok: boolean }>(`/api/student/sessions/${id}`, { method: "DELETE", student: true }),
  sendEvents: (id: string, events: Array<{ eventId: string; type: string; senseId?: string; direction?: string; responseTimeMs?: number; payload?: Record<string, unknown> }>) =>
    request<{ stored: number; duplicates: number }>(`/api/student/sessions/${id}/events`, { body: { events }, student: true }),
  answer: (id: string, body: { senseId?: string; itemId?: string; payload?: Record<string, unknown>; direction?: string; responseTimeMs?: number; rating?: number; mirror?: { state: Record<string, unknown> } }) =>
    request<import("./client-types").AnswerResult>(`/api/student/sessions/${id}/answer`, { body, student: true }),
  mirror: (id: string, state: Record<string, unknown>) =>
    request<{ ok: boolean; version: number }>(`/api/student/sessions/${id}/mirror`, { body: { state }, student: true }),
  complete: (id: string, body: { score?: number; finalMirror?: Record<string, unknown> | null } = {}) =>
    request<{ ok: boolean; alreadyCompleted: boolean; score: number | null; correctCount: number; incorrectCount: number; award: import("./client-types").SessionAward | null }>(`/api/student/sessions/${id}/complete`, { body, student: true }),
  pause: (id: string, paused: boolean) =>
    request<{ status: string }>(`/api/student/sessions/${id}/pause`, { body: { paused }, student: true }),
};

// Public (rate-limited) activity-link validation
export const activityLinkApi = {
  validate: (token: string, consume = false) =>
    request<{
      ok: boolean; reason?: string; studentName?: string | null; linkType?: string | null;
      assignment?: { id: string; title: string; type: import("./client-types").ActivityTypeValue; status: string; dueAt: string | null } | null;
    }>("/api/activity-link/validate", { body: { token, consume } }),
};

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
