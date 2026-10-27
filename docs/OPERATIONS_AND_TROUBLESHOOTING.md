# Operations and troubleshooting

## Where to look first
1. **Admin → System health.** This shows:
   - database round trip;
   - telemetry mode and per-source poll status counts;
   - SMS provider state and its configuration problems;
   - external delivery outcomes over the last 24 h;
   - background job heartbeats for the instance serving the request.
2. **The alert page.** The escalation steps, SMS delivery rows (with provider status and last error) and the timeline.
3. **The device page.** Last poll, poll status and error, and whether the latest reading is simulated.
4. **Backend logs** (pino JSON). Search for `Background job failed`, `Escalation failed`, `Telemetry polling failed`, `Delivery attempt failed`.

## Common problems

| Problem | Check | Fix |
|---|---|---|
| Emergency did not escalate | Alert `ackDeadlineAt`; `escalation` job heartbeat; was it acknowledged? Is it EMERGENCY severity? | Jobs disabled (`RUN_BACKGROUND_JOBS=false` on every instance)? Restart. Legacy alerts created before the migration have no deadline. |
| SMS shows NOT_CONFIGURED | Admin → SMS configuration notes | Set the provider credentials and DLT template IDs; restart |
| SMS stuck at ACCEPTED | Delivery reports need `PUBLIC_BACKEND_URL` + `SMS_WEBHOOK_SECRET`, reachable over HTTPS | Configure them. Without delivery reports, ACCEPTED is the truthful final state. |
| SMS FAILED `DLT_TEMPLATE_DOES_NOT_MATCH` | Template text differs from the DLT registration | Align `integrations/sms/templates.ts` with the registered template |
| Device stuck "No data yet" | Device page poll status | See [THINGSPEAK_SETUP.md §12](THINGSPEAK_SETUP.md#12-troubleshooting) |
| Everything "Stale" at once | ThingSpeak outage or rate limiting (`RATE_LIMITED`) | Wait; consider increasing the poll interval |
| Users logged out unexpectedly | Audit log `auth.refreshTokenReuse` | Possible token theft, or a clock or storage issue. Users sign in again. |
| 429 for everyone | Proxy IP used for rate limits | Set `TRUST_PROXY=1` |
| Realtime "Reconnecting" forever | Backend unreachable, or CORS origin mismatch for the socket | Check `CORS_ORIGIN` and `NEXT_PUBLIC_WS_URL` |
| Medication times off by hours | Elder timezone | Caregiver → elder → Profile → *Timezone (IANA)*, e.g. `Asia/Kolkata` |

## Routine tasks
- **Rotate the JWT secrets:** set new values and restart. All sessions end.
- **Rotate ThingSpeak keys:** see [THINGSPEAK_SETUP.md §13](THINGSPEAK_SETUP.md#13-rotating-keys--if-a-key-leaks).
- **Disable a user:** Admin → Users → Disable. Their sessions are revoked and their sockets disconnected immediately.
- **Back up:** use Neon point-in-time restore or branches, or `pg_dump` for self-hosted PostgreSQL.

## Incident note
GCA is not an emergency service. If the platform is degraded (database down, jobs stopped, SMS failing), caregivers should be told to rely on direct phone contact until it is restored.
