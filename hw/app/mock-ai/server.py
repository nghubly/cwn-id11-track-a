"""Deterministic FastAPI mock for the CoolerCheck detector contract."""

import asyncio
import os
import re
from typing import Any
from urllib.parse import unquote

from fastapi import FastAPI, Header, HTTPException, Request

app = FastAPI(title="CoolerCheck mock AI")

_COUNTS = re.compile(r"^a(\d+)_f(\d+)_s(\d+)", re.IGNORECASE)
_CLASSES = ("coca-cola", "fanta", "sprite")
_THRESHOLD = 0.35


def _counts(item_name: str) -> tuple[int, int, int]:
    """Extract expected counts; unknown or out-of-range names use defaults."""
    match = _COUNTS.match(unquote(item_name or ""))
    if not match:
        return (8, 8, 8)
    values = tuple(int(value) for value in match.groups())
    if any(value > 999 for value in values):
        return (8, 8, 8)
    return values


def _box(cls: str, conf: float, index: int) -> dict[str, Any]:
    # Deterministic, valid coordinates within the DESIGN's 1920x1080 image.
    x = (index % 30) * 60
    y = (index // 30 % 12) * 80
    return {"cls": cls, "conf": conf, "xyxy": [x, y, x + 60, y + 80]}


@app.post("/v1/detect")
async def detect(
    request: Request,
    x_item_name: str = Header(default="", alias="X-Item-Name"),
    x_attempt: str = Header(default="1", alias="X-Attempt"),
    x_model: str = Header(default="trained", alias="X-Model"),
) -> dict[str, Any]:
    # Read the body as the real API receives the original image bytes.
    await request.body()
    name = unquote(x_item_name or "")

    try:
        attempt = int(x_attempt)
    except (TypeError, ValueError):
        attempt = 1
    if "poison" in name.lower() or ("fail2" in name.lower() and attempt <= 2):
        raise HTTPException(status_code=500, detail="mock failure requested")

    delay_ms = max(0, int(os.getenv("MOCK_DELAY_MS", "200")))
    if delay_ms:
        await asyncio.sleep(delay_ms / 1000)

    counts = _counts(name)
    boxes: list[dict[str, Any]] = []
    index = 0
    for cls, count in zip(_CLASSES, counts):
        for _ in range(count):
            boxes.append(_box(cls, 0.95, index))
            index += 1
        # Deliberately below conf_threshold, to verify caller-side filtering.
        boxes.append(_box(cls, 0.12, index))
        index += 1

    return {
        "boxes": boxes,
        "conf_threshold": _THRESHOLD,
        "imgsz": 1280,
        "model": x_model or "trained",
        "gpu": int(os.getenv("MOCK_INSTANCE", "0")),
    }
