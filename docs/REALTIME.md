# Realtime — Live Teacher Mirror (requirements 31–35)

Implementation: `mini-services/realtime-service/` (socket.io, TypeScript strict,
default port **3003**). Authoritative protocol docs (with payload tables):
`mini-services/realtime-service/README.md`. This file is the platform-level view.

> **NO MEDIA CAPTURE EXISTS IN THIS SYSTEM.** The service never carries webcam
> video, microphone audio, screen capture, or screenshots. Payloads are small
> JSON objects describing activity UI state. `mirror:publish` rejects any state
> that is not a plain JSON object, and the app's `Permissions-Policy`
> (`camera=(), microphone=(), display-capture=()` in `src/middleware.ts`)
> declares that no capture is used.

## 1. Topology

```
Student Browser ──socket.io──▶ realtime-service (:3003) ──socket.io──▶ Teacher Browser
                                     │  ▲
                                     └──┴── backend-to-backend auth (POST)
                                          http://app:3000/api/internal/realtime-auth
                                          header: x-internal-secret
```

- Students **publish**; teachers **subscribe**. The publishing student socket is
  not a room member; teachers join the room `session:{sessionId}`.
- In dev the sandbox Caddy gateway routes `/?XTransformPort=3003` →
  `localhost:3003`; in production `deploy/Caddyfile` routes the same path key →
  the `realtime` compose service. Client code is identical in both:
  `io('/?XTransformPort=3003', { transports: ['websocket', 'polling'] })`.
- The REST mirror endpoint (`POST /api/student/sessions/:id/mirror`) is the
  authoritative fallback and persists `progress` + `mirrorVersion` on the
  session row — the socket improves latency, it is never load-bearing for
  correctness (a "socketBroken" student keeps playing REST-only).

## 2. Authentication (fail closed)

1. Every privileged event carries a token: `token` (student) or `teacherToken`
   (teacher). Student tokens: the master private-URL token or a minted session
   token. Teacher monitor tokens: minted via `POST /api/teacher/monitor/token`.
2. The service POSTs to the Next.js internal endpoint
   `{ kind: "teacher" | "student" | "mirror", token, sessionId? }` with the
   shared `INTERNAL_API_SECRET` header. For `mirror:publish` the `kind:"mirror"`
   call validates the student token **and** session ownership in one round trip.
3. Verdicts (positive and definitive negatives) are cached 60 s; network
   failures to the app are **not** cached → instant recovery.
4. If the Next.js app is unreachable (>5 s): request **denied**
   (`auth-service-unavailable`) and logged — fail closed, never fail open.
5. Raw tokens are never logged; only a short SHA-256 fingerprint prefix.

## 3. Protocol (summary)

**Client → Server**

| Event | Payload | Who |
| --- | --- | --- |
| `mirror:publish` | `{ token, sessionId, activityType, version, state }` | student |
| `monitor:join` | `{ teacherToken, sessionId }` | teacher |
| `monitor:leave` | `{ sessionId }` | teacher |
| `monitor:sync` | `{ teacherToken, sessionId }` | teacher (reconnect resync) |
| `teacher:sessions-list` | `{ teacherToken }` | teacher (optional helper) |

**Server → Client**

| Event | When |
| --- | --- |
| `mirror:update` `{ sessionId, version, activityType, state, serverTime }` | broadcast to the room after each accepted publish |
| `mirror:snapshot` `{ …, state: object\|null, recentEvents: ≤30 }` | on join/sync; `state:null` → teacher falls back to the REST snapshot |
| `mirror:accepted` `{ version }` | to the publishing student |
| `mirror:rejected` `{ reason }` | `invalid-payload` \| `unauthorized` \| `auth-service-unavailable` \| `stale-version` |
| `error` `{ message }` | auth/malformed failures |

State shape is owned by each activity player (e.g. Flashcards: current index,
front/revealed; Memory: mini-grid colors, score). The service treats it as an
opaque JSON object.

## 4. Version monotonicity (requirement 34)

A publish is accepted **only if** `incomingVersion >= storedVersion` for that
session (equal versions accepted as idempotent re-publications). Anything older
is rejected with `mirror:rejected { reason: "stale-version" }`. This makes a
delayed or duplicated packet from the student unable to roll the teacher's
mirrored view backwards. The client (`src/lib/client-mirror.ts`) enforces the
same rule locally: `version = max(prev + 1, Date.now())`, 250 ms trailing
debounce.

## 5. Reconnect & resync (requirements 31/32/35)

- **Student reconnects:** simply resume `mirror:publish` with the next version —
  the server still holds the newest accepted state.
- **Teacher disconnects/reconnects:** re-issue `monitor:join` or `monitor:sync`;
  the server re-joins the room and immediately sends `mirror:snapshot`
  including the **ring buffer of the last 30 accepted mirror events**
  (`recentEvents`) so the teacher can reconstruct what happened while away.
- **Disconnects never clear the state store** (requirement 32): rooms die with
  the socket, state does not. Only a process restart clears it. Teacher UI
  additionally reconciles the socket snapshot against the 5 s REST polling
  fallback by version.
- Engine.io settings: `pingInterval 25000`, `pingTimeout 60000`, path `/`,
  CORS `*` (the browser-facing route is behind the gateway; authorization is
  per-event, not per-origin).

## 6. Privacy notes

- Only **structured activity state** is mirrored — never the student's
  camera/microphone/screen, per the spec's no-media-capture provision (§31).
- The mirror is scoped to an explicit session: a teacher can only watch sessions
  surfaced through the teacher-authenticated sessions list; the mirror
  authorization round-trip re-verifies session↔student ownership every 60 s.
- Students see the same activity UI on their side; the mirror adds no new data
  collection. Sessions' progress is also persisted via REST (`mirrorVersion`) so
  the socket layer can be switched off entirely without losing functionality.
- Logs contain sessionId, version, activityType and token fingerprints only.
