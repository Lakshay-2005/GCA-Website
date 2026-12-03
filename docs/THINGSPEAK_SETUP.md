# ThingSpeak setup (device → ThingSpeak → GCA backend)

This guide connects one GCA wearable to a ThingSpeak channel and connects that channel to the backend, end to end. Follow the steps in order.

```
Wearable (ESP8266) ──WRITE key──▶ ThingSpeak channel ◀──READ key (private only)── GCA backend poller ──▶ dashboards / alerts
```

## Three different values (don't mix them up)

| Value | Looks like | Used by | Secret? |
|---|---|---|---|
| **Channel ID** | A number, e.g. `2734512` | The backend, to know which channel to poll. You enter it when assigning the device. | No. It is an identifier, not a key. |
| **Write API key** | 16 characters, e.g. `ABCD…` | **Only the wearable.** It publishes readings. | **Yes.** Anyone holding it can write fake readings. |
| **Read API key** | 16 characters | **Only the backend**, and only when the channel is **private**. | Yes. Anyone holding it can read the elder's vitals. |

Never put the write key in the backend or the frontend. Never put the read key in the firmware. Neither key ever goes into the frontend or into Git.

## 1. Create or open a ThingSpeak account
1. Go to https://thingspeak.mathworks.com and sign in, or create a free MathWorks account.
2. The free license limits you to **one update every 15 seconds per channel**, about 3 million messages per year, and 4 channels. The firmware uploads every 20 seconds, never faster than every 15.5 seconds, which is roughly 1.6 million messages per device per year.

## 2. Create the channel and fields
1. **Channels → My Channels → New Channel.**
2. Name: e.g. `GCA wearable GCA-0001`. Leave **Make Public** unticked (see step 4).
3. Enable and name the fields **exactly** as shown. Keep the numbers — the backend maps fields by number:

| Field | Name to enter | Meaning | Written by firmware |
|---|---|---|---|
| Field 1 | `Heart Rate` | BPM. Empty when there is no valid reading. | yes |
| Field 2 | `SpO2` | %. Empty when there is no valid reading. | yes |
| Field 3 | `Fall Detected` | `1` while a fall event is pending, otherwise `0` | yes |
| Field 4 | `WiFi RSSI` | dBm | yes |
| Field 5 | `Fall Event Seq` | Sequence number of the pending fall event | yes (GCA firmware ≥ 0.2.0) |
| Field 6 | `Fallback SMS Status` | 0 none, 1 modem accepted, 2 failed, 3 sending | yes (≥ 0.2.0) |
| Field 7 | `Sensor Health` | Packed number. Bit 0 IMU ok, bit 1 pulse oximeter ok (≥ 0.2.0). From **≥ 0.6.0** also: bit 2 off-wrist, bit 3 always 1, bits 4–10 signal-quality proxy 0–100, bits 11–18 movement (0.002 g per step). Decoded in `mapper.ts`; layout in `firmware/lib/gca_core/BandSignals.h` | yes |

Fields 1–4 keep the original prototype's meaning. Fields 5–7 are additions. ThingSpeak **silently drops values for fields that are not enabled**. If field 5 is not enabled, the backend falls back to rising-edge fall detection on field 3, which still works but is less precise.

4. Click **Save Channel**.

## 3. Get the channel ID and keys
- **Channel ID:** shown at the top of the channel page (`Channel ID: 2734512`).
- **API Keys tab:**
  - **Write API Key** goes into the firmware only (step 5).
  - **Read API Keys** go into the backend, and only if the channel is private (step 6).

## 4. Public or private?
- **Private (recommended):** the channel holds an elder's health data. The backend needs the read key.
- **Public:** anyone on the internet can read the vitals. Only acceptable for throwaway test channels. The backend needs no read key.

## 5. Put the write key in the firmware
```bash
cd firmware
cp include/secrets.example.h include/secrets.h   # git-ignored
```
Edit `include/secrets.h`:
```c
#define WIFI_SSID "…"
#define WIFI_PASSWORD "…"
#define THINGSPEAK_WRITE_API_KEY "<write key from step 3>"
#define FALLBACK_SMS_NUMBER "+91XXXXXXXXXX"   // or "" to disable
#define FALLBACK_CONFIG_VERSION 1
```

## 6. Configure the backend
In `backend/.env` locally, or in your host's environment variables:

| Variable | Where | Required | Meaning | Get it from |
|---|---|---|---|---|
| `TELEMETRY_MODE` | backend env | yes | `thingspeak` for real data, `mock` for simulated data | — |
| `THINGSPEAK_BASE_URL` | backend env | no | Default `https://api.thingspeak.com` | — |
| `THINGSPEAK_READ_API_KEY` | backend env | only for a single private channel | Fallback read key used when a device has none of its own | Channel → API Keys → Read API Keys |
| `THINGSPEAK_POLL_INTERVAL_MS` | backend env | no | Poll period, default 20000 (minimum 5000) | — |
| `THINGSPEAK_FETCH_RESULTS` | backend env | no | Entries fetched per poll (default 100) so short outages don't lose a fall entry | — |
| `THINGSPEAK_TIMEOUT_MS` | backend env | no | HTTP timeout, default 10000 | — |
| `DEVICE_STALE_THRESHOLD_MS` | backend env | no | Default 60000: three missed uploads means **stale** | — |
| `DEVICE_OFFLINE_THRESHOLD_MS` | backend env | no | Default 180000: nine missed uploads means **offline** | — |
| Channel ID | entered in the app | yes | Per device | Channel page |
| Per-device read key | entered in the app | for private channels | Stored server-side and never displayed again | Channel → API Keys |

