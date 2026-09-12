# Realtime Service — Live Teacher Mirror (English–Polish Learning Platform)

Standalone socket.io microservice implementing **requirements 31–35**: a realtime
"Live Teacher Mirror" that synchronizes **structured application state** from a
student's browser to the teacher's browser.

> **NO MEDIA CAPTURE EXISTS IN THIS SYSTEM.** This service never carries webcam
> video, microphone audio, screen video, or screenshots — of the student or the
> teacher. The only payloads flowing through it are small JSON objects describing
> activity UI state (current item, selections, answers in progress, cursor of
> progress, etc.). `mirror:publish` rejects any payload whose `state` is not a
> plain JSON object.

```
Student Browser ──socket.io──▶ realtime-service (this process, :3003) ──socket.io──▶ Teacher Browser
                                     │  ▲
                                     └──┘ backend-to-backend auth POST → Next.js :3000
                                          /api/internal/realtime-auth
```

## Running

```bash
cd mini-services/realtime-service
bun install
bun run dev          # bun --hot index.ts
```

| Env var               | Default                 | Purpose                                          |
| --------------------- | ----------------------- | ------------------------------------------------ |
| `REALTIME_PORT`       | `3003`                  | Listen port (3003 is mandated by the Caddy gateway) |
| `INTERNAL_API_SECRET` | `dev-internal-secret`   | Shared secret sent to the Next.js auth endpoint   |
| `NEXT_APP_URL`        | `http://127.0.0.1:3000` | Next.js dev server base URL (backend-to-backend)  |

Logs are structured lines with ISO timestamps, written to stdout
(`realtime.log` when started with `nohup bun run dev > realtime.log &`):

```
[2026-01-01T12:00:00.000Z] [INFO] mirror.published {"sessionId":"s1","version":7,"activityType":"vocab-quiz"}
```

## Client connectivity

Behind the sandbox Caddy gateway, browsers connect with:

```ts
import { io } from 'socket.io-client'
const socket = io('/?XTransformPort=3003')   // path '/' is mandatory
```

The service itself never holds client-facing absolute URLs; the only absolute URL
is the backend-to-backend auth call to `http://127.0.0.1:3000` (allowed for
server-side code).

## Authentication flow (fail closed)

1. Every privileged event carries a token in its payload
   (`token` for the student, `teacherToken` for the teacher).
2. The service POSTs JSON to the **Next.js internal API**:
   `POST http://127.0.0.1:3000/api/internal/realtime-auth`
   with header `x-internal-secret: <INTERNAL_API_SECRET>` and body
   `{ kind: "teacher" | "student" | "mirror", token, sessionId? }`.
3. The endpoint replies `{ ok: true, studentId?, teacherId? }` or `{ ok: false }`.
4. Results (positive **and** definitive negatives) are cached in a `Map` keyed by
   `kind + token + sessionId` for **60 s** to avoid hammering the API.
5. **Fail closed:** if the Next.js app is unreachable or times out (5 s), the
   request is denied (`auth-service-unavailable`) and the failure is logged.
   Network failures are not cached, so recovery is immediate once the API returns.
6. For `mirror:publish` the service uses `kind: "mirror"` with `sessionId`:
   a single round-trip validates the student token **and** that the session
   belongs to that student.

Raw tokens are never logged — only a short SHA-256 fingerprint (`tokenFp`).

## State store (server-side, authoritative cache)

Per `sessionId` the service keeps:

```ts
interface SessionMirrorState {
  state: Record<string, unknown>   // latest accepted structured state (JSON object only)
  version: number                  // monotonic version counter
  updatedAt: number                // server ms timestamp of last accepted publish
  activityType: string             // e.g. "vocab-quiz"
  studentId: string                // owner, as resolved by the auth API
}
```

plus a **ring buffer of the last 30 accepted mirror events** per session:

```ts
interface MirrorEventRecord {
  version: number
  activityType: string
  serverTime: number
}
```

**Disconnect semantics (requirement 32):** when any socket disconnects, socket.io
drops its room memberships automatically, but the state store and ring buffer are
*never* cleared. A teacher that reconnects can resync from the server without the
student republishing. (Stores are in-memory for the lifetime of the process.)

