# 15 Voice Interaction System

**Status:** 🟡 In Progress

**Version:** 0.2

**Owner:** Voice / Algorithm Team

**Last Updated:** 20 Aug 2026

# 1. Purpose

The GCA Voice Interaction System provides a simple voice-based interface for interacting with the Geriatric Care Assistant platform.

The primary target user is the Elder.

The system is intended to reduce dependence on complex touch-based navigation and provide a natural way to access supported GCA functions.

The initial voice assistant supports:

- English
- Hindi

Voice interaction is an additional interface to the existing GCA platform.

It must use the same:

- Authentication
- Authorization
- Privacy
- Safety
- Business logic
- Alert system

as the normal web application.

# 2. Voice Interaction Goals

The voice system should:

- Make GCA easier for elderly users.
- Support English and Hindi.
- Understand common supported Hindi-English mixed speech where feasible.
- Allow users to ask for supported health information.
- Allow users to ask for medication information.
- Allow users to interact with caregivers.
- Allow supported emergency commands.
- Provide simple and understandable spoken responses.
- Provide visual feedback through the web application.
- Clearly indicate microphone activity.
- Handle recognition failures safely.
- Never bypass application permissions.

# 3. Primary Voice User

The Elder is the primary voice user.

The system should consider:

- Elderly speech patterns
- Different accents
- Hindi speech
- English speech
- Hindi-English mixed speech
- Background noise
- Low speaking volume
- Recognition errors
- Simple command structures

The system should favor short and natural commands.

# 4. Supported Languages

Initial supported languages:

| Language | Status |
| --- | --- |
| English | ✅ |
| Hindi | ✅ |

The system may support common Hindi-English mixed commands for supported intents.

Examples:

English:

"What is my heart rate?"

Hindi:

"मेरा हार्ट रेट क्या है?"

Hinglish:

"Mera heart rate kya hai?"

All supported variants should map to the same underlying GCA action.

# 5. Language Preference

The user may select the preferred voice language.

Possible settings:

```
English
Hindi
Auto Detect
```

For the initial MVP:

- English must be supported.
- Hindi must be supported.
- Manual language selection should be supported.

Automatic language detection may be added later if it is sufficiently reliable.

# 6. Voice Processing Architecture

The current voice system is designed around a speech-to-speech processing approach.

The web application must not depend on the internal implementation of the voice-processing system.

Conceptual flow:

```
User Speech
      ↓
Speech-to-Speech Processing
      ↓
GCA Action / Intent
      ↓
Backend Service
      ↓
Result
      ↓
Voice Response
      ↓
User
```

The exact internal speech-processing model, provider, and processing pipeline are owned by the voice/algorithm implementation.

# 7. Voice-to-Backend Boundary

The voice system must not directly access PostgreSQL or other application databases.

Correct flow:

```
User Speech
      ↓
Voice Processing
      ↓
Structured GCA Action
      ↓
Backend Authentication / Authorization
      ↓
Backend Service
      ↓
Result
      ↓
Voice Response
```

Voice actions must use the same backend services used by equivalent web interactions.

# 8. Voice Command Categories

The initial system should support a controlled set of command categories.

## 8.1 Health Information

Examples:

- "What is my heart rate?"
- "What is my oxygen level?"
- "Mera heart rate kya hai?"
- "Mera oxygen level kya hai?"

## 8.2 Medication

Examples:

- "When is my medicine?"
- "What medicine do I take next?"
- "Meri medicine kab leni hai?"
- "Remind me about my medicine."

## 8.3 Caregiver Communication

Examples:

- "Contact my caregiver."
- "Call my caregiver."
- "Mujhe caregiver se baat karni hai."

## 8.4 Emergency

Examples:

- "I fell."
- "I need help."
- "Emergency."
- "Mujhe help chahiye."
- "Main gir gaya hoon."

## 8.5 Device Status

Example:

- "Is my device connected?"
- "Kya mera device connected hai?"

## 8.6 Help

Example:

- "What can you do?"
- "Aap kya kar sakte ho?"

# 9. Initial Supported Intent Set

