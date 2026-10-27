# 06 System Architecture

## Status

🟡 In Progress

**Version:** 0.2

**Owner:** Team

**Last Updated:** 20 Aug 2026

## 1. Purpose

This document defines the high-level software and hardware architecture of the Geriatric Care Assistant (GCA) platform.

It describes:

- Major system components
- Communication paths
- Hardware integration
- Telemetry flow
- Application backend
- Database
- Real-time communication
- Alert processing
- Notification processing
- Voice interaction
- System boundaries
- Future expansion

This document serves as the architectural blueprint for frontend, backend, database, notification, voice, algorithm, and hardware integration work.

## 2. System Overview

The Geriatric Care Assistant (GCA) is a privacy-first elderly monitoring platform combining a wearable hardware prototype with a web application and backend services.

The current hardware prototype collects:

- Heart rate
- SpO₂
- Motion/acceleration data
- Fall status
- Wi-Fi signal strength

The ESP8266 acts as the wearable's main controller and communication controller.

The current prototype communicates sensor telemetry to ThingSpeak through Wi-Fi and uses a SIM900A GSM module for emergency SMS communication.

The GCA backend acts as the application control layer between telemetry, application data, alerts, notifications, users, and the web application.

The current architecture therefore consists of:

```
Wearable
    ↓
ThingSpeak Telemetry Layer
    ↓
GCA Backend
    ↓
Web Application
```

while GSM provides an additional hardware-level emergency communication path.

The hardware prototype components and ThingSpeak flow are documented in the hardware integration implementation.

## 3. High-Level Architecture

```
┌────────────────────────────────────────────┐
│              GCA Wearable                  │
│                                            │
│  ESP8266 NodeMCU                           │
│  MPU6500 IMU                               │
│  MAX30100 / MAX30102                       │
│  Piezoelectric Buzzer                      │
│  Push Button                               │
│  SIM900A GSM                               │
│  Battery + Power Regulation                │
└─────────────────────┬──────────────────────┘
                      │
                Wi-Fi / HTTPS
                      │
                      ▼
┌────────────────────────────────────────────┐
│            ThingSpeak                      │
│       Prototype Telemetry Layer            │
│                                            │
│  Heart Rate                                │
│  SpO₂                                      │
│  Fall Status                               │
│  Wi-Fi RSSI                                │
└─────────────────────┬──────────────────────┘
                      │
              Backend Integration
                      │
                      ▼
┌────────────────────────────────────────────┐
│               GCA Backend                  │
│                                            │
│ Authentication                             │
│ Authorization                              │
│ Elder Management                           │
│ Device Management                          │
│ Telemetry Integration                      │
│ Business Logic                             │
│ Alert Processing                           │
│ Notification Processing                    │
│ Medication Management                      │
│ Consent Enforcement                        │
│ Voice Services                             │
│ Audit Logging                              │
└───────────────┬────────────────────────────┘
                │
        ┌───────┼────────┐
        │       │        │
        ▼       ▼        ▼
 PostgreSQL  WebSocket  External Services
        │       │
        │       ▼
        │   GCA Web App
        │
        └─────────────────────────────┐
                                      │
                      ┌───────────────┼──────────────┐
                      ▼               ▼              ▼
                   Elder          Caregiver      Trusted Contact
                   Portal           Portal           Portal

SIM900A
   │
   ▼
GSM Network
   │
   ▼
Emergency SMS
```

## 4. Major Components

### 4.1 Wearable Device

The current wearable prototype consists of:

- ESP8266 NodeMCU
- MPU6500 IMU
- MAX30100/30102
- SIM900A
- Piezoelectric buzzer
- Push button
- 18650 battery
- DC-DC converter

### Responsibilities

- Acquire sensor readings
- Calculate current prototype fall status
- Provide local buzzer feedback
- Accept button input for local alert cancellation/muting
- Send telemetry to ThingSpeak
- Provide GSM emergency SMS capability

The current hardware implementation is documented in the Hardware Integration document.

## 4.2 ThingSpeak Telemetry Layer

ThingSpeak is the current IoT/telemetry layer used by the prototype.

The ESP8266 currently sends:

- Heart rate
- SpO₂
- Fall status
- Wi-Fi RSSI

to the ThingSpeak channel.

### Responsibilities

- Receive prototype telemetry
- Store telemetry feeds
- Provide telemetry retrieval for the GCA backend integration

ThingSpeak is **not** the primary application database.

## 4.3 Backend

