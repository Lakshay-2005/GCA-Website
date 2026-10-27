# 12 Design System

**Status:** 🟢 Conceptually Locked

**Version:** 0.2

**Owner:** Team

**Last Updated:** 20 Aug 2026

# 1. Purpose

The GCA Design System defines the visual language, reusable components, interaction states, accessibility requirements, and responsive behavior used throughout the platform.

The Design System ensures that:

- All screens remain visually consistent.
- Elder interfaces remain accessible.
- Emergency states are clearly distinguishable.
- Components can be reused across roles.
- Frontend development does not create inconsistent one-off components.
- Hardware and telemetry limitations are represented accurately.

# 2. Design Principles

## 2.1 Clarity Over Decoration

The interface should prioritize useful information over visual decoration.

## 2.2 Safety-Critical Information Must Stand Out

Emergency information must be immediately distinguishable from normal information.

## 2.3 Consistency

The same action should look and behave consistently throughout the application.

## 2.4 Accessibility

Interfaces must remain usable for elderly users and users with visual, motor, or cognitive limitations.

## 2.5 Progressive Disclosure

Essential information should appear first. Detailed information should appear when requested.

## 2.6 Touch First

Primary interactions should work naturally on touch devices.

## 2.7 No Color-Only Communication

Important states must use text and/or icons in addition to color.

# 3. Color System

## 3.1 Primary

#2563EB

Used for:

- Primary actions
- Active navigation
- Links
- Selected controls

## 3.2 Success

#16A34A

Used for:

- Healthy states
- Successful operations
- Completed actions
- Connected states

## 3.3 Warning

#D97706

Used for:

- Attention required
- Device issues
- Non-critical warnings

## 3.4 Emergency

#DC2626

Used for:

- Emergency
- Fall events
- SOS
- Critical safety events

## 3.5 Information

#0284C7

Used for:

- Informational states
- System information

## 3.6 Neutral

Neutral colors are used for:

- Backgrounds
- Borders
- Secondary text
- Disabled states
- Containers

# 4. Emergency Color Rule

Emergency states must use:

- Color
- Icon
- Text
- Clear positioning

Example:

🔴 EMERGENCY

Fall detected

Elder:
[Name]

[VIEW ALERT]

Color alone must never communicate an emergency.

# 5. Typography

Primary font:

Inter

with suitable system fallbacks.

Suggested hierarchy:

| Element | Size |
| --- | --- |
| Display | 32px |
| Page Heading | 28px |
| Section Heading | 22px |
| Card Heading | 18px |
| Body | 16px |
| Secondary | 14px |
| Caption | 12px |

For the Elder interface, body text should generally be 18px or larger where practical.

# 6. Spacing

Use a consistent spacing scale:

4px
8px
12px
16px
24px
32px
40px
48px
64px

# 7. Border Radius

Small controls: 8px

Cards: 12px

Containers: 16px

Pills: 999px

# 8. Buttons

Supported button types:

- Primary
- Secondary
- Destructive
- Emergency

The Emergency button must be visually distinct from normal actions.

All interactive buttons must provide:

- Default
- Hover
- Focus
- Active
- Disabled
- Loading

states where applicable.

# 9. Inputs

Supported components:

- Text input
- Password input
- Search
- Date
- Time
- Select
- Checkbox
- Radio
- Toggle
- Text area

Each input must have a visible label or accessible label.

# 10. Cards

Cards may represent:

- Elder summary
- Health status
- Alert
- Medication
- Device
- Report
- Notification

Cards should prioritize important information first.

# 11. Status Indicators

Use:

✓ Healthy

● Online

⚠ Attention Required

🔴 Emergency

○ Offline

Status must not depend on color alone.

# 12. Device Status Indicators

Current device UI should support:

● Online

◐ Stale

○ Offline

The current prototype can derive device freshness from telemetry availability.

Battery percentage must not be displayed because the current prototype does not expose battery telemetry.

# 13. Telemetry Components

The current telemetry UI should support:

- Heart Rate
- SpO₂
- Fall Status
- Wi-Fi RSSI
- Last Updated

Temperature should not appear in the current MVP telemetry component set.

# 14. Telemetry Freshness

The interface must communicate when telemetry was last received.

Example:

Heart Rate

82 BPM

Updated 20 seconds ago

If telemetry becomes stale:

⚠ Last updated 3 minutes ago

Data may be outdated.

