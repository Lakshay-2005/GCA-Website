"""Phase-4 regression tests: feedback learning can never silence a channel; the Scale-2
'review today' tier catches a P088-type drop (synthetic person, not the test patient)."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import safety  # noqa: E402
import simulate_ops as S  # noqa: E402

FROZEN = {"hr": 0.878103, "spo2": 0.975535}


@pytest.mark.parametrize("channel", ["hr", "spo2"])
def test_feedback_can_never_silence_a_channel(channel):
    thr = FROZEN[channel]
    # Worst case: every possible loosening applied.
    worst = S.adjusted_threshold(thr, S.LOGIT_MAX)
    assert thr < worst <= S.THR_CAP < 1.0
    # The old multiplicative rule did silence it (documents the bug this replaces).
    assert S.adjusted_threshold(thr, 0, "multiplicative", 1.5) > 1.0
    # End to end: 150 separate near-certain episodes (each followed by a quiet window 7 h later),
    # all false alarms, and caregivers always answer "false".
    n = 300
    w = pd.date_range("2026-01-01", periods=n, freq="7h")
    m = pd.DataFrame({"person_id": "Z1", "win_end": w, "available_at": w})
    score = np.where(np.arange(n) % 2 == 0, 0.999, 0.0)
    ev = pd.DataFrame({"person_id": pd.Series(dtype=str), "start": pd.Series(dtype="datetime64[ns]"),
                       "end": pd.Series(dtype="datetime64[ns]")})
    al = S.feedback_episodes(m, score, thr, channel, ev, learn=True, p_respond=1.0, p_wrong=0.0)
    assert len(al) == n // 2, "a near-certain score must still alert however much feedback says 'false'"
    assert al.thr_eff.max() <= S.THR_CAP


def test_feedback_learning_is_off_in_production():
    assert S.FEEDBACK_LEARNING_IN_PRODUCTION is False


def _minutes(spo2: np.ndarray, start="2026-03-01") -> pd.DataFrame:
    ts = pd.date_range(start, periods=len(spo2), freq="1min")
    return pd.DataFrame({"ts": ts, "received_at": ts, "spo2": spo2.astype(float), "hr": 72.0, "quality": 90.0,
                         "ctx": "rest"})


def _person(drop_to: float | None, base=89.0, days=2, seed=0):
    rng = np.random.default_rng(seed)
    x = base + rng.normal(0, 0.6, days * 1440).round()
    if drop_to is not None:
        x[1440 + 600: 1440 + 600 + 180] = drop_to + rng.normal(0, 0.4, 180).round()   # 3 h drop on day 2
    return _minutes(x)


def test_p088_type_drop_is_review_today_not_urgent():
    m = _person(85)
    urgent = safety.safety_alerts_v2(m, "Z2", 2, q_min=80, confirm_min=15)
    assert urgent.empty, "Scale 2 is urgent only at <= 83 %; this drop must not page anyone"
    rt = safety.review_today_alerts(m, "Z2", 2)
    assert len(rt) == 1 and rt.tier.iloc[0] == "review_today"
    delay = (rt.fired_at.iloc[0] - m.ts.iloc[1440 + 600]).total_seconds() / 60
    assert 0 < delay <= 45


def test_review_today_is_quiet_for_stable_scale2_and_scale1():
    assert safety.review_today_alerts(_person(None), "Z3", 2).empty
    assert safety.review_today_alerts(_person(85), "Z4", 1).empty   # Scale-1 people already have urgent at <= 91


def test_known_gap_mid_80s_score1_not_caught():
    """86-87 % (NEWS2 Scale-2 score 1) is not caught by this tier. Kept as a test so the gap stays visible."""
    assert safety.review_today_alerts(_person(87), "Z5", 2).empty


def test_review_today_respects_poor_quality():
    m = _person(85)
    m.loc[1440 + 600: 1440 + 780, "quality"] = 50     # band loose during the drop
    assert safety.review_today_alerts(m, "Z6", 2).empty
