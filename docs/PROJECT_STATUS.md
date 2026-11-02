# Project status: prototype ↔ website (updated 2026-11-03)

This page records what has been done to connect the physical prototype to the website, what is still open, and how the connection works once the website is deployed.

## 1. Done

### Hardware and firmware
| Item | Status |
|---|---|
| Toolchain (PlatformIO 6.2.0, ESP8266 core) installed; USB cable confirmed to carry data (board on COM4, CH340) | ✅ |
| Firmware **0.3.0** flashed to the prototype (LoLin NodeMCU V3) | ✅ |
| Wi-Fi + upload to the new ThingSpeak channel **3563291** every ~20 s | ✅ Verified on the board |
| Fields 1–7 created on the channel, named as in [THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md) | ✅ |
| MPU6500 and MAX30100 detected once (WHO_AM_I 0x70, "MAX30100 ok"; real HR/SpO₂ arrived in ThingSpeak) | ✅ Once |
| **Wi-Fi setup portal**: hold the button for 5 s (or no Wi-Fi for 2 min after boot), join `GCA-Setup`, open `192.168.4.1` | ✅ Built; fall detection keeps running |
| **Remote config**: the wearable pulls its backup SMS number and text from the backend every 5 min and stores them in flash | ✅ Verified ("config up to date v1") |
| I²C bus recovery, address scan, 0x69 IMU fallback, automatic pulse-sensor retry every 30 s | ✅ |
| Secrets (`firmware/include/secrets.h`) are git-ignored | ✅ |

### Backend and website
| Item | Status |
|---|---|
| `TELEMETRY_MODE=thingspeak`; demo device `GCA-DEMO-0001` assigned to channel 3563291 (with its read key) for the demo elder | ✅ Device shows **ACTIVE** with real data |
| Per-elder **Emergency settings** (Caregiver → Elder → Profile): caregiver response window, trusted-contact window, caregiver SMS text, trusted-contact SMS text, wearable backup SMS number and text | ✅ |
| `GET/PUT /api/v1/elders/:id/emergency-settings` (linked caregiver or admin) | ✅ |
| `GET /api/v1/device-config/:deviceIdentifier` (header `X-Device-Key` = `DEVICE_CONFIG_KEY`, plain-text response) | ✅ |
| Migration `20261103120000_emergency_settings` applied to the Neon database | ✅ |
| CI on PR #2: backend (including integration tests), frontend and firmware all green; merged to `main` | ✅ |

## 2. Still to do

| # | Item | Who | Notes |
|---|---|---|---|
| 1 | **The sensors are not detected** (the I²C scan finds no devices). They worked once, so this is most likely a loose power, GND, SDA or SCL connection to the sensor modules | You / a lab partner | Re-seat or re-solder the 4 wires (VCC→3V3, GND→G, SDA→D2, SCL→D1). The serial log shows `[i2c] devices: 0x57 0x68` when they are fixed |
| 2 | **Deploy the website** (frontend, backend) | Next step | See §3 |
| 3 | **HTTPS in the firmware config pull**: the firmware only accepts `http://` backend URLs today. A hosted backend is HTTPS-only | Code (small) | Use `BearSSL::WiFiClientSecure` for `https://` URLs |
| 4 | Real SMS from the website (Exotel + India DLT template approval) | You (account) | Simulated until then. The SIM900A on the board can already send a real backup SMS |
| 5 | SIM900A test: SIM with credit, no PIN, antenna, a supply rated for 2 A peaks | You | [FIRMWARE_SETUP.md §7](FIRMWARE_SETUP.md#7-physical-acceptance-checklist) |
| 6 | Physical acceptance checklist (tap test, buzzer, button, Wi-Fi drop, escalation timing) | You + board | [FIRMWARE_SETUP.md §7](FIRMWARE_SETUP.md#7-physical-acceptance-checklist) |
| 7 | Admin screen for emergency settings (the API already allows admins) | Code | Optional |
| 8 | Rotate the old leaked Wi-Fi password and the old channel's write key | You | [CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md) |

## 3. How it works after deployment

```
                 every 20 s (HTTP)                       every 20 s (HTTPS, read key)
 Wearable ────────────────────────▶ ThingSpeak ◀──────────────────────────── Backend (Render/Railway)
    │                                channel 3563291                             │  ▲
    │ every 5 min: GET /device-config (HTTPS, X-Device-Key)                      │  │ REST + WebSocket
    └────────────────────────────────────────────────────────────────────────────┘  │
                                                                     Frontend (Vercel) ── browsers / phones
                                               Neon Postgres ◀── Backend (alerts, escalation, settings)
```

- **Readings and falls are unchanged.** The wearable uploads only to ThingSpeak. The hosted backend polls ThingSpeak over the internet, so the wearable and the server do **not** need to be on the same network. Any Wi-Fi with internet access works.
- **Settings from the website**: the wearable calls the backend's public URL directly (`https://<backend-host>`). After deployment, set that URL once: in the `GCA-Setup` portal (Backend URL field), or as `BACKEND_URL` in `secrets.h` and reflash. This needs to-do #3 (HTTPS) first.
- **Escalation** (caregiver → trusted contact → "call 112" marker) runs entirely in the backend from database deadlines, so it keeps working while the browser is closed. The backend must run **always on**: free tiers that sleep stop the ThingSpeak poller and the escalation timers.
- **Wi-Fi changes**: if the network changes, the wearable can't reach anything until it gets new credentials. Hold the button for 5 s and enter the new Wi-Fi in `GCA-Setup`.
- **If Wi-Fi or ThingSpeak is down**: after 60 s without a confirmed upload, the wearable sends one SMS itself through the SIM900A to the backup number set on the website. When it is back online, the website shows the alert as reported late.

### Deployment checklist
1. **Database**: keep the existing Neon project. Run `npx prisma migrate deploy` with the direct (non-pooled) URL.
2. **Backend** (an always-on Render/Railway service, root `backend/`):
   - Build: `npm ci && npx prisma generate && npm run build`. Start: `npm start`.
   - Environment, as in [ENVIRONMENT_CONFIGURATION.md](ENVIRONMENT_CONFIGURATION.md):
     - `NODE_ENV=production`, `DATABASE_URL`, both JWT secrets, `CORS_ORIGIN=https://<frontend>`, `TRUST_PROXY=1`
     - `TELEMETRY_MODE=thingspeak`, `THINGSPEAK_READ_API_KEY`
     - `DEVICE_CONFIG_KEY` (same value as in `secrets.h`)
     - `NOTIFICATION_SMS_PROVIDER=mock` until Exotel is approved
3. **Frontend** (Vercel, root `frontend/`): `NEXT_PUBLIC_API_BASE_URL=https://<backend>/api/v1`, `NEXT_PUBLIC_WS_URL=https://<backend>`.
4. **Wearable**: set the backend URL to `https://<backend>` (portal or `secrets.h`). Serial shows `[cfg] up to date (vN)`.
5. **Smoke test**: log in as the demo caregiver. The device shows *Last poll: OK*. Edit the backup number and the wearable logs `[cfg] applied vN+1` within 5 minutes. Then tap-test a fall.

Full host details: [DEPLOYMENT.md](DEPLOYMENT.md).

## 4. Where the secrets live (never in Git)
| Secret | Location |
|---|---|
| Wi-Fi password, ThingSpeak **write** key, device config key, backend URL, backup number | `firmware/include/secrets.h` (git-ignored) and the board's flash |
| ThingSpeak **read** key, device config key, DB URL, JWT secrets | `backend/.env` locally; the host's environment variables when deployed |
| Per-device read key | Database (`telemetry_sources`), never returned by the API |
