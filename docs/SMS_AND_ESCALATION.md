# Emergency escalation and SMS

The backend owns escalation. All timers are deadlines stored in the database (`alerts.ackDeadlineAt`, `alerts.trustedContactAckDeadlineAt`). Nothing depends on process memory, so a restart or a second backend instance neither loses nor duplicates an escalation.

Code: `backend/src/domain/alertStateMachine.ts`, `backend/src/services/alert.service.ts`, `backend/src/services/delivery.service.ts`, `backend/src/jobs/escalation.job.ts`, `backend/src/jobs/delivery.job.ts`.

## State machine

```
            notify caregivers                     caregiver / trusted-contact ack
DETECTED ─────────────────────▶ NOTIFIED ─────────────────────────────────────────▶ ACKNOWLEDGED
                                   │                                                    ▲
                                   │ ackDeadlineAt reached, unacknowledged              │
                                   ▼                                                    │
                                ESCALATED ──────────────────────────────────────────────┘
                                   │ trustedContactAckDeadlineAt reached, nobody acknowledged
                                   ▼
                       tier = TIER_4_EMERGENCY_SERVICES (marker only: "call 112"; nothing is dialled)

Any open state ──resolve (caregiver)──▶ RESOLVED
Any open state ──false positive (caregiver)──▶ FALSE_POSITIVE
```

- **Acknowledging never resolves.** Only a caregiver can resolve an alert or mark it a false positive.
- **Terminal states never change again.** Late or out-of-order events cannot reopen or regress an alert.
- **Only EMERGENCY alerts escalate automatically.** These are falls (from the device, or reported by voice) and SOS. WARNING and INFORMATIONAL alerts (offline device, missed dose) notify caregivers in-app only.

## Timestamps recorded per alert

