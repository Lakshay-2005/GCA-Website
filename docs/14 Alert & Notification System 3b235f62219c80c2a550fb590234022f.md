# 14 Alert & Notification System

**Status:** 🟢 Conceptually Locked

**Version:** 0.2

**Owner:** Team

**Last Updated:** 20 Aug 2026

# 1. Purpose

This document defines how GCA detects, creates, displays, delivers, acknowledges, escalates, resolves, and records alerts and notifications.

The system must ensure that:

- Important events reach the correct person.
- Emergency events are not lost.
- Caregivers receive sufficient context to act.
- Trusted Contacts are contacted only when escalation conditions are met.
- Elders are not unnecessarily overwhelmed.
- Important alert transitions are recorded.
- Alert state remains consistent across the web application, backend, hardware integration layer, and notification channels.

# 2. Alert vs Notification

## 2.1 Alert

An Alert represents an event that requires attention or action.

Examples:

- Fall detected
- SOS triggered
- Device unavailable
- Telemetry stale
- Health anomaly
- Missed medication

## 2.2 Notification

A Notification is the mechanism used to inform a user that an alert or other event has occurred.

Examples:

- In-app notification
- Push notification
- SMS
- Email
- Voice notification

One Alert may generate multiple Notifications.

Example:

```
Fall Event
    ↓
Alert Created
    ↓
Caregiver Notification
    ↓
No Acknowledgement
    ↓
Trusted Contact Notification
```

# 3. Alert Severity

| Severity | Meaning | Typical Response |
| --- | --- | --- |
| Informational | Useful information | No immediate action |
| Warning | Attention may be required | Review when possible |
| Critical | Significant issue | Prompt caregiver action |
| Emergency | Immediate safety concern | Immediate response and possible escalation |

# 4. Alert Categories

## 4.1 Emergency Alerts

Examples:

- Confirmed fall
- SOS
- Severe emergency event
- Caregiver escalation failure

Emergency alerts receive the highest priority.

## 4.2 Health Alerts

Examples:

- Significant heart-rate deviation
- Significant SpO₂ deviation
- Other validated health anomaly

Health alerts are advisory and must not be presented as medical diagnoses.

## 4.3 Medication Alerts

Examples:

- Medication due
- Medication reminder
- Medication delayed
- Medication missed

## 4.4 Device Alerts

Examples:

- Device offline
- Telemetry stale
- Device communication failure
- Sensor failure
- Telemetry source failure

Battery percentage is not currently a device alert because the current hardware prototype does not provide battery telemetry.

## 4.5 System Alerts

Examples:

- Backend service failure
- Database failure
- Notification service failure
- Real-time communication failure
- External integration failure

These primarily concern the Platform Administrator.

# 5. Alert Lifecycle

The standard application lifecycle is:

```
DETECTED
   ↓
CREATED
   ↓
NOTIFIED
   ↓
ACKNOWLEDGED
   ↓
RESOLVED
```

Not every alert will pass through every state.

A normal device warning may follow:

```
DEVICE ISSUE
   ↓
CREATED
   ↓
NOTIFIED
   ↓
RESOLVED
```

An emergency may follow:

```
DETECTED
   ↓
CONFIRMATION / PROCESSING
   ↓
CONFIRMED
   ↓
CAREGIVER NOTIFIED
   ↓
ACKNOWLEDGED
   ↓
RESOLVED
```

# 6. Alert States

The system supports:

```
DETECTED
PENDING_CONFIRMATION
CONFIRMED
NOTIFIED
ACKNOWLEDGED
ESCALATING
ESCALATED
RESOLVED
CANCELLED
FALSE_POSITIVE
```

# 7. Target Application Fall Workflow

The target GCA emergency workflow is:

```
Fall Event
      ↓
Event Validation
      ↓
Confirmation / Algorithm Processing
      ↓
GCA Emergency Alert
      ↓
Caregiver Notification
      ↓
Acknowledgement Window
      ↓
 ┌──────────────┴──────────────┐
 ↓                             ↓
Acknowledged                  Timeout
 ↓                             ↓
Resolve                       Escalate
                                ↓
                         Trusted Contact
```

The exact confirmation and algorithm behavior is defined separately by the algorithm/hardware implementation.