## Event protocol

Room naming: `session:{sessionId}`. Teacher `monitor:*` sockets join this room;
the publishing student socket is *not* a room member.

### Client → Server

| Event                   | Payload                                                                                                                | Who      | Behaviour |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------- | --------- |
| `mirror:publish`        | `{ token: string, sessionId: string, activityType: string, version: number, state: object }`                            | student  | Auth (`kind:"mirror"`) → monotonic check → store → broadcast `mirror:update` to the room → ack `mirror:accepted` to publisher. |
| `monitor:join`          | `{ teacherToken: string, sessionId: string }`                                                                          | teacher  | Auth (`kind:"teacher"`) → join room → emit `mirror:snapshot` to **this socket only**. |
| `monitor:leave`         | `{ sessionId: string }`                                                                                                | teacher  | Leave room `session:{sessionId}`. |
| `monitor:sync`          | `{ teacherToken: string, sessionId: string }`                                                                          | teacher  | Reconnect resync (31/35): re-validates, re-joins (idempotent), re-sends `mirror:snapshot` to this socket. |
| `teacher:sessions-list` | `{ teacherToken: string }`                                                                                             | teacher  | Optional helper: emits `teacher:sessions-list` with all active sessionIds from the store. |

### Server → Client

| Event                    | Payload                                                                                                                                                          | When |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| `mirror:update`          | `{ sessionId: string, version: number, activityType: string, state: object, serverTime: number }`                                                                | Broadcast to room after every accepted publish. |
| `mirror:snapshot`        | `{ sessionId: string, version: number, activityType: string \| null, state: object \| null, recentEvents: MirrorEventRecord[] }`                                 | On `monitor:join` / `monitor:sync`. If nothing has been published yet: `{ version: 0, activityType: null, state: null, recentEvents: [] }` — the teacher should then fall back to the REST snapshot. |
| `mirror:accepted`        | `{ version: number }`                                                                                                                                            | To the publishing student socket after a successful store + broadcast. |
| `mirror:rejected`        | `{ reason: string }` — one of `invalid-payload`, `unauthorized`, `auth-service-unavailable`, `stale-version`                                                      | To the publishing student socket when a publish is denied. |
| `error`                  | `{ message: string }` — e.g. `unauthorized`, `auth-service-unavailable`, malformed-payload guidance                                                              | Auth failures on `monitor:*` events, malformed payloads. |
| `teacher:sessions-list`  | `{ sessions: Array<{ sessionId: string, activityType: string, version: number, updatedAt: number }> }`                                                            | Response to the `teacher:sessions-list` request. |

## Version monotonicity rule (requirement 34)

A publish is accepted **only if** `incomingVersion >= storedVersion` for that
session (equal versions are accepted as idempotent re-publications). Anything
older is rejected with `mirror:rejected { reason: "stale-version" }` and logged,
so a delayed or duplicated packet from the student can never roll the teacher's
mirrored view backwards. First publish for an unknown session is always accepted.

## Reconnect semantics (requirements 31 / 32 / 35)

- **Student reconnects:** simply resume `mirror:publish` with the next version;
  the newest accepted state is already on the server.
- **Teacher disconnects & reconnects:** after the transport re-establishes,
  re-issue `monitor:join` or `monitor:sync`. The server re-joins the room and
  immediately replies with `mirror:snapshot` containing the latest stored state
  and the last ≤30 accepted mirror events (`recentEvents`) so the teacher can
  reconstruct what happened while disconnected — even if the student published
  nothing new since.
- Server state survives all disconnects; only a process restart clears it.

## Logging

Events logged (with ISO timestamps): `socket.connected`, `socket.disconnected`,
`mirror.published` (sessionId, version, activityType), `mirror.publish_rejected`
(reason), `monitor.joined`, `monitor.left`, `monitor.synced`,
`monitor.sessions_listed`, `auth.api_unreachable` (fail-closed path),
`server.listening`, `server.shutdown_begin/complete`.

## Scope note

Requirements 31–35 concern **state mirroring only**. There is no WebRTC, no
getUserMedia, no canvas/screen capture, and no binary media transport anywhere
in this service — the student's browser sends structured JSON state and the
teacher's browser renders it.
