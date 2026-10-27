// GCA wearable firmware (ESP8266 / LoLin NodeMCU V3).
// Behaviour and limits are documented in firmware/README.md and docs/FIRMWARE_SETUP.md.

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <EEPROM.h>
#include <SoftwareSerial.h>
#include <Wire.h>

#include "config.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
// CI / first build: placeholders only. The device will not connect until secrets.h exists.
#include "secrets.example.h"
#define GCA_USING_EXAMPLE_SECRETS 1
#endif

#ifndef GCA_PULSE_SENSOR_NONE
#include <MAX30100_PulseOximeter.h>
#endif

#include "FallDetector.h"
#include "FallEvent.h"
#include "Sim900Sms.h"

using namespace gca;

// ── Hardware objects ─────────────────────────────────────────────────────
SoftwareSerial simSerial(PIN_SIM_RX, PIN_SIM_TX);

class SoftSerialStream : public ByteStream {
 public:
  explicit SoftSerialStream(SoftwareSerial& s) : s_(s) {}
  int available() override { return s_.available(); }
  int read() override { return s_.read(); }
  void write(const char* str) override { s_.print(str); }
  void writeByte(uint8_t b) override { s_.write(b); }

 private:
  SoftwareSerial& s_;
};
SoftSerialStream simStream(simSerial);
Sim900Sms sms(simStream, {SIM_CMD_TIMEOUT_MS, SIM_PROMPT_TIMEOUT_MS, SIM_SEND_TIMEOUT_MS});

#ifndef GCA_PULSE_SENSOR_NONE
PulseOximeter pox;
#endif

FallDetector detector({FALL_THRESHOLD_G, FALL_MIN_REARM_MS, FALL_SETTLE_BAND_G, FALL_SETTLE_MS});
FallEvent event;
const FallbackPolicy fallbackPolicy{FALLBACK_AFTER_MS, FALLBACK_MAX_SMS_ATTEMPTS, sizeof(FALLBACK_SMS_NUMBER) > 1};

// ── State ────────────────────────────────────────────────────────────────
bool imuOk = false;
bool poxOk = false;
uint32_t lastImuSampleMs = 0;
uint32_t lastImuInitAttemptMs = 0;
float lastMagnitudeG = 0;

uint32_t lastUploadMs = 0;
bool everUploaded = false;
uint32_t lastWifiAttemptMs = 0;

bool buzzerOn = false;
uint32_t buzzerStartMs = 0;
bool buttonStable = true;  // INPUT_PULLUP: HIGH = released
bool buttonLastRead = true;
uint32_t buttonChangedMs = 0;

uint32_t lastStatusMs = 0;

// ── Persistent event sequence (survives reboots so backend dedupe stays correct) ──
const uint32_t EEPROM_MAGIC = 0x47434131;  // "GCA1"
uint32_t lastSeq = 0;

void loadSeq() {
  EEPROM.begin(16);
  uint32_t magic = 0;
  EEPROM.get(0, magic);
  if (magic == EEPROM_MAGIC) EEPROM.get(4, lastSeq);
  else lastSeq = 0;
}

void saveSeq() {
  EEPROM.put(0, EEPROM_MAGIC);
  EEPROM.put(4, lastSeq);
  EEPROM.commit();
}

// ── IMU (raw registers; works for MPU6500 and MPU6050) ───────────────────
bool imuWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(IMU_I2C_ADDR);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

int imuRead(uint8_t reg, uint8_t* buf, uint8_t len) {
  Wire.beginTransmission(IMU_I2C_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom((int)IMU_I2C_ADDR, (int)len) != len) return -1;
  for (uint8_t i = 0; i < len; ++i) buf[i] = Wire.read();
  return len;
}

bool initImu() {
  uint8_t who = 0;
  if (imuRead(0x75, &who, 1) != 1) {
    Serial.println(F("[imu] not responding on I2C"));
    return false;
  }
  // 0x70 MPU6500, 0x68 MPU6050, 0x71/0x73 common MPU9250/6500 clones.
  if (who != 0x70 && who != 0x68 && who != 0x71 && who != 0x73) {
    Serial.printf("[imu] unexpected WHO_AM_I 0x%02X\n", who);
    return false;
  }
  bool ok = imuWrite(0x6B, 0x01)       // wake, PLL clock
            && imuWrite(0x1C, IMU_ACCEL_FS_BITS);  // accelerometer full scale
  Serial.printf("[imu] WHO_AM_I 0x%02X, init %s, range +-8g\n", who, ok ? "ok" : "FAILED");
  return ok;
}

bool readAccel(int16_t& ax, int16_t& ay, int16_t& az) {
  uint8_t b[6];
  if (imuRead(0x3B, b, 6) != 6) return false;
  ax = (int16_t)((b[0] << 8) | b[1]);
  ay = (int16_t)((b[2] << 8) | b[3]);
  az = (int16_t)((b[4] << 8) | b[5]);
  return true;
}