The GCA backend is the central application layer.

### Responsibilities

- Authentication
- Authorization
- User management
- Elder management
- Device management
- Telemetry integration
- Alert processing
- Notification processing
- Medication management
- Consent enforcement
- Reports
- Audit logging
- Voice integration
- Real-time event delivery

## 4.4 PostgreSQL

PostgreSQL is the primary application database.

It stores application-level information such as:

- Users
- Elders
- Caregiver relationships
- Trusted contacts
- Devices
- Device assignments
- Alerts
- Notifications
- Medications
- Consent
- Audit logs
- Application state
- Reports and report metadata

PostgreSQL is separate from the current ThingSpeak telemetry layer.

## 4.5 Real-Time Communication

The backend should provide real-time application events to the web application.

Possible real-time events include:

- New emergency
- Alert acknowledgement
- Alert escalation
- Alert resolution
- Notification created
- Device status change

WebSocket communication is used for application events that require immediate UI updates.

## 4.6 Notification Engine

The notification engine is responsible for:

- In-app notifications
- Push notifications where implemented
- Email/SMS integrations where implemented
- Emergency escalation
- Reminder scheduling
- Notification status tracking

The detailed notification rules are defined in **14 Alert & Notification System**.

## 4.7 Voice System

The voice system provides English and Hindi voice interaction.

The voice layer communicates with backend services instead of directly accessing the database.

```
Voice
  ↓
Voice Processing
  ↓
Intent / Action
  ↓
Backend Service
  ↓
Response
```

The exact internal speech-processing implementation is maintained by the algorithm/voice team and must expose a stable software interface to the GCA application.

## 5. Hardware Communication

The current hardware communication architecture is:

```
MPU6500 ─────┐
             │
MAX30100 ────┤
             ▼
         ESP8266
             │
      ┌──────┴───────────┐
      │                  │
     Wi-Fi             SIM900A
      │                  │
      ▼                  ▼
 ThingSpeak          GSM Network
      │                  │
      │                  ▼
      │             Emergency SMS
      │
      ▼
 GCA Backend
```

The current prototype uses I²C between the ESP8266 and sensor devices and serial communication between the ESP8266 and SIM900A.

## 6. Current Telemetry Flow

```
MPU6500
   │
   ├── Motion / Acceleration
   │
   ▼
ESP8266
   │
   ├── Heart Rate
   ├── SpO₂
   ├── Fall Status
   └── Wi-Fi RSSI
   │
   ▼
Wi-Fi
   │
   ▼
ThingSpeak
   │
   ▼
GCA Backend Integration
   │
   ├── Validate
   ├── Normalize
   ├── Update application state
   ├── Trigger relevant events
   └── Deliver to authorized clients
   │
   ▼
GCA Website
```

The current firmware uploads telemetry approximately every 20 seconds.

## 7. Telemetry Data

### Current Telemetry

The current prototype provides:

| Data | Current Support |
| --- | --- |
| Heart Rate | ✅ |
| SpO₂ | ✅ |
| Fall Status | ✅ |
| Wi-Fi RSSI | ✅ |
| Temperature | ❌ |
| Battery Percentage | ❌ |
| Sleep | ❌ |
| Activity Analytics | ❌ Directly |
| GPS | ❌ |

Future sensors and derived analytics may be introduced later.

## 8. Near-Real-Time vs Real-Time

The system distinguishes between sensor telemetry and application events.

### Sensor Telemetry

Current telemetry is **near-real-time** because the prototype uploads data approximately every 20 seconds.

### Application Events

Application events may be delivered in **real time** through WebSocket communication.

Examples:

- Alert created
- Alert acknowledged
- Alert escalated
- Notification created
- Device state changed

The system must not represent 20-second telemetry polling as true real-time sensor streaming.

## 9. Data Processing Flow

```
Telemetry
   ↓
Backend Integration Layer
   ↓
Validation
   ↓
Normalization
   ↓
Application State
   ↓
Algorithm / Event Processing
   ↓
Alert Decision
   ↓
Notification System
   ↓
Frontend
```

The exact algorithmic processing is defined separately in **18 Algorithms**.

## 10. Emergency Architecture

The current system supports multiple emergency paths.

### Hardware Path

```
Fall Event
   ↓
ESP8266
   ↓
Buzzer
   ↓
SIM900A
   ↓
Emergency SMS
```

### Application Path