# 8. Current Hardware Prototype Fall Workflow

The current hardware prototype currently behaves as:

```
Acceleration > 2.5G
        ↓
ESP8266 marks fall detected
        ↓
Buzzer ON
        ↓
SIM900A Emergency SMS
        ↓
Fall status uploaded to ThingSpeak
```

The current firmware sends the SMS immediately after the fall threshold is crossed.

The current firmware's fall threshold and immediate SMS behavior are hardware-prototype behavior and should not be confused with the final GCA emergency workflow.

# 9. Current Hardware Cancel/Mute Behavior

The current physical push button is a local cancel/mute control for the buzzer.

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

# 10. SOS Flow

Software/web/voice SOS uses the GCA application emergency system:

```
SOS
 ↓
GCA Backend
 ↓
Emergency Record
 ↓
Caregiver Notification
 ↓
Acknowledgement
 ↓
Resolve or Escalate
```

The current wearable button does not perform this software SOS operation.

# 11. Four-Tier Emergency Escalation

The target application escalation hierarchy is:

```
Tier 1
Elder / Local System / Voice
      ↓
Tier 2
Caregiver
      ↓
Tier 3
Trusted Contact
      ↓
Tier 4
Emergency Services
```

The exact external emergency-service integration remains future/implementation dependent.

# 12. Caregiver Notification

The Caregiver is the primary operational recipient.

An emergency notification should contain enough information to act without requiring the user to open multiple screens.

Minimum context:

- Alert type
- Elder
- Severity
- Timestamp
- Current status
- Relevant sensor information
- Risk information where available
- Event timeline
- Required action

Example:

```
🔴 FALL DETECTED

Elder:
[Name]

Detected:
10:42 AM

Risk:
High

Heart Rate:
108 BPM

SpO₂:
94%

[VIEW ALERT]
```

# 13. Alert Acknowledgement

Every alert requiring human intervention must provide an acknowledgement mechanism.

Primary caregiver action:

```
I HAVE GOT THIS
```

When acknowledged:

```
Alert
 ↓
ACKNOWLEDGED
 ↓
Escalation Stops Where Appropriate
 ↓
Action Logged
```

Acknowledgement does not automatically mean that the emergency is resolved.

# 14. Escalation

An alert escalates when the responsible user fails to acknowledge it within the configured response timeout.

Example:

```
Emergency Alert
      ↓
Caregiver Notified
      ↓
Response Timer
      ↓
No Acknowledgement
      ↓
Trusted Contact Notification
```

The exact timeout value must be configurable and must not be hard-coded into the frontend.

# 15. Escalation Visibility

The caregiver should be able to see the current escalation stage.

Example:

```
Tier 1 — Event Detected
✓

Tier 2 — Caregiver
✓ Notification Sent

Tier 3 — Trusted Contact
○ Not Triggered

Tier 4 — Emergency Services
○ Not Triggered
```

# 16. Escalation Cancellation

Escalation should stop when an authorized responder acknowledges the alert, where the configured emergency policy permits it.

Example:

```
Emergency
 ↓
Caregiver Acknowledges
 ↓
Escalation Cancelled
 ↓
Trusted Contact Not Notified
```

The acknowledgement action must be logged.

# 17. Trusted Contact Notifications

Trusted Contacts should receive major or escalated events such as:

- Confirmed fall
- SOS
- Caregiver unresponsive
- Emergency escalation

Trusted Contacts should not normally receive routine notifications such as:

- Minor device warnings
- Individual medication reminders
- Minor telemetry deviations
- Routine technical events

# 18. Elder Notifications

The Elder may receive:

- Medication reminder
- Hydration reminder
- Caregiver message
- Device/connection notification
- Voice reminder
- Emergency confirmation
- Important system reminder

The Elder should not receive unnecessary internal technical information.

# 19. Administrator Notifications

Platform Administrators receive system-level notifications such as:

- Backend failure
- Database failure
- Notification failure
- Device infrastructure problems
- API errors
- Security events
- Integration failures

Administrators do not automatically receive routine elder-care notifications.

# 20. Notification Channels

The platform may support:

```
In-App
Push Notification
SMS
Email
Voice
```

