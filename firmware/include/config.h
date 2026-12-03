#pragma once
// GCA wearable configuration (non-secret). Secrets live in include/secrets.h (git-ignored).
// Pins match the original prototype wiring (docs/reference/Hardware-Integration-redacted.docx).

#ifndef GCA_FW_VERSION
#define GCA_FW_VERSION "0.2.0"
#endif

// ── Pins (LoLin NodeMCU V3) ───────────────────────────────────────────────
#define PIN_BUZZER D5
// D3 is GPIO0, a boot-strap pin: the button must NOT be held while powering on,
// or the ESP8266 enters flash mode. Kept to match the existing hardware.
#define PIN_BUTTON D3
#define PIN_SIM_RX D6  // ESP RX  <- SIM900A TX
#define PIN_SIM_TX D7  // ESP TX  -> SIM900A RX (use a level shifter / divider: SIM900A is 5 V on some boards)
#define PIN_I2C_SDA D2
#define PIN_I2C_SCL D1

// ── IMU (MPU6500; MPU6050 also accepted) ─────────────────────────────────
#define IMU_I2C_ADDR 0x68
// ±2 g full scale, exactly like the original prototype sketch (the behaviour in the demo video).
// Each axis saturates at 2 g, so a sharp tap along one axis tops out near sqrt(2^2 + 1^2) = 2.24 g
// and never reaches the 2.5 g threshold, while a real shake or fall moving several axes does.
#define IMU_ACCEL_FS_BITS 0x00  // ACCEL_CONFIG[4:3] = 0 -> ±2 g
#define IMU_LSB_PER_G 16384.0f
#define IMU_SAMPLE_INTERVAL_MS 50  // the original loop sampled about every 50 ms
// No extra low-pass (power-on default, as in the original sketch).
#define IMU_DLPF_BITS 0x00

// ── Fall detection (prototype threshold rule — tune on real hardware) ────
#define FALL_THRESHOLD_G 2.5f     // resultant |a| above this starts an event
#define FALL_MIN_REARM_MS 3000    // same impact for at least this long
#define FALL_SETTLE_BAND_G 0.35f  // "at rest" = 1 g ± this
#define FALL_SETTLE_MS 1500       // must be at rest this long before re-arming
#define FALL_MIN_ABOVE_MS 0       // one sample above the threshold is a fall (original behaviour)

// ── Pulse oximeter ───────────────────────────────────────────────────────
// MAX30100 is supported via oxullo/MAX30100lib. A MAX30102 needs a different
// driver; build with -D GCA_PULSE_SENSOR_NONE to report vitals as unavailable.
#define POX_IR_LED_CURRENT MAX30100_LED_CURR_7_6MA

// Readings are median-filtered; values outside these ranges are treated as "no reading".
#define POX_HR_MIN 40
#define POX_HR_MAX 180
#define POX_SPO2_MIN 70
#define POX_SPO2_MAX 100
#define POX_MIN_SAMPLES 3        // plausible readings (1 per second) needed before a value is reported
#define POX_STALE_MS 10000UL     // no plausible reading for this long -> unavailable (finger removed)

// No valid pulse for this long is reported as "off wrist" (the MAX30100 has no proximity sensor).
#define OFFWRIST_NO_PULSE_MS 60000UL

// ── Buzzer / button ──────────────────────────────────────────────────────
#define BUZZER_DURATION_MS 10000UL  // 10 seconds (the original 100000 was 100 s)
#define BUTTON_DEBOUNCE_MS 50

// ── ThingSpeak ───────────────────────────────────────────────────────────
// Free ThingSpeak accounts accept one update per 15 s per channel; faster
// updates are rejected (response body "0").
#define THINGSPEAK_HOST "api.thingspeak.com"
#define UPLOAD_INTERVAL_MS 20000UL
#define UPLOAD_MIN_SPACING_MS 15500UL  // never faster than ThingSpeak allows, even for a fall
#define HTTP_TIMEOUT_MS 4000
#define WIFI_RETRY_INTERVAL_MS 10000UL

// ── Local GSM fallback ───────────────────────────────────────────────────
// If ThingSpeak has not confirmed an upload carrying a fall event within this
// window, the wearable sends ONE local SMS for that event via the SIM900A.
#define FALLBACK_AFTER_MS 60000UL
// The caregiver is texted on every fall. If the website shows no acknowledgement within this window
// (overridden by the caregiver response time set on the website), the trusted contact is texted too.
#define CAREGIVER_WINDOW_DEFAULT_MS 60000UL
// The caregiver SMS waits for the fall to reach ThingSpeak first (normally 1-3 s), at most this long.
#define SMS_AFTER_UPLOAD_MAX_WAIT_MS 20000UL
#define FALLBACK_MAX_SMS_ATTEMPTS 2
#define SIM_BAUD 9600
#define SIM_CMD_TIMEOUT_MS 5000
#define SIM_PROMPT_TIMEOUT_MS 10000
#define SIM_SEND_TIMEOUT_MS 60000
// Background network check (registration + signal) while no SMS is being sent.
#define SIM_PROBE_INTERVAL_MS 10000UL
// Restart the modem if it has been off the network this long (and not more often than this).
#define SIM_RESTART_AFTER_MS 180000UL
// A fall SMS waits for the network to come back for at most this long, then is tried anyway.
#define SMS_NETWORK_WAIT_MAX_MS 600000UL

// ── Wi-Fi setup portal and remote config ─────────────────────────────────
// Hold the button for this long (while the buzzer is silent) to open the
// "GCA-Setup" Wi-Fi portal. Fall detection keeps running while it is open.
#define PORTAL_HOLD_MS 5000UL
// The portal opens when a 5-15 s hold is RELEASED. A button that stays pressed (latched or stuck)
// therefore never opens it, and a short press only mutes the buzzer.
#define PORTAL_HOLD_MAX_MS 15000UL
#define PORTAL_TIMEOUT_S 300
#define PORTAL_AP_NAME "GCA-Setup"
// Also open the portal automatically if Wi-Fi has never connected this long after boot.
#define PORTAL_AUTO_AFTER_MS 120000UL
// How often the wearable pulls its SMS number / message from the backend.
#define CONFIG_PULL_INTERVAL_MS 300000UL
// TLS handshake on the ESP8266 takes 1-3 s; a sleeping free-tier host can take longer.
#define CONFIG_PULL_TIMEOUT_MS 6000

// ── Diagnostics ──────────────────────────────────────────────────────────
#define STATUS_PRINT_INTERVAL_MS 2000UL
