"""ai/eval/metrics.py · ตัวอย่าง 4 ภาพจาก PROBLEM.md ส่วน 6 (TEST-DATA ส่วน 5)."""
from eval.metrics import compute_metrics, round1

C = lambda a, f, s: {"cola": a, "fanta": f, "sprite": s}  # noqa: E731

TRUTH = [C(8, 6, 6), C(12, 12, 0), C(3, 3, 3), C(10, 9, 8)]
ANSWER = [C(8, 6, 5), C(12, 11, 0), C(3, 3, 4), C(10, 9, 8)]


def test_problem_example():
    m = compute_metrics(ANSWER, TRUTH)
    assert m["status_agreement"] == 50.0
    assert m["wape_sprite"] == 11.8
    assert m["wape_total"] == 3.8


def test_null_answer_is_mismatch_and_zero():
    m = compute_metrics([None], [C(8, 8, 8)])
    assert m["status_agreement"] == 0.0
    assert m["wape_total"] == 100.0


def test_round_half_up():
    assert round1(1, 16) == 6.3  # 6.25 → 6.3
    assert round1(2, 3) == 66.7
    assert round1(0, 0) == 0.0
