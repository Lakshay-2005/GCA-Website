# GCA backend

Express + TypeScript API, Socket.IO realtime layer and background workers (escalation, SMS delivery, ThingSpeak polling, medication, device staleness) on PostgreSQL via Prisma. Part of the GCA monorepo: see the [root README](../README.md) and [docs/](../docs/README.md).

```bash
cp .env.example .env            # DATABASE_URL (a development database), JWT secrets
npm ci
npx prisma migrate deploy
npm run prisma:seed             # demo household, development only
npm run dev                     # http://localhost:4000/api/v1/health
```

| Command | Purpose |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Develop / compile / run `dist/src/server.js` |
| `npm run lint` / `npm run typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Vitest (unit + integration). Uses `TEST_DATABASE_URL`, never `.env` |
| `npm run prisma:deploy` | Apply migrations (run once per release, see docs/DATABASE_AND_MIGRATIONS.md) |

Code map:

- `src/routes/v1` → `src/controllers` → `src/services`
- `src/domain/alertStateMachine.ts`
- `src/jobs/` (workers, `runner.ts` heartbeats)
- `src/realtime/socket.ts` (consent-filtered rooms)
- `src/integrations/` (`thingspeak`, `sms`, `voice`, email mock)

Key guides:

- [SMS_AND_ESCALATION.md](../docs/SMS_AND_ESCALATION.md)
- [THINGSPEAK_SETUP.md](../docs/THINGSPEAK_SETUP.md)
- [ENVIRONMENT_CONFIGURATION.md](../docs/ENVIRONMENT_CONFIGURATION.md)
- [SECURITY_AND_PRIVACY.md](../docs/SECURITY_AND_PRIVACY.md)
