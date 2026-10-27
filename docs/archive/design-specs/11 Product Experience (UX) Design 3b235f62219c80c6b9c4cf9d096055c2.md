# 11 Product Experience (UX) Design

**Status:** 🟢 Conceptually Locked

**Version:** 0.2

**Owner:** Team

**Last Updated:** 20 Aug 2026

## 1. Purpose

This document defines the overall user experience of the Geriatric Care Assistant (GCA) platform.

It describes how different users interact with the platform, how information is organized, how navigation is structured, how important information is prioritized, and how accessibility is maintained.

The goal is to create:

- A very simple experience for Elders
- An efficient monitoring experience for Caregivers
- A reassuring and controlled experience for Trusted Contacts
- A technical system-management experience for Platform Administrators

The experience must remain consistent with the privacy, permission, alert, notification, hardware, and security policies defined elsewhere in the Architecture Bible.

---

# 2. UX Principles

## 2.1 Simplicity First

Every interaction should require the minimum number of steps necessary.

The system should avoid unnecessary screens, dialogs, technical terminology, and configuration.

---

## 2.2 Elder First

The Elder interface must prioritize:

- Simplicity
- Large controls
- Clear language
- Readability
- Accessibility
- Voice interaction
- Easy emergency access

The Elder should not need technical knowledge to operate the platform.

---

## 2.3 Safety Before Convenience

Critical safety actions must be easier to access than normal application functionality.

Emergency actions must never be buried inside complex navigation.

---

## 2.4 Privacy by Default

Users should only see information relevant to their role and authorized relationships.

The frontend must not expose information simply because the backend happens to return it.

---

## 2.5 Progressive Disclosure

The system should show the most important information first.

Additional details should be available when the user chooses to inspect them.

Example:

```
Simple Status
     ↓
View Details
     ↓
Detailed Health / Event Information
```

This principle is especially important for the Elder interface.

## 2.6 Immediate Feedback

Important actions should provide clear feedback.

Examples:

- Alert acknowledgement
- Medication confirmation
- Device registration
- Consent changes
- Emergency actions
- Voice interactions

Feedback may be:

- Visual
- Audio
- Voice
- Haptic where supported

---

## 2.7 Consistency

The same action should look and behave consistently throughout the application.

Examples:

- Acknowledge Alert
- Save
- Cancel
- Back
- View Details
- Retry

---

## 2.8 No Color-Only Communication

Important information must never depend only on color.

Emergency states must use:

- Color
- Icon
- Text
- Appropriate positioning

---

# 3. Design Philosophy

GCA uses role-specific interfaces.

Each role receives only the functionality relevant to its responsibilities.

The interface complexity should vary by role.

```
Elder
→ Simple and accessible

Caregiver
→ Detailed and action-oriented

Trusted Contact
→ Summary-focused

Platform Administrator
→ System-focused
```

The platform follows a responsive web-app approach.

The application must support:

- Mobile
- Tablet
- Desktop

---

# 4. Current Product Scope

The current software platform consists of:

- Elder experience
- Caregiver experience
- Trusted Contact experience
- Platform Administrator experience
- Authentication
- Monitoring
- Alerts
- Notifications
- Medication
- Reports
- Device management
- Consent management
- Voice interaction
- Emergency workflows

The current wearable prototype provides:

- Heart rate
- SpO₂
- Fall status
- Wi-Fi signal strength

The current wearable telemetry is treated as **near-real-time**, not continuous real-time sensor streaming, because the current prototype uploads telemetry approximately every 20 seconds.

Application-level events such as alert acknowledgement, escalation, and notification updates may still be delivered in real time through the backend's real-time communication layer.

---

# 5. Information Architecture

## 5.1 Elder

```
Home
│
├── Health
├── Medication
├── Voice Assistant
├── Emergency
├── Notifications
├── Profile
└── Settings
```

The Elder interface should keep the most important functionality close to the Home screen.

---

## 5.2 Caregiver

```
Dashboard
│
├── Elders
│   └── Elder Details
│       ├── Overview
│       ├── Monitoring
│       ├── Alerts
│       ├── Medication
│       ├── Reports
│       ├── Medical History
│       ├── Device
│       └── Privacy / Consent
│
├── Alerts
├── Reports
├── Devices
├── Notifications
├── Profile
└── Settings
```

---

## 5.3 Trusted Contact

```
Dashboard
│
├── Elder Overview
├── Major Alerts
├── Reports
├── Emergency History
├── Notifications
├── Profile
└── Settings
```

The Trusted Contact should not receive the full Caregiver experience.

---

## 5.4 Platform Administrator

```
Dashboard
│
├── Users
├── Devices
├── System Health
├── Audit Logs
├── Configuration
├── Security Events
└── Settings
```

The Administrator interface is focused on platform operation rather than elder-care management.

---

# 6. Navigation Philosophy

