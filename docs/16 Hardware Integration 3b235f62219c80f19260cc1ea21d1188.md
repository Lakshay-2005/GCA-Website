# 16 Hardware Integration

**Status:** 🟢 Prototype Defined / Integration Pending

**Version:** 0.2

**Owner:** Hardware Team

**Last Updated:** 20 Aug 2026

# 1. Purpose

This document defines the hardware currently implemented for the Geriatric Care Assistant (GCA) prototype and the interface between the hardware and the GCA software platform.

The document describes:

- Hardware components
- Embedded controller
- Sensors
- Local alerts
- GSM fallback
- Telemetry
- Communication
- Device identity
- Device registration
- Software integration
- Current limitations
- Future hardware expansion

The detailed embedded firmware implementation is maintained by the hardware team.

# 2. Current Hardware Prototype

| Component | Purpose |
| --- | --- |
| LoLin NodeMCU V3 / ESP8266MOD | Main microcontroller and Wi-Fi communication |
| MPU6500 | Motion and fall detection |
| MAX30100 / MAX30102 | Heart-rate and SpO₂ monitoring |
| SIM900A | Emergency GSM SMS |
| Piezoelectric Buzzer | Local audible alert |
| Push Button | Cancel/mute local fall alert |
| 18650 Li-ion Battery | Portable power |
| DC-DC Converter | Voltage regulation |
| PCB / Perfboard | Hardware assembly |
| Jumper Wires | Electrical connections |

# 3. Embedded Development

The current firmware is developed using:

- Arduino IDE
- Embedded C/C++
- ESP8266 board package

The firmware is responsible for:

- Sensor initialization
- Sensor data acquisition
- Fall-threshold processing
- Heart-rate acquisition
- SpO₂ acquisition
- Wi-Fi communication
- ThingSpeak communication
- Buzzer control
- Push-button handling
- SIM900A communication
- Serial debugging

# 4. Controller

The LoLin NodeMCU V3 using the ESP8266MOD acts as the primary controller.

Its responsibilities include:

- Reading connected sensors
- Processing motion data
- Calculating the current prototype fall status
- Reading heart rate
- Reading SpO₂
- Connecting to Wi-Fi
- Uploading telemetry to ThingSpeak
- Controlling the buzzer
- Reading the physical button
- Communicating with SIM900A

# 5. MPU6500

The MPU6500 is used for motion and fall-related detection.

The current firmware reads:

```
AX
AY
AZ
GX
GY
GZ
```

The accelerometer values are converted into G units.

The resultant acceleration is calculated as:

```
Total Acceleration = √(Ax² + Ay² + Az²)
```

The current prototype uses:

```
FALL_THRESHOLD = 2.5G
```

When:

```
Total Acceleration > 2.5G
```

the current firmware marks the event as a fall detection.

This is the current prototype implementation and is not necessarily the final algorithm used by the algorithm team.

# 6. MAX30100 / MAX30102

The MAX30100/30102 pulse-oximeter sensor provides:

- Heart rate
- SpO₂

The firmware continuously updates the sensor and obtains:

```
Heart Rate
SpO₂
```

These values are currently transmitted to ThingSpeak.

# 7. SIM900A

The SIM900A provides an independent GSM emergency communication path.

Current prototype flow:

```
Fall Detected
      ↓
ESP8266
      ↓
SIM900A
      ↓
GSM Network
      ↓
Emergency SMS
```

The current firmware sends the SMS immediately after the fall threshold is detected.

The final software/hardware integration must align this path with the GCA emergency escalation architecture.

# 8. Buzzer

The piezoelectric buzzer provides local audible feedback.

Current prototype behavior:

```
Fall Detected
      ↓
Buzzer ON
```

The buzzer can be muted by the physical push button.

# 9. Push Button

The current push button is a local cancel/mute control for the fall buzzer.

Current behavior:

```
Fall Detected
      ↓
Buzzer ON
      ↓
Button Pressed
      ↓
Buzzer Muted
```

The current physical button is not an SOS button.

Any future SOS-button behavior must be explicitly implemented and documented as a separate hardware revision.

# 10. Power System

The current prototype uses:

- 18650 Li-ion battery cells
- DC-DC converter

The battery provides portable power to the wearable prototype.

The current software does not receive a battery-percentage measurement from the hardware.

Therefore:

```
Battery Hardware
=
Current

Battery Percentage Telemetry
=
Not Currently Implemented
```

# 11. Current Telemetry

The current prototype provides the following telemetry:

| Telemetry | Current Support |
| --- | --- |
| Heart Rate | Yes |
| SpO₂ | Yes |
| Fall Status | Yes |
| Wi-Fi RSSI | Yes |
| Temperature | No |
| Battery Percentage | No |
| GPS | No |
| Sleep | No |
| Advanced Activity Classification | No |

# 12. ThingSpeak Integration

The ESP8266 connects to Wi-Fi and sends telemetry to ThingSpeak using the ThingSpeak REST API.

Current ThingSpeak fields:

| Field | Data |
| --- | --- |
| Field 1 | Heart Rate |
| Field 2 | SpO₂ |
| Field 3 | Fall Status |
| Field 4 | Wi-Fi RSSI |

The current firmware uploads telemetry approximately every 20 seconds.

# 13. Telemetry Frequency

The current prototype uploads telemetry approximately every 20 seconds.

Therefore the website must describe the current wearable telemetry as:

```
Near-Real-Time Telemetry
```

It must not be described as:

```
Continuous Real-Time Sensor Streaming
```

Application events such as alert acknowledgement and escalation may still be delivered in real time through the backend.

# 14. Current Hardware Communication

The current hardware communication paths are:

```
MPU6500
   │
   │ I²C
   ▼
ESP8266
   ▲
   │ I²C
MAX30100 / MAX30102
```

and:

```
ESP8266
   │
   │ SoftwareSerial
   ▼
SIM900A
```

and:

```
ESP8266
   │
   │ Wi-Fi
   ▼
ThingSpeak
```

# 15. Current Hardware-to-Software Architecture

The complete current data flow is:

```
┌──────────────────────────────┐
│        GCA Wearable          │
│                              │
│ ESP8266                      │
│ MPU6500                      │
│ MAX30100 / MAX30102          │
│ Buzzer                       │
│ Push Button                  │
│ SIM900A                      │
└──────────────┬───────────────┘
               │
          Wi-Fi / HTTP
               │
               ▼
┌──────────────────────────────┐
│          ThingSpeak          │
│                              │
│ Heart Rate                   │
│ SpO₂                         │
│ Fall Status                  │
│ Wi-Fi RSSI                   │
└──────────────┬───────────────┘
               │
       Backend Integration
               │
               ▼
┌──────────────────────────────┐
│         GCA Backend          │
│                              │
│ Telemetry Integration        │
│ Device Management            │
│ Alert Processing             │
│ Notification Processing      │
│ Authentication               │
│ Authorization                │
└──────────────┬───────────────┘
               │
        ┌──────┴──────┐
        ▼             ▼
 PostgreSQL       WebSocket
        │             │
        └──────┬──────┘
               ▼
        GCA Web Application
```

The SIM900A provides an independent GSM emergency path:

```
SIM900A
   ↓
GSM Network
   ↓
Emergency SMS
```

# 16. Software Integration Boundary

The frontend does not communicate directly with:

- ESP8266
- ThingSpeak
- SIM900A
- PostgreSQL

The correct architecture is:

```
Wearable
   ↓
ThingSpeak
   ↓
GCA Backend
   ↓
GCA Web Application
```

The backend acts as the abstraction and authorization layer.

# 17. ThingSpeak Backend Adapter

The GCA backend should use a dedicated ThingSpeak integration/adapter.

Responsibilities:

- Retrieve ThingSpeak telemetry
- Authenticate using server-side credentials where required
- Parse ThingSpeak responses
- Convert ThingSpeak fields into normalized GCA fields
- Validate telemetry
- Detect stale telemetry
- Associate the ThingSpeak channel with the registered Device
- Pass normalized telemetry to backend services

The rest of the application must not depend directly on ThingSpeak field numbers.

# 18. Normalized Telemetry

The backend should expose normalized application fields:

```
heartRate
spo2
fallStatus
wifiRssi
timestamp
```

The frontend should never work directly with:

```
field1
field2
field3
field4
```

# 19. Device Identity

Every wearable must have a unique GCA Device ID.

The Device ID is separate from:

- ThingSpeak Channel ID
- Elder ID
- User ID

Relationship:

```
GCA Device ID
      ↓
Telemetry Source
      ↓
ThingSpeak Channel
      ↓
Elder
```

The ThingSpeak channel must never be treated as the Elder's identity.

# 20. Device Registration

The current application should use device registration and assignment rather than BLE pairing.

Flow:

```
Authorized Caregiver
        ↓
Register Device
        ↓
Associate ThingSpeak Channel
        ↓
Assign Device to Elder
        ↓
Device Monitoring
```

The current prototype does not use BLE for device pairing.

# 21. Device States

The software may maintain the following device states:

```
REGISTERED
ACTIVE
STALE
OFFLINE
MAINTENANCE
DISABLED
```

