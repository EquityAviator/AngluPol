/**
 * Realtime "Live Teacher Mirror" service — English–Polish Learning Platform.
 *
 * Requirements 31–35: synchronizes STRUCTURED APPLICATION STATE (activity state,
 * progress, selections — NEVER media: no webcam / microphone / screen video /
 * screenshots) from a student's browser to the teacher's browser:
 *
 *   Student Browser ──socket.io──▶ this service ──socket.io──▶ Teacher Browser
 *
 * The service keeps an authoritative in-memory mirror of the latest structured
 * state per session plus a ring buffer of recent mirror events so that a
 * reconnecting teacher can resynchronize without asking the student to republish.
 *
 * Sandbox conventions (examples/websocket/server.ts): socket.io path MUST be '/',
 * the service listens on port 3003, and clients reach it through the Caddy
 * gateway as io('/?XTransformPort=3003').
 */
import { createServer } from 'http'
import { createHash } from 'crypto'
import { Server, type Socket } from 'socket.io'

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Port 3003 is mandated by the sandbox gateway routing (XTransformPort=3003). */
const PORT: number = normalizePort(process.env.REALTIME_PORT, 3003)

/** Shared secret used for backend-to-backend auth calls to the Next.js app. */
const SHARED_SECRET: string = process.env.INTERNAL_API_SECRET ?? 'dev-internal-secret'

/** Next.js dev server (backend-to-backend calls only; never exposed to clients). */
const NEXT_APP_BASE: string = process.env.NEXT_APP_URL ?? 'http://127.0.0.1:3000'
const AUTH_ENDPOINT: string = `${NEXT_APP_BASE}/api/internal/realtime-auth`

const AUTH_TIMEOUT_MS = 5_000
const AUTH_CACHE_TTL_MS = 60_000
const AUTH_CACHE_SWEEP_INTERVAL_MS = 30_000
const RECENT_EVENTS_LIMIT = 30
const SHUTDOWN_FORCE_EXIT_MS = 3_000

function normalizePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const parsed = Number(raw)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

// ---------------------------------------------------------------------------
// Structured logging
// ---------------------------------------------------------------------------

type LogLevel = 'info' | 'warn' | 'error'

function log(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
  const timestamp = new Date().toISOString()
  const serialized = Object.entries(fields)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(' ')
  const line = `[${timestamp}] [${level.toUpperCase()}] ${event}${serialized ? ` ${serialized}` : ''}`
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

/** Short, non-reversible token fingerprint for log correlation (never log raw tokens). */
function tokenFingerprint(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 8)
}

// ---------------------------------------------------------------------------
// Authorization (delegated to the Next.js internal API, fail closed)
// ---------------------------------------------------------------------------

interface AuthSuccess {
  ok: true
  studentId?: string
  teacherId?: string
}
interface AuthFailure {
  ok: false
}
type AuthResult = AuthSuccess | AuthFailure

interface AuthCacheEntry {
  result: AuthResult
  cachedAt: number
}

interface AuthRequestBody {
  /** 'teacher' | 'student' validate a bare token; 'mirror' additionally checks session ownership. */
  kind: 'teacher' | 'student' | 'mirror'
  token: string
  sessionId?: string
}

const authCache = new Map<string, AuthCacheEntry>()

function authCacheKey(body: AuthRequestBody): string {
  return `${body.kind}\u0000${body.token}\u0000${body.sessionId ?? ''}`
}

/**
 * Calls the Next.js internal auth endpoint. Returns null when the Next app is
 * unreachable (caller must fail closed). Definitive responses (ok or not-ok)
 * are cached for AUTH_CACHE_TTL_MS to avoid hammering the API.
 */
