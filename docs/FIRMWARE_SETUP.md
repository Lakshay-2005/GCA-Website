# Firmware setup (PlatformIO)

The firmware project lives in [`firmware/`](../firmware). [`firmware/README.md`](../firmware/README.md) describes its behaviour, ThingSpeak fields and limitations; this page is the hands-on procedure.

## Hardware (from the original prototype; verify against your build)

| Part | Connection |
|---|---|
| LoLin NodeMCU V3 (ESP8266MOD) | Controller |
| MPU6500 (or MPU6050) | I²C: SDA → D2, SCL → D1, 3V3, GND. Address 0x68. |
| MAX30100 | Same I²C bus (D2/D1), 3V3, GND. A MAX30102 needs another driver; see below. |
| SIM900A | SIM900A TX → D6 (ESP RX), SIM900A RX ← D7 (ESP TX), common GND. **Separate supply able to deliver 2 A peaks.** Level-shift the TX line if your board is 5 V. |
| Piezo buzzer | D5 → buzzer (+), GND |
| Push button | D3 → button → GND (internal pull-up). D3 is GPIO0: **do not hold it while powering on**. |
| 18650 cells + DC-DC | Regulated supply. Brown-outs during GSM transmission are a common cause of resets. |

The pins match the original code. They have not been re-verified on the physical board by this work.

## 1. Tooling
1. Install VS Code with the **PlatformIO IDE** extension, or the CLI: `pip install platformio`.
2. Install a USB driver for the board's USB-serial chip (CH340 on most LoLin V3 boards).

## 2. Secrets
```bash
cd firmware
cp include/secrets.example.h include/secrets.h
```
Fill in Wi-Fi, the ThingSpeak **write** key ([THINGSPEAK_SETUP.md](THINGSPEAK_SETUP.md) step 3) and optionally `FALLBACK_SMS_NUMBER`. `secrets.h` is git-ignored. Remember that compiled-in secrets can be read from the chip.

## 3. Build
```bash
pio run -e nodemcuv2              # MAX30100 fitted
pio run -e nodemcuv2_no_pulse     # MAX30102 or no pulse sensor: vitals are reported as unavailable
pio test -e native                # host-side logic tests (needs gcc/g++)
```
Verified in this repository: `nodemcuv2` builds (RAM 37.4%, flash 29.2%), `nodemcuv2_no_pulse` builds, and 11/11 native tests pass. CI repeats this on every push.

## 4. Flash and monitor
```bash
pio run -e nodemcuv2 -t upload    # add --upload-port COM5 if needed
pio device monitor -b 115200
```
Expected boot log:
```
[gca] firmware 0.2.0
[gca] last event seq 0, SMS fallback configured
[imu] WHO_AM_I 0x70, init ok, range +-8g
[pox] MAX30100 ok
[wifi] connecting...
[ts] HTTP 200 entry 41 (event none seq 0)
[status] wifi up rssi -58 | hr 74 spo2 97 | |a| 1.01g | event none
```
No secrets are printed.

## 5. Physical acceptance checklist (not yet performed)
Record the results in [TESTING_AND_ACCEPTANCE.md](TESTING_AND_ACCEPTANCE.md).

1. **IMU at rest** reads |a| ≈ 1.0 g. A sharp tap or drop onto a mattress exceeds 2.5 g and logs `[fall] EVENT seq N`.
2. **Buzzer** sounds for about 10 s. Pressing the button silences it and logs `buzzer muted (event still reported)`.
3. **Upload** shows `field3=1, field5=N` in ThingSpeak, and the app shows one **Possible fall** alert. The caregiver's 60 s countdown starts.
4. **Second fall** after the wearer settles (≈3 s) creates seq N+1 and a second alert.
5. **Held flag**: the same seq uploaded repeatedly does not create additional alerts.
6. **Fallback**: switch the Wi-Fi router off, then trigger a fall. After about 60 s, `[gsm] … sending fallback SMS` appears, followed by `accepted by modem` or `failed`. Exactly one SMS should arrive. Switch Wi-Fi back on: the app shows the alert as reported late, with a fallback-SMS timeline entry.
7. **No modem / no SIM**: the SMS attempt times out, at most 2 attempts are made, and fall detection keeps working throughout.
8. **Pulse sensor**: finger on the sensor gives plausible HR/SpO₂; finger off makes the app show "Not available" (not 0).
9. **Boot with the button held**: the board enters flash mode (expected, because D3 is GPIO0).
10. **Power**: no resets during GSM transmission on battery.

## Troubleshooting
- `[imu] not responding on I2C`: check the SDA/SCL wiring and 3V3. Run an I²C scanner sketch.
- `[imu] unexpected WHO_AM_I 0x..`: the IMU is a different part. Note the value; it may still work after you add it to `initImu()`.
- `[pox] MAX30100 not found`: wiring, or the part is a MAX30102. Use `nodemcuv2_no_pulse`.
- `[ts] HTTP 200 entry 0`: ThingSpeak rejected the update (too frequent, or wrong write key).
- `[ts] HTTP -1`: no connection to ThingSpeak (DNS or Wi-Fi).
- Resets when the SIM900A transmits: the supply can't deliver the current peaks. Use a dedicated 2 A rail and a large capacitor.
