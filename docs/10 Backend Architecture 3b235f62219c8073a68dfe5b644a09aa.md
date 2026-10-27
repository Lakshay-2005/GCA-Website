# 10 Backend Architecture

**Status:** 🟡 In Progress

**Version:** 0.2

## 1. Purpose

This document defines the internal organization of the GCA backend.

The backend is responsible for coordinating:

- Authentication
- Authorization
- Application data
- ThingSpeak telemetry
- Device management
- Alerts
- Emergencies
- Notifications
- Medications
- Consent
- Reports
- Voice integration
- Audit logs
- Real-time application events

---

# 2. Architecture Style

The backend will use a **modular layered architecture**.

```
Routes
  ↓
Controllers
  ↓
Services
  ↓
Repositories / Data Access
  ↓
PostgreSQL
```

External integrations are separated into adapters/services.

```
External Systems
      ↓
Integration Layer
      ↓
Backend Services
```

---

# 3. Proposed Backend Structure

```
src/
├── config/
├── routes/
├── controllers/
├── services/
├── repositories/
├── modules/
├── middleware/
├── integrations/
│   ├── thingspeak/
│   ├── notifications/
│   └── voice/
├── realtime/
├── jobs/
├── validators/
├── utils/
├── types/
├── errors/
└── app/
```

The exact folder naming can change during implementation, but the separation of responsibilities should remain.

---

# 4. Route Layer

Responsible for:

- Defining API endpoints
- Connecting routes to controllers
- Applying route-level middleware

Routes should contain minimal business logic.

Example:

```
POST /api/v1/alerts/:alertId/acknowledge
        ↓
Authentication Middleware
        ↓
Authorization Middleware
        ↓
Alert Controller
```

---

# 5. Controller Layer

Controllers are responsible for:

- Reading request data
- Calling services
- Returning HTTP responses
- Mapping service errors to API errors

Controllers should not contain complex business logic.

---

# 6. Service Layer

Services contain business logic.

Examples:

```
AuthService
ElderService
DeviceService
TelemetryService
AlertService
EmergencyService
NotificationService
MedicationService
ConsentService
ReportService
VoiceService
AuditService
```

---

# 7. Repository / Data Access Layer

Repositories isolate database operations from business logic.

Examples:

```
UserRepository
ElderRepository
DeviceRepository
AlertRepository
NotificationRepository
MedicationRepository
ConsentRepository
AuditRepository
```

Services should not scatter raw database queries throughout the application.

---

# 8. ThingSpeak Integration Module

This is one of the most important additions to the architecture.

```
integrations/
└── thingspeak/
    ├── client
    ├── parser
    ├── mapper
    └── service
```

### Responsibilities

- Authenticate with ThingSpeak where required
- Retrieve telemetry feeds
- Parse ThingSpeak responses
- Convert field numbers into domain fields
- Validate data
- Detect stale data
- Associate channel with Device
- Forward normalized telemetry into `TelemetryService`

---

# 9. Telemetry Service

The `TelemetryService` works with normalized application telemetry.

Example:

```
ThingSpeak
 ↓
ThingSpeak Adapter
 ↓
TelemetryService
 ↓
{
  heartRate,
  spo2,
  fallStatus,
  wifiRssi,
  timestamp
}
```

The rest of the backend must not depend on ThingSpeak-specific field numbers.

---

# 10. Telemetry Ingestion Job

Because the current hardware uploads approximately every 20 seconds, the backend can periodically retrieve the latest telemetry.

Conceptual flow:

```
Scheduled Job
     ↓
ThingSpeak Adapter
     ↓
Fetch Latest Feed
     ↓
Validate
     ↓
Normalize
     ↓
TelemetryService
     ↓
Update Application State
     ↓
Detect Relevant Event
     ↓
Publish Real-Time Event
```

The final polling interval must account for the hardware's actual upload cadence.

---

# 11. Event Processing

When normalized telemetry indicates a significant event:

```
Telemetry
   ↓
Event Processor
   ↓
Algorithm / Rule
   ↓
Event Result
   ↓
Alert Service
```

The frontend never runs the core safety logic.

---

# 12. Alert Service

Responsible for:

- Creating alerts
- Updating alert state
- Acknowledgement
- Resolution
- False-positive handling
- Escalation integration
- Alert timeline

---

# 13. Emergency Service

Responsible for emergency-specific logic.

Examples:

- SOS
- Fall emergency
- Emergency state
- Escalation tier
- Caregiver response timer
- Trusted-contact escalation
- Resolution

---

# 14. Notification Service

Responsible for:

- Creating notifications
- Selecting recipients
- Delivery
- Retry
- Deduplication
- Delivery status
- Notification history

The notification service follows Page 14.

---

# 15. Background Jobs

Background jobs may handle:

- ThingSpeak polling
- Medication reminders
- Escalation timers
- Notification delivery
- Retry operations
- Report generation
- Device-staleness checks
- Cleanup

---

# 16. Real-Time Layer

The real-time layer publishes backend events to authorized clients.

Possible events:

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

Authorization must be enforced so a caregiver only receives events relating to accessible elders.

---

# 17. Authentication Middleware