async function callAuthApi(body: AuthRequestBody): Promise<AuthResult | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS)
  try {
    const response = await fetch(AUTH_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-secret': SHARED_SECRET,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!response.ok) {
      return { ok: false }
    }
    const data: unknown = await response.json()
    if (!isRecord(data) || data.ok !== true) {
      return { ok: false }
    }
    const result: AuthSuccess = {
      ok: true,
      studentId: typeof data.studentId === 'string' ? data.studentId : undefined,
      teacherId: typeof data.teacherId === 'string' ? data.teacherId : undefined,
    }
    return result
  } catch (error) {
    // Network error / timeout / non-JSON body from the Next app: fail closed.
    log('error', 'auth.api_unreachable', {
      endpoint: AUTH_ENDPOINT,
      kind: body.kind,
      message: error instanceof Error ? error.message : String(error),
    })
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Cached validation; network failures are NOT cached so recovery is immediate. */
async function validate(body: AuthRequestBody): Promise<AuthResult | null> {
  const key = authCacheKey(body)
  const cached = authCache.get(key)
  const now = Date.now()
  if (cached && now - cached.cachedAt < AUTH_CACHE_TTL_MS) {
    return cached.result
  }
  const result = await callAuthApi(body)
  if (result !== null) {
    authCache.set(key, { result, cachedAt: now })
  }
  return result
}

// ---------------------------------------------------------------------------
// Mirror state store (authoritative in-memory cache per session)
// ---------------------------------------------------------------------------

interface SessionMirrorState {
  /** Latest accepted structured application state (JSON object, never media). */
  state: Record<string, unknown>
  /** Monotonic version counter; see requirement 34. */
  version: number
  updatedAt: number
  activityType: string
  studentId: string
}

/** Lightweight record of an accepted publish, for teacher reconnect catch-up. */
interface MirrorEventRecord {
  version: number
  activityType: string
  serverTime: number
}

/** sessionId -> latest mirror state. Survives socket disconnects (requirement 32). */
const stateStore = new Map<string, SessionMirrorState>()
/** sessionId -> ring buffer (last RECENT_EVENTS_LIMIT) of accepted mirror events. */
const recentEvents = new Map<string, MirrorEventRecord[]>()

function roomName(sessionId: string): string {
  return `session:${sessionId}`
}

function pushRecentEvent(sessionId: string, record: MirrorEventRecord): void {
  let buffer = recentEvents.get(sessionId)
  if (buffer === undefined) {
    buffer = []
    recentEvents.set(sessionId, buffer)
  }
  buffer.push(record)
  if (buffer.length > RECENT_EVENTS_LIMIT) {
    buffer.splice(0, buffer.length - RECENT_EVENTS_LIMIT)
  }
}

// ---------------------------------------------------------------------------
// Wire payloads
// ---------------------------------------------------------------------------

interface MirrorUpdatePayload {
  sessionId: string
  version: number
  activityType: string
  state: Record<string, unknown>
  serverTime: number
}

interface MirrorSnapshotPayload {
  sessionId: string
  version: number
  activityType: string | null
  /** null when no state has been published yet — teacher falls back to REST snapshot. */
  state: Record<string, unknown> | null
  recentEvents: MirrorEventRecord[]
}

interface MirrorAcceptedPayload {
  version: number
}

interface MirrorRejectedPayload {
  reason: string
}

interface ErrorPayload {
  message: string
}

interface SessionSummary {
  sessionId: string
  activityType: string
  version: number
  updatedAt: number
}

interface SessionsListPayload {
  sessions: SessionSummary[]
}

function buildSnapshot(sessionId: string): MirrorSnapshotPayload {
  const stored = stateStore.get(sessionId)
  if (stored === undefined) {
    return {
      sessionId,
      version: 0,
      activityType: null,
      state: null,
      recentEvents: [],
    }
  }
  const buffer = recentEvents.get(sessionId) ?? []
  return {
    sessionId,
    version: stored.version,
    activityType: stored.activityType,
    state: stored.state,
    recentEvents: [...buffer],
  }
}

// ---------------------------------------------------------------------------
// Payload parsing helpers (strict, no `any`)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function asVersion(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

interface PublishFields {
  token: string
  sessionId: string
  activityType: string
  version: number
  state: Record<string, unknown>
}

function parsePublishFields(raw: unknown): PublishFields | null {
  if (!isRecord(raw)) return null
  const token = asNonEmptyString(raw.token)
  const sessionId = asNonEmptyString(raw.sessionId)
  const activityType = asNonEmptyString(raw.activityType)
  const version = asVersion(raw.version)
  const state = isRecord(raw.state) ? raw.state : null
  if (token === null || sessionId === null || activityType === null || version === null || state === null) {
    return null
  }
  return { token, sessionId, activityType, version, state }
}

interface TeacherSessionFields {
  teacherToken: string
  sessionId: string
}

function parseTeacherSessionFields(raw: unknown): TeacherSessionFields | null {
  if (!isRecord(raw)) return null
  const teacherToken = asNonEmptyString(raw.teacherToken)
  const sessionId = asNonEmptyString(raw.sessionId)
  if (teacherToken === null || sessionId === null) return null
  return { teacherToken, sessionId }
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

function rejectPublish(socket: Socket, sessionId: string | null, reason: string, extra: Record<string, unknown> = {}): void {
  const payload: MirrorRejectedPayload = { reason }
  socket.emit('mirror:rejected', payload)
  log('warn', 'mirror.publish_rejected', { socketId: socket.id, sessionId, reason, ...extra })
}

async function handleMirrorPublish(socket: Socket, raw: unknown): Promise<void> {
  const fields = parsePublishFields(raw)
  if (fields === null) {
    rejectPublish(socket, null, 'invalid-payload')
    return
  }
  const { token, sessionId, activityType, version, state } = fields

  // kind:'mirror' validates the student token AND that the session belongs to
  // that student (single round-trip to the Next.js internal API).
  const auth = await validate({ kind: 'mirror', token, sessionId })
  if (auth === null) {
    rejectPublish(socket, sessionId, 'auth-service-unavailable')
    return
  }
  if (!auth.ok) {
    rejectPublish(socket, sessionId, 'unauthorized', { tokenFp: tokenFingerprint(token) })
    return
  }
  const studentId = auth.studentId ?? 'unknown'

  // Monotonic version rule (requirement 34): accept only if incoming >= stored,
  // so a delayed/out-of-order publish cannot roll the teacher's view backwards.
  const stored = stateStore.get(sessionId)
  if (stored !== undefined && version < stored.version) {
    rejectPublish(socket, sessionId, 'stale-version', {
      incomingVersion: version,
      storedVersion: stored.version,
    })
    return
  }

  const serverTime = Date.now()
  stateStore.set(sessionId, { state, version, activityType, updatedAt: serverTime, studentId })
  pushRecentEvent(sessionId, { version, activityType, serverTime })

  const update: MirrorUpdatePayload = { sessionId, version, activityType, state, serverTime }
  // Broadcast to the session room (teacher monitor sockets); the publishing
  // student socket is not a room member, so a single room emit is sufficient.
  io.to(roomName(sessionId)).emit('mirror:update', update)

  const accepted: MirrorAcceptedPayload = { version }
  socket.emit('mirror:accepted', accepted)
  log('info', 'mirror.published', {
    sessionId,
    version,
    activityType,
    studentId,
    stateBytes: JSON.stringify(state).length,
  })
}

async function authTeacherForSession(
  socket: Socket,
  raw: unknown,
  event: string,
): Promise<string | null> {
  const fields = parseTeacherSessionFields(raw)
  if (fields === null) {
    const payload: ErrorPayload = { message: `${event} requires teacherToken (string) and sessionId (string)` }
    socket.emit('error', payload)
    return null
  }
  const auth = await validate({ kind: 'teacher', token: fields.teacherToken })
  if (auth === null) {
    const payload: ErrorPayload = { message: 'auth-service-unavailable' }
    socket.emit('error', payload)
    log('warn', 'monitor.auth_unavailable', { socketId: socket.id, sessionId: fields.sessionId, event })
    return null
  }
  if (!auth.ok) {
    const payload: ErrorPayload = { message: 'unauthorized' }
    socket.emit('error', payload)
    log('warn', 'monitor.join_rejected', {
      socketId: socket.id,
      sessionId: fields.sessionId,
      event,
      reason: 'unauthorized',
      tokenFp: tokenFingerprint(fields.teacherToken),
    })
    return null
  }
  return fields.sessionId
}

/** Teacher joins a session room and immediately receives the current snapshot. */
async function handleMonitorJoin(socket: Socket, raw: unknown): Promise<void> {
  const sessionId = await authTeacherForSession(socket, raw, 'monitor:join')
  if (sessionId === null) return
  await socket.join(roomName(sessionId))
  socket.emit('mirror:snapshot', buildSnapshot(sessionId))
  log('info', 'monitor.joined', {
    sessionId,
    socketId: socket.id,
    hasState: stateStore.has(sessionId),
  })
}

/** Teacher explicitly leaves a session room. */
async function handleMonitorLeave(socket: Socket, raw: unknown): Promise<void> {
  if (!isRecord(raw)) {
    const payload: ErrorPayload = { message: 'monitor:leave requires sessionId (string)' }
    socket.emit('error', payload)
    return
  }
  const sessionId = asNonEmptyString(raw.sessionId)
  if (sessionId === null) {
    const payload: ErrorPayload = { message: 'monitor:leave requires sessionId (string)' }
    socket.emit('error', payload)
    return
  }
  await socket.leave(roomName(sessionId))
  log('info', 'monitor.left', { sessionId, socketId: socket.id })
}

/**
 * Reconnect resync (requirements 31/35): re-asserts room membership (idempotent,
 * safe after a transport drop) and resends the latest snapshot to this socket.
 */
async function handleMonitorSync(socket: Socket, raw: unknown): Promise<void> {
  const sessionId = await authTeacherForSession(socket, raw, 'monitor:sync')
  if (sessionId === null) return
  await socket.join(roomName(sessionId))
  socket.emit('mirror:snapshot', buildSnapshot(sessionId))
  log('info', 'monitor.synced', {
    sessionId,
    socketId: socket.id,
    hasState: stateStore.has(sessionId),
  })
}

/** Optional helper: list active sessions (from the store) to a validated teacher. */
async function handleTeacherSessionsList(socket: Socket, raw: unknown): Promise<void> {
  if (!isRecord(raw) || asNonEmptyString(raw.teacherToken) === null) {
    const payload: ErrorPayload = { message: 'teacher:sessions-list requires teacherToken (string)' }
    socket.emit('error', payload)
    return
  }
  const teacherToken = asNonEmptyString(raw.teacherToken) as string
  const auth = await validate({ kind: 'teacher', token: teacherToken })
  if (auth === null) {
    const payload: ErrorPayload = { message: 'auth-service-unavailable' }
    socket.emit('error', payload)
    return
  }
  if (!auth.ok) {
    const payload: ErrorPayload = { message: 'unauthorized' }
    socket.emit('error', payload)
    log('warn', 'monitor.sessions_list_rejected', { socketId: socket.id, reason: 'unauthorized' })
    return
  }
  const sessions: SessionSummary[] = [...stateStore.entries()].map(([sessionId, entry]) => ({
    sessionId,
    activityType: entry.activityType,
    version: entry.version,
    updatedAt: entry.updatedAt,
  }))
  const payload: SessionsListPayload = { sessions }
  socket.emit('teacher:sessions-list', payload)
  log('info', 'monitor.sessions_listed', { socketId: socket.id, count: sessions.length })
}

// ---------------------------------------------------------------------------
// Server wiring
// ---------------------------------------------------------------------------

const httpServer = createServer()

const io = new Server(httpServer, {
  // DO NOT change the path: the Caddy gateway forwards /?XTransformPort=3003 here.
  path: '/',
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingTimeout: 60_000,
  pingInterval: 25_000,
})

io.on('connection', (socket: Socket) => {
  log('info', 'socket.connected', { socketId: socket.id, address: socket.handshake.address })

  socket.on('mirror:publish', (raw: unknown) => {
    void handleMirrorPublish(socket, raw)
  })
  socket.on('monitor:join', (raw: unknown) => {
    void handleMonitorJoin(socket, raw)
  })
  socket.on('monitor:leave', (raw: unknown) => {
    void handleMonitorLeave(socket, raw)
  })
  socket.on('monitor:sync', (raw: unknown) => {
    void handleMonitorSync(socket, raw)
  })
  socket.on('teacher:sessions-list', (raw: unknown) => {
    void handleTeacherSessionsList(socket, raw)
  })

  socket.on('disconnect', (reason: string) => {
    // socket.io automatically removes the socket from all rooms here. The state
    // store and the recent-events ring buffer are intentionally NOT cleared:
    // teacher reconnect resync (monitor:sync) relies on them (requirement 32).
    log('info', 'socket.disconnected', { socketId: socket.id, reason })
  })

  socket.on('error', (error: unknown) => {
    log('error', 'socket.error', {
      socketId: socket.id,
      message: error instanceof Error ? error.message : String(error),
    })
  })
})

// Periodically sweep expired auth-cache entries so the Map cannot grow unbounded.
const authCacheSweeper = setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of authCache) {
    if (now - entry.cachedAt >= AUTH_CACHE_TTL_MS) {
      authCache.delete(key)
    }
  }
}, AUTH_CACHE_SWEEP_INTERVAL_MS)
authCacheSweeper.unref()

httpServer.listen(PORT, () => {
  log('info', 'server.listening', {
    port: PORT,
    socketioPath: '/',
    authEndpoint: AUTH_ENDPOINT,
    recentEventsLimit: RECENT_EVENTS_LIMIT,
  })
})

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

let shuttingDown = false

function shutdown(signal: string): void {
  if (shuttingDown) return
  shuttingDown = true
  log('info', 'server.shutdown_begin', { signal, sessions: stateStore.size })
  clearInterval(authCacheSweeper)
  io.close(() => {
    log('info', 'server.shutdown_complete')
    process.exit(0)
  })
  setTimeout(() => {
    log('warn', 'server.shutdown_forced')
    process.exit(0)
  }, SHUTDOWN_FORCE_EXIT_MS).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
