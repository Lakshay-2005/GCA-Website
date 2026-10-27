# Credential rotation

## Current exposure (owner action required)

The original `Hardware Integration.docx` contains a real-looking:
- ThingSpeak **write** API key,
- Wi‑Fi password,
- personal phone number.

The original stays on the owner's machine and is git-ignored. Only a redacted copy is committed (`docs/reference/`). These values were checked by count only:
- never present in Git history;
- not in any current repository file.

**They were not rotated by this work.** No authenticated ThingSpeak session or router access was available. Treat all three as exposed: the document has been shared and stored outside the repository.

| Credential | Where it is used | Rotated? |
|---|---|---|
| ThingSpeak write key | Firmware only: `firmware/include/secrets.h` (`THINGSPEAK_WRITE_API_KEY`) | **No — owner must rotate** |
| Wi‑Fi password | Firmware only: `firmware/include/secrets.h` (`WIFI_PASSWORD`) | **No — owner must change on the router** |
| Phone number in the document | Was the hard-coded SMS recipient in the old sketch. Now `FALLBACK_SMS_NUMBER` in `secrets.h` | Consider exposed. Use a dedicated number where possible. |

## 1. Rotate the ThingSpeak write key
1. Sign in at https://thingspeak.mathworks.com → **Channels → My Channels** → the device's channel → **API Keys**.
2. Under *Write API Key*, click **Generate New Write API Key**. The old key stops working immediately.
3. Put the new key in `firmware/include/secrets.h` (git-ignored, copied from `secrets.example.h`):
   ```c
   #define THINGSPEAK_WRITE_API_KEY "<new key>"
   ```
4. Rebuild and flash: `cd firmware && pio run -e nodemcuv2 -t upload` ([FIRMWARE_SETUP.md](FIRMWARE_SETUP.md)).
5. Verify:
   - the serial monitor shows `[ts] HTTP 200 entry <n>` with n > 0;
   - the channel's *Private View* shows new points;
   - the GCA device page shows *Last poll: OK* and a fresh *Last telemetry*.
6. Optional: with the **old** key, `curl "https://api.thingspeak.com/update?api_key=<OLD>&field4=-1"` must return `0`.
7. Review the channel data for points you didn't send, and clear the channel if needed.

**Read keys.** If a read key was ever shared, generate a new one on the same tab and delete the old one. Then set it in GCA:
- for a single private channel, in the backend environment variable `THINGSPEAK_READ_API_KEY`;
- for one device, by re-assigning it with the new key (Caregiver → Devices → device, or Admin → Devices → Assign).

The backend never needs the write key.

## 2. Change the Wi‑Fi password
1. On the router's admin page, change the Wi‑Fi password. Ideally use a separate SSID or guest network for the wearable.
2. Update `WIFI_SSID` / `WIFI_PASSWORD` in `firmware/include/secrets.h`, then rebuild and flash.
3. Verify: serial shows `[status] wifi up rssi …`, and ThingSpeak receives updates.

## 3. Fallback SMS number
Set `FALLBACK_SMS_NUMBER` in `secrets.h` (international format, or `""` to disable), and bump `FALLBACK_CONFIG_VERSION`. The boot log shows `SMS fallback configured` / `DISABLED` and never prints the number.

## 4. Backend secrets
| Secret | Location | Rotate how | Effect |
|---|---|---|---|
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Backend env | `openssl rand -hex 32` each, then restart | Everyone is signed out |
| `DATABASE_URL` password | Backend env / Neon console | Neon → Roles → reset password; update the env | Restart required |
| `EXOTEL_API_KEY` / `EXOTEL_API_TOKEN` | Backend env | Exotel dashboard → API settings | Restart required |
| `SMS_WEBHOOK_SECRET` | Backend env | New random value, restart | The callback URL changes automatically (it is built from this value) |
| Demo account passwords | `local-only/` | See [DEMO_ACCOUNTS.md](DEMO_ACCOUNTS.md#reset--regenerate-passwords) | Demo sessions revoked |

After any rotation, check Admin → System health (database OK, SMS state as expected) and log in once per role.

## 5. If a secret is committed by mistake
Rotate it first; deleting the commit is not enough. Then remove it from the working tree. Rewrite shared history only after agreeing with everyone who has clones; GitHub caches and forks may still hold it.