| Column | Meaning |
|---|---|
| `detectedAt` | When the source detected it (ThingSpeak entry time for device falls; request time for SOS) |
| `receivedAt` | When the backend stored it. A large gap means it was reported late. |
| `caregiverNotifiedAt` | When the caregiver-notification workflow **started**. The deadline is measured from here. |
| `ackDeadlineAt` | `caregiverNotifiedAt + CAREGIVER_ACK_TIMEOUT_MS` (default **60 000 ms**) |
| `acknowledgedAt` / `acknowledgedByUserId` | Caregiver acknowledgement |
| `trustedContactNotifiedAt` / `trustedContactAckDeadlineAt` | Escalation start / `+ TRUSTED_CONTACT_ESCALATION_TIMEOUT_MS` (default 300 000 ms) |
| `trustedContactAcknowledgedAt` / `…ByUserId` | Trusted-contact acknowledgement (separate from the caregiver's) |
| `resolvedAt` / `resolvedByUserId` | Closure (RESOLVED or FALSE_POSITIVE) |

Every step also writes an `alert_timeline_events` row with the actor. Delivery outcomes are stored in `notification_deliveries`.

## Concurrency guarantees

Every transition is a conditional update of the form `UPDATE … WHERE id = ? AND status IN (…) [AND acknowledgedAt IS NULL AND ackDeadlineAt <= now]`. Only the caller whose update changes exactly one row goes on to act.

- **Ack versus timeout race.** Whichever commits first wins. If the ack wins, nothing escalates. If the escalation wins, the caregiver's ack is still recorded (`ESCALATED → ACKNOWLEDGED`), but trusted contacts who were already notified stay notified. Covered by tests.
- **Several escalation workers or backend instances.** Exactly one wins the claim, so trusted contacts are notified exactly once. Covered by tests.
- **Repeated SOS presses while an alert is open.** These attach to the open alert. A PostgreSQL advisory lock serializes concurrent triggers.
- **Device events.** These are unique per `(deviceId, sourceEventId)`, with ids like `fall-seq:<epoch>:<seq>`. Replays are idempotent, while a new firmware sequence number always creates a new alert. The old 5-minute suppression window is gone. If the firmware counter restarts (a lower seq arrives, e.g. after a flash erase or board swap), the device moves to a new epoch, so a reused number can never be swallowed by an old resolved alert. Assigning a different channel also starts a new epoch. Simulated falls use their own `sim-seq:` id space.
- **Worker cadence.** The escalation worker runs every `ESCALATION_CHECK_INTERVAL_MS` (5 s), so escalation happens 60–65 s after caregiver notification.

## Notification channels and truthful delivery states

| Channel | When | Recorded state |
|---|---|---|
| In-app (inbox + Socket.IO) | Every alert notification | `notifications.status = CREATED`, then `OPENED` when read. A socket emit is not treated as delivery. |
| SMS | EMERGENCY: caregivers at notification time, trusted contacts at escalation | `notification_deliveries.status`, shown below |
| Email | Password reset only. **Simulated**: nothing is sent. | Logged in development only |

Normalized SMS delivery states:

| State | Meaning |
|---|---|
| `QUEUED` | Created; not attempted yet |
| `ATTEMPTED` | Request to the provider in flight. A row stuck here past its lock is retried. |
| `ACCEPTED` | Provider accepted the message. **Not** proof of handset delivery. |
| `DELIVERED` | Provider delivery report confirmed handset delivery (Exotel `DELIVERED_TO_HANDSET`) |
| `RETRYING` | Transient failure; next attempt at `nextAttemptAt` (exponential backoff: 15 s, 30 s, 60 s … capped at 10 min) |
| `FAILED` | Permanent failure, or attempts exhausted (`NOTIFICATION_MAX_ATTEMPTS`, default 3). Also used when the recipient has no valid phone number. |
| `UNKNOWN` | Outcome cannot be confirmed (worker interrupted after the final attempt) |
| `SIMULATED` | `NOTIFICATION_SMS_PROVIDER=mock`. Nothing was sent. |
| `NOT_CONFIGURED` | Provider, credentials or DLT template missing, or `NOTIFICATION_SMS_PROVIDER=none` |

Each delivery has a unique idempotency key: `alert:<id>:<purpose>:<recipient>:SMS`. A failed SMS never deletes or blocks the alert, and escalation continues regardless. Failures appear on the alert timeline, on the alert page and in admin health.

## SMS providers

`NOTIFICATION_SMS_PROVIDER`:
- `mock` (default): development. Logs the attempt and records `SIMULATED`.
- `none`: explicitly disabled. Records `NOT_CONFIGURED`.
- `exotel`: real SMS through Exotel (https://developer.exotel.com/docs/sms-api/overview). The provider is **not yet chosen or contracted**. This adapter is implemented and unit-tested, but it has **not been exercised against a live Exotel account**.

### Exotel configuration

| Variable | Meaning |
|---|---|
| `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN` | API credentials (HTTP Basic). Backend only. |
| `EXOTEL_ACCOUNT_SID` | Account SID |
| `EXOTEL_SUBDOMAIN` | `api.exotel.com` (Singapore cluster) or `api.in.exotel.com` (Mumbai cluster) |
| `EXOTEL_SENDER_ID` | DLT-approved sender header |
| `EXOTEL_DLT_ENTITY_ID` | Your DLT principal entity ID (mandatory for Indian numbers) |
| `EXOTEL_DLT_TEMPLATE_ID_CAREGIVER_ALERT`, `EXOTEL_DLT_TEMPLATE_ID_ESCALATION` | Approved template IDs |
| `PUBLIC_BACKEND_URL` | Public HTTPS URL of the backend, used to build the delivery-report callback |
| `SMS_WEBHOOK_SECRET` | Long random value appended as `?token=` to the callback URL. Required in production with Exotel. |

Requests go to `POST https://<subdomain>/v1/Accounts/<sid>/Sms/send.json` with `From, To, Body, DltEntityId, DltTemplateId, SmsType=transactional, Priority=high, CustomField=<deliveryId>, StatusCallback`.

**Delivery reports.** Exotel posts form-encoded `SmsSid, Status, DetailedStatus, …` to `/api/v1/webhooks/sms/exotel?token=…`.
- Exotel documents no request signature, so authenticity rests on the secret token, compared in constant time. Keep the backend on HTTPS.
- Callbacks are idempotent and monotonic: a late `submitted` never overwrites `DELIVERED`.
- Mapping: `sent` + `DELIVERED_TO_HANDSET` → `DELIVERED`; `sent` + `DELIVERED_TO_OPERATOR` → `ACCEPTED`; `queued`/`sending`/`submitted` → `ACCEPTED`; `failed`/`failed-dnd` → `FAILED`. Subscriber/operator/system failures are retried.
- Message bodies and tokens are never logged.

### DLT templates (India)

Register these two templates with your DLT operator exactly as shown (`{#var#}` = variable). The code in `backend/src/integrations/sms/templates.ts` must stay identical, or Exotel rejects messages with `DLT_TEMPLATE_DOES_NOT_MATCH`.

```
GCA ALERT: {#var#} for {#var#}. Open the GCA app now to acknowledge. Ref {#var#}
GCA ESCALATION: {#var#} for {#var#} was not acknowledged by the caregiver. Open the GCA app or call them. Ref {#var#}
```

Variables: the event label (e.g. "possible fall"), the elder's first name (letters only, at most 30 characters), and an 8-character reference. No vitals or medical details are included.

### Testing SMS safely
- Automated tests never use a real provider: they force `mock` or inject a fake (`setSmsProviderForTests`).
- Load tests must run with `NOTIFICATION_SMS_PROVIDER=mock` or `none`.
- For a first real test, use a staging backend, one consenting test phone number, and the caregiver's *Notify trusted contacts now* button only on a test elder.

## SIM900A device fallback (and how it avoids double escalation)

The wearable has its own GSM modem. The protocol is implemented in `firmware/lib/gca_core/FallEvent.h` and `firmware/src/main.cpp`:

1. A fall creates an event with a persistent sequence number. The event is latched (`field3=1`, `field5=seq`) on every upload.
2. **Normal path.** ThingSpeak returns a positive entry id for an upload carrying the event. The backend then picks it up on its next poll and runs the escalation above. **No SMS is sent by the device.**
3. **Fallback.** If that confirmation hasn't arrived 60 s after detection (Wi-Fi down, ThingSpeak unreachable, uploads rejected), the device sends **one** SMS for that sequence number, with at most 2 attempts in total. It never repeats for the same sequence.
4. When connectivity returns, the latched event is uploaded with `field6` (fallback status). The backend creates the alert (marked as reported late), notes the device's fallback SMS on the timeline, and escalates normally. The caregiver can then see what happened and acknowledge in the app.
5. "Modem accepted" (`+CMGS`) is **not** handset delivery. The firmware never claims delivery.

**Known gap.** Step 2 confirms that ThingSpeak stored the event, not that the backend processed it. If ThingSpeak works but the backend is down, the device sends no SMS. The backend catches up from feed history when it restarts (up to `THINGSPEAK_FETCH_RESULTS` entries, about 33 minutes at 20 s spacing). A direct authenticated device→backend acknowledgement would close this gap. It is not implemented because it would require putting a long-lived backend credential on an extractable device.

**What no fallback covers:** loss of power, battery or sensor failure, no GSM coverage, a SIM without credit, Wi-Fi and GSM failing at the same time, or nobody answering. GCA does **not** contact emergency services.

## Elder "I'm OK" cancellation

`POST /api/v1/alerts/:alertId/cancel` lets the elder (and only the elder) close their own open **FALL** or **SOS** alert. The alert becomes `CANCELLED` (terminal), so pending escalation stops. Caregivers, and trusted contacts if they had already been notified, receive an informational in-app notice that the elder reported they are OK. Other alert types return 403; a closed alert returns 409.

## Dose skip and snooze

- `POST /api/v1/medications/:id/skip` `{ doseId }`: the elder or a caregiver records a deliberate skip. `SKIPPED` doses never become `MISSED`, so no missed-dose alert is raised; adherence reports count them as not taken.
- `POST /api/v1/medications/:id/snooze` `{ doseId, minutes (5–30, default 10) }`: holds the reminder and re-sends it once when the snooze ends. The snooze is capped at the missed-dose deadline (scheduled time + 1 hour), so it can never postpone the caregiver alert.
