/*
  GCA wearable - HARDWARE CHECK (single file, Arduino IDE)
  ---------------------------------------------------------
  Board:  NodeMCU 1.0 (ESP-12E Module)   [Tools > Board > ESP8266 Boards]
  Needs:  only the ESP8266 board package. No extra libraries.
  Serial Monitor: 115200 baud.

  What it checks, every 3 seconds:
   1. D2 (SDA) and D3 (button) are NOT shorted together  <- the fault we found
   2. I2C scan on SDA=D2, SCL=D1
   3. IMU (MPU6050 / MPU6500) answers and gives ~1.00 g at rest
   4. MAX30100 answers (part id 0x11)
   5. Button on D3: press it -> "BUTTON PRESSED"
   Then it watches motion: SHAKE the board -> "FALL DETECTED" + buzzer beeps.

  Wiring: IMU + MAX30100: VCC->3V3, GND->GND, SDA->D2, SCL->D1
          Buzzer->D5, Button between D3 and GND, SIM900A TX->D6, RX->D7
  Do NOT hold the button while powering on / uploading (D3 is the boot pin).
*/
#include <Wire.h>

#define SDA_PIN D2
#define SCL_PIN D1
#define BUTTON  D3
#define BUZZER  D5

const float FALL_THRESHOLD_G = 2.0;  // |a| above this = fall (IMU set to +-8 g)
uint8_t imuAddr = 0;
bool imuOk = false;

bool i2cPresent(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }

bool readReg(uint8_t dev, uint8_t reg, uint8_t* buf, uint8_t n) {
  Wire.beginTransmission(dev); Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)dev, (int)n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}
void writeReg(uint8_t dev, uint8_t reg, uint8_t v) {
  Wire.beginTransmission(dev); Wire.write(reg); Wire.write(v); Wire.endTransmission();
}

// Drive A high/low and see if B follows (B pre-charged to the opposite level).
int followCount(int a, int b) {
  int f = 0;
  for (int i = 0; i < 10; i++) {
    int lvl = i & 1;
    pinMode(b, OUTPUT); digitalWrite(b, !lvl); delayMicroseconds(20); pinMode(b, INPUT);
    pinMode(a, OUTPUT); digitalWrite(a, lvl); delayMicroseconds(200);
    if (digitalRead(b) == lvl) f++;
    pinMode(a, INPUT);
  }
  return f;
}

void startI2C() {
  digitalWrite(SDA_PIN, LOW); digitalWrite(SCL_PIN, LOW);  // ESP8266 core needs latches at 0
  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(100000);
}

void runChecks() {
  Serial.println(F("\n================ GCA HARDWARE CHECK ================"));

  // 1. Short test D2 <-> D3
  int f = followCount(SDA_PIN, BUTTON);
  Serial.printf("[1] D2-D3 short test: %d/10 -> %s\n", f,
                f >= 9 ? "FAIL: D2 and D3 ARE SHORTED - fix the solder" : "OK (not shorted)");
  pinMode(BUTTON, INPUT_PULLUP);

  // 2. Bus idle levels + scan
  startI2C();
  pinMode(SDA_PIN, INPUT_PULLUP); pinMode(SCL_PIN, INPUT_PULLUP); delay(2);
  int sda = digitalRead(SDA_PIN), scl = digitalRead(SCL_PIN);
  startI2C();
  Serial.printf("[2] I2C idle: SDA(D2)=%d SCL(D1)=%d %s\n", sda, scl,
                (sda && scl) ? "OK" : "FAIL: line stuck LOW (sensor unpowered or shorted to GND)");
  Serial.print(F("    devices found:"));
  int n = 0;
  for (uint8_t a = 1; a < 127; a++) if (i2cPresent(a)) { Serial.printf(" 0x%02X", a); n++; }
  Serial.println(n ? "" : " NONE (check sensor VCC=3V3, GND, SDA=D2, SCL=D1)");

  // 3. IMU
  imuOk = false;
  imuAddr = i2cPresent(0x68) ? 0x68 : (i2cPresent(0x69) ? 0x69 : 0);
  if (!imuAddr) {
    Serial.println(F("[3] IMU: NOT FOUND at 0x68/0x69 -> fall detection impossible"));
  } else {
    uint8_t who = 0; readReg(imuAddr, 0x75, &who, 1);
    writeReg(imuAddr, 0x6B, 0x01);  // wake
    writeReg(imuAddr, 0x1C, 0x10);  // +-8 g
    delay(50);
    uint8_t b[6];
    if (readReg(imuAddr, 0x3B, b, 6)) {
      float x = (int16_t)(b[0] << 8 | b[1]) / 4096.0, y = (int16_t)(b[2] << 8 | b[3]) / 4096.0,
            z = (int16_t)(b[4] << 8 | b[5]) / 4096.0;
      float g = sqrt(x * x + y * y + z * z);
      imuOk = g > 0.7 && g < 1.3;
      Serial.printf("[3] IMU at 0x%02X, WHO_AM_I=0x%02X, at rest |a|=%.2f g -> %s\n", imuAddr, who, g,
                    imuOk ? "OK" : "SUSPECT (should be ~1.00 g when still)");
    } else {
      Serial.println(F("[3] IMU found but read FAILED"));
    }
  }

  // 4. MAX30100
  if (i2cPresent(0x57)) {
    uint8_t id = 0; readReg(0x57, 0xFF, &id, 1);
    Serial.printf("[4] MAX30100 at 0x57, part id 0x%02X -> %s\n", id,
                  id == 0x11 ? "OK" : (id == 0x15 ? "this is a MAX30102 (different driver)" : "SUSPECT"));
  } else {
    Serial.println(F("[4] MAX30100: NOT FOUND at 0x57"));
  }

  // 5. Button
  Serial.printf("[5] Button D3 now: %s\n", digitalRead(BUTTON) == LOW ? "PRESSED (or stuck/shorted LOW)" : "released OK");
  Serial.println(F("--> Now SHAKE the board hard: you should see FALL DETECTED and hear the buzzer."));
}

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(BUZZER, OUTPUT); digitalWrite(BUZZER, LOW);
  pinMode(BUTTON, INPUT_PULLUP);
  // Short beep = buzzer works
  digitalWrite(BUZZER, HIGH); delay(150); digitalWrite(BUZZER, LOW);
  runChecks();
}

unsigned long lastCheck = 0, lastPrint = 0;
float peak = 0;

void loop() {
  if (imuOk) {
    uint8_t b[6];
    if (readReg(imuAddr, 0x3B, b, 6)) {
      float x = (int16_t)(b[0] << 8 | b[1]) / 4096.0, y = (int16_t)(b[2] << 8 | b[3]) / 4096.0,
            z = (int16_t)(b[4] << 8 | b[5]) / 4096.0;
      float g = sqrt(x * x + y * y + z * z);
      if (g > peak) peak = g;
      if (g > FALL_THRESHOLD_G) {
        Serial.printf(">>> FALL DETECTED  |a| = %.2f g <<<\n", g);
        digitalWrite(BUZZER, HIGH); delay(1000); digitalWrite(BUZZER, LOW);
        delay(1000);
      }
    }
  }
  if (digitalRead(BUTTON) == LOW) { Serial.println("BUTTON PRESSED"); delay(300); }

  if (millis() - lastPrint > 500) {
    lastPrint = millis();
    if (imuOk) Serial.printf("motion peak last 0.5 s: %.2f g (fall above %.1f g)\n", peak, FALL_THRESHOLD_G);
    peak = 0;
  }
  if (millis() - lastCheck > 15000) { lastCheck = millis(); runChecks(); }
  delay(20);
}
