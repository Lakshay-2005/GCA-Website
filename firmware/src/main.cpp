// GCA wearable firmware (ESP8266 / LoLin NodeMCU V3).
// Behaviour and limits are documented in firmware/README.md and docs/FIRMWARE_SETUP.md.

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecureBearSSL.h>
#include <EEPROM.h>
#include <SoftwareSerial.h>
#include <Wire.h>
#include <WiFiManager.h>

#include "config.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
// CI / first build: placeholders only. The device will not connect until secrets.h exists.
#include "secrets.example.h"
#define GCA_USING_EXAMPLE_SECRETS 1
#endif
#ifndef BACKEND_URL
#define BACKEND_URL ""
#endif
#ifndef DEVICE_CONFIG_KEY
#define DEVICE_CONFIG_KEY ""
#endif
#ifndef DEVICE_IDENTIFIER
#define DEVICE_IDENTIFIER "GCA-DEMO-0001"
#endif

#ifndef GCA_PULSE_SENSOR_NONE
#include <MAX30100_PulseOximeter.h>
#endif

#include "FallDetector.h"
#include "FallEvent.h"
#include "Sim900Sms.h"
#include "BandSignals.h"
#include "VitalsFilter.h"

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

FallDetector detector({FALL_THRESHOLD_G, FALL_MIN_REARM_MS, FALL_SETTLE_BAND_G, FALL_SETTLE_MS, FALL_MIN_ABOVE_MS});
FallEvent event;
BandSignals band(OFFWRIST_NO_PULSE_MS);
VitalsFilter hrFilter(POX_HR_MIN, POX_HR_MAX, POX_MIN_SAMPLES, POX_STALE_MS);
VitalsFilter spo2Filter(POX_SPO2_MIN, POX_SPO2_MAX, POX_MIN_SAMPLES, POX_STALE_MS);
uint32_t lastVitalsSampleMs = 0;
SmsPolicy smsPolicy{CAREGIVER_WINDOW_DEFAULT_MS, FALLBACK_MAX_SMS_ATTEMPTS, sizeof(FALLBACK_SMS_NUMBER) > 1, false};

// ── State ────────────────────────────────────────────────────────────────
bool imuOk = false;
bool poxOk = false;
uint32_t lastImuSampleMs = 0;
uint32_t lastImuInitAttemptMs = 0;
uint32_t lastPoxInitAttemptMs = 0;
float lastMagnitudeG = 0;

uint32_t lastUploadMs = 0;
bool everUploaded = false;
uint32_t lastWifiAttemptMs = 0;

bool buzzerOn = false;
uint32_t buzzerStartMs = 0;
bool buttonStable = true;  // INPUT_PULLUP: HIGH = released
bool buttonLastRead = true;
uint32_t buttonChangedMs = 0;
uint32_t buttonPressedAtMs = 0;

uint32_t lastStatusMs = 0;

// ── Persistent event sequence (survives reboots so backend dedupe stays correct) ──
const uint32_t EEPROM_MAGIC = 0x47434131;  // "GCA1"
uint32_t lastSeq = 0;

