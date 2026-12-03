#pragma once
#include <math.h>
#include <stdint.h>

namespace gca {

/**
 * The three per-interval signals the personal-baseline model needs and the band did not report:
 *   - movement:  mean dynamic acceleration |(|a| - 1 g)| over the interval, in g
 *   - quality:   a 0-100 PROXY: the share of 1 Hz ticks with both a valid heart rate and a valid
 *                SpO2. The MAX30100 driver exposes no signal-quality score, so this is derived.
 *   - off-wrist: no valid pulse for `noPulseOffWristMs` (the MAX30100 has no proximity sensor)
 *
 * Pure logic (no Arduino calls) so it is unit-tested on the host.
 */
struct BandSnapshot {
  float accelDynG;
  uint8_t qualityPct;
  bool offWrist;
};

class BandSignals {
 public:
  explicit BandSignals(uint32_t noPulseOffWristMs = 60000UL) : noPulseMs_(noPulseOffWristMs) {}

  /** Call for every accelerometer sample with the resultant |a| in g. */
  void addMotion(float magnitudeG) {
    motionSum_ += fabsf(magnitudeG - 1.0f);
    ++motionN_;
  }

  /** Call from the main loop; it samples once per second. `pulseValid` = HR and SpO2 both valid now. */
  void tick(bool pulseValid, uint32_t nowMs) {
    if (!started_) {
      started_ = true;
      lastTickMs_ = nowMs;
      lastValidMs_ = nowMs;  // do not report off-wrist just because the band booted
      return;
    }
    if (nowMs - lastTickMs_ < 1000UL) return;
    lastTickMs_ = nowMs;
    ++ticks_;
    if (pulseValid) {
      ++validTicks_;
      lastValidMs_ = nowMs;
    }
  }

  /** Returns the interval's signals and starts a new interval. The off-wrist state carries over. */
  BandSnapshot take(uint32_t nowMs) {
    BandSnapshot s;
    s.accelDynG = motionN_ ? motionSum_ / (float)motionN_ : 0.0f;
    s.qualityPct = ticks_ ? (uint8_t)((100UL * validTicks_ + ticks_ / 2) / ticks_) : 0;
    s.offWrist = started_ && (nowMs - lastValidMs_ >= noPulseMs_);
    motionSum_ = 0;
    motionN_ = ticks_ = validTicks_ = 0;
    return s;
  }

 private:
  uint32_t noPulseMs_;
  float motionSum_ = 0;
  uint32_t motionN_ = 0, ticks_ = 0, validTicks_ = 0;
  bool started_ = false;
  uint32_t lastTickMs_ = 0, lastValidMs_ = 0;
};

/**
 * ThingSpeak field7 (a single number). The legacy meaning (bit0 IMU ok, bit1 pulse oximeter ok) is
 * unchanged, so older backends still read the low bits.
 *   bit0 IMU ok | bit1 pulse oximeter ok | bit2 off-wrist | bit3 always 1 (extended format)
 *   bits 4-10 quality 0-100 | bits 11-18 movement code (0.002 g per step, saturates at 0.51 g)
 * Decoded in backend/src/integrations/thingspeak/mapper.ts; the two share test vectors.
 */
inline uint32_t packBandField(bool imuOk, bool poxOk, const BandSnapshot& s) {
  uint32_t code = (uint32_t)(s.accelDynG * 500.0f + 0.5f);
  if (code > 255) code = 255;
  const uint32_t q = s.qualityPct > 100 ? 100 : s.qualityPct;
  return (imuOk ? 1u : 0u) | (poxOk ? 2u : 0u) | (s.offWrist ? 4u : 0u) | 8u | (q << 4) | (code << 11);
}

}  // namespace gca