Defaults explained: uploads every 20 s and polls every 20 s give a worst-case display lag of about 40 s. The stale threshold (60 s) tolerates one late or rejected upload. Offline (180 s) avoids flapping on brief Wi-Fi drops.

Restart the backend after changing `.env`.

## 7. Choose the mode
- `TELEMETRY_MODE=mock`: no ThingSpeak calls. Vitals are generated and **labelled "Simulated"** everywhere. No falls are invented; use the device page's *Simulate telemetry* panel to inject one.
- `TELEMETRY_MODE=thingspeak`: real polling. Non-numeric channel IDs (like the demo seed's `DEMO-NOT-A-REAL-CHANNEL`) show `INVALID_CHANNEL` and are never mistaken for a working device.

## 8. Assign the device to the elder
As the caregiver: **Devices → Register device** (identifier such as `GCA-0001`) → open it → **Assign to elder**. Then:
- choose the elder;
- enter the **channel ID** (the number);
- enter the **read key** if the channel is private.

Assigning a different channel resets the ingest baseline.

## 9. Flash and run the firmware
See [FIRMWARE_SETUP.md](FIRMWARE_SETUP.md). In brief: `pio run -e nodemcuv2 -t upload`, then `pio device monitor -b 115200`. You should see `[ts] HTTP 200 entry <n>` about every 20 s.

## 10. Validate the data path
1. **ThingSpeak:** the channel's *Private View* shows new points every ~20 s.
2. **Manual write test (optional, no hardware).** Wait at least 15 s between calls:
   ```bash
   curl "https://api.thingspeak.com/update?api_key=<WRITE_KEY>&field1=72&field2=97&field3=0&field4=-60"
   ```
   The response is an entry id, or `0` if rejected (usually because it was sent too soon).
3. **Backend read test:**
   ```bash
   curl "https://api.thingspeak.com/channels/<CHANNEL_ID>/feeds.json?results=2&api_key=<READ_KEY>"
   ```
   A `-1` response means the channel is private and the read key is wrong or missing.
4. **App:** the device page shows *Last poll: OK* and a fresh *Last telemetry*. The elder home and caregiver dashboard show the readings with a measured-at time.

## 11. Verify freshness, assignment and fall deduplication
- **Freshness:** unplug the wearable. After about 60 s the device shows **Stale**; after about 180 s it shows **Offline**, a *Device offline* alert opens and the elder home says fall detection is unavailable.
- **Assignment:** only the assigned elder's caregiver, the elder, and trusted contacts with HEART_RATE consent see the vitals.
- **Fall deduplication (manual write test):** each step needs at least 15 s spacing.
  1. Write `field3=1&field5=1`. One **Possible fall** emergency appears.
  2. Write `field3=1&field5=1` again. No new alert: this is the same incident.
  3. Write `field3=1&field5=2`. A **new** alert appears: this is a second incident.
  4. With legacy firmware (no field 5), a run of consecutive `1`s is one incident, and `0` → `1` starts a new one.
- **First sync:** when a channel is first connected, an old `field3=1` entry (older than the offline threshold) is ignored rather than paging someone about a historical event.

## 12. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Device page shows `INVALID_CHANNEL` | Channel ID isn't numeric, or the channel doesn't exist | Re-assign with the number from the channel page |
| `AUTH_FAILED` | Private channel with a missing or wrong read key | Re-assign the device with the correct read key, or set `THINGSPEAK_READ_API_KEY` |
| `RATE_LIMITED` | ThingSpeak returned 429 | Increase `THINGSPEAK_POLL_INTERVAL_MS`; check other scripts reading the channel |
| Serial shows `entry 0` | Updates more often than every 15 s, or a wrong write key | Don't lower `UPLOAD_MIN_SPACING_MS`; check the key |
| Readings stay "Not available" | No finger on the sensor, MAX30100 missing, or a MAX30102 is fitted | Check wiring and serial `[pox]` lines; see FIRMWARE_SETUP.md |
| Stale or offline although the device is on | Wi-Fi down, poor RSSI, wrong channel assigned | Serial `[wifi]` lines, the RSSI field, channel ID |
| Fall flag never reaches the app | Field 3 not enabled; IMU failed (`field7` bit 1 clear) | Enable the fields; check `[imu]` serial lines |
| Old fall shows up late | The backend was down and caught up from history | Expected: the alert notes it was reported late |

## 13. Rotating keys / if a key leaks
- **Write key leaked**, for example committed or a device was lost:
  1. Channel → API Keys → **Generate New Write API Key**.
  2. Update `secrets.h` and re-flash. The old key stops working immediately.
  3. Check the channel for injected data.
- **Read key leaked:** generate a new read key, delete the old one, and re-assign the device with the new key (or update `THINGSPEAK_READ_API_KEY`).
- If a key was ever committed to Git, rotating it is mandatory; deleting it from history is not enough.

> **Action for this repository:** the original `Hardware Integration.docx` contained a real-looking ThingSpeak write key, Wi-Fi password and phone number. Only a redacted copy is committed. Rotate that write key and change that Wi-Fi password.
