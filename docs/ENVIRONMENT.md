# Environment Variables

Copy `.env.example` → `.env` (dev) or set them in `docker-compose.yml`/
`.env` on the host (prod). Nothing is hardcoded per environment; every var has a
safe default for local development unless marked **required in prod**.

## Database

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `DATABASE_URL` | — (dev example: `file:/abs/path/db/custom.db`) | Prisma (`prisma/schema.prisma`) | Datasource. SQLite (`file:` prefix) in dev; `postgresql://user:pass@host:5432/db` in prod. Relative `file:` paths resolve against `prisma/schema.prisma`, so `file:../db/custom.db` = repo-root `db/custom.db`. `scripts/backup.sh`/`restore.sh`/`verify-restore.sh` switch modes on its prefix. |
| `POSTGRES_USER` | `anglopol` | docker-compose | Postgres superuser name. |
| `POSTGRES_PASSWORD` | — | docker-compose | **Required in prod.** Postgres password; compose refuses to boot without it. |
| `POSTGRES_DB` | `anglopol` | docker-compose | Database name; compose assembles `DATABASE_URL` from the three `POSTGRES_*`. |

## Seeding / demo data

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `SEED_TEACHER_EMAIL` | `teacher@anglopol.local` | `scripts/seed.ts` | Email of the teacher account to create (lowercased). |
| `SEED_TEACHER_PASSWORD` | `AngluPol2024!` | `scripts/seed.ts` | Initial teacher password. **Change it in prod immediately after first login.** |

## Service-to-service security

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `INTERNAL_API_SECRET` | `dev-internal-secret` | `POST /api/internal/realtime-auth`, realtime service | Shared secret for backend-to-backend auth of monitor/student tokens. Generate with `openssl rand -hex 32`. **Required (non-default) in prod**; must be identical in the `app` and `realtime` containers. |

## Learning engine

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `FSRS_REQUEST_RETENTION` | `0.9` | `src/lib/core/fsrs.ts` | Target FSRS-4.5 retention R*; clamped to [0.7, 0.98]. Higher → shorter intervals (more reviews, better recall); lower → longer intervals. Interval formula: `(S/FACTOR)·(R*^(1/DECAY)−1)` days. |

## Operations

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `BACKUP_RETAIN` | `14` | `scripts/backup.sh` | Archives kept per directory (`postgres/`, `sqlite/`, `files/`) before pruning. |
| `BACKUP_ROOT` | `<repo>/backups` | backup/restore/verify scripts | Override the backup tree (e.g. point at a mounted volume). |

## Deployment / gateway

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `SITE_DOMAIN` | `localhost` | `deploy/Caddyfile`, compose | Hostname Caddy serves. A real DNS name ⇒ automatic HTTPS (ACME); `localhost` ⇒ local test mode. |
| `APP_PORT` | `3000` | docker-compose | Host port bound to the app container (useful behind a host firewall / for smoke tests; Caddy talks to `app:3000` internally regardless). |
| `APP_URL` | `http://localhost:3000` (compose: `https://$SITE_DOMAIN`) | seed scripts, client links | Absolute public base URL used when composing student private links `…/#/s/<token>`. Must match what students actually visit. |

## Runtime

| Variable | Default | Used by | Meaning |
| --- | --- | --- | --- |
| `NODE_ENV` | dev default; `production` in the runner image | `next`, `src/middleware.ts` | In production the middleware adds the HSTS header; Next enables prod optimizations. The Dockerfile sets it — don't unset it. |
| `REALTIME_PORT` | `3003` | `mini-services/realtime-service` | socket.io listen port. 3003 is the value the gateway contract expects (`/?XTransformPort=3003`); override only together with the gateway. |
| `NEXT_APP_URL` | `http://127.0.0.1:3000` | realtime service | Where the sidecar POSTs `/api/internal/realtime-auth`. Compose sets `http://app:3000`. |
| `PORT` / `HOSTNAME` | `3000` / `0.0.0.0` | standalone server (`server.js`) | Set by the Dockerfile for the Next standalone HTTP server. |

## Notes

- The `.env` file is read by `next dev`/`next build` and by Prisma CLI
  automatically. The seed scripts and route handlers also read it at runtime
  (bun loads `.env` from the working directory).
- **Secrets in prod:** `POSTGRES_PASSWORD` and `INTERNAL_API_SECRET` live in the
  host `.env` (`chmod 600`); Caddy/systemd variants can use `EnvironmentFile=`.
  Never bake them into images.
- The realtime sidecar logs only SHA-256 token fingerprints — tokens and secrets
  never appear in logs.

## Which processes read what

| Variable | Next.js app | realtime sidecar | pipeline/loader | ops scripts | compose/Caddy |
| --- | --- | --- | --- | --- | --- |
| `DATABASE_URL` | ✅ (Prisma) | — | ✅ | ✅ (mode switch) | assembled for `app` |
| `POSTGRES_*` | — | — | — | — | ✅ |
| `SEED_TEACHER_EMAIL/PASSWORD` | — | — | ✅ (`seed.ts`) | — | passed through |
| `INTERNAL_API_SECRET` | ✅ (`/api/internal/realtime-auth`) | ✅ (auth calls) | — | — | passed through |
| `FSRS_REQUEST_RETENTION` | ✅ (`fsrs.ts`) | — | — | — | passed through |
| `BACKUP_RETAIN` / `BACKUP_ROOT` | — | — | — | ✅ | — |
| `SITE_DOMAIN` / `APP_PORT` / `APP_URL` | ✅ (`APP_URL`) | — | ✅ (links) | — | ✅ |
| `NODE_ENV` / `PORT` / `HOSTNAME` | ✅ | — | — | — | set in image |
| `REALTIME_PORT` / `NEXT_APP_URL` | — | ✅ | — | — | ✅ |

Rule of thumb: anything the **containers** need is declared in
`docker-compose.yml` with a `${VAR:-default}` interpolation from the host
`.env`; anything the **host tooling** needs (pipeline, loaders, backup scripts,
`bun run dev`) reads the same `.env` from the repo root. Keep one `.env` per
environment and diff it against `.env.example` after upgrades
(`diff .env.example .env`) to catch newly introduced variables.
