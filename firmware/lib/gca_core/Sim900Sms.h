#pragma once
#include <stdint.h>
#include <string.h>

namespace gca {

/** Minimal byte-stream interface so the driver runs on SoftwareSerial and in native tests. */
class ByteStream {
 public:
  virtual ~ByteStream() {}
  virtual int available() = 0;
  virtual int read() = 0;
  virtual void write(const char* s) = 0;
  virtual void writeByte(uint8_t b) = 0;
};

/**
 * Non-blocking SIM900A SMS sender (text mode). Call `poll(nowMs)` from loop();
 * every step has a timeout, so a missing or hung modem can never stall sensor
 * processing.
 *
 * Sequence: AT → AT+CMGF=1 → AT+CSCS="GSM" → AT+CMGS="<num>" → wait '>' →
 * body + Ctrl-Z → wait "+CMGS:" then "OK".
 *
 * Result meaning: SUCCEEDED = the modem reported +CMGS (message reference
 * returned, i.e. accepted for sending by the module/network). It does NOT mean
 * the recipient's handset received it; the SIM900A only provides that via
 * delivery reports, which this prototype does not request.
 */
class Sim900Sms {
 public:
  enum State : uint8_t { IDLE, SEND_AT, SEND_CMGF, SEND_CSCS, SEND_CMGS, WAIT_PROMPT, WAIT_CMGS, SUCCEEDED, FAILED };

  struct Timeouts {
    uint32_t commandMs;  // per simple AT command
    uint32_t promptMs;   // waiting for '>'
    uint32_t sendMs;     // waiting for +CMGS after Ctrl-Z (network dependent; up to 60 s)
  };

  Sim900Sms(ByteStream& port, const Timeouts& t) : port_(port), t_(t) {}

  /** Starts sending; returns false if busy or arguments are too long. */
  bool begin(const char* number, const char* body, uint32_t nowMs) {
    if (state_ != IDLE && state_ != SUCCEEDED && state_ != FAILED) return false;
    if (strlen(number) >= sizeof(number_) || strlen(body) >= sizeof(body_)) return false;
    strcpy(number_, number);
    strcpy(body_, body);
    clearLine();
    sawCmgs_ = false;
    error_ = "";
    enter(SEND_AT, nowMs);
    port_.write("AT\r\n");
    return true;
  }

  State state() const { return state_; }
  bool busy() const { return state_ != IDLE && state_ != SUCCEEDED && state_ != FAILED; }
  const char* lastError() const { return error_; }
  void reset() { state_ = IDLE; }

  void poll(uint32_t nowMs) {
    if (!busy()) return;
    while (port_.available() > 0) {
      int c = port_.read();
      if (c < 0) break;
      if (state_ == WAIT_PROMPT && c == '>') {
        port_.write(body_);
        port_.writeByte(26);  // Ctrl-Z submits the message
        enter(WAIT_CMGS, nowMs);
        clearLine();
        continue;
      }
      if (c == '\n') {
        onLine(nowMs);
        clearLine();
      } else if (c != '\r' && lineLen_ < sizeof(line_) - 1) {
        line_[lineLen_++] = static_cast<char>(c);
        line_[lineLen_] = 0;
      }
    }
    if (!busy()) return;
    const uint32_t limit = state_ == WAIT_PROMPT ? t_.promptMs : state_ == WAIT_CMGS ? t_.sendMs : t_.commandMs;
    if (nowMs - enteredAtMs_ >= limit) fail("timeout");
  }

 private:
  void enter(State s, uint32_t nowMs) {
    state_ = s;
    enteredAtMs_ = nowMs;
  }
  void clearLine() {
    lineLen_ = 0;
    line_[0] = 0;
  }
  void fail(const char* why) {
    error_ = why;
    state_ = FAILED;
  }
  bool lineIs(const char* s) const { return strcmp(line_, s) == 0; }
  bool lineStarts(const char* s) const { return strncmp(line_, s, strlen(s)) == 0; }

  void onLine(uint32_t nowMs) {
    if (lineLen_ == 0) return;
    if (lineIs("ERROR") || lineStarts("+CMS ERROR") || lineStarts("+CME ERROR")) {
      fail("modem error");
      return;
    }
    switch (state_) {
      case SEND_AT:
        if (lineIs("OK")) {
          enter(SEND_CMGF, nowMs);
          port_.write("AT+CMGF=1\r\n");
        }
        break;
      case SEND_CMGF:
        if (lineIs("OK")) {
          enter(SEND_CSCS, nowMs);
          port_.write("AT+CSCS=\"GSM\"\r\n");
        }
        break;
      case SEND_CSCS:
        if (lineIs("OK")) {
          enter(WAIT_PROMPT, nowMs);
          port_.write("AT+CMGS=\"");
          port_.write(number_);
          port_.write("\"\r\n");
        }
        break;
      case WAIT_CMGS:
        if (lineStarts("+CMGS:")) sawCmgs_ = true;
        else if (lineIs("OK") && sawCmgs_) state_ = SUCCEEDED;
        break;
      default:
        break;
    }
  }

  ByteStream& port_;
  Timeouts t_;
  State state_ = IDLE;
  uint32_t enteredAtMs_ = 0;
  char number_[24] = {0};
  char body_[161] = {0};
  char line_[64] = {0};
  uint8_t lineLen_ = 0;
  bool sawCmgs_ = false;
  const char* error_ = "";
};

}  // namespace gca
