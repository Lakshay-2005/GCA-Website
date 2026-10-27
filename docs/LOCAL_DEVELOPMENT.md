# Local development

Requirements:

- Node.js 22 (CI uses 22; 20+ works)
- npm
- PostgreSQL 14+ — a local install, Docker, or a **separate** Neon development branch
- Optional: Python 3 + PlatformIO for firmware

## 1. Database
Create a development database you are allowed to wipe, for example:
```bash
createdb gca_dev
```
Never point development or tests at a production database.

## 2. Backend
```bash
cd backend
cp .env.example .env           # set DATABASE_URL, JWT secrets
npm ci
npx prisma migrate deploy      # apply all migrations
npm run prisma:seed            # demo household (refuses to run with NODE_ENV=production)
npm run dev                    # http://localhost:4000/api/v1/health
```

## 3. Frontend
```bash
cd frontend
cp .env.example .env.local     # NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1, NEXT_PUBLIC_WS_URL=http://localhost:4000
npm ci
npm run dev                    # http://localhost:3000
```

## Demo household (development only)

| Role | Email | Notes |
|---|---|---|
| Admin | `admin@gca.dev` | Operations console; no clinical data access |
| Caregiver | `caregiver@gca.dev` | Priya Sharma, primary caregiver of Ram |
| Elder | `elder@gca.dev` | Ram Mittal (Asia/Kolkata), Hindi preference |
| Trusted contact | `contact@gca.dev` | Anika Mittal (daughter). MEDICATION consent granted, HEART_RATE withheld. |

The password is `DEMO_SEED_PASSWORD` if you set it; otherwise it is the documented development default printed by the seed (`Password123!`). **Never use these accounts or this password outside local or demo environments.**

The demo wearable `GCA-DEMO-0001` has a placeholder channel and no data:
- With `TELEMETRY_MODE=mock`, it shows **simulated** vitals within about 20 s.
- On the caregiver's device page, *Simulate telemetry → Simulate fall* exercises the full escalation, with simulated SMS.

## Reset / reseed (development only)
```bash
cd backend
npx prisma migrate reset       # DROPS the database named in DATABASE_URL, re-applies migrations, runs the seed
```
`migrate reset` refuses non-interactive use by design. Double-check `DATABASE_URL` before running it. To add the demo data without wiping anything, run `npm run prisma:seed` again (it is idempotent).

## Running the checks locally
```bash
# backend (uses TEST_DATABASE_URL; never your .env database)
cd backend
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/gca_test npx prisma migrate deploy   # with DATABASE_URL set to the same URL
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/gca_test npm test
npm run lint && npm run typecheck && npm run build

# frontend
cd frontend && npm run lint && npm run typecheck && npm test && npm run build

# firmware
cd firmware && pio run -e nodemcuv2 && pio test -e native
```