// ── Wi-Fi (non-blocking) ─────────────────────────────────────────────────
void maintainWifi(uint32_t now) {
  if (WiFi.status() == WL_CONNECTED) return;
  if (now - lastWifiAttemptMs < WIFI_RETRY_INTERVAL_MS && lastWifiAttemptMs != 0) return;
  lastWifiAttemptMs = now;
  Serial.println(F("[wifi] connecting..."));
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);  // returns immediately; status polled later
}

// ── Vitals ───────────────────────────────────────────────────────────────
float currentHeartRate() {
#ifndef GCA_PULSE_SENSOR_NONE
  if (!poxOk) return 0;
  return pox.getHeartRate();
#else
  return 0;
#endif
}

float currentSpo2() {
#ifndef GCA_PULSE_SENSOR_NONE
  if (!poxOk) return 0;
  return pox.getSpO2();
#else
  return 0;
#endif
}

// ── ThingSpeak upload ────────────────────────────────────────────────────
// Returns the ThingSpeak entry id (>0) on success, 0 when ThingSpeak rejected the
// update (e.g. rate limit), -1 on network/HTTP failure.
long uploadThingSpeak() {
  if (WiFi.status() != WL_CONNECTED) return -1;

  String url = String("http://") + THINGSPEAK_HOST + "/update?api_key=" + THINGSPEAK_WRITE_API_KEY;
  const float hr = currentHeartRate();
  const float spo2 = currentSpo2();
  // Missing readings are omitted (empty field) so the backend records "unavailable", never 0.
  if (hr >= 25 && hr <= 250) url += "&field1=" + String(hr, 1);
  if (spo2 >= 50 && spo2 <= 100) url += "&field2=" + String(spo2, 1);
  if (imuOk || event.active) url += String("&field3=") + (event.active ? "1" : "0");
  url += "&field4=" + String(WiFi.RSSI());
  if (event.active) url += "&field5=" + String(event.seq);
  url += "&field6=" + String((int)event.fallback);
  // field7: sensor health bitmask (bit0 IMU, bit1 pulse oximeter) — diagnostics only.
  url += "&field7=" + String((imuOk ? 1 : 0) | (poxOk ? 2 : 0));

  WiFiClient client;
  HTTPClient http;
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(client, url)) return -1;
  const int code = http.GET();
  long entryId = -1;
  if (code == 200) entryId = http.getString().toInt();  // "0" = rejected by ThingSpeak
  http.end();
  Serial.printf("[ts] HTTP %d entry %ld (event %s seq %lu)\n", code, entryId, event.active ? "active" : "none", (unsigned long)event.seq);
  return entryId;
}

void serviceUpload(uint32_t now) {
  const bool due = !everUploaded || now - lastUploadMs >= UPLOAD_INTERVAL_MS;
  // Report a new/unconfirmed fall as soon as ThingSpeak's minimum spacing allows.
  const bool urgent = event.active && (!event.uploadConfirmed || (event.fallback != FALLBACK_NONE && !event.reportedFallbackOnce));
  const bool spacingOk = !everUploaded || now - lastUploadMs >= UPLOAD_MIN_SPACING_MS;
  if (!spacingOk || !(due || urgent) || WiFi.status() != WL_CONNECTED) return;

  const FallbackStatus fallbackAtUpload = event.fallback;
  const bool carriedEvent = event.active;
  const long entry = uploadThingSpeak();
  lastUploadMs = now;
  everUploaded = true;
  if (entry > 0 && carriedEvent) {
    event.uploadConfirmed = true;
    if (fallbackAtUpload == FALLBACK_ACCEPTED || fallbackAtUpload == FALLBACK_FAILED) event.reportedFallbackOnce = true;
  }
}

// ── Fall handling, buzzer, button ────────────────────────────────────────
void startFallEvent(uint32_t now) {
  lastSeq++;
  saveSeq();
  event = FallEvent();
  event.active = true;
  event.seq = lastSeq;
  event.detectedAtMs = now;
  buzzerOn = true;
  buzzerStartMs = now;
  Serial.printf("[fall] EVENT seq %lu (|a| = %.2f g)\n", (unsigned long)event.seq, lastMagnitudeG);
}

void serviceButton(uint32_t now) {
  const bool reading = digitalRead(PIN_BUTTON);
  if (reading != buttonLastRead) {
    buttonLastRead = reading;
    buttonChangedMs = now;
  }
  if (now - buttonChangedMs >= BUTTON_DEBOUNCE_MS && reading != buttonStable) {
    buttonStable = reading;
    if (buttonStable == LOW && buzzerOn) {
      // The button ONLY silences the local buzzer. It does not cancel the event,
      // the backend escalation, or a pending fallback SMS.
      buzzerOn = false;
      Serial.println(F("[button] buzzer muted (event still reported)"));
    }
  }
}