Navigation should be role-based.

Users should not see options unrelated to their responsibilities.

Navigation should remain shallow.

Important functionality should normally be reachable within a small number of interactions.

The Elder interface should have fewer navigation choices than the Caregiver interface.

---

# 7. Elder Experience

The Elder Home screen should answer:

```
Am I okay?

What do I need to do?

Do I have an important reminder?

How do I get help?
```

The Home screen should prioritize:

- Current health status
- Medication
- Important reminders
- Emergency/help access
- Voice assistant

Detailed information should remain secondary.

---

# 8. Elder Health Experience

The Elder may view:

- Heart rate
- SpO₂
- Fall/event status
- Device connectivity
- Last update time

Temperature and battery percentage are not part of the current hardware telemetry and therefore are not current MVP health-monitoring features.

---

# 9. Caregiver Experience

The Caregiver is the primary operational user.

The Caregiver experience must prioritize:

```
Emergency Alerts
Critical Alerts
Elders Requiring Attention
Medication Issues
Device Problems
Recent Activity
```

The Caregiver should be able to identify important issues immediately after opening the application.

---

# 10. Monitoring Experience

The current monitoring experience is based on near-real-time telemetry.

Current telemetry:

```
Heart Rate
SpO₂
Fall Status
Wi-Fi Signal Strength
Last Updated Time
```

The application must clearly show the timestamp associated with telemetry.

Example:

```
Heart Rate
82 BPM

Last updated:
20 seconds ago
```

If telemetry becomes stale, the UI must communicate that the displayed value may no longer represent the current device state.

---

# 11. Trusted Contact Experience

Trusted Contacts should receive a simplified experience.

The primary goal is:

- Understand whether the Elder is safe
- See major alerts
- See relevant reports
- Respond during emergencies
- Contact the Caregiver

Trusted Contacts should not receive routine technical notifications.

---

# 12. Administrator Experience

The Platform Administrator should focus on:

- Platform health
- User management
- Device infrastructure
- Security events
- Audit logs
- System configuration

The Administrator must not automatically receive private elder health information.

---

# 13. User Journey — Elder

```
Login
  ↓
Elder Home
  ↓
View Status
  ↓
Medication / Voice / Emergency
  ↓
Profile / Settings
```

---

# 14. User Journey — Caregiver

```
Login
  ↓
Caregiver Dashboard
  ↓
Select Elder
  ↓
Monitor Status
  ↓
Alert Appears
  ↓
View Alert
  ↓
Acknowledge / Resolve / Escalate
  ↓
Return to Monitoring
```

---

# 15. User Journey — Trusted Contact

```
Login
  ↓
Trusted Contact Dashboard
  ↓
Elder Summary
  ↓
Major Emergency
  ↓
View Details
  ↓
Contact Caregiver / Respond
```

---

# 16. User Journey — Administrator

```
Login
  ↓
System Dashboard
  ↓
System Health
  ↓
Users / Devices / Audit Logs
  ↓
Configuration
```

---

# 17. Accessibility

The Elder interface must prioritize accessibility.

Requirements include:

- Large typography
- Large touch controls
- High contrast
- Clear icons
- Minimal text entry
- Simple language
- Voice support
- Clear success/error feedback
- Easy emergency access
- Keyboard accessibility where applicable
- Screen-reader support

---

# 18. Responsive Strategy

The application is responsive across:

```
Mobile
Tablet
Desktop
```

## Mobile

Prioritize:

- Vertical layouts
- Large touch controls
- Stacked cards
- Essential information
- Simple navigation

## Tablet

Use:

- Multi-column layouts where useful
- Larger monitoring areas
- Expanded cards

## Desktop

Use:

- Sidebar navigation
- Multi-column dashboards
- Tables
- Expanded charts
- Simultaneous monitoring panels

The underlying functionality should remain consistent across devices.

---

# 19. Current Hardware UX Boundary

The website does not communicate directly with the wearable.

Current telemetry path:

```
Wearable
  ↓
ThingSpeak
  ↓
GCA Backend
  ↓
GCA Website
```

The current hardware provides:

- Heart rate
- SpO₂
- Fall status
- Wi-Fi RSSI

The website must not represent unsupported hardware data as available.

---

# 20. Emergency UX Principle

The web application must provide immediate visibility of emergency states.

A caregiver should not have to refresh the browser to discover an application-generated emergency event.

Application-level emergency updates should be delivered through the backend real-time communication mechanism.

---

# 21. Voice UX

The initial voice assistant supports:

- English
- Hindi

The voice system is an additional interface to existing GCA services.

Voice should not create a separate permission or emergency system.

---

# 22. Future Expansion

Future capabilities may include:

- Smart Home Hub
- Temperature monitoring
- Battery telemetry
- Additional wearable sensors
- Additional languages
- More advanced voice interaction
- Doctor portal
- Hospital integration
- Smart home integration