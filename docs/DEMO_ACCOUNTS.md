# Demo accounts (development and demonstrations only)

One linked demo household is created by `backend/prisma/seed.ts`. These are **fictional people** used for local development and capstone demos. They are not real users. The seed refuses to run when `NODE_ENV=production`.

| Role | Name | Login ID | Relationship |
|---|---|---|---|
| Elder | Devendra Mehta | `devendra@gca.test` | Wears wearable `GCA-DEMO-0001`; timezone Asia/Kolkata; voice language Hindi |
| Caregiver | Kavita Rao | `kavita@gca.test` | Devendra's primary caregiver |
| Trusted contact | Aarav Mehta | `aarav@gca.test` | Devendra's son and primary emergency contact. Consent: **medicine shared, heart-rate data not shared** |
| Platform admin | Lakshay Mittal | `lakshay@gca.test` | Administers accounts, relationships and devices. **No access** to Devendra's clinical data |

Seeded data:
- **Wearable.** `GCA-DEMO-0001` uses a placeholder channel (`DEMO-NOT-A-REAL-CHANNEL`) and has no fabricated readings. With `TELEMETRY_MODE=mock` it shows clearly labelled *simulated* readings. With `TELEMETRY_MODE=thingspeak` it shows "Invalid channel" until you assign a real channel ([THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md)).
- **Medicine.** One medicine (Amlodipine 5 mg, 08:00 and 20:00).

## Passwords

Passwords are **never** stored in the repository. Each account has its own randomly generated password, kept in two git-ignored files:

| File | Purpose |
|---|---|
| `local-only/DEMO_CREDENTIALS.md` | Human-readable: login ID, password and login URL |
| `local-only/demo-seed.env` | Read by the seed: `DEMO_PASSWORD_ADMIN`, `DEMO_PASSWORD_CAREGIVER`, `DEMO_PASSWORD_ELDER`, `DEMO_PASSWORD_TRUSTED_CONTACT` |

The seed refuses to run if any of the four is missing or shorter than 12 characters. You can also supply them as environment variables; CI does this with masked throwaway values.

Check that Git ignores them: `git check-ignore -v local-only/DEMO_CREDENTIALS.md local-only/demo-seed.env`.

## Seed / reseed
```bash
cd backend
npx prisma migrate deploy      # schema first
npm run prisma:seed            # idempotent: updates the same rows, never duplicates the household
```
The previous demo accounts (`*@gca.dev`) are **renamed in place** to the new IDs. Their relationships, alerts and history are preserved, the old login IDs stop existing, and every session issued to them is revoked.

Reseeding is safe on a database that is already in use:
- profile fields are only set when the household is first created;
- a real ThingSpeak channel or read key assigned to `GCA-DEMO-0001` is kept;
- readings that older demo seeds invented (no ThingSpeak entry id) are re-labelled as **simulated**, so they never appear as real data.

These behaviours are covered by `backend/tests/integration/seed.test.ts`.

## Reset / regenerate passwords
1. Generate four new random passwords into `local-only/demo-seed.env` and `local-only/DEMO_CREDENTIALS.md`. Use any CSPRNG (for example Python `secrets`, or `openssl rand -base64 24`), and don't echo the values into a shared terminal or chat.
2. Run `npm run prisma:seed` again. It re-hashes the passwords and revokes existing demo sessions.
3. Never copy these passwords into tracked files, issues or screenshots.

To wipe a **local** development database completely, run `npx prisma migrate reset`. It drops everything in `DATABASE_URL`, so check that variable first and never run it against a shared database.

## Status of the shared Neon development database (2026-10-27)
- Both pending migrations were applied after a `pg_dump` backup (`local-only/backups/`).
- The new seed **has not been run on Neon yet**: the automated attempt was blocked by a permission check. Until it runs, the *old* demo logins on Neon still work. Run `cd backend && npm run prisma:seed` (using `.env`, which points at Neon) to migrate them to the new IDs and invalidate the old ones.
- The old shared demo password appears in earlier Git history. It was a development-only value, and it stops working once the seed has run. History was not rewritten.
