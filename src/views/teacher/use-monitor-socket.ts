"use client";
// ============================================================================
// useMonitorSocket — realtime plumbing for the teacher Live Monitor.
//
// Contract:
//  - Obtain a short-lived realtime token: POST /api/teacher/monitor/token → { token }.
//    (The endpoint is owned by the orchestrator; if it 404s we degrade gracefully.)
//  - Socket: io('/?XTransformPort=3003', { transports: ['websocket','polling'], reconnection: true })
//    with auth: { kind: 'teacher', token }.
//  - monitor:join / monitor:sync carry { teacherToken, sessionId } (realtime-service
//    protocol, see mini-services/realtime-service/README.md).
//  - mirror:update { sessionId, version, state } and mirror:snapshot
//    { sessionId, version, state } are surfaced as `mirror`.
//  - If the token endpoint is missing OR the socket cannot connect, fall back to
//    polling monitorApi.snapshot(id) every 3 s so the monitor still works.
// ============================================================================

import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { monitorApi } from "@/lib/api-client";

export type MonitorTransport = "connecting" | "socket" | "polling" | "offline";

interface LiveMirror {
  mirror: Record<string, unknown> | null;
  version: number;
  updatedAt: number;
}

export interface MonitorSocketState {
  transport: MonitorTransport;
  mirror: Record<string, unknown> | null;
  mirrorVersion: number;
  /** epoch ms of the last mirror update received (socket or poll) */
  lastUpdateAt: number | null;
  pollError: string | null;
}

const SOCKET_URL = "/?XTransformPort=3003";
const POLL_INTERVAL_MS = 3000;
const CONNECT_GRACE_MS = 6000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function extractMirror(payload: unknown, wantedSession: string): LiveMirror | null {
  if (!isRecord(payload)) return null;
  const sid = payload.sessionId;
  if (typeof sid !== "string" || sid !== wantedSession) return null;
  const state = isRecord(payload.state) ? payload.state : null;
  const version = typeof payload.version === "number" ? payload.version : 0;
  return { mirror: state, version, updatedAt: Date.now() };
}

export function useMonitorSocket(sessionId: string | null): MonitorSocketState {
  const [transport, setTransport] = useState<MonitorTransport>("connecting");
  const [live, setLive] = useState<LiveMirror | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const sessionRef = useRef<string | null>(sessionId);
  const tokenRef = useRef<string | null>(null);

  // keep the latest sessionId readable from socket event handlers
  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId]);

  // drop any live mirror when switching sessions (render-time adjustment —
  // React-recommended alternative to setState-in-effect)
  const [prevSessionId, setPrevSessionId] = useState(sessionId);
  if (prevSessionId !== sessionId) {
    setPrevSessionId(sessionId);
    setLive(null);
    setPollError(null);
  }

  // ---- bootstrap: token fetch + socket ------------------------------------
  useEffect(() => {
    let cancelled = false;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const failoverToPolling = () => {
      if (cancelled) return;
      setTransport((t) => (t === "connecting" ? "polling" : t));
    };

    const handleMirrorPayload = (payload: unknown) => {
      const wanted = sessionRef.current;
      if (!wanted) return;
      const extracted = extractMirror(payload, wanted);
      if (extracted) setLive(extracted);
    };

    const attachSocket = (socket: Socket) => {
      socket.on("connect", () => {
        if (cancelled) return;
        setTransport("socket");
        const sid = sessionRef.current;
        const token = tokenRef.current;
        if (sid) {
          // protocol requires the token in the event payload (handshake auth is
          // also set for forward-compatibility).
          socket.emit("monitor:join", { teacherToken: token, sessionId: sid });
          socket.emit("monitor:sync", { teacherToken: token, sessionId: sid });
        }
      });
      socket.on("mirror:update", handleMirrorPayload);
      socket.on("mirror:snapshot", handleMirrorPayload);
      socket.on("disconnect", failoverToPolling);
      socket.on("connect_error", failoverToPolling);
      socket.on("error", (payload: unknown) => {
        // server rejected us (e.g. unauthorized) → stop retrying, poll instead
        const message = isRecord(payload) && typeof payload.message === "string" ? payload.message : "";
        if (message.toLowerCase().includes("unauthorized")) {
          if (!cancelled) {
            setTransport("polling");
            socket.close();
          }
        }
      });
    };

    async function boot() {
      let token: string | null = null;
      try {
        const res = await fetch("/api/teacher/monitor/token", {
          method: "POST",
          headers: { "X-Requested-With": "XMLHttpRequest" },
        });
        if (res.ok) {
          const data = (await res.json()) as { token?: unknown };
          if (typeof data.token === "string" && data.token.length > 0) token = data.token;
        }
      } catch {
        token = null;
      }
      if (cancelled) return;
      if (!token) {
        setTransport("polling");
        return;
      }
      tokenRef.current = token;

      const socket = io(SOCKET_URL, {
        transports: ["websocket", "polling"],
        reconnection: true,
        auth: { kind: "teacher", token },
      });
      socketRef.current = socket;
      attachSocket(socket);

      // if the socket never manages to connect, degrade to polling but keep
      // trying in the background (it will switch back on connect).
      graceTimer = setTimeout(() => {
        if (!cancelled && !socket.connected) setTransport((t) => (t === "connecting" ? "polling" : t));
      }, CONNECT_GRACE_MS);
    }

    void boot();

    return () => {
      cancelled = true;
      if (graceTimer) clearTimeout(graceTimer);
      const socket = socketRef.current;
      const sid = sessionRef.current;
      if (socket) {
        if (sid) socket.emit("monitor:leave", { sessionId: sid });
        socket.close();
      }
      socketRef.current = null;
    };
  }, []);

  // ---- (re)join / leave room as the selected session changes ---------------
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected || transport !== "socket") return;
    if (sessionId) {
      socket.emit("monitor:join", { teacherToken: tokenRef.current, sessionId });
      socket.emit("monitor:sync", { teacherToken: tokenRef.current, sessionId });
    }
    return () => {
      if (socket && sessionId) socket.emit("monitor:leave", { sessionId });
    };
  }, [sessionId, transport]);

  // ---- polling fallback -----------------------------------------------------
  useEffect(() => {
    if (transport !== "polling" || !sessionId) return;
    let stopped = false;
    const tick = async () => {
      const sid = sessionRef.current;
      if (!sid) return;
      try {
        const snap = await monitorApi.snapshot(sid);
        if (stopped) return;
        setLive({ mirror: snap.session.mirror, version: snap.session.mirrorVersion, updatedAt: Date.now() });
        setPollError(null);
      } catch (err) {
        if (stopped) return;
        setPollError(err instanceof Error ? err.message : "Live updates unavailable");
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [transport, sessionId]);

  return {
    transport,
    mirror: live?.mirror ?? null,
    mirrorVersion: live?.version ?? 0,
    lastUpdateAt: live?.updatedAt ?? null,
    pollError,
  };
}
