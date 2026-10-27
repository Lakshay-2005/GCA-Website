# 13 UI Specifications

**Status:** 🟡 In Progress

**Version:** 0.2

**Owner:** Frontend Team

**Last Updated:** 20 Aug 2026

# 1. Purpose

This document defines the exact interface requirements for the Geriatric Care Assistant (GCA) web application.

It translates the Product Experience (UX) Design and Design System into screen-level implementation requirements.

Each screen specification defines:

- Purpose
- User roles
- Route
- Entry points
- Information displayed
- Primary actions
- Secondary actions
- Permissions
- Data dependencies
- Loading state
- Empty state
- Error state
- Success state
- Emergency behavior
- Responsive behavior
- Accessibility requirements

The frontend must follow this document together with:

- 03 User Roles
- 04 Information Policy
- 08 API Design
- 09 API Specification
- 11 Product Experience (UX) Design
- 12 Design System
- 14 Alert & Notification System
- 15 Voice Interaction System
- 16 Hardware Integration
- 17 Security

# 2. Application Platform

GCA is initially implemented as a responsive web application.

Supported environments:

- Mobile
- Tablet
- Desktop

The application must not require the physical wearable to have its own application interface.

The current wearable communicates through the hardware/IoT integration layer and the GCA backend.

Current data flow:

```
Wearable
   ↓
ThingSpeak
   ↓
GCA Backend
   ↓
GCA Web Application
```

The frontend must never communicate directly with ThingSpeak.

# 3. Global Screen Rules

Every screen must provide appropriate:

- Loading state
- Empty state
- Error state
- Success feedback
- Permission enforcement
- Responsive layout
- Accessibility
- Navigation
- Authentication handling

The frontend must never independently enforce security decisions.

The backend remains the authority for:

- Authentication
- Authorization
- Elder/resource access
- Consent
- Alert escalation
- Medical-risk decisions

# 4. Global Telemetry Rules

The current wearable prototype provides:

- Heart rate
- SpO₂
- Fall status
- Wi-Fi RSSI
- Telemetry timestamp

The current hardware uploads telemetry approximately every 20 seconds.

Therefore, the website must describe the current sensor information as:

**Near-real-time telemetry**

It must not describe the current prototype telemetry as continuous real-time sensor streaming.

The UI must always provide the last-update time for sensor telemetry.

Example:

```
Heart Rate
82 BPM

Updated 20 seconds ago
```

When telemetry becomes stale:

```
⚠ Telemetry may be outdated

Last updated:
3 minutes ago
```

The current prototype does not provide:

- Temperature telemetry
- Battery percentage
- GPS
- Sleep telemetry
- Direct continuous activity classification

These must not be presented as current MVP data.

# 5. Authentication Screens

## 5.1 Login

### Route

```
/login
```

### Authorized Users

- Elder
- Caregiver
- Trusted Contact
- Platform Administrator

### Purpose

Authenticate the user and route them to the correct role-specific experience.

### Components

- Application logo
- Email/username field
- Password field
- Show/hide password
- Login button
- Forgot password
- Error message
- Loading state

### Successful Login Routing

```
Elder
  ↓
/elder

Caregiver
  ↓
/caregiver

Trusted Contact
  ↓
/contact

Platform Administrator
  ↓
/admin
```

### Error States

- Invalid credentials
- Account disabled
- Network failure
- Server error

Internal authentication details must never be displayed to the user.

# 6. Registration

## Route

```
/register
```

### Purpose

Allow eligible users to create an account.

### Rules

The user must not be able to freely select privileged administrative roles.

Role assignment must follow the authorization rules defined by the backend.

### Components

- Name
- Email
- Password
- Confirm password
- Role where permitted
- Terms/privacy acknowledgement where required
- Register button

# 7. Forgot Password

## Route

```
/forgot-password
```

### Purpose

Allow the user to begin account recovery.

### Components

- Email
- Submit
- Success message
- Error message