void serviceBuzzer(uint32_t now) {
  if (buzzerOn && now - buzzerStartMs >= BUZZER_DURATION_MS) buzzerOn = false;
  digitalWrite(PIN_BUZZER, buzzerOn ? HIGH : LOW);
}

void serviceFallback(uint32_t now) {
  sms.poll(now);

  if (event.fallback == FALLBACK_SENDING && !sms.busy()) {
    if (sms.state() == Sim900Sms::SUCCEEDED) {
      event.fallback = FALLBACK_ACCEPTED;
      Serial.printf("[gsm] fallback SMS accepted by modem for seq %lu (delivery not confirmed)\n", (unsigned long)event.seq);
    } else {
      Serial.printf("[gsm] fallback SMS attempt %u failed: %s\n", event.smsAttempts, sms.lastError());
      event.fallback = event.smsAttempts >= FALLBACK_MAX_SMS_ATTEMPTS ? FALLBACK_FAILED : FALLBACK_NONE;
    }
    sms.reset();
  }

  if (shouldStartFallbackSms(event, fallbackPolicy, now) && !sms.busy()) {
    char body[160];
    snprintf(body, sizeof(body), "GCA ALERT: possible fall detected by the wearable (event %lu). The app could not be reached. Please check immediately.",
             (unsigned long)event.seq);
    if (sms.begin(FALLBACK_SMS_NUMBER, body, now)) {
      event.smsAttempts++;
      event.fallback = FALLBACK_SENDING;
      Serial.printf("[gsm] normal path unconfirmed after %lus; sending fallback SMS (config v%d)\n", (unsigned long)(FALLBACK_AFTER_MS / 1000),
                    FALLBACK_CONFIG_VERSION);
    }
  }

  if (event.active && eventFullyHandled(event)) {
    Serial.printf("[fall] event seq %lu fully reported\n", (unsigned long)event.seq);
    event.active = false;
  }
}

// ── Arduino entry points ─────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(50);
  Serial.printf("\n[gca] firmware %s\n", GCA_FW_VERSION);
#ifdef GCA_USING_EXAMPLE_SECRETS
  Serial.println(F("[gca] WARNING: include/secrets.h missing - using placeholders, uploads will fail"));
#endif

  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  simSerial.begin(SIM_BAUD);

  loadSeq();
  Serial.printf("[gca] last event seq %lu, SMS fallback %s\n", (unsigned long)lastSeq, fallbackPolicy.smsConfigured ? "configured" : "DISABLED");

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setClock(100000);
  imuOk = initImu();
  lastImuInitAttemptMs = millis();
  if (!imuOk) Serial.println(F("[imu] FALL DETECTION UNAVAILABLE - will retry every 30 s"));

#ifndef GCA_PULSE_SENSOR_NONE
  poxOk = pox.begin();
  if (poxOk) pox.setIRLedCurrent(POX_IR_LED_CURRENT);
  Serial.println(poxOk ? F("[pox] MAX30100 ok") : F("[pox] MAX30100 not found - vitals unavailable"));
#else
  Serial.println(F("[pox] pulse sensor disabled at build time - vitals unavailable"));
#endif

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  maintainWifi(millis());
}

void loop() {
  const uint32_t now = millis();

#ifndef GCA_PULSE_SENSOR_NONE
  if (poxOk) pox.update();
#endif

  if (imuOk && now - lastImuSampleMs >= IMU_SAMPLE_INTERVAL_MS) {
    lastImuSampleMs = now;
    int16_t ax, ay, az;
    if (readAccel(ax, ay, az)) {
      lastMagnitudeG = magnitudeG(ax, ay, az, IMU_LSB_PER_G);
      if (detector.update(lastMagnitudeG, now)) {
        if (event.active) Serial.printf("[fall] new event while seq %lu still pending; superseding\n", (unsigned long)event.seq);
        startFallEvent(now);
      }
    } else {
      imuOk = false;
      Serial.println(F("[imu] read failed - fall detection unavailable"));
    }
  } else if (!imuOk && now - lastImuInitAttemptMs >= 30000UL) {
    lastImuInitAttemptMs = now;
    imuOk = initImu();
  }

  serviceButton(now);
  serviceBuzzer(now);
  maintainWifi(now);
  serviceUpload(now);
  serviceFallback(now);

  if (now - lastStatusMs >= STATUS_PRINT_INTERVAL_MS) {
    lastStatusMs = now;
    Serial.printf("[status] wifi %s rssi %d | hr %.0f spo2 %.0f | |a| %.2fg | event %s\n", WiFi.status() == WL_CONNECTED ? "up" : "down",
                  WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0, currentHeartRate(), currentSpo2(), lastMagnitudeG,
                  event.active ? "pending" : "none");
  }
  yield();
}
