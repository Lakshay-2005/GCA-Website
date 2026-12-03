#include <unity.h>
#include <string>

#include "FallDetector.h"
#include "FallEvent.h"
#include "Sim900Sms.h"
#include "BandSignals.h"
#include "VitalsFilter.h"

using namespace gca;

static FallDetector makeDetector() { return FallDetector({2.5f, 3000, 0.35f, 1500, 30}); }

// Feeds `n` consecutive 10 ms samples at `g`; returns how many events were reported.
static int feed(FallDetector& d, float g, uint32_t& t, int n) {
  int events = 0;
  for (int i = 0; i < n; ++i, t += 10) events += d.update(g, t);
  return events;
}

void setUp() {}
void tearDown() {}

// ── Fall detection with synthetic samples ────────────────────────────────
void test_resting_never_triggers() {
  FallDetector d = makeDetector();
  for (uint32_t t = 0; t < 60000; t += 10) TEST_ASSERT_FALSE(d.update(1.0f, t));
}

void test_spike_triggers_exactly_once_per_impact() {
  FallDetector d = makeDetector();
  int events = 0;
  uint32_t t = 0;
  for (; t < 1000; t += 10) events += d.update(1.0f, t);
  // Impact with bounces: several samples above threshold.
  const float impact[] = {2.8f, 3.4f, 1.2f, 2.9f, 0.4f, 2.6f};
  for (float g : impact) {
    events += d.update(g, t);
    t += 10;
  }
  for (; t < 3000; t += 10) events += d.update(1.0f, t);
  TEST_ASSERT_EQUAL(1, events);
}

void test_rearms_after_settling_so_a_second_fall_is_new() {
  FallDetector d = makeDetector();
  uint32_t t = 0;
  TEST_ASSERT_EQUAL(1, feed(d, 3.0f, t, 5));
  feed(d, 1.0f, t, 500);  // at rest > settle time and > min re-arm
  TEST_ASSERT_TRUE(d.isArmed());
  TEST_ASSERT_EQUAL(1, feed(d, 3.1f, t, 5));  // second genuine fall seconds later -> new event
}

void test_does_not_rearm_while_still_moving() {
  FallDetector d = makeDetector();
  uint32_t t0 = 0;
  feed(d, 3.0f, t0, 5);
  for (uint32_t t = t0; t < 20000; t += 10) d.update((t / 10) % 2 ? 1.6f : 0.4f, t);  // struggling / moving
  TEST_ASSERT_FALSE(d.isArmed());
}

void test_single_tap_spike_is_ignored() {
  FallDetector d = makeDetector();
  uint32_t t = 0;
  int events = feed(d, 1.0f, t, 50);
  for (int tap = 0; tap < 5; ++tap) {  // isolated sharp taps, one sample each
    events += feed(d, 4.0f, t, 1);
    events += feed(d, 1.0f, t, 30);
  }
  TEST_ASSERT_EQUAL(0, events);
}

void test_shake_triggers() {
  FallDetector d = makeDetector();
  uint32_t t = 0;
  int events = 0;
  for (int i = 0; i < 4; ++i) {  // vigorous shake: ~40 ms peaks every ~150 ms
    events += feed(d, 3.2f, t, 4);
    events += feed(d, 0.6f, t, 11);
  }
  TEST_ASSERT_EQUAL(1, events);
}

void test_magnitude_from_raw_counts() {
  // 1 g on Z at ±8 g scale (4096 LSB/g)
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 1.0f, magnitudeG(0, 0, 4096, 4096.0f));
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 5.0f, magnitudeG(3 * 4096, 4 * 4096, 0, 4096.0f));
}

// ── SMS chain policy ─────────────────────────────────────────────────────
void test_caregiver_sms_on_every_fall_with_bounded_retries() {
  SmsPolicy p{60000, 2, true, true};
  FallEvent e;
  e.active = true;
  TEST_ASSERT_TRUE(shouldSendCaregiverSms(e, p));  // immediately, even with Wi-Fi up
  e.uploadConfirmed = true;
  TEST_ASSERT_TRUE(shouldSendCaregiverSms(e, p));
  e.fallback = FALLBACK_SENDING;
  TEST_ASSERT_FALSE(shouldSendCaregiverSms(e, p));
  e.fallback = FALLBACK_ACCEPTED;
  TEST_ASSERT_FALSE(shouldSendCaregiverSms(e, p));
  e.fallback = FALLBACK_FAILED;
  e.smsAttempts = 2;
  TEST_ASSERT_FALSE(shouldSendCaregiverSms(e, p));
  SmsPolicy none{60000, 2, false, true};
  FallEvent f;
  f.active = true;
  TEST_ASSERT_FALSE(shouldSendCaregiverSms(f, none));
}