The frontend must not reveal whether a particular account exists if doing so would create account-enumeration risk.

# 8. Elder Interface

The Elder interface prioritizes:

- Simplicity
- Accessibility
- Large controls
- Clear information
- Voice assistance
- Medication
- Emergency access

The Elder should not be shown unnecessary technical information.

# 9. Elder Home

## Route

```
/elder
```

### Purpose

Provide a simple overview of the Elder's current state.

### Primary Questions

The screen should help answer:

```
Am I okay?

Do I need to do something?

Do I have an important reminder?

How do I get help?
```

### Main Components

- Greeting
- Current overall status
- Heart-rate status
- SpO₂ status
- Medication reminder
- Important reminder
- Device status
- Voice Assistant button
- Emergency/SOS button
- Notifications summary

### Current Telemetry

- Heart rate
- SpO₂
- Fall/event state where relevant
- Device connectivity
- Last update time

### Primary Actions

- View health
- View medication
- Open voice assistant
- Open emergency interface
- View notifications

# 10. Elder Health

## Route

```
/elder/health
```

### Purpose

Allow the Elder to view their own health information in a simplified format.

### Current Information

- Heart rate
- SpO₂
- Fall/event status where relevant
- Device connectivity
- Last telemetry timestamp

### Presentation

The screen should show simple status before detailed information.

Example:

```
Heart Rate

82 BPM

Normal

Updated 20 seconds ago
```

Detailed historical information may be available through a secondary interaction.

# 11. Elder Medication

## Route

```
/elder/medications
```

### Purpose

Allow the Elder to view medication schedules and medication-related reminders.

### Information

- Medication name
- Dosage
- Scheduled time
- Instructions
- Status

### Statuses

```
Upcoming
Due
Taken
Delayed
Missed
```

### Actions

- View medication
- Confirm medication where supported
- Request reminder
- View medication history

# 12. Elder Voice Assistant

## Route

```
/elder/voice
```

### Purpose

Provide bilingual voice interaction.

### Supported Languages

- English
- Hindi

### Initial Supported Requests

- Ask for heart rate
- Ask for SpO₂
- Ask for next medication
- Request medication reminder
- Check device status
- Contact caregiver
- Request emergency assistance
- Report a fall
- Ask what the assistant can do

### Interface States

```
IDLE
LISTENING
PROCESSING
RESPONDING
ERROR
```

### Important Rule

The voice system is another interface to the GCA backend.

It must not create independent permission, medical, or emergency logic.

# 13. Elder Emergency

## Route

```
/elder/emergency
```

### Purpose

Provide immediate access to emergency assistance.

### Components

- Large emergency action
- Current emergency state
- Emergency feedback
- Relevant instructions
- Contact/help information

### Important Hardware Distinction

The current physical wearable button is a local cancel/mute control for the buzzer.

It is not currently the same as the web application's SOS action.

Therefore, the UI must not describe the physical hardware button as the current software SOS mechanism.

# 14. Elder Notifications

## Route

```
/elder/notifications
```

### Notification Types

- Medication reminder
- Caregiver message
- Device/connection status
- Voice reminder
- Emergency confirmation
- Important system notification

Technical backend/system errors should not normally be shown to the Elder.

# 15. Caregiver Dashboard

## Route

```
/caregiver
```

### Purpose

Provide immediate situational awareness for assigned Elders.

### Priority Order

```
Emergency Alerts
Critical Alerts
Elders Requiring Attention
Medication Issues
Device Issues
Recent Activity
```

### Components

- Header
- Navigation
- Emergency summary
- Active alert summary
- Elder cards
- Device summary
- Medication summary
- Recent activity
- Notifications

# 16. Caregiver Elder List

## Route

```
/caregiver/elders
```

### Components

Each Elder card may contain:

- Name
- Current status
- Active alert state
- Heart rate
- SpO₂
- Device status
- Last telemetry timestamp

### Actions

- Open Elder
- View alert
- View monitoring
- View profile

# 17. Caregiver Elder Details

