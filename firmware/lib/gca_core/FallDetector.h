#pragma once
#include <stdint.h>

namespace gca {

/**
 * Threshold fall detector on the resultant acceleration |a| (in g).
 *
 * Behaviour (edge-triggered, self-re-arming):
 *  - ARMED: |a| above `thresholdG` adds sample time to a leaky accumulator; time below drains
 *    it at 1/8 speed. A NEW event is reported once the accumulator reaches `minAboveMs`, so a
 *    single sharp tap (one short spike) is ignored while a real shake or impact is not.
 *  - TRIGGERED: further spikes belong to the same impact and are ignored.
 *  - Re-arms only after BOTH `minRearmMs` have passed since the trigger AND
 *    |a| has stayed inside the "at rest" band (1 g ± settleBandG) for
 *    `settleMs`. A genuine later fall therefore always produces a new event,
 *    while bouncing on the same impact does not — there is no long cooldown.
 *
 * This is a prototype threshold rule, not a clinically validated algorithm.
 * Thresholds are configurable (include/config.h) and should be tuned with the
 * real wearable (see firmware/README.md "Tuning").
 */
class FallDetector {
 public:
  struct Config {
    float thresholdG;
    uint32_t minRearmMs;
    float settleBandG;
    uint32_t settleMs;
    uint32_t minAboveMs;  // accumulated time above threshold needed to trigger (0 = first sample)
  };

  explicit FallDetector(const Config& cfg) : cfg_(cfg) {}

  /** Feed one sample; returns true exactly once per new fall event. */
  bool update(float magnitudeG, uint32_t nowMs) {
    // Gaps (e.g. a blocking network call) count as at most one 50 ms sample.
    uint32_t dt = haveLast_ ? nowMs - lastMs_ : 10;
    if (dt > 50) dt = 50;
    lastMs_ = nowMs;
    haveLast_ = true;

    if (!triggered_) {
      if (magnitudeG > cfg_.thresholdG) {
        aboveMs_ += dt;
      } else {
        // Drain slowly: a shake swings above and below the threshold, so its peaks must add up
        // over ~1 s. A tap is one isolated spike and never reaches minAboveMs.
        aboveMs_ = aboveMs_ > dt / 8 ? aboveMs_ - dt / 8 : 0;
      }
      if (magnitudeG > cfg_.thresholdG && aboveMs_ >= cfg_.minAboveMs) {
        triggered_ = true;
        triggeredAtMs_ = nowMs;
        settledSinceMs_ = 0;
        settling_ = false;
        aboveMs_ = 0;
        return true;
      }
      return false;
    }

    const bool atRest = magnitudeG > 1.0f - cfg_.settleBandG && magnitudeG < 1.0f + cfg_.settleBandG;
    if (!atRest) {
      settling_ = false;
      return false;
    }
    if (!settling_) {
      settling_ = true;
      settledSinceMs_ = nowMs;
    }
    if (nowMs - triggeredAtMs_ >= cfg_.minRearmMs && nowMs - settledSinceMs_ >= cfg_.settleMs) {
      triggered_ = false;
      settling_ = false;
    }
    return false;
  }

  bool isArmed() const { return !triggered_; }

 private:
  Config cfg_;
  bool triggered_ = false;
  bool settling_ = false;
  uint32_t triggeredAtMs_ = 0;
  uint32_t settledSinceMs_ = 0;
  uint32_t aboveMs_ = 0;
  uint32_t lastMs_ = 0;
  bool haveLast_ = false;
};

/** |a| in g from raw accelerometer counts at the configured LSB-per-g scale. */
inline float magnitudeG(int16_t ax, int16_t ay, int16_t az, float lsbPerG) {
  const float x = ax / lsbPerG, y = ay / lsbPerG, z = az / lsbPerG;
  // Avoid pulling in <math.h> sqrt differences between targets: Newton iteration is plenty here.
  float s = x * x + y * y + z * z;
  if (s <= 0.0f) return 0.0f;
  float r = s > 1.0f ? s : 1.0f;
  for (int i = 0; i < 12; ++i) r = 0.5f * (r + s / r);
  return r;
}

}  // namespace gca