void test_contact_only_after_window_and_only_if_not_acknowledged() {
  SmsPolicy p{60000, 2, true, true};
  FallEvent e;
  e.active = true;
  e.detectedAtMs = 1000;
  TEST_ASSERT_FALSE(contactCheckDue(e, p, 60999));
  TEST_ASSERT_TRUE(contactCheckDue(e, p, 61000));
  TEST_ASSERT_FALSE(shouldSendContactSms(e, p));  // undecided
  e.contact = CONTACT_SKIP;                        // caregiver acknowledged on the website
  TEST_ASSERT_FALSE(contactCheckDue(e, p, 90000));
  TEST_ASSERT_FALSE(shouldSendContactSms(e, p));
  e.contact = CONTACT_SEND;
  TEST_ASSERT_TRUE(shouldSendContactSms(e, p));
  e.contactSms = FALLBACK_ACCEPTED;
  TEST_ASSERT_FALSE(shouldSendContactSms(e, p));
}

void test_event_kept_until_sms_chain_finished_and_reported() {
  SmsPolicy p{60000, 2, true, true};
  FallEvent e;
  e.active = true;
  e.uploadConfirmed = true;
  e.fallback = FALLBACK_ACCEPTED;
  TEST_ASSERT_FALSE(eventFullyHandled(e, p));  // contact decision pending
  e.contact = CONTACT_SEND;
  TEST_ASSERT_FALSE(eventFullyHandled(e, p));  // contact SMS not sent yet
  e.contactSms = FALLBACK_ACCEPTED;
  TEST_ASSERT_FALSE(eventFullyHandled(e, p));  // caregiver status not uploaded yet
  e.reportedFallbackOnce = true;
  TEST_ASSERT_TRUE(eventFullyHandled(e, p));
  FallEvent acked;
  acked.active = true;
  acked.uploadConfirmed = true;
  acked.fallback = FALLBACK_ACCEPTED;
  acked.reportedFallbackOnce = true;
  acked.contact = CONTACT_SKIP;
  TEST_ASSERT_TRUE(eventFullyHandled(acked, p));
}

// ── SIM900A driver against a scripted fake modem ─────────────────────────
class FakeModem : public ByteStream {
 public:
  std::string sent, rx;
  size_t pos = 0;
  int available() override { return (int)(rx.size() - pos); }
  int read() override { return pos < rx.size() ? (unsigned char)rx[pos++] : -1; }
  void write(const char* s) override { sent += s; }
  void writeByte(uint8_t b) override { sent += (char)b; }
  void reply(const char* s) { rx += s; }
};

void test_sms_success_requires_cmgs_then_ok() {
  FakeModem m;
  Sim900Sms sms(m, {5000, 10000, 60000});
  TEST_ASSERT_TRUE(sms.begin("+911234567890", "hello", 0));
  m.reply("OK\r\n");
  sms.poll(10);
  m.reply("OK\r\n");
  sms.poll(20);
  m.reply("OK\r\n");
  sms.poll(30);
  TEST_ASSERT_EQUAL(Sim900Sms::WAIT_PROMPT, sms.state());
  m.reply("> ");
  sms.poll(40);
  TEST_ASSERT_TRUE(m.sent.find("hello\x1a") != std::string::npos);
  m.reply("OK\r\n");  // a bare OK without +CMGS must not count as success
  sms.poll(50);
  TEST_ASSERT_EQUAL(Sim900Sms::WAIT_CMGS, sms.state());
  m.reply("+CMGS: 12\r\nOK\r\n");
  sms.poll(60);
  TEST_ASSERT_EQUAL(Sim900Sms::SUCCEEDED, sms.state());
}

void test_sms_times_out_without_modem() {
  FakeModem m;
  Sim900Sms sms(m, {5000, 10000, 60000});
  sms.begin("+911234567890", "x", 0);
  sms.poll(4999);
  TEST_ASSERT_TRUE(sms.busy());
  sms.poll(5000);
  TEST_ASSERT_EQUAL(Sim900Sms::FAILED, sms.state());
}

void test_sms_error_fails_fast() {
  FakeModem m;
  Sim900Sms sms(m, {5000, 10000, 60000});
  sms.begin("+911234567890", "x", 0);
  m.reply("ERROR\r\n");
  sms.poll(1);
  TEST_ASSERT_EQUAL(Sim900Sms::FAILED, sms.state());
}