## Route

```
/caregiver/elders/:elderId
```

### Sections

```
Overview
Monitoring
Alerts
Medication
Reports
Medical History
Device
Privacy / Consent
```

### Permission

Only assigned/authorized Elders may be accessed.

# 18. Caregiver Monitoring

## Route

```
/caregiver/elders/:elderId/monitoring
```

### Current Telemetry

```
Heart Rate
SpO₂
Fall Status
Wi-Fi RSSI
Last Updated
```

### Telemetry Behavior

The current hardware prototype uploads telemetry approximately every 20 seconds.

The interface must:

- Display the latest available value
- Display last-update time
- Detect stale information
- Clearly indicate when telemetry may be outdated

### Example

```
Heart Rate
108 BPM

SpO₂
94%

Device
Online

Wi-Fi
Good

Updated 20 seconds ago
```

# 19. Caregiver Alerts

## Route

```
/caregiver/alerts
```

### Filters

- Active
- Acknowledged
- Resolved
- False Positive
- Emergency
- Critical
- Warning

### Display

Each alert should show:

- Alert type
- Elder
- Severity
- Timestamp
- Current state
- Relevant sensor information
- Current escalation stage
- Required action

# 20. Alert Details

## Route

```
/caregiver/alerts/:alertId
```

### Components

- Alert severity
- Elder
- Event type
- Timestamp
- Relevant telemetry
- Risk information where available
- Alert timeline
- Escalation status
- Notification status
- Required actions

### Actions

- Acknowledge
- Resolve
- Mark false positive
- Add note where implemented
- Escalate where explicitly permitted

# 21. Alert Acknowledgement

Primary action:

```
I HAVE GOT THIS
```

After acknowledgement:

```
Alert
  ↓
ACKNOWLEDGED
  ↓
Escalation stops where appropriate
  ↓
Action logged
```

Acknowledgement does not automatically mean that the emergency is resolved.

# 22. Caregiver Medication Management

## Route

```
/caregiver/elders/:elderId/medications
```

### Actions

- Add medication
- Edit medication
- Remove medication
- Configure schedule
- View adherence
- View missed medication
- View delayed medication

# 23. Caregiver Elder Profile

## Route

```
/caregiver/elders/:elderId/profile
```

### Sections

- Personal information
- Medical history
- Medication information
- Emergency contacts
- Privacy and consent
- Care information

# 24. Device Management

## Route

```
/caregiver/devices
```

### Purpose

Allow authorized Caregivers to register and assign wearable devices.

### Display

- Device ID
- Assigned Elder
- Telemetry source
- Device status
- Last telemetry
- Wi-Fi RSSI
- Data freshness

### Actions

- Register Device
- Assign Device
- Unassign Device
- View Device
- View telemetry source

### Current Hardware Architecture

The current prototype uses:

```
ESP8266
  ↓
Wi-Fi
  ↓
ThingSpeak
  ↓
GCA Backend
```

The application does not use BLE pairing for the current prototype.

# 25. Device Details

## Route

```
/caregiver/devices/:deviceId
```

### Display

- Device ID
- Assigned Elder
- Device state
- Telemetry source
- Last telemetry timestamp
- Wi-Fi RSSI
- Recent telemetry status

### Current Device States

```
ONLINE
STALE
OFFLINE
```

### Battery

Battery percentage is not displayed in the current MVP because the current prototype does not expose battery telemetry.

# 26. Caregiver Reports

## Route

```
/caregiver/reports
```

### Current Report Categories

- Heart-rate trends
- SpO₂ trends
- Fall/event history
- Alert history
- Medication adherence
- Device connectivity/history

### Report Controls

- Elder selector
- Date range
- Metric selector
- Filter
- Export where implemented

The current MVP must not claim temperature, sleep, or advanced activity analytics unless those datasets are actually provided by the algorithm/data pipeline.

# 27. Trusted Contact Dashboard

## Route

```
/contact
```

### Purpose