void loadSeq() {
  EEPROM.begin(512);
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

// ── Remote config (set on the website, pulled from the backend; stored after the seq) ──
const uint32_t CFG_MAGIC = 0x47434632;  // "GCF2" (layout with trusted-contact fields)
const int CFG_ADDR = 32;                 // bytes 0..7 hold the event seq; never overlap it
struct RemoteCfg {
  uint32_t magic;
  int32_t version;      // backend deviceConfigVersion last applied (0 = never)
  char number[20];      // "" = use FALLBACK_SMS_NUMBER from secrets.h
  char message[132];    // "" = built-in message
  char backendUrl[96];  // "" = BACKEND_URL from secrets.h
  char deviceId[32];    // "" = DEVICE_IDENTIFIER from secrets.h
  char contactNumber[20];    // trusted-contact SMS number ("" = no trusted-contact SMS)
  char contactMessage[132];  // "" = built-in escalation text
  int32_t windowSec;         // caregiver acknowledgement window (0 = default)
};
RemoteCfg cfg;
uint32_t lastConfigPullMs = 0;
bool configPulledOnce = false;

void saveCfg();
void loadCfg() {
  EEPROM.get(CFG_ADDR, cfg);
  if (cfg.magic != CFG_MAGIC) {
    memset(&cfg, 0, sizeof(cfg));
    cfg.magic = CFG_MAGIC;
  }
  cfg.number[sizeof(cfg.number) - 1] = 0;
  cfg.message[sizeof(cfg.message) - 1] = 0;
  cfg.backendUrl[sizeof(cfg.backendUrl) - 1] = 0;
  cfg.deviceId[sizeof(cfg.deviceId) - 1] = 0;
  cfg.contactNumber[sizeof(cfg.contactNumber) - 1] = 0;
  cfg.contactMessage[sizeof(cfg.contactMessage) - 1] = 0;
  // Firmware <= 0.3.0 stored a plain-http LAN URL from the portal. Once the build points at an
  // https backend, drop that stale override so the device follows secrets.h.
  if (strncmp(cfg.backendUrl, "http://", 7) == 0 && strncmp(BACKEND_URL, "https://", 8) == 0) {
    Serial.printf("[cfg] dropping stored http backend %s\n", cfg.backendUrl);
    cfg.backendUrl[0] = 0;
    saveCfg();
  }
}

void saveCfg() {  // only called when something actually changed (flash wear)
  EEPROM.put(CFG_ADDR, cfg);
  EEPROM.commit();
}

const char* activeNumber() { return cfg.number[0] ? cfg.number : FALLBACK_SMS_NUMBER; }
const char* activeBackend() { return cfg.backendUrl[0] ? cfg.backendUrl : BACKEND_URL; }
const char* activeDeviceId() { return cfg.deviceId[0] ? cfg.deviceId : DEVICE_IDENTIFIER; }

void applySmsPolicy() {
  smsPolicy.caregiverConfigured = activeNumber()[0] != 0;
  smsPolicy.contactConfigured = cfg.contactNumber[0] != 0;
  smsPolicy.contactAfterMs = cfg.windowSec >= 15 && cfg.windowSec <= 3600 ? (uint32_t)cfg.windowSec * 1000UL : CAREGIVER_WINDOW_DEFAULT_MS;
}

// E.164: "+" then 8-15 digits.
bool validNumber(const String& n) {
  if (n.length() < 9 || n.length() > 16 || n[0] != '+') return false;
  for (unsigned i = 1; i < n.length(); ++i)
    if (!isdigit((unsigned char)n[i])) return false;
  return true;
}

// Keep only printable ASCII that cannot break AT+CMGS (no quotes, Ctrl-Z, ESC).
String cleanMessage(const String& m) {
  String out;
  for (unsigned i = 0; i < m.length() && out.length() < sizeof(cfg.message) - 1; ++i) {
    const char c = m[i];
    if (c >= 32 && c < 127 && c != '"') out += c;
  }
  out.trim();
  return out;
}

// ── I2C bus recovery + scan (a sensor caught mid-transfer by a reset can hold SDA low) ──
uint8_t imuAddr = IMU_I2C_ADDR;

// Open-drain helpers: a line is either released (pulled up) or actively pulled LOW. It is never
// driven HIGH, which would fight a slave holding the line low.
static void lineRelease(uint8_t pin) { pinMode(pin, INPUT_PULLUP); }
static void lineLow(uint8_t pin) {
  digitalWrite(pin, LOW);
  pinMode(pin, OUTPUT);
}

void i2cRecover() {
  lineRelease(PIN_I2C_SDA);
  lineRelease(PIN_I2C_SCL);
  delayMicroseconds(10);
  if (digitalRead(PIN_I2C_SDA) == LOW) {
    // SDA can sit low after a reset with only the weak internal pull-up to lift it. Briefly drive it
    // HIGH (what the hardware-check sketch does, which reliably frees the bus), then release.
    pinMode(PIN_I2C_SDA, OUTPUT);
    digitalWrite(PIN_I2C_SDA, HIGH);
    delayMicroseconds(200);
    lineRelease(PIN_I2C_SDA);
    delay(2);
  }
  if (digitalRead(PIN_I2C_SDA) == LOW) {
    // A sensor stuck mid-byte is holding SDA. On this board one needed far more than the textbook
    // 9 clocks (tested: ~60 clocks over a few rounds), so keep clocking in rounds, with a STOP after
    // each, until SDA is released (max ~100 ms).
    Serial.println(F("[i2c] SDA held low - recovering bus"));
    for (int round = 0; round < 20 && digitalRead(PIN_I2C_SDA) == LOW; ++round) {
      for (int i = 0; i < 16 && digitalRead(PIN_I2C_SDA) == LOW; ++i) {
        lineLow(PIN_I2C_SCL);
        delayMicroseconds(10);
        lineRelease(PIN_I2C_SCL);
        delayMicroseconds(10);
      }
      lineLow(PIN_I2C_SDA);
      delayMicroseconds(10);
      lineRelease(PIN_I2C_SDA);  // SDA rises while SCL is high = STOP
      delay(5);
    }
    Serial.printf("[i2c] after recovery: SDA=%d SCL=%d\n", digitalRead(PIN_I2C_SDA), digitalRead(PIN_I2C_SCL));
  }
  // REQUIRED: the core I2C driver pulls a line low by enabling its output (GPES) and assumes the
  // output latch is already 0. If a latch is left HIGH, SCL/SDA can never go low, every address
  // NACKs and all sensors look "missing" (this was the 0.3.0/0.4.0 fall-detection regression).
  digitalWrite(PIN_I2C_SDA, LOW);
  digitalWrite(PIN_I2C_SCL, LOW);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setClock(100000);
  Wire.setClockStretchLimit(2000);  // Wi-Fi interrupts can stretch a transfer; don't abort it early
  delay(5);
}

bool initImu();
void slowI2c() {
  Wire.setClock(100000);
  Wire.setClockStretchLimit(2000);
}
// Recover the bus and re-init the IMU, retrying a few times (one attempt was not always enough).
bool recoverImu() {
  for (int i = 0; i < 5; ++i) {
    i2cRecover();
    delay(10 + 20 * i);
    if (initImu()) return true;
  }
  return false;
}

void i2cScan() {
  Serial.print(F("[i2c] devices:"));
  int n = 0;
  for (uint8_t a = 1; a < 127; ++a) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      Serial.printf(" 0x%02X", a);
      ++n;
    }
  }
  Serial.println(n ? "" : " none (check sensor power/GND and SDA=D2 SCL=D1)");
}

