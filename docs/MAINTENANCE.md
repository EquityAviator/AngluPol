# Maintenance

Routine operations runbook: what to check, how often, and what to do when
something breaks. Companion docs: `docs/BACKUPS.md` (backup/restore/drill),
`docs/DEPLOY.md` (compose ops), `docs/MIGRATIONS.md` (schema changes).

## 1. Routine schedule

| Cadence | Task | How |
| --- | --- | --- |
| Daily 02:30 | Full backup | cron → `scripts/backup.sh` (`docs/BACKUPS.md` §2) |
| Daily (with backup) | Check manifest grew | `tail -2 backups/MANIFEST.txt` or watch the cron mail |
| Weekly (Sun 03:15) | **Restore drill** | cron → `scripts/verify-restore.sh` — must exit 0 |
| Weekly | Off-site copy check | sync newest dumps off-host; quarterly: run the drill against the off-site copy |
| Weekly | Log/error review | `docker compose logs --since 168h app realtime` — look for `[api] unhandled error`, `auth.api_unreachable`, `mirror.publish_rejected` bursts |
| Monthly | Disk space | `du -sh backups/ pgdata volume`; retention keeps 14 per dir but files grow with the DB |
| Monthly | Session hygiene | review abandoned/paused sessions age (DB query below) |
| Quarterly | Vocabulary refresh | re-run the pipeline (below) |
| Quarterly | Security review | rotate `INTERNAL_API_SECRET`, check teacher list, review rate-limit hit rates in logs |

## 2. Vocabulary refresh & taxonomy growth

```bash
python3 pipeline/run_all.py            # re-acquire + rebuild (or --skip-download)
bun scripts/load-vocabulary.ts         # idempotent upserts by senseKey/lemma/slug
```

- New senses/translations/examples/categories appear; **nothing is deleted** —
  the loader never removes rows.
- Taxonomy growth: new slugs are created on load; existing category ids are
  reused, so historical `SenseCategory` links stay valid.
- To retire bad senses: `qcStatus="FLAGGED"` in the pipeline report, or flip
  `active=false` (selection services exclude inactive senses everywhere).
- Teachers can add vocabulary continuously through the import API
  (`POST /api/teacher/import`, VALIDATE then COMMIT — `docs/API.md`).
- Adding new taxonomy branches: extend `pipeline/taxonomy.py`, re-run, reload;
  or insert Category rows directly (slug unique, 3-level tree).

## 3. Students & teachers

- **Add a student:** Teacher → Students → New student. The private URL
  `/#/s/<token>` is shown **once** — hand it to the student over a channel you
  trust; the DB stores only its SHA-256.
- **Lost/compromised link:** Students → token menu → Regenerate (invalidates the
  old token) — learning states are untouched.
- **Deactivate** rather than delete when a student leaves (keeps data for
  audits); deletion cascades all learning data and is irreversible.
- **Add a teacher:** production has no self-signup by design. Create the first
  account with `SEED_TEACHER_EMAIL`/`SEED_TEACHER_PASSWORD` + `bun scripts/seed.ts`
  (or insert via Prisma). Re-seeding with an existing email never overwrites the
  password — change passwords in the UI (Settings).
- **Teacher lockout:** sessions are revocable rows; clearing
  `TeacherSession` for that teacher (or all) forces re-login everywhere.

## 4. Data hygiene queries

```sql
-- abandoned/paused sessions older than 7 days (candidates for cleanup)
SELECT id, studentId, type, status, startedAt FROM "ActivitySession"
WHERE status IN ('ACTIVE','PAUSED') AND "updatedAt" < now() - interval '7 days';

-- biggest tables (Postgres)
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 10;
```

`LearningEvent` grows fastest; if it needs pruning someday, keep
`ReviewLog`/`StudentSenseState` (the learning truth) and archive the event log
by `createdAt` — dashboards tolerate a truncated event history by design.

## 5. Health endpoints & probes

| Probe | Endpoint | Healthy when |
| --- | --- | --- |
| App liveness | `GET /api` | 200 `{"ok":true,...}` |
| Realtime transport | `GET /?XTransformPort=3003/?EIO=4&transport=polling` | engine.io `open` packet |
| DB | compose healthcheck / `pg_isready "$DATABASE_URL"` | accepting connections |
| TLS | `curl -sI https://<domain>` | valid cert + HSTS header |

## 6. Troubleshooting table

| Symptom / error | Likely cause | Fix |
| --- | --- | --- |
| `401 UNAUTHENTICATED` right after login | cookie not sent (secure/SameSite) or clock skew | check HTTPS in prod, system time; re-login |
| `403 CSRF` from teacher mutations | client omitted `X-Requested-With: XMLHttpRequest` | use the bundled `api-client.ts` (it sets the header) |
| `429 RATE_LIMITED` bursts | limit genuinely hit (login brute force, import spam) | expected behavior; tune `RATE_LIMITS` in `src/lib/security/rate-limit.ts` only with cause |
| `422 FORBIDDEN_EVENT` | client posted `ANSWER_CORRECT/INCORRECT` to the events endpoint | by design — answers go through `/answer` (`docs/EVENTS.md` §6) |
| `409 SESSION_CLOSED` | answering/completing a COMPLETED/ABANDONED session | reload the session; create a new one |
| `409 NOTHING_TO_PRACTICE` | selection produced zero eligible senses | widen scope/level filters, or assign vocabulary first |
| Teacher monitor stuck on "polling (3s)" | realtime service down or `INTERNAL_API_SECRET` mismatch | `docker compose logs realtime`; confirm both containers share the secret; check `/api/internal/realtime-auth` reachability from the sidecar (`auth.api_unreachable` in its logs) |
| `mirror:rejected {stale-version}` in logs | out-of-order publish after reconnect | harmless by design (`docs/REALTIME.md` §4) |
| `auth.api_unreachable` | realtime service can't reach the app (fail-closed) | app crashed/restarting — check `app` logs; recovery is automatic |
| App boots, DB empty (no vocabulary) | `load-vocabulary.ts` never ran against this DB | run it (`docs/INSTALL.md` §4 / `docs/DEPLOY.md` §4) |
| `migrate deploy` fails at boot | provider/lock mismatch or DB down | `docs/MIGRATIONS.md` §3 + §6 |
| Login works, dashboard empty | seeded teacher exists but students/vocab belong to a different DB | confirm `DATABASE_URL`; re-seed |
| Disk filling | `backups/`, dev.log/server.log, pgdata | retention prunes backups automatically; rotate app logs (§7); `docker system prune` for stale images |

## 7. Log rotation

- Dev: `bun run dev` tees to `dev.log`; prod start tees `server.log` — truncate
  with `truncate -s 0 dev.log` or rely on container log rotation:
  compose/caddy/realtime write to the Docker json-file driver — cap it in
  `/etc/docker/daemon.json` (`max-size: "50m"`, `max-file: "5"`).
- `backups/backup.log` and `backups/MANIFEST.txt` grow a few lines per run —
  negligible; archive with the off-site copies.

## 8. Upgrades

1. Read the release notes; note new env vars (`.env.example` is canonical).
2. `bash scripts/backup.sh` and confirm the manifest entry.
3. `docker compose up -d --build` — entrypoint applies migrations, then swaps
   servers.
4. Smoke: `/api`, teacher login, one student session, one monitor join.
5. Roll back = re-deploy the previous image tag **after** restoring the backup
   if a migration made irreversible changes.