Provide a simplified overview for authorized Trusted Contacts.

### Information

- Elder status
- Major alerts
- Emergency events
- Authorized reports
- Recent relevant activity

### Priority

Emergency and major wellbeing information should be prioritized over routine technical information.

# 28. Trusted Contact Alert

## Route

```
/contact/alerts/:alertId
```

### Display

- Elder
- Event
- Severity
- Timestamp
- Escalation state
- Caregiver response state

### Actions

Only actions explicitly allowed by the role and current escalation state may be shown.

# 29. Trusted Contact Reports

## Route

```
/contact/reports
```

### Purpose

Display reports and health summaries authorized by the Information Policy.

The Trusted Contact must not automatically receive unrestricted medical data.

# 30. Administrator Dashboard

## Route

```
/admin
```

### Purpose

Provide technical system monitoring.

### Components

- System health
- Backend health
- Database health
- API health
- Notification service status
- Device infrastructure status
- Security events

The Administrator should not automatically receive private elder health information.

# 31. Administrator User Management

## Route

```
/admin/users
```

### Actions

- View platform accounts
- Enable account
- Disable account
- Manage platform-level account information

Administrative access must follow the security model.

# 32. Administrator Device Management

## Route

```
/admin/devices
```

### Information

- Device registration status
- Device infrastructure status
- Connectivity issues
- Telemetry-source availability
- Integration errors

# 33. Administrator Audit Logs

## Route

```
/admin/audit-logs
```

### Information

- Actor
- Action
- Resource
- Timestamp
- Result
- Event reference where applicable

Sensitive data should be minimized.

# 34. Administrator Configuration

## Route

```
/admin/configuration
```

### Potential Configuration

- Alert timeout values
- System configuration
- Language configuration
- Device configuration
- Integration configuration

Changes must be validated and audited.

# 35. Notification Center

Notification screens must be available according to role.

### Example

```
🔴 Fall Detected
[Name]
2 minutes ago

⚠ Device Connection Issue
[Name]
1 hour ago

💊 Medication Reminder
[Name]
3 hours ago
```

Notification state must distinguish:

- Unread
- Read
- Acknowledged
- Resolved

Reading a notification does not equal acknowledging an alert.

# 36. Application Real-Time Behavior

The frontend should receive supported application events through the backend real-time communication layer.

Examples:

```
alert.created
alert.updated
alert.acknowledged
alert.escalated
alert.resolved
notification.created
device.updated
device.offline
telemetry.updated
```

The frontend must not directly subscribe to ThingSpeak.

# 37. Telemetry Behavior

Current telemetry is obtained through:

```
Wearable
  ↓
ThingSpeak
  ↓
Backend ThingSpeak Adapter
  ↓
GCA API / WebSocket
  ↓
Frontend
```

The frontend receives normalized application fields:

```
heartRate
spo2
fallStatus
wifiRssi
timestamp
```

The frontend must not depend on ThingSpeak-specific field numbers.

# 38. Emergency UI

Emergency UI must always clearly communicate:

- Severity
- Elder
- Event
- Time
- Current state
- Required action

Example:

```
🔴 EMERGENCY

Fall detected

Elder:
[Name]

Detected:
10:42 AM

[VIEW ALERT]
```

# 39. Hardware Emergency Distinction

The current prototype hardware can generate a GSM emergency SMS through the SIM900A.

The web application emergency flow is separate:

```
Software / Voice Emergency
  ↓
GCA Backend
  ↓
Caregiver
  ↓
Escalation
```

The final integration must prevent conflicting or duplicated emergency behavior.

# 40. Loading States

Every data-dependent screen must define a loading state.

Examples:

```
Loading elder information...
Loading telemetry...
Loading alerts...
Loading reports...
```

Use skeletons where appropriate.

# 41. Empty States

Examples:

```
No active alerts.

All assigned Elders are currently clear.
```

```
No telemetry available.

The wearable has not sent recent data.
```

```
No devices registered.

Register a wearable to begin monitoring.
```

