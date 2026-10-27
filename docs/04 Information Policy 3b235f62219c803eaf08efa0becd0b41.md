# 04 Information Policy

## 1. Purpose

This document defines how personal, medical, and operational information is collected, stored, accessed, shared, and protected within the Geriatric Care Assistant (GCA) platform.

The objective is to ensure elder safety while preserving user privacy through controlled access, consent management, transparency, and accountability.

## 2. Privacy Philosophy

The GCA platform follows the principle of **Privacy through Least Privilege and Safety through Guaranteed Transparency.**

This means:

- Every user receives only the information necessary for their role.
- Medical information is never exposed unnecessarily.
- Critical safety events are always shared with the appropriate people.
- Every important access and action is recorded.

## 3. Information Ownership

Medical and personal information belongs to the Elder.

The Caregiver manages the information on behalf of the Elder.

Trusted Contacts receive access only according to the defined information policy.

Platform Administrators maintain the platform but do not own or access medical records.

---

> Caregiver doesn’t own the data
> 

---

## 4. Information Classification

### Level 1 — Emergency Information

Examples

- Fall detected
- SOS pressed
- Emergency escalation
- Ambulance contacted

Visibility

Always visible.

### Level 2 — Health Summary

Examples

- Current health status
- Medication adherence
- Weekly wellness summary
- Recent alert history

Visibility

- Caregiver
- Trusted Contact
- Elder

### Level 3 — Clinical Information

Examples

- Heart rate history
- SpO₂ history
- Medical history
- Medication information
- Clinical reports

Visibility

- Based on consent.

### Level 4 — Private Care Notes

Examples

- Caregiver observations
- Internal notes
- Shift comments

Visible only to caregivers.

## 5. Data Visibility

| Information | Elder | Caregiver | Trusted Contact | Platform Admin |
| --- | --- | --- | --- | --- |
| Emergency Events | ✅ | ✅ | ✅ | ❌ |
| Daily Summary | ✅ | ✅ | ✅ | ❌ |
| Current Health Telemetry | ✅ | ✅ | Consent | ❌ |
| Medical Reports | ✅ | ✅ | Consent | ❌ |
| Caregiver Notes | ❌ | ✅ | ❌ | ❌ |
| Platform Logs | ❌ | ❌ | ❌ | ✅ |

Notice

No user has unlimited access.

## 6. Consent Management

> This is our custom feature.
> 

The Elder (or the authorized Caregiver where appropriate) can control access to selected categories of medical information.

Examples

- Trusted Contact
- ☑ Weekly Report
- ☑ Medication
- ☑ Daily Wellness
- ☒ Heart Rate
- ☒ Medical History

Emergency Information cannot be disabled.

## 7. Emergency Override Policy

```
Normal Mode

↓

Privacy Rules

↓

Emergency

↓

Override

↓

Notify Caregiver

↓

No Response

↓

Trusted Contact

↓

No Response

↓

Emergency Services
```

> Privacy never blocks emergency response.
> 

## 8. Audit & Transparency

Every important event should be recorded.

Examples

- Login
- Report Viewed
- Medication Edited
- Consent Changed
- Alert Acknowledged
- Emergency Triggered

No log can be deleted by ordinary users.

---

## 9. Data Retention

- Medical and application records remain available according to the platform's defined retention and deletion policy.
- The exact retention periods will be finalized before production deployment.
- Audit logs should remain immutable.
- For the capstone, you don't need to define exact legal retention periods.

## 10. Version 1 Assumptions

- Platform Administrators cannot view medical records.
- Emergency events override privacy restrictions.
- Trusted Contacts receive major alerts.
- Clinical information follows consent settings.
- Caregiver notes remain private.

## 11. Open Questions

- [ ]  Should the Elder be able to revoke all Trusted Contact access?
- [ ]  Should consent changes notify Trusted Contacts?
- [ ]  Should doctors receive temporary access?
- [ ]  Should data export be supported?
- [ ]  Should deceased-user accounts be archived?