Not every alert requires every channel.

Channel selection depends on:

- Severity
- User role
- Escalation stage
- User preferences
- Channel availability
- System availability

# 21. Notification Priority

Priority order:

```
Emergency
   ↓
Critical
   ↓
Warning
   ↓
Informational
```

Emergency notifications must receive the highest priority.

# 22. In-App Notification Center

The web application should provide a notification center.

Example:

```
Notifications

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

Users should be able to distinguish:

- Unread
- Read
- Active
- Acknowledged
- Resolved

Reading a notification does not mean that the associated alert has been acknowledged.

# 23. Notification Actions

Notifications may provide contextual actions.

Examples:

```
Fall Detected

[View Alert]
[Acknowledge]
```

```
Device Connection Issue

[View Device]
```

```
Medication Reminder

[View Medication]
```

Actions must always follow the user's permissions.

# 24. Notification Deduplication

The system must prevent notification flooding.

If multiple signals belong to the same logical event:

```
Repeated Sensor Signals
        ↓
Event Correlation
        ↓
One Logical Alert
        ↓
One Active Notification Chain
```

The backend/algorithm layer determines whether subsequent signals belong to the same event.

# 25. Alert Grouping

Related device events may be grouped.

Example:

```
Device Events

• Telemetry delayed
• Connection restored
• Telemetry received
```

Grouping prevents unnecessary notification noise.

# 26. Alert Cooldown

Repeated abnormal conditions should not automatically create unlimited alerts.

The backend/algorithm layer should define the appropriate cooldown behavior.

The exact cooldown duration must remain configurable.

# 27. Alert Resolution

An alert may be resolved when:

- The Caregiver resolves it
- The emergency is safely handled
- The event is cancelled
- The event is confirmed as a false positive
- The system determines the alert condition is no longer active
- The escalation workflow has completed appropriately

Resolution should record:

- Who
- When
- How
- Why, where applicable

# 28. False Positive Handling

Authorized Caregivers may mark a suitable alert as:

```
FALSE_POSITIVE
```

The system should record:

- User
- Timestamp
- Alert
- Optional reason

False-positive information may later be used for algorithm evaluation and improvement.

# 29. Alert Timeline

Every important alert should maintain a chronological timeline.

Example:

```
10:42:03
Event detected

10:42:05
Processing / confirmation

10:42:15
Event confirmed

10:42:16
Caregiver notified

10:42:45
Caregiver acknowledged

10:43:00
Alert resolved
```

Only authorized users may access the timeline.

# 30. Notification Delivery Status

Important notifications may track:

```
Created
Sent
Delivered
Opened
Acknowledged
Failed
```

This is particularly important for emergency notifications.

# 31. Failed Notification Handling

If a notification channel fails:

```
Primary Channel Failed
        ↓
Retry
        ↓
Alternative Channel
        ↓
Escalation if Required
```

The exact retry and fallback strategy belongs to the backend notification implementation.

# 32. Real-Time Application Events

Application events should be delivered in real time where supported.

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
```

The frontend should not require a manual refresh to discover an application-generated emergency or alert update.

# 33. Telemetry vs Application Real-Time

The current architecture distinguishes between:

## Near-Real-Time Telemetry

The current hardware uploads:

- Heart rate
- SpO₂
- Fall status
- Wi-Fi RSSI

approximately every 20 seconds.

## Real-Time Application Events

The backend may deliver:

- Alert creation
- Alert acknowledgement
- Alert escalation
- Alert resolution
- Notification creation
- Device state changes

The UI must not represent 20-second telemetry polling as continuous real-time sensor streaming.

# 34. Current Hardware Emergency Path

The current hardware prototype contains an independent GSM emergency path:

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

This hardware-level path currently operates independently of the GCA software escalation chain.

The final integrated implementation must align the GSM fallback with the application emergency architecture so that the two systems do not create contradictory or unnecessary duplicate emergency workflows.

# 35. Notification Preferences

Where permitted, users may configure:

- Push notifications
- Email
- SMS
- Voice
- Quiet hours

Critical emergency notifications must not be disabled in a way that breaks the safety escalation policy.

# 36. Quiet Hours

Quiet hours may suppress non-critical notifications.