// ── Band signals for the personal-baseline model ─────────────────────────
void test_band_motion_quality_and_offwrist() {
  BandSignals b(60000);
  uint32_t t = 1000;
  b.tick(true, t);  // first tick only starts the clock
  for (int i = 0; i < 20; ++i) {
    t += 1000;
    b.addMotion(i % 2 ? 1.1f : 0.9f);   // dynamic magnitude 0.1 g
    b.tick(i < 15, t);                   // 15 valid, 5 invalid ticks
  }
  BandSnapshot s = b.take(t);
  TEST_ASSERT_FLOAT_WITHIN(0.001f, 0.1f, s.accelDynG);
  TEST_ASSERT_EQUAL_UINT8(75, s.qualityPct);
  TEST_ASSERT_FALSE(s.offWrist);
  // No pulse for a minute: off wrist. A single valid tick clears it.
  for (int i = 0; i < 61; ++i) { t += 1000; b.tick(false, t); }
  TEST_ASSERT_TRUE(b.take(t).offWrist);
  t += 1000; b.tick(true, t);
  TEST_ASSERT_FALSE(b.take(t).offWrist);
}

void test_band_not_offwrist_right_after_boot() {
  BandSignals b(60000);
  b.tick(false, 5000);
  TEST_ASSERT_FALSE(b.take(30000).offWrist);
}

void test_band_field_packing_matches_backend_vector() {
  // Shared with backend/tests/thingspeakMapper.test.ts: IMU ok, pox ok, quality 87, movement 0.1 g.
  BandSnapshot s{0.1f, 87, false};
  TEST_ASSERT_EQUAL_UINT32(103803u, packBandField(true, true, s));
  BandSnapshot off{0.0f, 0, true};
  TEST_ASSERT_EQUAL_UINT32(1u | 4u | 8u, packBandField(true, false, off));
  BandSnapshot hi{9.0f, 100, false};  // movement saturates at code 255
  TEST_ASSERT_EQUAL_UINT32((255u << 11) | (100u << 4) | 8u | 3u, packBandField(true, true, hi));
}

// ── Vitals filter ────────────────────────────────────────────────────────
void test_vitals_filter_median_ignores_spikes_and_zeros() {
  VitalsFilter f(40, 180);
  uint32_t t = 1000;
  const float raw[] = {72, 0, 74, 219, 73, 71, 44, 72};  // 0 and 219 are out of range and dropped
  for (float r : raw) { f.add(r, t); t += 1000; }
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 72.0f, f.value(t));  // in-range: 72,74,73,71,44,72 -> sorted 44,71,72,72,73,74
}

void test_vitals_filter_needs_enough_samples() {
  VitalsFilter f(40, 180, 3);
  f.add(70, 1000); f.add(72, 2000);
  TEST_ASSERT_EQUAL_FLOAT(0, f.value(2500));
  f.add(71, 3000);
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 71.0f, f.value(3500));
}

void test_vitals_filter_goes_unavailable_when_stale_and_restarts() {
  VitalsFilter f(70, 100, 3, 10000);
  f.add(96, 1000); f.add(95, 2000); f.add(97, 3000);
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 96.0f, f.value(5000));
  TEST_ASSERT_EQUAL_FLOAT(0, f.value(14000));   // finger off for 11 s
  f.add(90, 20000);                              // old window is dropped, one reading is not enough
  TEST_ASSERT_EQUAL_FLOAT(0, f.value(20500));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_resting_never_triggers);
  RUN_TEST(test_spike_triggers_exactly_once_per_impact);
  RUN_TEST(test_rearms_after_settling_so_a_second_fall_is_new);
  RUN_TEST(test_does_not_rearm_while_still_moving);
  RUN_TEST(test_single_tap_spike_is_ignored);
  RUN_TEST(test_shake_triggers);
  RUN_TEST(test_magnitude_from_raw_counts);
  RUN_TEST(test_caregiver_sms_on_every_fall_with_bounded_retries);
  RUN_TEST(test_contact_only_after_window_and_only_if_not_acknowledged);
  RUN_TEST(test_event_kept_until_sms_chain_finished_and_reported);
  RUN_TEST(test_sms_success_requires_cmgs_then_ok);
  RUN_TEST(test_sms_times_out_without_modem);
  RUN_TEST(test_sms_error_fails_fast);
  RUN_TEST(test_band_motion_quality_and_offwrist);
  RUN_TEST(test_band_not_offwrist_right_after_boot);
  RUN_TEST(test_band_field_packing_matches_backend_vector);
  RUN_TEST(test_vitals_filter_median_ignores_spikes_and_zeros);
  RUN_TEST(test_vitals_filter_needs_enough_samples);
  RUN_TEST(test_vitals_filter_goes_unavailable_when_stale_and_restarts);
  return UNITY_END();
}