# 15. Alerts

Supported severity levels:

| Level | Meaning |
| --- | --- |
| Informational | No immediate action |
| Warning | Attention may be required |
| Critical | Prompt action required |
| Emergency | Immediate response required |

# 16. Notifications

Notification components should display:

- Event
- Elder
- Time
- Severity
- Action

Example:

🔴 Fall Detected

[Name]

Immediate attention required.

[View Alert]

# 17. Loading States

Every data-dependent screen must have an intentional loading state.

Use:

- Skeletons for large content
- Spinners for short actions
- Text where explanation is important

# 18. Empty States

Examples:

No active alerts

All assigned elders are currently clear.

No telemetry available

The wearable has not sent recent data.

# 19. Error States

Errors must explain:

1. What happened
2. Whether the operation succeeded
3. What the user can do next

Example:

Unable to load telemetry.

The connection may be unavailable.

[Try Again]

# 20. Charts

Charts may display current MVP information such as:

- Heart-rate trends
- SpO₂ trends
- Fall/event history
- Alert frequency
- Medication adherence

Charts should also provide a readable textual summary.

# 21. Navigation

## Elder

Home

Health

Medication

Emergency

## Caregiver

Dashboard

Elders

Alerts

Reports

Devices

## Trusted Contact

Dashboard

Health

Reports

Alerts

## Administrator

Dashboard

Users

Devices

System Health

Audit Logs

# 22. Tables

Tables are mainly for:

- Caregiver
- Trusted Contact
- Administrator

On mobile, wide tables should transform into:

- Cards
- Stacked information
- Horizontal scrolling where necessary

# 23. Accessibility

The platform should target WCAG 2.2 AA as the accessibility baseline.

Requirements:

- Keyboard navigation
- Visible focus
- Sufficient color contrast
- Screen-reader labels
- Semantic HTML
- Resizable text
- Reduced-motion support
- Large touch controls
- Clear error messages
- No color-only communication

# 24. Elder-Specific Rules

The Elder interface must use:

- Large text
- Large controls
- Short sentences
- Minimal typing
- Simple navigation
- Clear emergency access
- Voice support
- Strong confirmation feedback

# 25. Caregiver Rules

Caregiver interfaces may contain more information density.

Priority order:

Emergency

Critical

Alerts

Elder Status

Medication

Device State

Reports

# 26. Trusted Contact Rules

Trusted Contact interfaces should prioritize:

- Elder status
- Major alerts
- Emergency history
- Reports
- Contacting the Caregiver

Sensitive information must follow access policy.

# 27. Administrator Rules

The Administrator interface should prioritize:

- System Health
- User management
- Device infrastructure
- Audit logs
- Security events

Administrator access must not automatically expose private elder health information.

# 28. Real-Time vs Near-Real-Time UI

The UI must distinguish:

## Real-Time Application Events

Examples:

- Alert acknowledgement
- Alert escalation
- Notification creation
- Application state changes

## Near-Real-Time Telemetry

Examples:

- Heart rate
- SpO₂
- Fall status
- Wi-Fi RSSI

The current prototype telemetry is updated approximately every 20 seconds.

# 29. Design Tokens

Centralize:

- Colors
- Typography
- Spacing
- Border radius
- Shadows
- Breakpoints
- Component sizes

Components should consume tokens rather than arbitrary hard-coded values.

# 30. Component Library

Initial reusable components:

- Button
- Icon Button
- Input
- Select
- Checkbox
- Radio
- Toggle
- Modal
- Drawer
- Card
- Badge
- Status Indicator
- Alert
- Toast
- Notification Item
- Avatar
- Tabs
- Dropdown
- Tooltip
- Skeleton
- Spinner
- Empty State
- Error State
- Pagination
- Table
- Chart Container
- Navigation
- Bottom Navigation
- Sidebar
- Telemetry Card
- Device Status Card
- Emergency Card

# 31. Component Governance

Before creating a new reusable component, developers should verify whether an existing component can satisfy the need.

Repeated patterns should be added to the Design System rather than implemented independently on separate screens.

# 32. Future Components

Future components may include:

- Temperature Card
- Battery Card
- Smart Home Controls
- Additional sensor cards

These must only be activated when the corresponding hardware/data source exists.

# 33. Open Questions

- Final icon library
- Final responsive breakpoints
- Final dark-mode behavior
- Final charting library
- Final authentication UI