// ── IMU (raw registers; works for MPU6500 and MPU6050) ───────────────────
bool imuWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(imuAddr);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

int imuRead(uint8_t reg, uint8_t* buf, uint8_t len) {
  Wire.beginTransmission(imuAddr);
  Wire.write(reg);
  if (Wire.endTransmission() != 0) return -1;  // STOP, not repeated start: the MAX30100 on the bus misreads it
  if (Wire.requestFrom((int)imuAddr, (int)len) != len) return -1;
  for (uint8_t i = 0; i < len; ++i) buf[i] = Wire.read();
  return len;
}

bool initImu() {
  uint8_t who = 0;
  imuAddr = IMU_I2C_ADDR;
  if (imuRead(0x75, &who, 1) != 1) imuAddr = 0x69;  // AD0 pulled high / floating
  if (imuRead(0x75, &who, 1) != 1) {
    imuAddr = IMU_I2C_ADDR;
    Serial.println(F("[imu] not responding on I2C"));
    return false;
  }
  // 0x70 MPU6500, 0x68 MPU6050, 0x71/0x73 common MPU9250/6500 clones.
  if (who != 0x70 && who != 0x68 && who != 0x71 && who != 0x73) {
    Serial.printf("[imu] unexpected WHO_AM_I 0x%02X\n", who);
    return false;
  }
  bool ok = imuWrite(0x6B, 0x01)                  // wake, PLL clock
            && imuWrite(0x1C, IMU_ACCEL_FS_BITS)  // accelerometer full scale
            && imuWrite(0x1A, IMU_DLPF_BITS);     // low-pass (MPU6050: accel + gyro; MPU6500: gyro)
  // The MPU6500 family has a separate accelerometer low-pass (ACCEL_CONFIG2). It smooths away sharp taps.
  if (ok && who != 0x68) ok = imuWrite(0x1D, IMU_DLPF_BITS);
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
WiFiManager wm;
WiFiManagerParameter pBackend("backend", "Backend URL (https://...)", "", 95);
WiFiManagerParameter pDevice("device", "Device ID", "", 31);
bool portalActive = false;
bool everConnected = false;
bool autoPortalTried = false;

void onPortalSave() {
  bool changed = false;
  const char* backend = strcmp(pBackend.getValue(), BACKEND_URL) == 0 ? "" : pBackend.getValue();
  if (strcmp(backend, cfg.backendUrl) != 0) {
    strncpy(cfg.backendUrl, backend, sizeof(cfg.backendUrl) - 1);
    changed = true;
  }
  if (strcmp(pDevice.getValue(), cfg.deviceId) != 0) {
    strncpy(cfg.deviceId, pDevice.getValue(), sizeof(cfg.deviceId) - 1);
    changed = true;
  }
  if (changed) {
    saveCfg();
    configPulledOnce = false;  // pull from the (new) backend right away
  }
  Serial.println(F("[portal] settings saved"));
}

void startPortal() {
  if (portalActive) return;
  pBackend.setValue(activeBackend(), 95);
  pDevice.setValue(activeDeviceId(), 31);
  portalActive = true;
  wm.startConfigPortal(PORTAL_AP_NAME);  // non-blocking (see setup)
  Serial.printf("[portal] open: join Wi-Fi \"%s\" on your phone, then open 192.168.4.1\n", PORTAL_AP_NAME);
}

void servicePortal() {
  if (!portalActive) return;
  wm.process();
  if (!wm.getConfigPortalActive()) {
    portalActive = false;
    WiFi.mode(WIFI_STA);
    Serial.println(F("[portal] closed"));
  }
}

void maintainWifi(uint32_t now) {
  if (portalActive) return;
  if (WiFi.status() == WL_CONNECTED) {
    everConnected = true;
    return;
  }
  if (!everConnected && !autoPortalTried && now >= PORTAL_AUTO_AFTER_MS) {
    autoPortalTried = true;
    Serial.println(F("[wifi] never connected since boot - opening setup portal"));
    startPortal();
    return;
  }
  if (now - lastWifiAttemptMs < WIFI_RETRY_INTERVAL_MS && lastWifiAttemptMs != 0) return;
  lastWifiAttemptMs = now;
  Serial.println(F("[wifi] connecting..."));
  // Use credentials saved by the setup portal; the compiled-in ones only when none are stored.
  if (WiFi.SSID().length() > 0) WiFi.begin();
  else WiFi.begin(WIFI_SSID, WIFI_PASSWORD);  // returns immediately; status polled later
}

// ── Vitals ───────────────────────────────────────────────────────────────
// Raw driver readings are fed into median filters once a second; what is reported (serial, ThingSpeak,
// off-wrist logic) is the filtered value, or 0 = unavailable when there is no steady reading.
void sampleVitals(uint32_t now) {
#ifndef GCA_PULSE_SENSOR_NONE
  if (!poxOk || now - lastVitalsSampleMs < 1000UL) return;
  lastVitalsSampleMs = now;
  hrFilter.add(pox.getHeartRate(), now);
  spo2Filter.add(pox.getSpO2(), now);
#endif
}

float currentHeartRate() {
#ifndef GCA_PULSE_SENSOR_NONE
  return poxOk ? hrFilter.value(millis()) : 0;
#else
  return 0;
#endif
}

float currentSpo2() {
#ifndef GCA_PULSE_SENSOR_NONE
  return poxOk ? spo2Filter.value(millis()) : 0;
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
  // field6: caregiver SMS status. "Sending" is reported as 0 so the website never shows it as failed.
  url += "&field6=" + String(event.fallback == FALLBACK_SENDING ? 0 : (int)event.fallback);
  // field7: sensor health bits plus movement, a quality proxy and an off-wrist flag for the
  // personal-baseline model (packing documented in lib/gca_core/BandSignals.h).
  url += "&field7=" + String((unsigned long)packBandField(imuOk, poxOk, band.take(millis())));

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

// ── Backend requests (config pull, acknowledgement check) ────────────────
// GET <backend><path> with the device key. Returns the HTTP code (negative on network failure).
int backendGet(const String& path, String& body) {
  const String url = String(activeBackend()) + path;
  const bool tls = url.startsWith("https://");
  if (!tls && !url.startsWith("http://")) {
    Serial.println(F("[cfg] backend URL must start with https:// or http://"));
    return -1;
  }
  // TLS without certificate pinning: hosted certificates rotate, and the ESP8266 has no CA store.
  // The link is encrypted; the device key is a low-privilege, read-only credential.
  BearSSL::WiFiClientSecure secureClient;
  WiFiClient plainClient;
  if (tls) {
    secureClient.setInsecure();
    secureClient.setBufferSizes(4096, 512);  // response is tiny; keeps heap use low
  }
  WiFiClient& client = tls ? static_cast<WiFiClient&>(secureClient) : plainClient;
  HTTPClient http;
  http.setTimeout(CONFIG_PULL_TIMEOUT_MS);
  if (!http.begin(client, url)) return -1;
  http.addHeader("X-Device-Key", DEVICE_CONFIG_KEY);
  const int code = http.GET();
  body = code == 200 ? http.getString() : String();
  http.end();
  return code;
}

void serviceConfigPull(uint32_t now) {
  if (portalActive || WiFi.status() != WL_CONNECTED) return;
  if (!activeBackend()[0] || !DEVICE_CONFIG_KEY[0]) return;
  if (configPulledOnce && now - lastConfigPullMs < CONFIG_PULL_INTERVAL_MS) return;
  if (event.active) return;  // never delay a fall upload with a config request
  lastConfigPullMs = now;
  configPulledOnce = true;

  String body;
  const int code = backendGet(String("/api/v1/device-config/") + activeDeviceId(), body);
  if (code != 200) {
    Serial.printf("[cfg] pull failed HTTP %d (keeping current config)\n", code);
    return;
  }
  long version = -1;
  String number, message, contact, contactMsg;
  long windowSec = 0;
  int start = 0;
  while (start < (int)body.length()) {
    int end = body.indexOf('\n', start);
    if (end < 0) end = body.length();
    const String line = body.substring(start, end);
    if (line.startsWith("v=")) version = line.substring(2).toInt();
    else if (line.startsWith("number=")) number = line.substring(7);
    else if (line.startsWith("message=")) message = line.substring(8);
    else if (line.startsWith("contact=")) contact = line.substring(8);
    else if (line.startsWith("contactmsg=")) contactMsg = line.substring(11);
    else if (line.startsWith("window=")) windowSec = line.substring(7).toInt();
    start = end + 1;
  }
  number.trim();
  contact.trim();
  if (version < 0) return;
  if (version == cfg.version) {
    Serial.printf("[cfg] up to date (v%ld)\n", version);
    return;
  }
  if (number.length() && !validNumber(number)) {
    Serial.println(F("[cfg] ignoring invalid number from backend"));
    number = "";
  }
  strncpy(cfg.number, number.c_str(), sizeof(cfg.number) - 1);
  cfg.number[sizeof(cfg.number) - 1] = 0;
  const String clean = cleanMessage(message);
  strncpy(cfg.message, clean.c_str(), sizeof(cfg.message) - 1);
  cfg.message[sizeof(cfg.message) - 1] = 0;
  if (contact.length() && !validNumber(contact)) contact = "";
  strncpy(cfg.contactNumber, contact.c_str(), sizeof(cfg.contactNumber) - 1);
  cfg.contactNumber[sizeof(cfg.contactNumber) - 1] = 0;
  const String cleanContact = cleanMessage(contactMsg);
  strncpy(cfg.contactMessage, cleanContact.c_str(), sizeof(cfg.contactMessage) - 1);
  cfg.contactMessage[sizeof(cfg.contactMessage) - 1] = 0;
  cfg.windowSec = windowSec;
  cfg.version = version;
  saveCfg();
  applySmsPolicy();
  Serial.printf("[cfg] applied v%ld from website (caregiver %s, contact %s, window %lus)\n", version, activeNumber()[0] ? "set" : "none",
                cfg.contactNumber[0] ? "set" : "none", (unsigned long)(smsPolicy.contactAfterMs / 1000));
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
    // Released after a 5-15 s hold with the buzzer silent: open the Wi-Fi setup portal.
    // A latched/stuck button (held longer) never opens it. Never a hold-at-boot: D3 is GPIO0.
    const uint32_t held = now - buttonPressedAtMs;
    if (buttonStable == LOW && reading == HIGH && !buzzerOn && !portalActive && held >= PORTAL_HOLD_MS && held <= PORTAL_HOLD_MAX_MS) startPortal();
    if (reading == LOW) buttonPressedAtMs = now;
    buttonStable = reading;
    if (buttonStable == LOW && buzzerOn) {
      // The button ONLY silences the local buzzer. It does not cancel the event,
      // the backend escalation, or the SMS chain.
      buzzerOn = false;
      Serial.println(F("[button] buzzer muted (event still reported)"));
    }
  }
}

void serviceBuzzer(uint32_t now) {
  if (buzzerOn && now - buzzerStartMs >= BUZZER_DURATION_MS) buzzerOn = false;
  digitalWrite(PIN_BUZZER, buzzerOn ? HIGH : LOW);
}

// Asks the website whether the caregiver acknowledged this fall. Unreachable = not acknowledged.
ContactDecision checkAcknowledged() {
  if (WiFi.status() != WL_CONNECTED || !activeBackend()[0] || !DEVICE_CONFIG_KEY[0]) return CONTACT_SEND;
  String body;
  const int code = backendGet(String("/api/v1/device-config/") + activeDeviceId() + "/event/" + String(event.seq), body);
  const bool acked = code == 200 && body.indexOf("state=acked") >= 0;
  Serial.printf("[ack] seq %lu: HTTP %d, %s\n", (unsigned long)event.seq, code, acked ? "acknowledged on website" : "NOT acknowledged");
  return acked ? CONTACT_SKIP : CONTACT_SEND;
}

// ── GSM network watch (non-blocking) ─────────────────────────────────────
// Every SIM_PROBE_INTERVAL_MS, while no SMS is in flight, asks the modem for registration and
// signal ("AT+CREG?;+CSQ") and reads the reply over later loop() passes, so fall sampling never
// stalls. If the modem stays unregistered it is restarted (AT+CFUN=1,1), which clears a stuck
// network search.
enum SimNet : uint8_t { SIMNET_UNKNOWN, SIMNET_REGISTERED, SIMNET_SEARCHING };
SimNet simNet = SIMNET_UNKNOWN;
int simCsq = -1;
uint32_t simProbeAtMs = 0;
uint32_t simUnregisteredSinceMs = 0;
uint32_t simLastRestartMs = 0;
bool simProbing = false;
String simProbeReply;

bool simProbeBusy() { return simProbing; }

void finishSimProbe(uint32_t now) {
  simProbing = false;
  const int reg = simProbeReply.indexOf("+CREG:");
  const int sq = simProbeReply.indexOf("+CSQ:");
  if (reg < 0) return;  // no usable reply: keep the last known state
  const int comma = simProbeReply.indexOf(',', reg);
  const int stat = comma > 0 ? simProbeReply.substring(comma + 1).toInt() : -1;
  simCsq = sq >= 0 ? simProbeReply.substring(sq + 5).toInt() : -1;
  const SimNet prev = simNet;
  simNet = (stat == 1 || stat == 5) ? SIMNET_REGISTERED : SIMNET_SEARCHING;
  if (simNet == SIMNET_REGISTERED) simUnregisteredSinceMs = 0;
  else if (!simUnregisteredSinceMs) simUnregisteredSinceMs = now;
  if (simNet != prev)
    Serial.printf("[sim] %s, signal %d/31\n", simNet == SIMNET_REGISTERED ? "REGISTERED on network - SMS can be sent" : "NOT registered on network - SMS cannot be sent", simCsq);
  if (simNet == SIMNET_SEARCHING && now - simUnregisteredSinceMs >= SIM_RESTART_AFTER_MS && now - simLastRestartMs >= SIM_RESTART_AFTER_MS) {
    simLastRestartMs = now;
    simUnregisteredSinceMs = now;
    Serial.println(F("[sim] no network for a while - restarting the modem (check antenna and the SIM900A 2 A supply)"));
    simSerial.print("AT+CFUN=1,1\r");
    simProbeAtMs = now + 15000UL;  // give the modem time to reboot before the next probe
  }
}

void serviceSimProbe(uint32_t now) {
  if (simProbing) {
    while (simSerial.available() && simProbeReply.length() < 120) simProbeReply += (char)simSerial.read();
    if (simProbeReply.indexOf("OK\r") >= 0 || simProbeReply.indexOf("ERROR") >= 0 || now - simProbeAtMs >= 1500UL) finishSimProbe(now);
    return;
  }
  if (sms.busy() || (int32_t)(now - simProbeAtMs) < (int32_t)SIM_PROBE_INTERVAL_MS) return;
  while (simSerial.available()) simSerial.read();
  simProbeReply = "";
  simProbing = true;
  simProbeAtMs = now;
  simSerial.print("AT+CREG?;+CSQ\r");
}

// While the modem is known to be off the network, hold the SMS (sending would just fail and use
// up the attempts) until it registers, or until SMS_NETWORK_WAIT_MAX_MS after the fall.
bool smsNetworkReady(uint32_t now) {
  if (simProbeBusy()) return false;
  if (simNet != SIMNET_SEARCHING) return true;
  return now - event.detectedAtMs >= SMS_NETWORK_WAIT_MAX_MS;
}

void finishSms(FallbackStatus& status, uint8_t attempts, const char* who) {
  if (sms.state() == Sim900Sms::SUCCEEDED) {
    status = FALLBACK_ACCEPTED;
    Serial.printf("[gsm] %s SMS accepted by modem for seq %lu\n", who, (unsigned long)event.seq);
  } else {
    Serial.printf("[gsm] %s SMS attempt %u failed: %s\n", who, attempts, sms.lastError());
    status = attempts >= FALLBACK_MAX_SMS_ATTEMPTS ? FALLBACK_FAILED : FALLBACK_NONE;
  }
}

void serviceSms(uint32_t now) {
  sms.poll(now);

  if (!sms.busy() && (event.fallback == FALLBACK_SENDING || event.contactSms == FALLBACK_SENDING)) {
    if (event.fallback == FALLBACK_SENDING) finishSms(event.fallback, event.smsAttempts, "caregiver");
    else finishSms(event.contactSms, event.contactAttempts, "trusted-contact");
    sms.reset();
  }

  // 1) Caregiver: on every fall. The website upload goes first (it takes a few seconds), because
  //    the SIM900A draws ~2 A while sending and a weak supply can reset the board mid-send.
  const bool uploadFirstDone = event.uploadConfirmed || WiFi.status() != WL_CONNECTED || now - event.detectedAtMs >= SMS_AFTER_UPLOAD_MAX_WAIT_MS;
  if (uploadFirstDone && shouldSendCaregiverSms(event, smsPolicy) && !sms.busy() && smsNetworkReady(now)) {
    char body[160];
    if (cfg.message[0]) snprintf(body, sizeof(body), "%s (event %lu)", cfg.message, (unsigned long)event.seq);
    else snprintf(body, sizeof(body), "GCA ALERT: possible fall detected by the wearable (event %lu). Please check immediately and acknowledge in the GCA app.", (unsigned long)event.seq);
    if (sms.begin(activeNumber(), body, now)) {
      event.smsAttempts++;
      event.fallback = FALLBACK_SENDING;
      Serial.printf("[gsm] fall seq %lu: texting caregiver\n", (unsigned long)event.seq);
    }
  }

  // 2) Trusted contact: when the caregiver window ends without an acknowledgement on the website.
  if (contactCheckDue(event, smsPolicy, now)) {
    event.contact = smsPolicy.contactConfigured ? checkAcknowledged() : CONTACT_SKIP;
  }
  if (shouldSendContactSms(event, smsPolicy) && !sms.busy() && event.fallback != FALLBACK_SENDING && smsNetworkReady(now)) {
    char body[160];
    if (cfg.contactMessage[0]) snprintf(body, sizeof(body), "%s (event %lu)", cfg.contactMessage, (unsigned long)event.seq);
    else snprintf(body, sizeof(body), "GCA ESCALATION: possible fall (event %lu). The caregiver has not responded. Please check immediately.", (unsigned long)event.seq);
    if (sms.begin(cfg.contactNumber, body, now)) {
      event.contactAttempts++;
      event.contactSms = FALLBACK_SENDING;
      Serial.printf("[gsm] fall seq %lu: not acknowledged within %lus, texting trusted contact\n", (unsigned long)event.seq,
                    (unsigned long)(smsPolicy.contactAfterMs / 1000));
    }
  }

  if (event.active && eventFullyHandled(event, smsPolicy)) {
    Serial.printf("[fall] event seq %lu fully handled\n", (unsigned long)event.seq);
    event.active = false;
  }
}

// One AT command, blocking (boot only): returns the modem reply with line breaks folded.
String simQuery(const char* cmd, uint32_t waitMs) {
  while (simSerial.available()) simSerial.read();
  simSerial.print(cmd);
  simSerial.print("\r");
  String r;
  const uint32_t start = millis();
  while (millis() - start < waitMs) {
    while (simSerial.available()) r += (char)simSerial.read();
    if (r.indexOf("OK\r") >= 0 || r.indexOf("ERROR") >= 0) break;
    yield();
  }
  r.replace("\r", " ");
  r.replace("\n", " ");
  r.trim();
  return r;
}

// Logs whether the SIM900A can send an SMS at all: modem, SIM, network, signal, and the balance
// reply from the operator (USSD *123#, Airtel/Jio/Vi). Runs once at boot, before monitoring starts.
void simHealthCheck() {
  const String at = simQuery("AT", 1500);
  if (at.indexOf("OK") < 0) {
    Serial.println(F("[sim] modem not answering (check SIM900A power: it needs its own 2 A supply, and TX/RX on D6/D7)"));
    return;
  }
  Serial.printf("[sim] SIM: %s\n", simQuery("AT+CPIN?", 2000).c_str());
  Serial.printf("[sim] network: %s (1 or 5 = registered)\n", simQuery("AT+CREG?", 2000).c_str());
  Serial.printf("[sim] signal: %s (0-31, 99 = none; below 10 is weak)\n", simQuery("AT+CSQ", 2000).c_str());
  Serial.printf("[sim] operator: %s\n", simQuery("AT+COPS?", 3000).c_str());
  Serial.println(F("[sim] balance is not checked by the device; check it in the Airtel app or a phone"));
  // Balance is not queried: an open USSD session keeps the modem sending unsolicited data.
}

// ── Arduino entry points ─────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(50);
  Serial.printf("\n[gca] firmware %s, reset reason: %s\n", GCA_FW_VERSION, ESP.getResetReason().c_str());
  if (ESP.getResetInfoPtr()->reason == REASON_WDT_RST)
    Serial.println(F("[gca] last reset looks like a power dip: run on the battery pack, the SIM900A needs up to 2 A"));
#ifdef GCA_USING_EXAMPLE_SECRETS
  Serial.println(F("[gca] WARNING: include/secrets.h missing - using placeholders, uploads will fail"));
#endif

  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  simSerial.begin(SIM_BAUD);

  loadSeq();
  loadCfg();
  i2cRecover();
  i2cScan();
  imuOk = initImu();
  lastImuInitAttemptMs = millis();
  simHealthCheck();
  applySmsPolicy();
  Serial.printf("[gca] last event seq %lu, caregiver SMS %s, trusted-contact SMS %s\n", (unsigned long)lastSeq,
                smsPolicy.caregiverConfigured ? "on" : "OFF", smsPolicy.contactConfigured ? "on" : "OFF");

  if (!imuOk) Serial.println(F("[imu] FALL DETECTION UNAVAILABLE - will retry every 30 s"));

#ifndef GCA_PULSE_SENSOR_NONE
  poxOk = pox.begin();
  slowI2c();  // the MAX30100 library forces 400 kHz, which this wiring cannot carry reliably
  if (poxOk) pox.setIRLedCurrent(POX_IR_LED_CURRENT);
  Serial.println(poxOk ? F("[pox] MAX30100 ok") : F("[pox] MAX30100 not found - vitals unavailable"));
#else
  Serial.println(F("[pox] pulse sensor disabled at build time - vitals unavailable"));
#endif

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  wm.setConfigPortalBlocking(false);  // fall detection and GSM fallback keep running
  wm.setConfigPortalTimeout(PORTAL_TIMEOUT_S);
  wm.setSaveConfigCallback(onPortalSave);
  wm.setSaveParamsCallback(onPortalSave);
  wm.addParameter(&pBackend);
  wm.addParameter(&pDevice);
  Serial.printf("[cfg] device %s, backend %s, config v%ld\n", activeDeviceId(), activeBackend()[0] ? "set" : "not set", (long)cfg.version);
  maintainWifi(millis());
}