```
Fall Event / SOS / Voice Emergency
   ↓
GCA Backend
   ↓
Emergency Alert
   ↓
Caregiver
   ↓
Escalation
   ↓
Trusted Contact
   ↓
Further escalation according to policy
```

The exact final relationship between direct GSM fallback and the application escalation path must be finalized during hardware/software integration.

## 11. Application Data Flow

```
User
  ↓
Web Application
  ↓
REST API
  ↓
Authentication
  ↓
Authorization
  ↓
Validation
  ↓
Business Logic
  ↓
PostgreSQL
  ↓
Response
  ↓
Web Application
```

## 12. Real-Time Application Flow

```
Backend Event
      ↓
Event Processor
      ↓
WebSocket
      ↓
Authorized Client
      ↓
UI Update
```

The frontend must not directly consume internal backend events without passing through authorization and the defined real-time interface.

## 13. Device Status Architecture

The current system can determine device activity using telemetry recency and Wi-Fi signal information.

The backend should track:

- Last telemetry timestamp
- Last known Wi-Fi RSSI
- Current device state
- Associated elder
- ThingSpeak channel/device association

A device may be marked stale/offline when no new telemetry arrives within the configured threshold.

The exact timeout should be configurable and finalized during implementation.

## 14. Backend Integration Boundary

The current system uses a **ThingSpeak integration adapter**.

```
ThingSpeak
    ↓
ThingSpeak Adapter
    ↓
Normalized GCA Telemetry
    ↓
Business Logic
```

The remainder of the application should not depend directly on ThingSpeak-specific field numbers.

For example, the frontend should ask for:

```
heartRate
spo2
fallStatus
wifiSignal
```

rather than:

```
field1
field2
field3
field4
```

This allows ThingSpeak to be replaced later without redesigning the frontend.

## 15. Technology Boundaries

| Layer | Current Implementation |
| --- | --- |
| Wearable Controller | ESP8266 |
| Motion Sensor | MPU6500 |
| Health Sensor | MAX30100/30102 |
| GSM | SIM900A |
| Local Alert | Buzzer |
| Local Button | Cancel/Mute |
| Telemetry | ThingSpeak |
| Wi-Fi | ESP8266 Wi-Fi |
| Application Backend | Node.js / Express / TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Frontend | Responsive Web Application |
| Real-Time Application Events | WebSocket |
| Voice | English + Hindi |

## 16. Security Boundaries

The architecture follows these security boundaries:

```
Wearable
   ↓
Device / Telemetry Authentication
   ↓
ThingSpeak / Integration Layer
   ↓
Backend Authorization
   ↓
Application Services
   ↓
PostgreSQL
   ↓
Authorized Frontend
```

The browser must never directly access:

- PostgreSQL
- Device credentials
- ThingSpeak write credentials
- Internal service credentials

## 17. Current System Limitations

The current prototype does not yet include:

- BLE communication
- ESP32
- Raspberry Pi Smart Home Hub
- Temperature sensor
- Battery percentage telemetry
- Direct wearable → GCA backend ingestion
- Multi-device support
- Full smart-home integration

These are future or next-stage capabilities.

## 18. Future Architecture

The architecture should allow future migration from:

```
Current

ESP8266
   ↓
ThingSpeak
   ↓
GCA Backend
```

to:

```
Future

Wearable
   ↓
Direct Secure Device API
   ↓
GCA Backend
```

Similarly, the future Smart Home Hub may become:

```
Wearable
   ↓
Smart Home Hub
   ↓
GCA Backend
   ↓
GCA Website
```

The frontend should not need to be redesigned simply because the telemetry source changes.

## 19. Future Expansion

Future capabilities include:

- Raspberry Pi Smart Home Hub
- Additional wearable sensors
- Temperature monitoring
- Battery telemetry
- Direct device-to-backend communication
- Additional health sensors
- Advanced AI analysis
- Doctor portal
- Hospital integration
- Smart home integration
- Multi-language voice interaction
- Remote firmware updates

These are not part of the current MVP unless explicitly added to the implementation scope.

## 20. Open Questions

- [ ]  Final ThingSpeak → Backend ingestion method
- [ ]  Final ThingSpeak read/API authentication
- [ ]  Exact telemetry polling interval
- [ ]  Exact device-offline timeout
- [ ]  Final direct-device API for future hardware
- [ ]  Final GSM fallback relationship with backend escalation
- [ ]  Final voice service interface
- [ ]  Final algorithm → backend integration contract
- [ ]  Final production deployment architecture