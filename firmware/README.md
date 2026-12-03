# GCA wearable firmware

PlatformIO project (Arduino framework) for the LoLin NodeMCU V3 (ESP8266) wearable: MPU6500 fall detection, MAX30100 heart rate / SpO₂, piezo buzzer, mute button, ThingSpeak upload and a bounded SIM900A SMS fallback.

> Prototype, not a medical device. The fall rule is a simple acceleration threshold that has not been clinically validated, and it will miss some falls and flag some non-falls.

Step-by-step setup (wiring, keys, flashing, verification) is in [`docs/FIRMWARE_SETUP.md`](../docs/FIRMWARE_SETUP.md). The ThingSpeak channel setup is in [`docs/THINGSPEAK_SETUP.md`](../docs/THINGSPEAK_SETUP.md).

## Layout

| Path | Purpose |
|---|---|
| `platformio.ini` | Board/platform pins (`espressif8266@4.2.1`, `nodemcuv2`), library versions, test environment |
| `src/main.cpp` | Hardware glue: sensors, Wi-Fi, ThingSpeak, buzzer, button, GSM |
| `include/config.h` | Non-secret tunables: pins, thresholds, timings |
| `include/secrets.example.h` | Template for `include/secrets.h` (git-ignored) |
| `lib/gca_core/` | Hardware-independent logic, unit-tested on the host: `FallDetector.h`, `FallEvent.h` (fallback policy), `Sim900Sms.h` (non-blocking AT driver) |
| `test/test_logic/` | Unity tests using synthetic accelerometer samples and a scripted fake modem |

## Commands

```bash
pip install platformio                 # once
cp include/secrets.example.h include/secrets.h   # then edit
pio run -e nodemcuv2                   # build
pio run -e nodemcuv2 -t upload         # flash over USB
pio device monitor -b 115200           # serial diagnostics
pio test -e native                     # host logic tests (needs gcc/g++)
pio run -e nodemcuv2_no_pulse          # build without the MAX30100 driver
```

Without `include/secrets.h` the firmware still compiles, using placeholders, and logs a warning on boot. CI builds it this way.

## Behaviour

**Fall event.** The firmware samples the accelerometer at 100 Hz at ±8 g range. When |a| exceeds `FALL_THRESHOLD_G` (2.5 g) it:

- starts an event with a new sequence number, stored in EEPROM so it keeps increasing across reboots;
- sounds the buzzer for `BUZZER_DURATION_MS` (10 s).

Bounces from the same impact don't create more events. The detector re-arms once both of these hold: at least `FALL_MIN_REARM_MS` has passed, and the wearer has been at rest (1 g ± 0.35 g) for `FALL_SETTLE_MS`. A real second fall a few seconds later therefore still counts as a new event. There is no 5-minute suppression window.

**Upload (ThingSpeak, every 20 s).** The upload keeps the original field meanings and adds three fields:

| Field | Meaning |
|---|---|
| field1 | Heart rate (BPM), median of the last few readings (40-180). Omitted when there is no steady reading. |
| field2 | SpO₂ (%), median of the last few readings. Omitted when there is no steady reading. |
| field3 | `1` while a fall event is pending, otherwise `0`. Omitted if the IMU is not working. |
| field4 | Wi-Fi RSSI (dBm). |
| field5 | **new**: sequence number of the pending fall event. |
| field6 | **new**: local SMS fallback status (0 none, 1 modem accepted, 2 failed, 3 sending). |
| field7 | **new**: sensor health bits (bit0 IMU, bit1 pulse oximeter) plus, from 0.6.0, off-wrist (bit2), movement and a signal-quality proxy, packed as one number (`lib/gca_core/BandSignals.h`). Feeds the personal-baseline model. |

When a fall is pending, the next upload goes out as soon as ThingSpeak's 15-second minimum spacing allows. ThingSpeak answers with the new entry id, or `0` if it rejected the update. A positive id for an upload that carried the event counts as **normal path confirmed**.

**Button.** The button only mutes the buzzer. It does not cancel the event, the backend escalation, or a fallback SMS. D3 (GPIO0) is a boot-strap pin, so don't hold the button while powering on.

**SIM900A fallback.** The fallback fires only if the normal path has not been confirmed within `FALLBACK_AFTER_MS` (60 s) of detection. That happens when Wi-Fi is down, ThingSpeak is unreachable, or ThingSpeak keeps rejecting updates. When it fires:

- The firmware sends **one** SMS for that sequence number, to `FALLBACK_SMS_NUMBER`. If the modem returns an error or times out, it makes at most `FALLBACK_MAX_SMS_ATTEMPTS` attempts in total.
- "Accepted" means the modem returned `+CMGS`. Handset delivery is **not** confirmed.
- The event stays latched. When Wi-Fi returns, the upload carries `field3=1`, the sequence number and `field6`. The backend then creates the alert, which is marked as reported late, and records that a local SMS was attempted.
- Once the backend path is confirmed, no SMS is sent, so normal escalation and the fallback never both fire for the same event.

The AT exchange is non-blocking with per-step timeouts, so a missing modem can't freeze fall detection.

## Known limitations (verify on hardware)

- **Not tested on physical hardware.** This firmware has been compiled and its logic unit-tested, but it has **not** been flashed to a board or tested with the real sensors and SIM900A.
- **MAX30100 vs MAX30102.** `oxullo/MAX30100lib` only drives a MAX30100. If a MAX30102 is fitted, build `nodemcuv2_no_pulse`; vitals are then reported as unavailable. A MAX30102 driver is future work.
- **Blind time during uploads.** The HTTP request blocks for roughly 0.2–0.5 s every 20 s, and no sensor samples are taken during it. Uploads use plain HTTP to keep that short. The write key therefore travels unencrypted on the local network.
- **Fallback contact updates.** The fallback number is compiled in. Changing it means re-flashing, and it can't be updated remotely while connectivity is down. Bump `FALLBACK_CONFIG_VERSION` when you change it.
- **Secrets can be extracted.** Anything in `secrets.h` can be read from the flash. Use a channel and Wi-Fi credentials dedicated to this device.
- **What the fallback can't cover:** loss of power, a dead battery, IMU failure, no GSM coverage, an inactive or unfunded SIM, or Wi-Fi and GSM failing at the same time. In each of these cases the event may reach no one. The buzzer is the only local signal.

## Tuning

1. Watch `pio device monitor` and note the `|a|` values during normal activity: sitting down hard, walking, lying down.
2. Raise `FALL_THRESHOLD_G` if everyday movement triggers events, and lower it carefully if test falls onto a mattress are missed.
3. After any change, rebuild and run `pio test -e native`.