All protected requests pass through authentication middleware.

```
Request
 ↓
Extract Session/Token
 ↓
Validate Authentication
 ↓
Attach User Context
 ↓
Continue
```

---

# 18. Authorization Middleware

Authorization should verify:

- Role
- User status
- Resource relationship
- Permission
- Consent/access policy

Example:

```
Caregiver
 ↓
Requested Elder
 ↓
Assigned?
 ↓
Yes
 ↓
Permission
 ↓
Allow
```

---

# 19. Validation Layer

Every request must pass validation before business logic.

Validation includes:

- Request schema
- Required fields
- Data type
- Range
- IDs
- Enum values
- Timestamp format
- Relationship validity

---

# 20. Error Architecture

Backend errors should be normalized.

Example:

```
ValidationError
AuthenticationError
AuthorizationError
NotFoundError
ConflictError
ExternalServiceError
TelemetryError
DatabaseError
```

The API layer maps these to appropriate HTTP responses.

---

# 21. Database Access

All persistent application data is managed through PostgreSQL.

The backend should use the chosen ORM/data-access layer consistently.

The current application architecture uses PostgreSQL + Prisma.

ThingSpeak remains an external telemetry source rather than the primary application database.

---

# 22. Cache / Current-State Strategy

The system may maintain a current/latest telemetry representation to avoid repeatedly querying historical feeds for every dashboard request.

Potential data:

```
latestHeartRate
latestSpO2
latestFallStatus
latestWifiRssi
latestTelemetryAt
```

The exact implementation may use PostgreSQL, in-memory caching, or another appropriate mechanism.

---

# 23. Voice Service

The `VoiceService` acts as the interface between the application and the voice processing implementation.

```
Voice Input
 ↓
Voice Processing
 ↓
Structured Intent / Action
 ↓
VoiceService
 ↓
Backend Service
 ↓
Response
```

The backend must not depend on the internal model/provider implementation.

---

# 24. Audit Service

The `AuditService` records important system actions.

Examples:

- Authentication
- Consent changes
- Device assignment
- Alert acknowledgement
- Alert resolution
- Administrative actions

Audit logging should be centralized.

---

# 25. Configuration

Configuration should be separated from application code.

Configuration may include:

- Database connection
- Authentication settings
- ThingSpeak credentials
- Notification provider credentials
- Voice provider settings
- Alert timeouts
- Telemetry polling interval
- Environment settings

Secrets must never be hard-coded in the repository.

---

# 26. External Integration Isolation

External providers must be isolated through adapters.

```
Backend
 ├── ThingSpeak Adapter
 ├── Notification Adapter
 └── Voice Adapter
```

This allows future replacement without rewriting business logic.

For example:

```
ThingSpeak
    ↓
Direct Device API

without changing:

TelemetryService
AlertService
Frontend
```

---

# 27. Security

The backend must implement:

- Authentication
- Authorization
- Input validation
- Rate limiting
- Secure external integrations
- Secret management
- Audit logging
- Error sanitization
- Device validation

Detailed requirements are defined in Page 17.

---

# 28. Backend Reliability

The backend should:

- Avoid duplicate emergency records
- Handle external-service failures
- Retry appropriate operations
- Detect stale telemetry
- Preserve important alert history
- Log failures
- Fail safely
- Prioritize emergency workflows

---

# 29. Current Backend Data Flow

```
             ThingSpeak
                 │
                 ▼
        ThingSpeak Adapter
                 │
                 ▼
         Telemetry Service
                 │
         ┌───────┴────────┐
         ▼                ▼
   Current State      Event Processor
         │                │
         ▼                ▼
     PostgreSQL        Alert Service
                           │
                  ┌────────┴────────┐
                  ▼                 ▼
           Notification         WebSocket
              Service                │
                  │                  │
                  └────────┬─────────┘
                           ▼
                       Frontend
```

---

# 30. Current vs Future Backend

### Current

```
ESP8266
 ↓
ThingSpeak
 ↓
ThingSpeak Adapter
 ↓
GCA Backend
 ↓
PostgreSQL / WebSocket
 ↓
Web Application
```

### Future

```
Wearable
 ↓
Direct Secure Device API
 ↓
GCA Backend
 ↓
PostgreSQL / WebSocket
 ↓
Web Application
```

The business logic remains the same.

---

# 31. Backend Completion Criteria

The backend will be considered functionally complete when:

- Authentication works
- Authorization works
- Elder relationships work
- Device assignment works
- ThingSpeak telemetry is ingested
- Current telemetry is available to the frontend
- Alerts are created
- Notifications are delivered
- Escalation works
- Medication workflows work
- Consent enforcement works
- Audit logging works
- Voice integration works
- Real-time application events work
- Error handling works
- Security requirements are implemented

---

# 32. Open Questions

- [ ]  Final ThingSpeak polling implementation
- [ ]  Final telemetry persistence strategy
- [ ]  Final real-time technology
- [ ]  Final authentication technology
- [ ]  Final notification provider
- [ ]  Final voice service interface
- [ ]  Final algorithm integration interface
- [ ]  Final production deployment
- [ ]  Direct-device integration for future hardware

---