Example:

```
Medication Reminder
→ May follow quiet-hour rules

Emergency Fall
→ Must bypass quiet hours
```

# 37. Notification Permissions

Notification access follows the role and information policy.

```
Elder
→ Own notifications

Caregiver
→ Assigned elder notifications

Trusted Contact
→ Authorized/escalated notifications

Platform Administrator
→ System notifications
```

# 38. Alert Data Requirements

Each alert should conceptually contain:

```
Alert ID
Elder ID
Alert Type
Severity
Status
Created At
Detected At
Acknowledged At
Resolved At
Current Escalation Tier
Risk Information where available
Relevant Sensor Data
Event Timeline
Acknowledged By
Resolution Information
```

The final database structure must follow Page 07.

# 39. Security and Privacy

Alerts may contain sensitive health information.

Therefore:

- Only authorized users may access alerts.
- Alert APIs must enforce authorization.
- Notification content should expose only the minimum necessary information.
- Sensitive information should not appear in URLs.
- Important alert actions must be audited.
- Administrator access must not automatically grant elder data access.
- Notification recipients must be determined server-side.

# 40. Emergency Example

## Stage 1 — Caregiver

```
🔴 FALL DETECTED

[Name]

Fall event detected.

Caregiver response required.

[VIEW ALERT]
```

## Stage 2 — Caregiver Unresponsive

```
🔴 CAREGIVER UNRESPONSIVE

The emergency has not been acknowledged.

Escalation initiated.
```

## Stage 3 — Trusted Contact

```
🔴 EMERGENCY

A major emergency involving [Name] has not been acknowledged by the Caregiver.

[VIEW DETAILS]
[CONTACT CAREGIVER]
```

# 41. Alert State Machine

```
                 ┌──────────────┐
                 │   DETECTED   │
                 └──────┬───────┘
                        ↓
                 ┌──────────────┐
                 │  CONFIRMED  │
                 └──────┬───────┘
                        ↓
                 ┌──────────────┐
                 │   NOTIFIED  │
                 └──────┬───────┘
                        ↓
                 ┌──────┴───────┐
                 ↓              ↓
           ACKNOWLEDGED       TIMEOUT
                 ↓              ↓
              RESOLVED      ESCALATING
                                ↓
                            ESCALATED
                                ↓
                             RESOLVED
```

Cancellation and false-positive paths may branch from the appropriate states.

# 42. Current Prototype vs Target Architecture

The distinction between prototype behavior and target application behavior must remain explicit.

## Current Prototype

```
Acceleration > 2.5G
        ↓
Buzzer
        ↓
Immediate GSM SMS
        ↓
ThingSpeak Fall Status
```

## Target GCA Application

```
Hardware / Voice / Software Event
            ↓
       Event Processing
            ↓
        GCA Alert
            ↓
         Caregiver
            ↓
      Acknowledgement
            ↓
    Resolve or Escalate
            ↓
       Trusted Contact
            ↓
   Further escalation if required
```

The two paths must be integrated and reconciled before the final production implementation.

# 43. Final Rules

1. Emergency alerts have the highest priority.
2. The Caregiver is the primary operational recipient.
3. Trusted Contacts receive major or escalated events.
4. Minor events must not create unnecessary emergency notifications.
5. Acknowledgement stops escalation where the emergency policy permits.
6. Every important alert action is logged.
7. Alert state must remain consistent across clients.
8. The frontend never independently determines medical risk.
9. Stale telemetry must never be presented as current.
10. Emergency information must never depend on color alone.
11. Notification failures must be detectable.
12. Duplicate logical events must be controlled.
13. Hardware GSM fallback must not create an uncontrolled duplicate escalation chain.
14. Notification recipients must always be determined by backend authorization.
15. Application-level emergency logic and hardware fallback behavior must remain clearly separated.

# 44. Open Questions

- Exact caregiver acknowledgement timeout
- Exact Trusted Contact escalation timeout
- Final GSM fallback behavior
- Final relationship between GSM SMS and GCA escalation
- Final notification providers
- Final retry strategy
- Exact alert cooldown values
- Final quiet-hour behavior
- Emergency-service integration
- Final algorithm-to-alert interface