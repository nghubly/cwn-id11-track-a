"""ai/serve/server.py · ทดสอบ API contract โดยไม่ใช้ GPU (แทน _infer ด้วยตัวปลอม)."""
import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

import server as S


def _jpeg() -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (64, 36), (200, 30, 30)).save(b, format="JPEG")
    return b.getvalue()


@pytest.fixture()
def client(monkeypatch):
    async def fake_infer(model_name, images):
        return [{"boxes": [{"cls": "coca-cola", "conf": 0.9, "xyxy": [1, 2, 3, 4]}],
                 "conf_threshold": S.CONF_THRESHOLD, "imgsz": S.IMG_SIZE, "model": "", "gpu": S.GPU_ID}
                for _ in images]
    monkeypatch.setattr(S, "_infer", fake_infer)
    with TestClient(S.app) as c:
        yield c


def test_class_name_aliases():
    assert S._class_name({0: "Coca-Cola"}, 0) == "coca-cola"
    assert S._class_name({0: "coke"}, 0) == "coca-cola"
    assert S._class_name(["fanta", "sprite"], 1) == "sprite"


def test_detect_ok(client):
    r = client.post("/v1/detect", content=_jpeg(), headers={"Content-Type": "image/jpeg"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert set(j) >= {"boxes", "conf_threshold", "imgsz", "model", "gpu"}
    assert j["boxes"][0]["cls"] == "coca-cola"


def test_detect_rejects_bad_content_type(client):
    assert client.post("/v1/detect", content=b"x", headers={"Content-Type": "text/plain"}).status_code == 400


def test_detect_rejects_undecodable(client):
    assert client.post("/v1/detect", content=b"\xff\xd8\xffnot-a-jpeg", headers={"Content-Type": "image/jpeg"}).status_code == 400


def test_detect_rejects_bad_model(client):
    r = client.post("/v1/detect", content=_jpeg(), headers={"Content-Type": "image/jpeg", "X-Model": "other"})
    assert r.status_code == 400
