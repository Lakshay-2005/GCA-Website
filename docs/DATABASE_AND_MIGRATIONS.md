# Database and migrations

PostgreSQL via Prisma 5. Schema: `backend/prisma/schema.prisma`. Migrations: `backend/prisma/migrations/`.

| Migration | Summary |
|---|---|
| `20260820124913_m1` | Initial schema |
| `20260821162410_add_user_deleted_at` | Soft-delete for users |
| `20261027120000_escalation_delivery_telemetry_reminders` | Escalation timestamps; `notification_deliveries`; reminders; elder timezone; ThingSpeak ingest state (`lastEntryId`, poll status, per-source read key); telemetry `sourceEntryId` / `simulated`; unique constraints for dose rows, reports, telemetry entries and device events. **Removes duplicate dose and report rows before adding the unique indexes.** Only exact duplicates are removed; the confirmed dose is kept. |
| `20261027130000_device_fall_seq_epoch` | `devices.fallSeqEpoch`: firmware sequence restarts start a new event-id space |

All migrations are additive (new columns are nullable or have defaults). Existing alerts are not given escalation deadlines retroactively, so deploying never triggers a burst of escalations for old alerts.

## Applying migrations safely (production / shared databases)
1. Back up first. On Neon, create a branch or use point-in-time restore.
2. Run **once**, from a single place (CI job, release step or your machine), against the **direct (non-pooled)** URL:
   ```bash
   cd backend
   DATABASE_URL="<direct url>" npx prisma migrate deploy
   ```
3. Then deploy or restart the application instances. App instances never run migrations at startup, which avoids races between instances.
4. Never use `prisma migrate dev` or `migrate reset` against a shared or production database.

> **Neon status (2026-10-27):** both new migrations were applied to the Neon development database (`neondb`) through the direct endpoint, after a `pg_dump` backup saved to the git-ignored `local-only/backups/`. `prisma migrate status` reports the database is up to date. The demo reseed on Neon is still pending; see [DEMO_ACCOUNTS.md](DEMO_ACCOUNTS.md).

## Checking for drift
```bash
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
```
CI runs this after `migrate deploy`.

## Time and timezones
- Every timestamp is stored as UTC `timestamp(3)`.
- Medication `scheduleTimes` are wall-clock `HH:MM` in `elders.timezone` (IANA name, default `Asia/Kolkata`). Dose instants are computed with `utils/timezone.ts`, independent of the server's timezone.
- The UI formats times in the viewer's browser locale.

## Idempotency constraints

| Constraint | Prevents |
|---|---|
| `medication_doses (medicationId, scheduledFor)` | Duplicate dose rows when materialization runs concurrently |
| `telemetry_readings (deviceId, sourceEntryId)` | Re-ingesting the same ThingSpeak entry |
| `alerts (deviceId, sourceEventId)` | Duplicate alerts for one device event |
| `notification_deliveries.idempotencyKey` | Duplicate SMS for one alert/recipient/purpose |
| `reports (elderId, type, periodStart, periodEnd)` | Duplicate reports for the same period |

## Retention (recommended, not automated yet)
- `telemetry_readings`: about 4,300 rows per device per day. Plan a job that deletes raw readings older than, for example, 90 days, after reports are generated.
- `notification_deliveries`: holds masked-in-UI destinations and no message bodies. Keep 1 year.
- `audit_logs`, `alert_timeline_events`: keep (accountability).
