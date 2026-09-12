# Deployment — Production with Docker Compose

This is the supported production path: **PostgreSQL 16 + the Next.js app +
the realtime sidecar + Caddy with automatic HTTPS**, all wired by
`docker-compose.yml`. Single host; scaling notes at the end.

## 0. What you get

```
browser ──HTTPS──▶ caddy:80/443 ──▶ app:3000        (Next.js UI + /api)
                     │  /?XTransformPort=3003
                     └──────────▶ realtime:3003     (socket.io, internal only)
app ──▶ postgres:16-alpine (pgdata volume, healthcheck)
realtime ──▶ app (backend-to-backend auth, shared INTERNAL_API_SECRET)
```

Migrations run automatically on app start (`deploy/entrypoint.sh`:
`pg_isready` wait → `prisma migrate deploy` → `exec bun server.js`).

## 1. Prerequisites

- A host with Docker Engine + the Compose plugin (v2).
- A DNS A/AAAA record pointing to the host (for automatic HTTPS), e.g. `english.example.com`.
- Ports 80 and 443 open.
- The repository (build context must include `src/`, `prisma/`, `public/`,
  `mini-services/realtime-service/`).

## 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` — required keys:

| Key | Meaning |
| --- | --- |
| `POSTGRES_PASSWORD` | DB password (compose refuses to start without it) |
| `INTERNAL_API_SECRET` | app ↔ realtime shared secret: `openssl rand -hex 32` |
| `SITE_DOMAIN` | e.g. `english.example.com` (→ automatic HTTPS). `localhost` for a local TLS-less smoke test |
| `APP_URL` | absolute public URL used in student links, e.g. `https://english.example.com` |
| `SEED_TEACHER_EMAIL` / `SEED_TEACHER_PASSWORD` | optional: first teacher account, created via the seed script below |
| `FSRS_REQUEST_RETENTION` | optional, default `0.9` |
| `APP_PORT` | optional host port for direct app access (default 3000) |

Generate strong values:

```bash
openssl rand -hex 32   # INTERNAL_API_SECRET
openssl rand -base64 24 # POSTGRES_PASSWORD
```

## 3. Build and start

```bash
docker compose up -d --build
docker compose ps          # postgres → healthy, app/realtime/caddy → running
docker compose logs -f app # watch: "postgres is ready" → "migrations up to date" → server start
```

What happens on first boot:

1. `postgres` becomes healthy (`pg_isready` healthcheck).
2. `app` waits for the DB, runs `prisma migrate deploy` (creates the full
   schema from `prisma/migrations/`), then starts the standalone server on :3000.
3. `realtime` starts socket.io on :3003 (not published — only Caddy reaches it).
4. `caddy` serves `SITE_DOMAIN` with **automatic HTTPS**: certificates are
   obtained from Let's Encrypt/ZeroSSL on first request and stored in the
   `caddy_data` volume. HSTS is set at the edge (see `deploy/Caddyfile`).

> ⚠ **Prisma provider note:** the committed schema declares
> `provider = "sqlite"` (dev sandbox). Before the first Postgres boot, switch the
> datasource to `provider = "postgresql"` and regenerate the initial migration
> for Postgres — exact commands in `docs/MIGRATIONS.md` §3. This is a one-time
> release step; the models themselves are already portable.

## 4. Load vocabulary + first teacher

Vocabulary is **not** in the migration — load it once from a machine that has
bun and can reach the database (the host, or `docker compose exec app`-style):

```bash
# from a checkout with .env pointing at the Postgres DB:
bun run vocab:load          # bun scripts/load-vocabulary.ts (idempotent, ~15.6k senses)

# create the first teacher account:
SEED_TEACHER_EMAIL=principal@example.com \
SEED_TEACHER_PASSWORD='a-long-random-password' \
bun scripts/seed.ts         # creates ONLY the teacher if students don't match
```

Alternatively seed demo students too (`bun scripts/seed.ts` creates two students;
`bun scripts/seed-demo.ts` adds sets/assignments). For a clean production start,
create students through the Teacher UI instead — private URLs are generated per
student and shown once.

## 5. First-run checklist

- [ ] `curl -fsS https://<site-domain>/api` → `{"ok":true,…}`
- [ ] Padlock valid (Caddy obtained a certificate; not self-signed) and
      `curl -sI https://<site-domain> | grep -i strict-transport` shows HSTS
- [ ] **Change the seeded teacher password immediately** (Teacher → Settings →
      change password) — the seed default `AngluPol2024!` is public knowledge
- [ ] `INTERNAL_API_SECRET` differs from the dev default `dev-internal-secret`
- [ ] Realtime check: open Teacher → Live Monitor while a student plays →
      badge shows "Live · realtime" (not "polling")
- [ ] Vocabulary present: Teacher → Vocabulary search returns results
- [ ] Backups scheduled on the host (cron from `docs/BACKUPS.md`) and the first
      `scripts/verify-restore.sh` drill PASSED
- [ ] `.env` is `chmod 600` and never committed

## 6. Migrations

- **On deploy:** `deploy/entrypoint.sh` runs `bunx --bun prisma migrate deploy`
  on every container start — idempotent, applies only pending migrations.
- **Authoring new migrations:** never edit the prod DB by hand; create
  migrations in dev (`bun run db:migrate`), commit `prisma/migrations/…`, then
  `docker compose up -d --build app` — see `docs/MIGRATIONS.md`.
- **Backup before migrating:** `bash scripts/backup.sh` (host cron or sidecar)
  — restore procedure in `docs/BACKUPS.md`.

## 7. Operation

```bash
docker compose logs -f app realtime caddy    # tail logs
docker compose restart app                   # restart app only
docker compose up -d --build                 # ship a new version (rebuild + rolling replace)
docker compose exec postgres pg_dump ...     # ad-hoc dump (prefer scripts/backup.sh)
```

Health endpoints: `GET /api` (app liveness), realtime has an engine.io
handshake on `https://<domain>/?XTransformPort=3003/?EIO=4&transport=polling`.

## 8. Scaling notes

- **App:** stateless apart from the in-memory rate limiter — scale
  `docker compose up -d --scale app=2` behind Caddy (`reverse_proxy app:3000`
  already load-balances by service name when multiple replicas resolve), or put
  a real LB in front. Swap the rate-limiter `Map` for Redis when >1 replica.
- **Realtime:** in-memory state per process (by design, req 32). For multiple
  instances use sticky sessions + a shared store, or keep one instance — the
  payload volume (structured JSON state) is tiny.
- **Postgres:** single node is fine for a school-sized deployment; add managed
  backups/PITR if you move to a DBaaS.
- **Static assets:** Caddy `encode zstd gzip` is enabled; add a CDN in front if
  needed.
- **Rate limits** are per-IP in memory; documented in `docs/SECURITY.md`.