void loop() {
  const uint32_t now = millis();

#ifndef GCA_PULSE_SENSOR_NONE
  static uint32_t lastPoxUpdateMs = 0;
  if (poxOk && now - lastPoxUpdateMs >= 10) {  // the MAX30100 locks the bus under heavy polling; 10 ms keeps fall detection solid
    lastPoxUpdateMs = now;
    pox.update();
  }
#endif
  sampleVitals(now);
  {
    const float hr = currentHeartRate(), spo2 = currentSpo2();
    band.tick(hr >= 25 && hr <= 250 && spo2 >= 50 && spo2 <= 100, now);
  }

  if (imuOk && now - lastImuSampleMs >= IMU_SAMPLE_INTERVAL_MS) {
    lastImuSampleMs = now;
    int16_t ax, ay, az;
    if (readAccel(ax, ay, az)) {
      lastMagnitudeG = magnitudeG(ax, ay, az, IMU_LSB_PER_G);
      if (lastMagnitudeG > 2.0f) Serial.printf("[imu] spike %.2f g (raw %d %d %d)\n", lastMagnitudeG, ax, ay, az);
      band.addMotion(lastMagnitudeG);
      if (detector.update(lastMagnitudeG, now)) {
        if (event.active) Serial.printf("[fall] new event while seq %lu still pending; superseding\n", (unsigned long)event.seq);
        startFallEvent(now);
      }
    } else {
      // An aborted transfer (e.g. Wi-Fi interrupt timing) can leave a slave holding SDA. Recover
      // at once rather than leaving fall detection off until the 30 s retry.
      // One glitch is not a failure: read again before touching the bus.
      if (readAccel(ax, ay, az)) {
        lastMagnitudeG = magnitudeG(ax, ay, az, IMU_LSB_PER_G);
      } else {
        imuOk = recoverImu();
        lastImuInitAttemptMs = now;
        if (!imuOk) lastMagnitudeG = 0;
        Serial.println(imuOk ? F("[imu] read glitch - bus recovered, fall detection running")
                             : F("[imu] read failed - fall detection unavailable, retrying every 2 s"));
      }
    }
  } else if (!imuOk && now - lastImuInitAttemptMs >= 2000UL) {
    // Fall detection is the core feature: retry the IMU every 2 s, not 30 s.
    lastImuInitAttemptMs = now;
    imuOk = recoverImu();
    Serial.println(imuOk ? F("[imu] recovered - fall detection running") : F("[imu] still not responding"));
  } else if (!poxOk && now - lastPoxInitAttemptMs >= 30000UL) {
    lastPoxInitAttemptMs = now;
    i2cRecover();
    i2cScan();
#ifndef GCA_PULSE_SENSOR_NONE
    if (!poxOk) {
      poxOk = pox.begin();
      slowI2c();  // the MAX30100 library forces 400 kHz, which this wiring cannot carry reliably
      if (poxOk) pox.setIRLedCurrent(POX_IR_LED_CURRENT);
      Serial.println(poxOk ? F("[pox] MAX30100 ok (recovered)") : F("[pox] MAX30100 still not found"));
    }
#endif
  }

  serviceButton(now);
  serviceBuzzer(now);
  servicePortal();
  maintainWifi(now);
  serviceUpload(now);
  serviceConfigPull(now);
  serviceSms(now);
  serviceSimProbe(now);

  if (now - lastStatusMs >= STATUS_PRINT_INTERVAL_MS) {
    lastStatusMs = now;
    Serial.printf("[status] wifi %s rssi %d | gsm %s sig %d | hr %.0f spo2 %.0f (raw %.0f/%d) | |a| %.2fg | event %s\n", WiFi.status() == WL_CONNECTED ? "up" : "down",
                  WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : 0,
                  simNet == SIMNET_REGISTERED ? "ok" : simNet == SIMNET_SEARCHING ? "NO-NETWORK" : "?", simCsq, currentHeartRate(), currentSpo2(),
#ifndef GCA_PULSE_SENSOR_NONE
                  poxOk ? pox.getHeartRate() : -1.0f, poxOk ? (int)pox.getSpO2() : -1,
#else
                  -1.0f, -1,
#endif
                  lastMagnitudeG, event.active ? "pending" : "none");
  }
  yield();
}
