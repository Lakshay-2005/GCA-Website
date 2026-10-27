#pragma once
#include <stdint.h>

namespace gca {

/** Local GSM fallback status, reported to ThingSpeak as field6. */
enum FallbackStatus : uint8_t {
  FALLBACK_NONE = 0,      // not needed / not attempted
  FALLBACK_ACCEPTED = 1,  // SIM900A returned +CMGS (modem/network accepted; handset delivery NOT confirmed)
  FALLBACK_FAILED = 2,    // all attempts failed (ERROR / timeout / no modem)
  FALLBACK_SENDING = 3,   // attempt in progress
};

/**
 * One fall incident and the policy deciding whether the local SIM900A
 * fallback must run.
 *
 * Normal path (preferred): the event is uploaded to ThingSpeak with its
 * sequence number; the backend polls ThingSpeak and runs the caregiver →
 * trusted-contact escalation. The device treats a ThingSpeak response with a
 * positive entry id for an upload carrying this event as "normal path
 * reached". (This confirms ThingSpeak stored it, not that the backend has
 * processed it — documented limitation.)
 *
 * Fallback: if that confirmation has not arrived within `fallbackAfterMs` of
 * detection, send ONE SMS for this sequence number (bounded retries). Later
 * uploads still carry the event so the backend records it when Wi-Fi returns.
 */
struct FallEvent {
  uint32_t seq = 0;
  uint32_t detectedAtMs = 0;
  bool active = false;           // an event exists that has not been fully handled
  bool uploadConfirmed = false;  // ThingSpeak returned an entry id for an upload carrying it
  FallbackStatus fallback = FALLBACK_NONE;
  uint8_t smsAttempts = 0;
  bool reportedFallbackOnce = false;  // fallback status uploaded at least once after SMS
};

struct FallbackPolicy {
  uint32_t fallbackAfterMs;
  uint8_t maxSmsAttempts;
  bool smsConfigured;  // a fallback number is configured
};

inline bool shouldStartFallbackSms(const FallEvent& e, const FallbackPolicy& p, uint32_t nowMs) {
  if (!e.active || e.uploadConfirmed || !p.smsConfigured) return false;
  if (e.fallback == FALLBACK_ACCEPTED || e.fallback == FALLBACK_SENDING) return false;
  if (e.smsAttempts >= p.maxSmsAttempts) return false;
  return nowMs - e.detectedAtMs >= p.fallbackAfterMs;
}

/** The event can be forgotten once the normal path confirmed it, or after the fallback finished and was reported. */
inline bool eventFullyHandled(const FallEvent& e) {
  if (!e.active) return true;
  if (e.uploadConfirmed && e.fallback != FALLBACK_SENDING) {
    // If an SMS was attempted, keep the event until its final status has also been uploaded.
    return e.fallback == FALLBACK_NONE || e.reportedFallbackOnce;
  }
  return false;
}

}  // namespace gca
