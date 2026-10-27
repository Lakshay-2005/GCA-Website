#pragma once
#include <stdint.h>

namespace gca {

/**
 * Threshold fall detector on the resultant acceleration |a| (in g).
 *
 * Behaviour (edge-triggered, self-re-arming):
 *  - ARMED: when |a| exceeds `thresholdG`, a NEW event is reported once.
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
  };

  explicit FallDetector(const Config& cfg) : cfg_(cfg) {}

  /** Feed one sample; returns true exactly once per new fall event. */
  bool update(float magnitudeG, uint32_t nowMs) {
    if (!triggered_) {
      if (magnitudeG > cfg_.thresholdG) {
        triggered_ = true;
        triggeredAtMs_ = nowMs;
        settledSinceMs_ = 0;
        settling_ = false;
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
