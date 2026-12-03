#!/usr/bin/env bash
# Smoke test for the detector service (ml/service).
#   ML_SERVICE_URL=https://gca-detector.onrender.com ML_SERVICE_TOKEN=... scripts/smoke_ml_service.sh
# Posts a synthetic person (stdlib only, no real data; SMOKE_DAYS=16 by default) and checks the response shape.
# Never prints the token. Exit code 0 = pass.
set -euo pipefail
URL="${ML_SERVICE_URL:?set ML_SERVICE_URL}"; URL="${URL%/}"
: "${ML_SERVICE_TOKEN:?set ML_SERVICE_TOKEN}"
PY=""; for c in python3 python; do "$c" -c "pass" 2>/dev/null && { PY="$c"; break; }; done
[ -n "$PY" ] || { echo "python is required"; exit 1; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

echo "1/4 health";  curl -fsS --max-time 60 "$URL/health"  | tee "$tmp/health.json"; echo
echo "2/4 version"; curl -fsS --max-time 30 "$URL/version" > "$tmp/version.json"
"$PY" - "$tmp/version.json" <<'PYEOF'
import json, sys
v = json.load(open(sys.argv[1]))
assert v["policy"]["shadowMode"] is True and v["policy"]["feedbackLearning"] is False, v["policy"]
print("   model", v["model"], "weights", v["weightsSha256"])
PYEOF

echo "3/4 auth is required"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 -X POST -H 'content-type: application/json' -d '{}' "$URL/v1/assess")
[ "$code" = "401" ] || { echo "   expected 401 without a token, got $code"; exit 1; }

echo "4/4 assess a synthetic person"
"$PY" - > "$tmp/body.json" <<'PYEOF'
import json, math, os, random
random.seed(1)
DAYS = int(os.environ.get('SMOKE_DAYS', '16'))
start = 1_767_225_600  # 2026-01-01T00:00Z, synthetic
ts, rc, hr, sp, acc, q, off = [], [], [], [], [], [], []
for i in range(DAYS * 1440):
    h = (i % 1440) / 60
    asleep = h < 6 or h >= 22
    t = start + i * 60
    ts.append(t); rc.append(t + 120)
    hr.append(round((58 if asleep else 70) + 3 * math.sin(i / 300) + random.gauss(0, 2)))
    sp.append(round(96 - (1 if asleep else 0) + random.gauss(0, 0.8)))
    acc.append(round(0.004 if asleep else random.choice([0.03, 0.03, 0.12]), 4))
    q.append(85.0); off.append(False)
print(json.dumps({"spo2Scale": 1, "utcOffsetMinutes": 330, "ts": ts, "receivedAt": rc, "hr": hr, "spo2": sp,
                  "accel": acc, "quality": q, "offWrist": off}))
PYEOF
curl -fsS --max-time 180 -X POST -H 'content-type: application/json' -H "authorization: Bearer $ML_SERVICE_TOKEN" \
  --data-binary @"$tmp/body.json" "$URL/v1/assess" > "$tmp/out.json"
"$PY" - "$tmp/out.json" <<'PYEOF'
import json, sys
r = json.load(open(sys.argv[1]))
for k in ("model", "state", "message", "daysOfData", "calibrationDays", "safety", "sensor"):
    assert k in r, f"missing {k}"
assert r["state"] in ("collecting", "ready"), r["state"]
assert r["spo2Scale"] == 1
assert "score" not in json.dumps(r).lower(), "raw scores must never be returned"
print(f"   state={r['state']} days={r['daysOfData']} calibration={r['calibrationDays']} "
      f"safety_findings={len(r['safety'])} sensor={r['sensor']['latestStatus']}")
PYEOF
echo "PASS"
