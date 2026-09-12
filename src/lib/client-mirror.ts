"use client";
// ============================================================================
// Live-mirror publisher (student → teacher "Live Teacher Mirror", req 31–35)
// ----------------------------------------------------------------------------
// - publish(state) is debounced (250ms) so rapid gameplay doesn't flood.
// - On flush the state goes BOTH to the REST mirror endpoint (authoritative,
//   survives reconnects) AND over the realtime socket.io mini-service
//   (gateway URL '/?XTransformPort=3003', event `mirror:publish`).
// - version is monotonically increasing per publisher (realtime service
//   rejects stale versions, req 34).
// - EVERYTHING is wrapped in try/catch: mirror failures must never block
//   gameplay — REST alone is a perfectly fine fallback.
// ============================================================================

import { io, type Socket } from "socket.io-client";
import { getStudentToken, studentApi } from "./api-client";

export interface MirrorPublisher {
  /** Schedule a (debounced) mirror update for the live teacher view. */
  publish(state: Record<string, unknown>): void;
  /** Flush + disconnect. Safe to call multiple times. */
  close(): void;
}

export interface MirrorPublisherOptions {
  sessionId: string;
  activityType: string;
  /** debounce window ms (default 250) */
  debounceMs?: number;
}

const DEBOUNCE_MS = 250;
const REALTIME_URL = "/?XTransformPort=3003";

/**
 * createMirrorPublisher(sessionId, activityType)
 * also accepts a single options object: createMirrorPublisher({ sessionId, activityType, debounceMs })
 */
export function createMirrorPublisher(
  sessionIdOrOptions: string | MirrorPublisherOptions,
  activityTypeArg?: string,
): MirrorPublisher {
  const { sessionId, activityType, debounceMs } =
    typeof sessionIdOrOptions === "string"
      ? { sessionId: sessionIdOrOptions, activityType: activityTypeArg ?? "UNKNOWN", debounceMs: DEBOUNCE_MS }
      : sessionIdOrOptions;
  const effectiveDebounce = debounceMs ?? DEBOUNCE_MS;

  // Monotonic version counter: start from wall clock, always step forward.
  let version = typeof Date.now === "function" ? Date.now() : 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pendingState: Record<string, unknown> | null = null;
  let socket: Socket | null = null;
  let socketBroken = false;
  let closed = false;

  function ensureSocket(): Socket | null {
    if (socketBroken || closed) return null;
    if (socket) return socket;
    try {
      socket = io(REALTIME_URL, {
        transports: ["websocket", "polling"],
        reconnectionAttempts: 3,
        timeout: 4000,
      });
      socket.on("connect_error", () => {
        // REST mirror keeps working — just stop retrying the socket.
        socketBroken = true;
      });
      return socket;
    } catch {
      socketBroken = true;
      return null;
    }
  }

  function flush(): void {
    timer = null;
    if (closed || pendingState === null) return;
    const state = pendingState;
    pendingState = null;

    version = Math.max(version + 1, Date.now());

    // 1) realtime emit (best effort)
    try {
      const s = ensureSocket();
      if (s) {
        s.emit("mirror:publish", {
          token: getStudentToken(),
          sessionId,
          activityType,
          version,
          state,
        });
      }
    } catch {
      /* socket problems never matter */
    }

    // 2) REST mirror (authoritative fallback; always attempted)
    studentApi.mirror(sessionId, state).catch(() => undefined);
  }

  return {
    publish(state: Record<string, unknown>): void {
      if (closed) return;
      try {
        pendingState = state;
        if (timer === null) timer = setTimeout(flush, effectiveDebounce);
      } catch {
        /* never block gameplay */
      }
    },
    close(): void {
      if (closed) return;
      closed = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      try {
        socket?.disconnect();
      } catch {
        /* ignore */
      }
      socket = null;
    },
  };
}
