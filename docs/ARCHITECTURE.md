# Architecture

```
 Elder (light, large-type PWA)     Caregiver (dark console)     Trusted contact (light)     Admin (dark ops console)
                 \                         |                            |                         /
                  └──────────── Next.js 14 App Router frontend (frontend/) ─────────────────────┘
                                  │ REST /api/v1 (JWT)        │ Socket.IO (JWT, consent-filtered rooms)
                                  ▼                           ▼
                        Express + TypeScript backend (backend/)
       ┌──────────────┬───────────────┬───────────────┬─────────────────┬────────────────┐
       │ services     │ jobs          │ realtime       │ integrations     │ Prisma         │
       │ alert state  │ escalation 5s │ rooms: care,   │ ThingSpeak poll  │ PostgreSQL     │
       │ machine,     │ delivery 5s   │ contacts,      │ SMS (mock/Exotel)│ (Neon or any   │
       │ consent, ... │ telemetry 20s │ vitals         │ voice (mock NLU) │  Postgres 14+) │
       └──────────────┴───────────────┴───────────────┴─────────────────┴────────────────┘
                                  ▲ polls feeds.json (read key)
                         ThingSpeak channel ◀── /update (write key) ── ESP8266 wearable (firmware/)
                                                                         └── SIM900A local SMS fallback
```

## Repository layout

| Path | Contents |
|---|---|
| `frontend/` | Next.js app: `src/app/<role>/…` pages, `src/components`, `src/lib/api` (typed REST client), `src/lib/realtime` |
| `backend/` | `src/routes/v1` → `controllers` → `services`; `src/domain/alertStateMachine.ts`; `src/jobs`; `src/realtime/socket.ts`; `src/integrations/{thingspeak,sms,voice}`; `prisma/` schema, migrations, demo seed |
| `ml/` | Personal-baseline ML: research pipeline (generator, notebooks, trained GRU, safety rules, results) and `ml/service`, the private FastAPI detector the backend calls. See [ML_BASELINE.md](ML_BASELINE.md) |
| `firmware/` | PlatformIO ESP8266 project, with pure logic in `lib/gca_core` |
| `docs/` | This documentation. `docs/archive/` holds the original design specifications; `docs/reference/` holds the redacted hardware document. |
| `loadtest/` | k6 script for staging load tests |
| `.github/workflows/ci.yml` | CI for all three projects |

## Key design decisions

- **The backend owns all safety logic.** Every permission is enforced server-side (`access.service.ts`); the frontend's role routing is UX only.
- **Persistent deadlines instead of timers.** Escalation and delivery workers scan for due rows and claim them with conditional updates. They are safe to run on several instances and safe across restarts (see [SMS_AND_ESCALATION.md](SMS_AND_ESCALATION.md)).
- **Truthful state.** Simulated telemetry and SMS are labelled. Delivery states only reflect what the provider confirmed. Device freshness comes from the timestamp of the newest reading. Admin health comes from live checks and recorded outcomes.
- **Consent applies to every path.** REST endpoints, Socket.IO rooms and report contents all apply the same rules (`alertView.ts`, `report.service.ts → allowedReportTypes`).
- **Telemetry ingestion is idempotent.** A reading is unique per `(device, ThingSpeak entry_id)`. A fall alert is unique per `(device, event sequence)`. A newer reading always wins over an older one.

## Roles and data access

| Data | Elder (self) | Caregiver (linked) | Trusted contact (linked) | Admin |
|---|---|---|---|---|
| Emergency / critical alerts, escalation, own SMS deliveries | ✓ | ✓ | ✓ (sensor snapshot only with HEART_RATE consent) | ✗ |
| Warning / info alerts | ✓ | ✓ | ✗ | ✗ |
| Vitals (REST + realtime) | ✓ | ✓ | HEART_RATE consent | ✗ |
| Medication | ✓ (confirm own doses) | ✓ manage | MEDICATION consent (read) | ✗ |
| Reports | ✓ | ✓ | alert/fall/connectivity always; vitals and medication by consent | ✗ |
| Medical history, care notes | history | ✓ | ✗ | ✗ |
| Accounts, relationships (link/deactivate), devices (register/assign), health, audit | ✗ | own devices | ✗ | ✓ (names and identifiers only) |

## Realtime

Socket.IO authenticates with the access token on every (re)connect and is disconnected when the token expires; the client refreshes the token and reconnects. Rooms:

- `user:<id>`
- `elder:<id>:care` — the elder and caregivers
- `elder:<id>:contacts` — trusted contacts
- `elder:<id>:vitals` — trusted contacts who hold HEART_RATE consent

A consent change or relationship change calls `refreshUserRooms`, so access is revoked immediately. Events only trigger REST refreshes, and every screen still loads over REST, so missing a realtime event does not leave the screen wrong — it only delays the update. The UI shows *Live / Reconnecting / Offline*.

## Scaling path (not yet load-tested beyond one local instance)

1. **Several API instances.** Add a shared Socket.IO adapter (`@socket.io/redis-adapter`, or the Postgres adapter) so that emits reach sockets connected to other instances. Also move `express-rate-limit` to a shared store. Jobs are already multi-instance safe; set `RUN_BACKGROUND_JOBS=false` on HTTP-only instances to cut redundant polling.
2. **Database.** Use Neon's pooled connection string (`-pooler` host). Add `connection_limit` to `DATABASE_URL` sized to the instance count. Migrations use the direct, non-pooled URL.
3. **Telemetry polling.** Each instance polls every device. For many devices, run polling on one worker instance, or shard devices across workers.
4. **Data growth.** `telemetry_readings` grows by about 4,300 rows per device per day. Add a retention job (for example, keep 90 days of raw readings) before onboarding many devices.

Measured so far: see [TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md#load-test).