The exact state should be derived from the actual device/telemetry condition.

# 22. Device Online / Offline Detection

Because the current hardware sends telemetry periodically, the backend can use telemetry freshness to determine device status.

Example:

```
Recent telemetry
      ↓
ONLINE

Telemetry delayed
      ↓
STALE

No telemetry beyond configured threshold
      ↓
OFFLINE
```

The exact offline timeout must be configurable.

# 23. Current Fall Detection Prototype

The current hardware implementation performs:

```
Read MPU6500
      ↓
Calculate resultant acceleration
      ↓
Compare with 2.5G
      ↓
Threshold exceeded?
      ↓
Yes
      ↓
fallDetected = true
```

The current prototype then:

- Activates the buzzer
- Sends GSM SMS
- Uploads fall status to ThingSpeak

The final algorithm specification is maintained separately by the algorithm team.

# 24. Current Fall Prototype Limitation

The current firmware sends the GSM SMS immediately after detecting the fall.

The current button only mutes the buzzer and does not prevent an SMS that has already been sent.

The hardware implementation should therefore be treated as a prototype behavior that still requires alignment with the final GCA emergency architecture.

# 25. Current GSM Fallback

The GSM path provides an additional communication mechanism independent of the web application's notification channel.

Current architecture:

```
Fall Detected
      ↓
ESP8266
      ↓
SIM900A
      ↓
GSM Network
      ↓
Emergency SMS
```

The final production behavior must determine exactly how this fallback interacts with the GCA backend's caregiver/trusted-contact escalation.

# 26. Hardware Event Boundary

The hardware may generate events such as:

```
FALL_DETECTED
SOS_TRIGGERED
DEVICE_STATUS
```

However, the current prototype does not currently implement a physical SOS button.

The actual current physical button operation is:

```
CANCEL / MUTE LOCAL ALERT
```

# 27. Hardware Reliability

The software should assume hardware communication can fail.

Potential failures:

- Wi-Fi disconnected
- ThingSpeak unavailable
- SIM900A unavailable
- Sensor unavailable
- Device powered off
- Device data becomes stale
- Malformed telemetry

The backend must detect relevant failures and expose appropriate device status.

# 28. Hardware Security

Hardware communication credentials must be kept secure.

Requirements:

- Never expose Wi-Fi credentials to the frontend.
- Never expose ThingSpeak write credentials to the frontend.
- Do not commit production credentials to source control.
- Rotate credentials if they are exposed.
- Use separate development and production credentials.
- Use secure communication for production telemetry.

# 29. Current Hardware Limitations

The current prototype does not implement:

- BLE
- ESP32
- Raspberry Pi Smart Home Hub
- Temperature sensor
- Battery percentage telemetry
- GPS
- Direct wearable-to-GCA backend communication
- Physical SOS button
- Full multi-stage software fall confirmation
- Complete application-level escalation directly from the wearable

# 30. Future Hardware Expansion

Possible future additions:

- Temperature sensor
- Battery voltage sensing
- ESP32-based hardware revision
- BLE
- Raspberry Pi Smart Home Hub
- Additional physiological sensors
- Additional environmental sensors
- Direct secure device-to-backend communication
- Physical SOS button
- More advanced local processing

# 31. Hardware Replacement Principle

The rest of the GCA application should not depend on the current ThingSpeak implementation.

Current:

```
Wearable
   ↓
ThingSpeak
   ↓
Backend
```

Future:

```
Wearable
   ↓
Direct Secure Device API
   ↓
Backend
```

The frontend API and core application business logic should remain stable.

# 32. Development Responsibility Boundary

## Hardware Team

Responsible for:

- Hardware assembly
- Sensor integration
- Embedded firmware
- Local fall detection implementation
- Buzzer
- Button
- GSM
- Power
- Device communication

## Software Team

Responsible for:

- Device registration
- Device assignment
- ThingSpeak integration
- Telemetry normalization
- Device state
- Alerts
- Notifications
- Escalation
- Dashboard
- Reports
- Authentication
- Authorization
- Consent
- Audit logging

## Shared Responsibility

- Hardware-to-software event contract
- Emergency flow
- Final fall algorithm integration
- Reliability testing
- End-to-end testing

# 33. Open Questions

- Final ThingSpeak-to-backend polling implementation
- Final device-offline timeout
- Final GSM fallback behavior
- Final relationship between GSM SMS and GCA escalation
- Final physical SOS implementation
- Final cancellation window
- Final battery sensing implementation
- Final temperature sensor integration
- Final direct-device API
- Final algorithm integration contract