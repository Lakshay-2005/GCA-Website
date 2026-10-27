// GCA read-path load test (k6). Run ONLY against a disposable/staging environment
// with NOTIFICATION_SMS_PROVIDER=mock (or none) and TELEMETRY_MODE=mock.
// It never triggers SOS/emergencies, so it cannot send SMS or create incidents.
//
//   k6 run -e BASE_URL=https://staging-api.example.com/api/v1 \
//          -e EMAIL=caregiver@gca.dev -e PASSWORD=... loadtest/k6-api.js
//
// Rate limits are per IP: from one load generator you will hit 429s by design.
// Either run from several hosts or raise limits on the staging instance only.
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    caregivers: { executor: "ramping-vus", startVUs: 0, stages: [{ duration: "30s", target: 50 }, { duration: "1m", target: 50 }, { duration: "15s", target: 0 }] },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
  },
};

const BASE = __ENV.BASE_URL || "http://localhost:4000/api/v1";

export function setup() {
  const res = http.post(`${BASE}/auth/login`, JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }), {
    headers: { "Content-Type": "application/json" },
  });
  check(res, { "login ok": (r) => r.status === 200 });
  return { token: res.json("data.accessToken") };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const dash = http.get(`${BASE}/caregiver/dashboard`, { headers, tags: { name: "dashboard" } });
  check(dash, { "dashboard 200": (r) => r.status === 200 });
  const alerts = http.get(`${BASE}/alerts?open=true&limit=20`, { headers, tags: { name: "alerts" } });
  check(alerts, { "alerts 200": (r) => r.status === 200 });
  const notes = http.get(`${BASE}/notifications?limit=20`, { headers, tags: { name: "notifications" } });
  check(notes, { "notifications 200": (r) => r.status === 200 });
  sleep(1);
}
