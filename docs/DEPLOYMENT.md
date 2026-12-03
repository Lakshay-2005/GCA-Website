# Deployment

One repository (`Lakshay-2005/GCA-frontend`, monorepo) with two separately deployed applications. Firmware is flashed to devices, not deployed.

| App | Root directory | Build | Start / output | Health |
|---|---|---|---|---|
| Frontend (Next.js) | `frontend/` | `npm ci && npm run build` | `npm start` (or Vercel's Next.js runtime) | `/login` returns 200 |
| Backend (Express + Socket.IO) | `backend/` | `npm ci && npx prisma generate && npm run build` | `npm start` (`node dist/src/server.js`) | `GET /api/v1/health` (liveness), `GET /api/v1/health/ready` (DB) |

## Current state (verified 2026-10-27)
- No deployment was connected to either GitHub repository: there are no GitHub deployments and no webhooks.
- The Vercel CLI on this machine is logged into a different account with no GCA project.
- **No remote deployment settings were changed.**

## Frontend on Vercel
1. Vercel → Add New → Project → import **`Lakshay-2005/GCA-frontend`**.
2. **Root Directory: `frontend`**. Framework preset: Next.js. Use the default build and install commands.
3. Environment variables (Production and Preview):
   - `NEXT_PUBLIC_API_BASE_URL=https://<backend-host>/api/v1`
   - `NEXT_PUBLIC_WS_URL=https://<backend-host>`
4. Optional: set **Ignored Build Step** to `git diff --quiet HEAD^ HEAD -- frontend/`, so backend-only commits don't redeploy the frontend.
5. Never add backend secrets to the frontend project.

## Backend host
The backend needs a **long-running Node process**: Socket.IO plus the 5–20 s background workers. **Vercel serverless functions are not suitable** for it. Use Render, Railway, Fly.io, a VM, or similar:
- Root directory `backend/`, with the build and start commands from the table above.
- Node 22.
- Environment: everything in [ENVIRONMENT_CONFIGURATION.md](ENVIRONMENT_CONFIGURATION.md). At minimum: `NODE_ENV=production`, `DATABASE_URL` (pooled), the two JWT secrets, `CORS_ORIGIN=https://<frontend-domain>`, `TRUST_PROXY=1`, `TELEMETRY_MODE`, and `NOTIFICATION_SMS_PROVIDER`.
- Health check path: `/api/v1/health/ready`.
- Run one instance until a shared Socket.IO adapter and a shared rate-limit store are added (see [ARCHITECTURE.md](ARCHITECTURE.md#scaling-path-not-yet-load-tested-beyond-one-local-instance)).

## Detector service (optional, shadow mode)
A small private Python service that runs the personal-baseline model ([ML_BASELINE.md](ML_BASELINE.md)). The backend works without it.
- Source: `ml/` (Dockerfile at `ml/Dockerfile`, build context `ml/`). CI builds the image and checks `/healthz`.
- **Render:** New → Web Service → Docker. Root directory `ml`, Dockerfile path `./Dockerfile`. Environment: `ML_SERVICE_TOKEN` (16+ characters). It needs about 350 MB at peak (measured on a 42-day assessment, ~4 s), so a 512 MB instance is tight: watch memory after the first runs. First request after sleep takes ~15 s; the backend timeout allows for it. Health check path `/healthz`.
- **Google Cloud Run** also fits (scales to zero): `gcloud run deploy gca-detector --source ml --memory 1Gi --set-env-vars ML_SERVICE_TOKEN=...`.
- On the **backend**, set `ML_SERVICE_URL=https://<detector-host>` and the same `ML_SERVICE_TOKEN`. The detector job starts on the next deploy. The service refuses every request without the token, but it is not designed to be public.
- Nothing is sent to anyone: findings are stored (`ml_detections`) and shown to caregivers on the Monitoring page.

## Migrations
Run them as a **release step, once per deploy, from one place**, not from every app instance:
```bash
cd backend && DATABASE_URL="<direct non-pooled url>" npx prisma migrate deploy
```
On Render, a "Pre-Deploy Command" running in the backend directory works. See [DATABASE_AND_MIGRATIONS.md](DATABASE_AND_MIGRATIONS.md).

## After the monorepo migration
- Any existing project that pointed at the old separate repositories must be re-linked to `Lakshay-2005/GCA-frontend`, with the correct root directory. As of this migration, none existed.
- `GCA-backend` is now superseded. Its history is preserved inside this repository under `backend/`. Archive or delete it only after confirming everything works (owner action).
- **If you later rename `GCA-frontend` to `gca`:** GitHub redirects git URLs, but verify the Vercel and backend-host Git integrations (re-authorize or re-select the repository if builds stop triggering), the CI badge URLs, and any webhooks.

## Production checklist
- [ ] HTTPS on both domains
- [ ] `NODE_ENV=production`, strong JWT secrets (startup refuses weak ones)
- [ ] `CORS_ORIGIN` exact; `TRUST_PROXY` set
- [ ] Migrations applied once; backup taken first
- [ ] Demo seed **not** run
- [ ] `TELEMETRY_MODE=thingspeak` with real channels assigned ([THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md))
- [ ] SMS provider configured with DLT templates, or deliberately `none` (shown as NOT CONFIGURED); webhook secret set
- [ ] (optional) Detector service healthy and `ML_SERVICE_URL`/`ML_SERVICE_TOKEN` set; wearable flashed with firmware ≥ 0.6.0
- [ ] Admin → System health shows the database OK, telemetry OK and the expected SMS state
