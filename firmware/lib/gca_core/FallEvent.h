#pragma once
#include <stdint.h>

namespace gca {

/** SIM900A SMS status; the caregiver SMS status is reported to ThingSpeak as field6. */
enum FallbackStatus : uint8_t {
  FALLBACK_NONE = 0,      // not needed / not attempted
  FALLBACK_ACCEPTED = 1,  // SIM900A returned +CMGS (modem/network accepted; handset delivery NOT confirmed)
  FALLBACK_FAILED = 2,    // all attempts failed (ERROR / timeout / no modem)
  FALLBACK_SENDING = 3,   // attempt in progress
};

/** Whether the trusted contact must also be texted for this fall. */
enum ContactDecision : uint8_t {
  CONTACT_PENDING = 0,  // caregiver window still running
  CONTACT_SKIP = 1,     // the caregiver acknowledged on the website in time
  CONTACT_SEND = 2,     // not acknowledged in time (or the website could not be reached)
};

/**
 * One fall incident and its SMS chain:
 *  1. The caregiver is texted by the SIM900A as soon as the fall is detected (every fall).
 *  2. When the caregiver window ends, the device asks the backend whether the alert was
 *     acknowledged on the website. If not (or the website is unreachable), the trusted contact is
 *     texted as well.
 * In parallel the event is uploaded to ThingSpeak, so the website runs its own escalation.
 * `fallback` / `smsAttempts` describe the caregiver SMS and are reported as field6.
 */
struct FallEvent {
  uint32_t seq = 0;
  uint32_t detectedAtMs = 0;
  bool active = false;           // an event exists that has not been fully handled
  bool uploadConfirmed = false;  // ThingSpeak returned an entry id for an upload carrying it
  FallbackStatus fallback = FALLBACK_NONE;  // caregiver SMS
  uint8_t smsAttempts = 0;
  FallbackStatus contactSms = FALLBACK_NONE;  // trusted-contact SMS
  uint8_t contactAttempts = 0;
  ContactDecision contact = CONTACT_PENDING;
  bool reportedFallbackOnce = false;  // caregiver SMS status uploaded at least once after sending
};

struct SmsPolicy {
  uint32_t contactAfterMs;  // caregiver acknowledgement window
  uint8_t maxSmsAttempts;   // per recipient
  bool caregiverConfigured;
  bool contactConfigured;
};

inline bool canAttempt(FallbackStatus st, uint8_t attempts, uint8_t maxAttempts) {
  return st != FALLBACK_ACCEPTED && st != FALLBACK_SENDING && attempts < maxAttempts;
}

inline bool smsDone(bool configured, FallbackStatus st, uint8_t attempts, uint8_t maxAttempts) {
  return !configured || st == FALLBACK_ACCEPTED || (st != FALLBACK_SENDING && attempts >= maxAttempts);
}

/** Caregiver SMS: immediately on every fall (bounded retries). */
inline bool shouldSendCaregiverSms(const FallEvent& e, const SmsPolicy& p) {
  return e.active && p.caregiverConfigured && canAttempt(e.fallback, e.smsAttempts, p.maxSmsAttempts);
}

/** Time to ask the website whether the caregiver acknowledged. */
inline bool contactCheckDue(const FallEvent& e, const SmsPolicy& p, uint32_t nowMs) {
  return e.active && e.contact == CONTACT_PENDING && nowMs - e.detectedAtMs >= p.contactAfterMs;
}

/** Trusted-contact SMS: only after the window ended without an acknowledgement. */
inline bool shouldSendContactSms(const FallEvent& e, const SmsPolicy& p) {
  return e.active && e.contact == CONTACT_SEND && p.contactConfigured && canAttempt(e.contactSms, e.contactAttempts, p.maxSmsAttempts);
}

/** The event can be forgotten once uploaded, both SMS steps are finished, and the SMS status was reported. */
inline bool eventFullyHandled(const FallEvent& e, const SmsPolicy& p) {
  if (!e.active) return true;
  if (!e.uploadConfirmed) return false;
  if (!smsDone(p.caregiverConfigured, e.fallback, e.smsAttempts, p.maxSmsAttempts)) return false;
  if (e.contact == CONTACT_PENDING) return false;
  if (e.contact == CONTACT_SEND && !smsDone(p.contactConfigured, e.contactSms, e.contactAttempts, p.maxSmsAttempts)) return false;
  return e.fallback == FALLBACK_NONE || e.reportedFallbackOnce;
}

}  // namespace gca