# 42. Error States

Example:

```
Unable to load telemetry.

The connection may be unavailable.

[Try Again]
```

The interface must never expose technical implementation details.

# 43. Stale Telemetry

When telemetry becomes stale:

```
⚠ Telemetry may be outdated

Last update:
3 minutes ago
```

The frontend must not label stale telemetry as current.

# 44. Algorithm Boundary

The frontend displays the output of algorithms.

It must not independently implement:

- Fall detection
- Medical risk scoring
- Sensor-fusion logic
- Emergency classification

Example:

```
Algorithm
   ↓
Structured Result
   ↓
Backend
   ↓
Frontend
   ↓
Display
```

# 45. Privacy Boundary

The frontend must display only information returned for the authenticated user's permitted role and relationship.

The frontend must never attempt to bypass:

- Authorization
- Consent
- Information policy
- Resource restrictions

# 46. Accessibility Requirements

All screens must follow the Design System.

Requirements include:

- Large Elder controls
- Large readable text
- Screen-reader labels
- Keyboard navigation
- Visible focus states
- High contrast
- No color-only status
- Accessible charts
- Clear emergency actions
- Voice alternative where supported

# 47. Responsive Behavior

## Mobile

Prioritize:

- Emergency information
- Current status
- Primary action
- Vertical layouts
- Large controls
- Bottom navigation where appropriate

## Tablet

Use:

- Multi-column layouts
- Larger monitoring areas
- Expanded cards

## Desktop

Use:

- Sidebar navigation
- Multi-column dashboards
- Tables
- Expanded reports
- Larger monitoring panels

# 48. Screen-to-Role Mapping

| Screen | Elder | Caregiver | Trusted Contact | Admin |
| --- | --- | --- | --- | --- |
| Login | ✅ | ✅ | ✅ | ✅ |
| Elder Home | ✅ | ❌ | ❌ | ❌ |
| Caregiver Dashboard | ❌ | ✅ | ❌ | ❌ |
| Trusted Contact Dashboard | ❌ | ❌ | ✅ | ❌ |
| Admin Dashboard | ❌ | ❌ | ❌ | ✅ |
| Health | Own | Assigned | Authorized | ❌ |
| Alerts | Personal | Assigned | Major/Authorized | System |
| Medication | View/Confirm | Manage | View if permitted | ❌ |
| Reports | Personal | Full assigned | Authorized summary | ❌ |
| Devices | ❌ | ✅ | ❌ | Technical |
| Audit Logs | ❌ | ❌ | ❌ | ✅ |

# 49. Screen-to-API Boundary

Every screen should use the GCA backend API.

Examples:

```
Dashboard
 ↓
GET /api/v1/caregiver/dashboard

Elder
 ↓
GET /api/v1/elders/:elderId

Latest Telemetry
 ↓
GET /api/v1/elders/:elderId/vitals/latest

Alerts
 ↓
GET /api/v1/alerts
```

The browser must not request ThingSpeak directly.

# 50. Current MVP UI Scope

The first complete website implementation must include:

- Authentication
- Elder Home
- Elder Health
- Elder Medication
- Elder Voice
- Elder Emergency
- Elder Notifications
- Caregiver Dashboard
- Elder List
- Elder Details
- Monitoring
- Alerts
- Alert Details
- Medication Management
- Reports
- Device Management
- Trusted Contact Dashboard
- Trusted Contact Emergency View
- Administrator Dashboard
- Notification Center
- Required loading, error, empty, and stale-data states

# 51. Future UI

Future interfaces may include:

- Temperature monitoring
- Battery percentage
- Smart Home Hub
- Additional sensors
- Advanced activity analytics
- Advanced voice interaction
- Doctor portal
- Hospital portal
- Additional languages

# 52. Open Questions

- Final charting library
- Final icon library
- Final authentication implementation
- Exact mobile navigation pattern
- Final voice interface implementation
- Exact report export behavior
- Final telemetry polling/display strategy