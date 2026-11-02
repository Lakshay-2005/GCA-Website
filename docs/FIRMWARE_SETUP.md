# Firmware setup and physical prototype guide

Project: [`firmware/`](../firmware). [`firmware/README.md`](../firmware/README.md) covers behaviour, ThingSpeak fields and limitations; this page is the hands-on procedure.

> **Compiled ≠ validated.** In this repository the firmware is compiled and its logic is unit-tested on a PC. It has **not** been flashed to a board or tested with the real sensors, buzzer, button or SIM900A. Everything in [§7](#7-physical-acceptance-checklist) is still owed.

## 1. What was verified (2026-10-27)

| Item | Result |
|---|---|
| Tooling | PlatformIO Core 6.2.0 (`pip install platformio==6.2.0`); platform `espressif8266@4.2.1` (Arduino core for ESP8266 3.1.2, xtensa toolchain), installed automatically by PlatformIO |
| `pio run -e nodemcuv2` | SUCCESS — RAM 37.4 %, flash 29.2 %; no warnings from project sources |
| `pio run -e nodemcuv2_no_pulse` | SUCCESS — RAM 37.1 %, flash 28.7 % |
| `pio test -e native` | 11/11 passed (synthetic accelerometer samples, fallback policy, fake SIM900A) |
| CI | Builds both environments and runs the native tests on every push |

## 2. Install the tools
1. Install **VS Code** and the **PlatformIO IDE** extension. Alternatively, install the CLI only: `python -m pip install platformio==6.2.0`.
2. Install the USB-serial driver for your board: most LoLin NodeMCU V3 boards use a **CH340**; some use a CP2102.
3. Host tests also need a C++ compiler on the PATH (`g++`: MinGW on Windows, Xcode tools on macOS, `build-essential` on Linux).
4. The first build downloads the ESP8266 platform, toolchain and `oxullo/MAX30100lib@1.2.1`. These versions are pinned in `platformio.ini`, so later builds are reproducible.

## 3. Choose the build environment for your sensor

| Environment | Use when | Vitals |
|---|---|---|
| `nodemcuv2` | A **MAX30100** pulse oximeter is fitted (the original sketch's library) | Heart rate and SpO₂ via `MAX30100lib` |
| `nodemcuv2_no_pulse` | A **MAX30102** is fitted (a different chip, not supported by this driver), or there is no pulse sensor | Reported as *unavailable* (fields omitted), never as 0 |

How to tell the two chips apart: read the marking on the module or the listing it came from. Many "MAX30100" boards sold online are actually MAX30102. If `nodemcuv2` logs `[pox] MAX30100 not found` with the sensor wired correctly, the chip is probably a MAX30102.

**IMU.** Both environments drive the **MPU6500** directly through its registers, so no MPU6050 library is used. WHO_AM_I values 0x70, 0x68, 0x71 and 0x73 are accepted. The accelerometer is set to ±8 g.

## 4. Wiring (from the original prototype; confirm against your board)

| Part | Connection |
|---|---|
| MPU6500 | SDA → **D2**, SCL → **D1**, 3V3, GND (address 0x68) |
| MAX30100/30102 | Same I²C bus (D2/D1), 3V3, GND |
| SIM900A | SIM900A TX → **D6**, SIM900A RX ← **D7** (level-shift if the module is 5 V), common GND. **Separate 4–5 V supply rated for 2 A peaks**, with a large capacitor (≥ 1000 µF) close to the module |
| Buzzer | **D5** → buzzer +, GND |
| Button | **D3** → button → GND (internal pull-up). D3 is GPIO0: **don't hold the button while powering on** |

## 5. Secrets
```bash
cd firmware
cp include/secrets.example.h include/secrets.h      # git-ignored
```
Fill in `WIFI_SSID`, `WIFI_PASSWORD`, `THINGSPEAK_WRITE_API_KEY` (see [THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md)), and `FALLBACK_SMS_NUMBER` (`""` disables the GSM fallback). Bump `FALLBACK_CONFIG_VERSION` when you change the number.

**Never use the credentials from the original hardware document.** Rotate them first ([CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md)). Anything in `secrets.h` can be extracted from the chip.

Check it is ignored: `git check-ignore -v firmware/include/secrets.h`.

## 6. Build, upload, monitor
```bash
cd firmware
pio run -e nodemcuv2                         # or -e nodemcuv2_no_pulse
pio device list                              # find the port (e.g. COM5, /dev/ttyUSB0)
pio run -e nodemcuv2 -t upload --upload-port COM5
pio device monitor -b 115200 --port COM5
pio test -e native                           # host logic tests
```
In VS Code, use the PlatformIO toolbar: choose the environment (`env:nodemcuv2`), then **Build**, **Upload** and **Monitor**.

Expected boot log (no secrets are ever printed):
```
[gca] firmware 0.2.0
[gca] last event seq 0, SMS fallback configured
[imu] WHO_AM_I 0x70, init ok, range +-8g
[pox] MAX30100 ok
[wifi] connecting...
[ts] HTTP 200 entry 41 (event none seq 0)
[status] wifi up rssi -58 | hr 74 spo2 97 | |a| 1.01g | event none
```

Upload troubleshooting:
- **"Failed to connect" / "Timed out waiting for packet header":** wrong port, a charge-only cable, or a missing driver. Hold FLASH while upload starts on boards without auto-reset.
- **`[gca] WARNING: include/secrets.h missing`:** the secrets file wasn't created, so the firmware is running with placeholders.

## 7. Physical acceptance checklist
Record results in [TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md).

**Sensors, buzzer and button (bench, battery not required)**
1. At rest, `|a|` reads ≈ 1.00 g. Tilting changes the axes, but |a| stays ≈ 1 g.
2. A sharp tap, or dropping the board onto a cushion, exceeds 2.5 g and logs `[fall] EVENT seq N`. Don't test falls on a person.
3. The buzzer sounds for about **10 s** and then stops by itself.
4. Pressing the button during the buzzer logs `buzzer muted (event still reported)`. The event is **not** cancelled.
5. After the board rests for about 3 s, another tap creates **seq N+1**. A held or repeated flag never creates more SMS or alerts for the same seq.
6. Finger on the pulse sensor gives plausible HR/SpO₂ after 10–20 s. Finger off makes the app show "Not available" (not 0).
7. Unplugging the IMU logs `fall detection unavailable`. It re-initializes within about 30 s after reconnecting.

**Wi‑Fi and ThingSpeak**
1. Serial shows `[ts] HTTP 200 entry n` about every 20 s. `entry 0` means rejected (wrong key, or updates too frequent).
2. In ThingSpeak, field1–4 update. After a fall, field3=1, field5=N and field6=0.
3. Turn the router off and on: the device reconnects without rebooting.

**Backend (after assigning the device to the elder with its channel ID)**
1. With `TELEMETRY_MODE=thingspeak`, the device page shows *Last poll: OK*. The elder home shows readings without the "Simulated" label.
2. A tap creates **one** *Possible fall* alert. The caregiver's 60 s countdown starts.
3. Leaving it unacknowledged escalates it to the trusted contact about 65 s later.
4. Re-uploading the same seq creates no new alert. A new seq creates a new one.

**SIM900A fallback (needs a working SIM)**

Prerequisites:
- A SIM with SMS credit, and no SIM PIN (or the PIN removed).
- An antenna attached, and GSM coverage. Note that 2G is being switched off in some regions, and SIM900A modules may be locked to particular bands.
- A supply that handles 2 A bursts. Without it, the module resets during transmission.

Steps:
1. Disable Wi‑Fi (turn off the router or change the SSID), then tap to create a fall.
2. After about 60 s the serial log shows `[gsm] normal path unconfirmed after 60s; sending fallback SMS`, then either `accepted by modem` or `failed: …`.
3. Exactly **one** SMS should arrive at the fallback number. "Accepted by modem" does not prove delivery, so confirm on the phone.
4. Restore Wi‑Fi. The latched event uploads with field6=1. The app shows the alert as reported late, with a *wearable reports its local GSM fallback SMS* timeline entry.
5. Without a SIM or modem, the attempt times out, at most 2 attempts are made, and fall detection keeps working throughout.

**Power**
1. On the 18650 battery with the DC-DC converter, there are no resets during Wi‑Fi uploads or GSM transmission.
2. Measure the battery life you get; it hasn't been characterised.

## 8. Known limitations
- The threshold fall rule is a prototype and is not clinically validated. Tune it per [firmware/README.md](../firmware/README.md#tuning).
- Sensors aren't sampled during each 0.2–0.5 s HTTP upload.
- A MAX30102 isn't supported yet (`nodemcuv2_no_pulse` reports vitals as unavailable).
- ThingSpeak acceptance is used as "the normal path is working". If ThingSpeak works but the backend is down, no SMS fallback is sent; the backend catches up from feed history when it is back.
- These failures defeat every path: no power, a broken IMU, no GSM coverage or credit, or Wi‑Fi and GSM both down. GCA never contacts emergency services.

## 9. Wi-Fi setup portal and website-managed config (firmware ≥ 0.3.0)
- **Change Wi-Fi without reflashing:** with the buzzer silent, hold the button for **5 s**. If the board has never connected 2 minutes after boot, the portal also opens by itself. On your phone, join the Wi-Fi network **`GCA-Setup`** and open `192.168.4.1`. Pick the new network and enter its password. You can also set the **Backend URL** (`http://<laptop-ip>:4000`) and the **Device ID** there. The portal closes after 5 minutes. Fall detection and the GSM fallback keep running while it is open. Don't hold the button while powering on, because D3 is GPIO0.
- **Backup SMS number and text from the website:** as the caregiver or an admin, open **Elder → Profile → Emergency settings**. The wearable pulls `GET /api/v1/device-config/<device-id>` every 5 minutes, sending the `X-Device-Key` header, which must equal `DEVICE_CONFIG_KEY` in `backend/.env` and in `secrets.h`. It writes the config to flash only when the version changes, and keeps its last config (or the `secrets.h` values) when the backend can't be reached.
- The same card sets the caregiver and trusted-contact response windows, and the SMS wording for each (placeholders `{elder}`, `{event}`, `{ref}`). With Exotel, India's DLT rules require custom text to match a registered template.
- The wearable must be able to reach the backend URL. For a local demo, the laptop running the backend must be on the same Wi-Fi as the wearable.
