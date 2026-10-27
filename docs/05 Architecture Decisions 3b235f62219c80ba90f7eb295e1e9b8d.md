# 05 Architecture Decisions

| ID | Decision | Status | Owner | Date | Reason |
| --- | --- | --- | --- | --- | --- |
| D-001 | User Roles & Relationship Model | 🟢 Locked | Team | 05 Aug 2026 | Defined all software users, hierarchy and Version 1 relationships. |
| D-002 | Privacy Philosophy | 🟢 Locked | Team | 05 Aug 2026 | Adopted Privacy through Least Privilege and Safety through Guaranteed Transparency. |
| D-003 | Consent Management | 🟢 Locked | Team | 05 Aug 2026 | Clinical information follows consent settings while emergency information cannot be hidden. |
| D-004 | Notification Hierarchy | 🟢 Locked | Team | 05 Aug 2026 | Alerts escalate from Caregiver → Trusted Contact → Emergency Services. |

| D-005 | Current Wearable Architecture | 🟢 Locked | Team | 20 Aug 2026 | Current prototype uses ESP8266 NodeMCU with MPU6500, MAX30100/30102, SIM900A, buzzer, button and Wi-Fi. |
| --- | --- | --- | --- | --- | --- |
| D-006 | Prototype Telemetry Layer | 🟢 Locked | Team | 20 Aug 2026 | Current ESP8266 prototype sends HR, SpO₂, fall status and Wi-Fi RSSI to ThingSpeak. |
| D-007 | PostgreSQL as Application Database | 🟢 Locked | Team | 20 Aug 2026 | Application state, users, permissions, alerts, notifications, medications and audit data remain separate from prototype telemetry. |
| D-008 | Backend Telemetry Adapter | 🟢 Locked | Team | 20 Aug 2026 | The web application must access hardware telemetry through the GCA backend rather than directly accessing ThingSpeak. |
| D-009 | Current Telemetry is Near-Real-Time | 🟢 Locked | Team | 20 Aug 2026 | Current firmware uploads telemetry approximately every 20 seconds. |
| D-010 | Temperature is Future Scope | 🟢 Locked | Team | 20 Aug 2026 | No temperature sensor is present in the current hardware prototype. |
| D-011 | Battery Percentage is Future Scope | 🟢 Locked | Team | 20 Aug 2026 | The current prototype has a battery but does not measure and transmit battery percentage to the software. |
| D-012 | Current Hardware Button is Cancel/Mute | 🟢 Locked | Team | 20 Aug 2026 | The implemented button mutes the local fall buzzer and does not currently initiate SOS. |
| D-013 | SIM900A is Hardware Emergency Fallback | 🟡 Pending Firmware Alignment | Team | 20 Aug 2026 | Current prototype sends SMS directly after fall detection; final integration must align this with the GCA escalation architecture. |
| D-014 | Raspberry Pi Smart Home Hub is Future Scope | 🟢 Locked | Team | 20 Aug 2026 | The current prototype does not use a Raspberry Pi hub. |
| D-015 | BLE is Future Scope | 🟢 Locked | Team | 20 Aug 2026 | The current prototype communicates through ESP8266 Wi-Fi rather than BLE. |
| D-016 | Direct Device → GCA Backend Communication is Future Scope | 🟢 Locked | Team | 20 Aug 2026 | Current hardware communicates through ThingSpeak rather than directly with the GCA backend. |
| D-017 | Current Health Telemetry | 🟢 Locked | Team | 20 Aug 2026 | Current telemetry consists of heart rate, SpO₂, fall status and Wi-Fi RSSI. |
| D-018 | Voice Assistant Language | 🟢 Locked | Team | 20 Aug 2026 | Initial voice assistant supports English and Hindi. |

| D-019 | Final Voice Processing Architecture | 🟡 Pending Verification | Algorithm Team | 20 Aug 2026 | Final speech-to-speech implementation and service interface must be verified from the algorithm team's actual implementation. |
| --- | --- | --- | --- | --- | --- |