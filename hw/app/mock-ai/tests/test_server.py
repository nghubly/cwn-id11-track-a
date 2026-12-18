"""mock-ai · DESIGN 7 ส่วนที่ 3 · TEST-DATA ส่วน 1–2."""
import sys
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server  # noqa: E402

THR = 0.35


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("MOCK_DELAY_MS", "0")
    return TestClient(server.app)


def detect(client, name, attempt=1, **headers):
    return client.post(
        "/v1/detect",
        content=b"\xff\xd8\xff\xe0fake",
        headers={"Content-Type": "image/jpeg", "X-Item-Name": quote(name), "X-Attempt": str(attempt), **headers},
    )


def counts(body):
    c = {"coca-cola": 0, "fanta": 0, "sprite": 0}
    for b in body["boxes"]:
        if b["conf"] >= body["conf_threshold"]:
            c[b["cls"]] += 1
    return c["coca-cola"], c["fanta"], c["sprite"]


@pytest.mark.parametrize("name,expected", [
    ("a3_f3_s3.jpg", (3, 3, 3)),
    ("a12_f12_s0.jpg", (12, 12, 0)),
    ("a0_f0_s0_r4.jpg", (0, 0, 0)),
    ("a20_f20_s6.jpg", (20, 20, 6)),
    ("a9_f7_s5_a.jpg", (9, 7, 5)),          # TC-MOCK-2 ข้อความต่อท้าย
    ("cooler.jpg", (8, 8, 8)),               # TC-MOCK-1 ชื่อไม่ตรง → ค่าตั้งต้น
    ("a1000_f8_s8.jpg", (8, 8, 8)),          # TC-MOCK-3 ค่าเกิน 999
    ("a999_f0_s1.png", (999, 0, 1)),
    ("ภาพ a8_f8_s8.jpg", (8, 8, 8)),
])
def test_counts_from_name(client, name, expected):
    r = detect(client, name)
    assert r.status_code == 200
    assert counts(r.json()) == expected


def test_decoy_boxes_below_threshold(client):
    body = detect(client, "a4_f3_s3_thr.jpg").json()
    low = [b for b in body["boxes"] if b["conf"] < body["conf_threshold"]]
    assert sorted(b["cls"] for b in low) == ["coca-cola", "fanta", "sprite"]
    assert all(b["conf"] == 0.12 for b in low)
    assert all(b["conf"] == 0.95 for b in body["boxes"] if b not in low)
    assert len(body["boxes"]) == 4 + 3 + 3 + 3


def test_contract_fields(client):
    body = detect(client, "a8_f8_s8.jpg").json()
    assert set(body) == {"boxes", "conf_threshold", "imgsz", "model", "gpu"}
    assert body["conf_threshold"] == THR
    for b in body["boxes"]:
        assert set(b) == {"cls", "conf", "xyxy"} and len(b["xyxy"]) == 4
        x1, y1, x2, y2 = b["xyxy"]
        assert 0 <= x1 < x2 <= 1920 and 0 <= y1 < y2 <= 1080


def test_poison_always_500(client):
    for attempt in (1, 2, 3):
        assert detect(client, "a8_f8_s8_poison.jpg", attempt).status_code == 500


def test_fail2_fails_first_two_attempts(client):
    assert detect(client, "a8_f8_s8_fail2.jpg", 1).status_code == 500
    assert detect(client, "a8_f8_s8_fail2.jpg", 2).status_code == 500
    r = detect(client, "a8_f8_s8_fail2.jpg", 3)
    assert r.status_code == 200 and counts(r.json()) == (8, 8, 8)


def test_delay(monkeypatch, client):
    import time
    monkeypatch.setenv("MOCK_DELAY_MS", "150")
    t = time.perf_counter()
    assert detect(client, "a8_f8_s8.jpg").status_code == 200
    assert time.perf_counter() - t >= 0.14
