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
npm run prisma:seed            # demo household; needs local-only/demo-seed.env (see DEMO_ACCOUNTS.md); refuses NODE_ENV=production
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

The seed creates Devendra Mehta (elder), Kavita Rao (caregiver), Aarav Mehta (trusted contact) and Lakshay Mittal (admin), all with `@gca.test` login IDs. See [DEMO_ACCOUNTS.md](DEMO_ACCOUNTS.md).

Passwords are not in the repository. Before seeding, create `local-only/demo-seed.env` with `DEMO_PASSWORD_ADMIN`, `DEMO_PASSWORD_CAREGIVER`, `DEMO_PASSWORD_ELDER` and `DEMO_PASSWORD_TRUSTED_CONTACT` (random, at least 12 characters), and write them down in `local-only/DEMO_CREDENTIALS.md`. Both files are git-ignored.

The demo wearable `GCA-DEMO-0001` has a placeholder channel and no data:
- with `TELEMETRY_MODE=mock` it shows **simulated** vitals within about 20 s;
- *Caregiver → Devices → GCA-DEMO-0001 → Simulate telemetry → Simulate fall* exercises the full escalation, with simulated SMS.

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

## Browser QA (Playwright)
```bash
cd frontend
npx playwright install chromium      # once
npm run qa:visual -- --widths=360,1440
npm run qa:workflows
```
Run these against a **development** database with `TELEMETRY_MODE=mock` and `NOTIFICATION_SMS_PROVIDER=mock`. The visual run logs in many times, so for local QA start the backend with `AUTH_RATE_LIMIT_MAX=1000`. Screenshots go to `local-only/qa/` (git-ignored). See [UI_AND_ROUTES.md](UI_AND_ROUTES.md#browser-qa).