The initial intent/action set is:

```
GET_HEART_RATE
GET_SPO2
GET_MEDICATION
SET_REMINDER
CONTACT_CAREGIVER
TRIGGER_SOS
REPORT_FALL
GET_DEVICE_STATUS
GET_HELP
```

The intent list may be extended later.

# 10. Unsupported Current Intents

The following are not current MVP voice intents because the current hardware does not provide the required information:

```
GET_TEMPERATURE
GET_BATTERY_STATUS
GET_GPS
GET_SLEEP
```

These may be introduced after the corresponding hardware/data systems exist.

# 11. Language Independence

Different language expressions should resolve to the same application intent.

Example:

```
"What is my heart rate?"
        ↓
GET_HEART_RATE

"मेरा हार्ट रेट क्या है?"
        ↓
GET_HEART_RATE

"Mera heart rate kya hai?"
        ↓
GET_HEART_RATE
```

The backend should operate on the normalized action/intent rather than separate application business logic for each language.

# 12. Emergency Voice Commands

Emergency voice commands must enter the central GCA emergency workflow.

Examples:

```
"I fell."

"I need help."

"Emergency."

"Mujhe help chahiye."

"Main gir gaya hoon."
```

Flow:

```
Voice Input
      ↓
Voice Processing
      ↓
Emergency Action
      ↓
GCA Backend
      ↓
Emergency Alert
      ↓
Caregiver Notification
      ↓
Escalation if Required
```

# 13. Voice Emergency Safety Boundary

Voice is one emergency interface.

It does not replace:

- Wearable fall detection
- Local buzzer
- GSM emergency communication
- Caregiver response
- Other emergency mechanisms

The voice assistant must never become the only available emergency path.

# 14. Voice Confirmation

Ambiguous or potentially consequential actions should use confirmation where appropriate.

Example:

```
"I heard that you may need help.
Should I alert your caregiver?"

[YES]
[NO]
```

The exact emergency-confirmation behavior must be aligned with the final algorithm and hardware safety implementation.

# 15. Voice User Interface

The web voice interface should initially use Push-to-Talk.

## Idle

```
🎤

Tap to speak
```

## Listening

```
🔴

I'm listening...
```

## Processing

```
One moment...
```

## Response

The response should be provided:

- Verbally
- Visually where appropriate

# 16. Voice Interaction States

The system should represent:

```
IDLE
LISTENING
PROCESSING
RESPONDING
COMPLETED
ERROR
```

Possible error states:

```
NO_INPUT
RECOGNITION_FAILED
UNKNOWN_COMMAND
SERVICE_UNAVAILABLE
```

# 17. Voice Failure Handling

## No Input

If the user activates the microphone but does not speak:

```
Listening
   ↓
No Input
   ↓
Prompt User
   ↓
Timeout
   ↓
Return to Idle
```

## Recognition Failure

Example:

"I didn't understand. Please try again."

Hindi:

"मैं समझ नहीं पाया। कृपया फिर से बोलें।"

## Unsupported Command

Example:

"I can't do that yet. You can ask about your health, medicine, device, caregiver, or emergency help."

# 18. Voice Response Design

Responses should be:

- Short
- Clear
- Natural
- Non-technical
- Easy for elderly users to understand

Example:

User:

"When is my medicine?"

Response:

"Your next medicine is at 6 PM."

Hindi:

"आपकी अगली दवा 6 बजे लेनी है।"

# 19. Visual + Voice Response

Voice responses should normally be accompanied by a visual response in the web application.

Example:

```
User:
"What is my heart rate?"

        ↓

Voice:
"Your heart rate is 82."

        +

Visual:

Heart Rate
82 BPM
Updated 20 seconds ago
```

# 20. Health Information Boundary

The voice assistant may provide supported current health information.

Examples:

- Heart rate
- SpO₂

The assistant must not present algorithmic outputs as medical diagnoses.

Example:

Use:

"Your current SpO₂ is 94%."

Do not use:

"You have a medical condition."

# 21. Medication Interaction

Voice medication requests must use the same medication service used by the web application.

