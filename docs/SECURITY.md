# Security

Threat model and controls of the English–Polish Learning Platform. Sources of
truth: `src/lib/auth/*`, `src/lib/api-utils.ts`, `src/lib/security/rate-limit.ts`,
`src/middleware.ts`, `src/app/api/internal/realtime-auth/route.ts`.

## 1. Assets & actors

| Asset | Value | Primary threat |
| --- | --- | --- |
| Student private tokens | full account access to one student's data | URL leakage, brute force |
| Student learning data | privacy (minors plausible) | cross-student access, over-broad exports |
| Teacher accounts | full classroom control | credential stuffing, CSRF |
| Master vocabulary | reproducible but licensed | uncontrolled redistribution (export API is auth-gated) |
| `INTERNAL_API_SECRET` | service impersonation | secret sprawl |
| Answer keys | assessment integrity | cheating by reading keys client-side |

## 2. Student token model (accountless auth)

- No passwords for students. The credential is a **32-byte CSPRNG token,
  base64url** (~192 bits entropy); DB stores **only SHA-256** plus a 4-char
  hint for teacher-side identification (`src/lib/auth/student.ts`,
  `tokens.ts`).
- The token lives in the URL **fragment** (`/#/s/<token>`): fragments are never
  sent to the server, never logged, absent from Referer headers. API calls move
  it to `Authorization: Bearer <token>`.
- Lifecycle: teacher shows the URL **once**; regenerate (invalidates the old
  hash) and revoke are one click; deactivation blocks the token immediately.
- Secondary `StudentSessionToken`s are minted by activity-link bootstrap, so a
  shared activity link never exposes the master token; separately revocable,
  optionally expiring.
- Brute force is bounded by entropy + the `student:token` rate-limit class
  (30/min/IP) on the public link endpoints.

## 3. Teacher sessions

- Opaque session tokens in an **httpOnly, SameSite=Lax** cookie; DB stores the
  SHA-256; sessions carry expiry, revocation, UA/IP metadata.
- `POST /auth/logout` and `change-password` revoke session rows (password
  change revokes **all** other sessions).
- Passwords: **scrypt** with per-user salt (`src/lib/auth/password.ts`);
  minimum length 8 enforced client- and server-side.
- No self-signup: accounts are provisioned by seed script/admin (deliberate).

## 4. CSRF defense

Cookie-based teacher endpoints require **both** the session cookie and
`X-Requested-With: XMLHttpRequest` on every mutating method
(`assertCsrfHeader` in `api-utils.ts`). Cross-site form posts cannot set custom
headers, so they fail with `403 CSRF`. SameSite=Lax is the second layer.
Student endpoints are immune-by-design (bearer header, not cookies).

## 5. Rate limits (sliding window, per class per IP)

Implementation: in-memory (`src/lib/security/rate-limit.ts`) — single-node
assumption; swap the Map for Redis to scale out.

| Class | Limit | Protects |
| --- | --- | --- |
| `auth:login` | 10 / min | password brute force |
| `student:token` | 30 / min | private-URL / activity-link guessing |
| `student:api` | 240 / min | student API abuse |
| `teacher:api` | 600 / min | teacher API abuse |
| `export:api` | 12 / min | bulk data extraction |
| `import:api` | 6 / min | import spam |

429 responses carry `retryAfterSec`. Behind Caddy, client IP comes from
`X-Forwarded-For` (first hop).

## 6. Security headers (all responses, `src/middleware.ts`)

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | `default-src 'self'`; scripts/styles self + inline/eval (Next runtime); `connect-src` allows ws/wss for the mirror; `frame-ancestors 'none'`; `base-uri 'self'`; `form-action 'self'` |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-DNS-Prefetch-Control` | `off` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), display-capture=()` — codifies the no-media-capture stance |
| `Strict-Transport-Security` | prod only: `max-age=63072000; includeSubDomains; preload` (also enforced at the edge in `deploy/Caddyfile`) |

## 7. Object-level authorization

- Every student `:id` route resolves the resource **then** calls
  `assertStudentOwnership(resourceStudentId, ctx.studentId)` → `403 FORBIDDEN`
  on mismatch (sessions, mirrors, answers, events, completion).
- Session/tokens validate the pair, not just the student — a valid token for
  student A cannot mirror session B (`kind:"mirror"` auth round-trip).
- Teacher endpoints authorize via the session cookie guard; teacher resources
  (sets/activities) are scoped by `teacherId` on query.
- Internal endpoint: requires `x-internal-secret`; verdicts carry ids only, and
  the realtime service fail-closes if the app is unreachable.

## 8. Answer-key secrecy (assessment integrity)

Items and answer keys are built server-side; keys (`correctOptionId`, memory
pairing, accepted fill-blank strings) are stored on the session row and **never
serialized** to students, previews, or the mirror. Feedback reveals the correct
answer only *after* submission of that item. `docs/ACTIVITY-ARCHITECTURE.md` §3.

## 9. Secrets handling

| Secret | Where | Rules |
| --- | --- | --- |
| `DATABASE_URL` (with password) | host `.env` (600) / compose env | never in images; never logged by the app |
| `INTERNAL_API_SECRET` | shared by app + realtime containers | rotate via compose env restart; realtime logs only sha256 token fingerprints |
| `SEED_TEACHER_PASSWORD` | seed-time only | change after first login (deploy checklist); re-seeding never overwrites |
| backups | `backups/` 0700, files 0600 | contain PII → encrypted/off-host storage (`docs/BACKUPS.md` §3) |

What is deliberately **not** stored: raw student tokens (hash only), raw
teacher session tokens (hash only), plaintext passwords.

## 10. Residual risks & out of scope

- **No 2FA** for teachers (documented spec exclusion); compensations: scrypt +
  rate limiting + revocable sessions.
- **In-memory rate limiting** resets on restart and is per-node — acceptable for
  the single-node target; see the Redis swap note.
- **CSP allows `unsafe-inline`/`unsafe-eval`** for scripts (Next.js runtime
  reality) — XSS containment relies on React escaping + no `dangerouslySetInnerHTML`
  with user data.
- **No account lockout emails / password reset flow** (single-teacher model);
  password change is authenticated-only.
- **Realtime service** trusts the internal network segment (no TLS internally);
  the public path is Caddy-terminated TLS.
- Audio/pronunciation capture is out of scope per spec §50 — and `Permissions-Policy`
  blocks the relevant browser APIs regardless.
