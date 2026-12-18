"""ai/eval/answer.py ต้องให้ผลเดียวกับ web/lib/rules.ts (TEST-DATA ส่วน 2)."""
import pytest

from eval.answer import count_answer, status_of

CASES = [
    ((3, 3, 3), "ALERT"), ((4, 3, 3), "WARN"), ((5, 3, 3), "WARN"),
    ((7, 6, 6), "WARN"), ((8, 6, 6), "OK"), ((9, 6, 6), "OK"),
    ((12, 12, 0), "ALERT"), ((12, 12, 1), "WARN"), ((12, 12, 2), "WARN"),
    ((12, 12, 3), "OK"), ((12, 12, 4), "OK"),
    ((0, 0, 0), "INVALID"), ((1, 0, 0), "ALERT"), ((1, 1, 0), "ALERT"),
    ((20, 18, 6), "OK"), ((20, 19, 6), "OK"), ((20, 20, 6), "INVALID"),
    ((30, 15, 1), "INVALID"), ((8, 8, 8), "OK"), ((30, 10, 0), "ALERT"),
    ((2, 2, 1), "ALERT"), ((5, 2, 2), "ALERT"), ((9, 7, 5), "OK"),
]


@pytest.mark.parametrize("abc,expected", CASES)
def test_status_boundaries(abc, expected):
    a, f, s = abc
    assert status_of({"cola": a, "fanta": f, "sprite": s}) == expected


def test_count_answer_filters_threshold_and_maps_cola():
    raw = {
        "conf_threshold": 0.35,
        "boxes": [
            {"cls": "coca-cola", "conf": 0.95, "xyxy": [0, 0, 1, 1]},
            {"cls": "coca-cola", "conf": 0.35, "xyxy": [0, 0, 1, 1]},  # = threshold → นับ
            {"cls": "coca-cola", "conf": 0.12, "xyxy": [0, 0, 1, 1]},
            {"cls": "fanta", "conf": 0.5, "xyxy": [0, 0, 1, 1]},
            {"cls": "sprite", "conf": 0.3499, "xyxy": [0, 0, 1, 1]},
            {"cls": "pepsi", "conf": 0.99, "xyxy": [0, 0, 1, 1]},
        ],
    }
    assert count_answer(raw) == {"cola": 2, "fanta": 1, "sprite": 0}


def test_mock_thr_case():
    # TC-MOCK-4: a4_f3_s3 + กรอบหลอก 0.12 คลาสละ 1 → ยัง WARN (T 10)
    boxes = [{"cls": c, "conf": 0.95, "xyxy": [0, 0, 1, 1]} for c, n in (("coca-cola", 4), ("fanta", 3), ("sprite", 3)) for _ in range(n)]
    boxes += [{"cls": c, "conf": 0.12, "xyxy": [0, 0, 1, 1]} for c in ("coca-cola", "fanta", "sprite")]
    a = count_answer({"conf_threshold": 0.35, "boxes": boxes})
    assert a == {"cola": 4, "fanta": 3, "sprite": 3}
    assert status_of(a) == "WARN"