Example:

```
Voice
 ↓
GET_MEDICATION
 ↓
Medication Service
 ↓
Medication Data
 ↓
Voice Response
```

Voice must not maintain a separate medication database.

# 22. Caregiver Communication

Voice commands requesting caregiver assistance must use the existing caregiver relationship and communication services.

Example:

```
Contact Caregiver
       ↓
Validate Elder's caregiver relationship
       ↓
Existing Communication Service
       ↓
Caregiver
```

The voice system must not allow the Elder to contact arbitrary users.

# 23. Authentication

Voice interactions operate within the authenticated user's context.

Voice cannot grant itself additional permissions.

Example:

```
Authenticated Elder
        ↓
Voice Command
        ↓
Backend Authorization
        ↓
Allowed Action
```

# 24. Authorization

Voice actions must follow the same authorization rules as the web application.

Examples:

- Elder can access their own information.
- Caregiver can access assigned Elders.
- Trusted Contact access remains restricted.
- Administrator permissions remain administrative.
- Voice cannot bypass consent/access policies.

# 25. Sensitive Information

Voice output can potentially be heard by people nearby.

Therefore:

- Avoid unnecessary sensitive information.
- Do not automatically read complete medical histories.
- Ask for confirmation before exposing detailed information where appropriate.
- Use concise responses.

Example:

"Your health records contain additional information. Would you like to view them?"

# 26. Voice Privacy

Voice data is sensitive.

The system should:

- Avoid storing raw audio by default.
- Process only required information.
- Avoid exposing raw voice recordings to administrators.
- Clearly indicate microphone activity.
- Avoid retaining unnecessary conversations.
- Log important application actions rather than full conversations.

# 27. Microphone Indicator

The user must always know when the microphone is active.

Not listening:

```
🎤
```

Listening:

```
🔴 Listening...
```

The interface must never silently listen without clear user feedback.

# 28. Voice and Hardware Boundary

The voice assistant is a software interface.

The current wearable does not directly perform the full voice-processing system.

Future possibilities may include:

```
Wearable
   ↓
Phone / Smart Home Hub
   ↓
Voice Processing
   ↓
GCA Backend
```

The current web MVP does not depend on a Smart Home Hub.

# 29. Voice and Emergency Hardware Boundary

A voice emergency command may enter the GCA software emergency workflow.

The current hardware has an independent GSM emergency path through SIM900A.

Therefore:

```
Voice Emergency
      ↓
GCA Backend
      ↓
Application Alert / Escalation

Hardware Fall
      ↓
ESP8266
      ↓
SIM900A GSM SMS
```

These paths must eventually be integrated without creating contradictory or duplicate escalation behavior.

# 30. Current MVP Scope

The MVP must support:

- Push-to-Talk
- English
- Hindi
- Supported heart-rate query
- Supported SpO₂ query
- Medication query
- Medication reminder
- Caregiver contact
- Emergency commands
- Device-status query
- Visual response
- Voice response
- Error handling
- Permission enforcement

# 31. Future Scope

Future features may include:

- Wake word
- Continuous listening
- Smart Home Hub
- Wearable voice interaction
- Automatic language detection
- More languages
- More complex conversational interaction
- Offline voice processing
- Caregiver voice interaction
- Advanced AI assistance

# 32. Voice Security Rules

1. Voice cannot bypass authentication.
2. Voice cannot bypass authorization.
3. Voice cannot directly access PostgreSQL.
4. Voice emergency actions must use the central GCA emergency workflow.
5. Unsupported commands must not produce fabricated actions.
6. Important voice-triggered actions must be auditable.
7. Sensitive voice information must be minimized.
8. Raw audio must not be retained by default.
9. Microphone activity must be clearly visible.
10. Voice permissions must match web-application permissions.

# 33. Open Questions

- Final speech-to-speech implementation
- Final voice API contract
- Exact voice provider/model
- Exact Hinglish capability
- Automatic language detection
- Voice latency target
- Cloud vs local processing
- Wake-word implementation
- Final audio retention policy
- Future Smart Home Hub integration