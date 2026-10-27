#include <unity.h>
#include <string>

#include "FallDetector.h"
#include "FallEvent.h"
#include "Sim900Sms.h"

using namespace gca;

static FallDetector makeDetector() { return FallDetector({2.5f, 3000, 0.35f, 1500}); }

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
  TEST_ASSERT_TRUE(d.update(3.0f, t));
  for (t = 10; t < 5000; t += 10) d.update(1.0f, t);  // at rest > settle time and > min re-arm
  TEST_ASSERT_TRUE(d.isArmed());
  TEST_ASSERT_TRUE(d.update(3.1f, t));  // second genuine fall seconds later -> new event
}

void test_does_not_rearm_while_still_moving() {
  FallDetector d = makeDetector();
  d.update(3.0f, 0);
  for (uint32_t t = 10; t < 20000; t += 10) d.update((t / 10) % 2 ? 1.6f : 0.4f, t);  // struggling / moving
  TEST_ASSERT_FALSE(d.isArmed());
}

void test_magnitude_from_raw_counts() {
  // 1 g on Z at ±8 g scale (4096 LSB/g)
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 1.0f, magnitudeG(0, 0, 4096, 4096.0f));
  TEST_ASSERT_FLOAT_WITHIN(0.01f, 5.0f, magnitudeG(3 * 4096, 4 * 4096, 0, 4096.0f));
}

// ── Fallback policy ──────────────────────────────────────────────────────
void test_fallback_only_after_window_without_upload_confirmation() {
  FallbackPolicy p{60000, 2, true};
  FallEvent e;
  e.active = true;
  e.seq = 7;
  e.detectedAtMs = 1000;
  TEST_ASSERT_FALSE(shouldStartFallbackSms(e, p, 60999));
  TEST_ASSERT_TRUE(shouldStartFallbackSms(e, p, 61000));
  e.uploadConfirmed = true;  // ThingSpeak confirmed: normal path owns escalation
  TEST_ASSERT_FALSE(shouldStartFallbackSms(e, p, 90000));
}

void test_fallback_sent_at_most_once_per_event_and_bounded_retries() {
  FallbackPolicy p{60000, 2, true};
  FallEvent e;
  e.active = true;
  e.detectedAtMs = 0;
  e.fallback = FALLBACK_ACCEPTED;
  TEST_ASSERT_FALSE(shouldStartFallbackSms(e, p, 100000));
  e.fallback = FALLBACK_NONE;
  e.smsAttempts = 2;
  TEST_ASSERT_FALSE(shouldStartFallbackSms(e, p, 100000));
  FallbackPolicy disabled{60000, 2, false};
  e.smsAttempts = 0;
  TEST_ASSERT_FALSE(shouldStartFallbackSms(e, disabled, 100000));
}

void test_event_kept_until_fallback_status_reported() {
  FallEvent e;
  e.active = true;
  e.uploadConfirmed = true;
  e.fallback = FALLBACK_ACCEPTED;
  TEST_ASSERT_FALSE(eventFullyHandled(e));
  e.reportedFallbackOnce = true;
  TEST_ASSERT_TRUE(eventFullyHandled(e));
  FallEvent normal;
  normal.active = true;
  normal.uploadConfirmed = true;
  TEST_ASSERT_TRUE(eventFullyHandled(normal));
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

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_resting_never_triggers);
  RUN_TEST(test_spike_triggers_exactly_once_per_impact);
  RUN_TEST(test_rearms_after_settling_so_a_second_fall_is_new);
  RUN_TEST(test_does_not_rearm_while_still_moving);
  RUN_TEST(test_magnitude_from_raw_counts);
  RUN_TEST(test_fallback_only_after_window_without_upload_confirmation);
  RUN_TEST(test_fallback_sent_at_most_once_per_event_and_bounded_retries);
  RUN_TEST(test_event_kept_until_fallback_status_reported);
  RUN_TEST(test_sms_success_requires_cmgs_then_ok);
  RUN_TEST(test_sms_times_out_without_modem);
  RUN_TEST(test_sms_error_fails_fast);
  return UNITY_END();
}
