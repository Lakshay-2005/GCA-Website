#pragma once
#include <stdint.h>

namespace gca {

/**
 * Steadies the raw MAX30100 readings. The driver's heart rate jumps by tens of BPM when the
 * finger moves or the pressure changes, so the value we report is the MEDIAN of the last few
 * plausible readings, not the latest one.
 *
 *  - add() takes one raw reading (call about once a second). Readings outside [minV, maxV] are
 *    ignored, so a driver "0 = no reading" never enters the window.
 *  - value() returns the median once `minSamples` plausible readings are held, otherwise 0.
 *  - If no plausible reading arrives for `staleMs`, the window is cleared and value() is 0
 *    again, so "finger removed" becomes "unavailable" instead of showing an old number.
 *
 * Pure logic (no Arduino calls) so it is unit-tested on the host.
 */
class VitalsFilter {
 public:
  static const uint8_t N = 9;

  VitalsFilter(float minV, float maxV, uint8_t minSamples = 3, uint32_t staleMs = 10000UL)
      : minV_(minV), maxV_(maxV), minSamples_(minSamples), staleMs_(staleMs) {}

  void add(float raw, uint32_t nowMs) {
    if (count_ > 0 && nowMs - lastValidMs_ >= staleMs_) clear();
    if (raw < minV_ || raw > maxV_) return;
    buf_[head_] = raw;
    head_ = (head_ + 1) % N;
    if (count_ < N) ++count_;
    lastValidMs_ = nowMs;
  }

  /** Median of the held readings, or 0 when there are too few or they are stale. */
  float value(uint32_t nowMs) const {
    if (count_ < minSamples_ || nowMs - lastValidMs_ >= staleMs_) return 0;
    float s[N];
    for (uint8_t i = 0; i < count_; ++i) s[i] = buf_[i];
    for (uint8_t i = 1; i < count_; ++i) {  // insertion sort, N is tiny
      const float v = s[i];
      int8_t j = (int8_t)i - 1;
      while (j >= 0 && s[j] > v) { s[j + 1] = s[j]; --j; }
      s[j + 1] = v;
    }
    return count_ % 2 ? s[count_ / 2] : (s[count_ / 2 - 1] + s[count_ / 2]) / 2.0f;
  }

  void clear() { count_ = 0; head_ = 0; }

 private:
  float minV_, maxV_;
  uint8_t minSamples_;
  uint32_t staleMs_;
  float buf_[N] = {0};
  uint8_t head_ = 0, count_ = 0;
  uint32_t lastValidMs_ = 0;
};

}  // namespace gca
