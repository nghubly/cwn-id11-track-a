"""CoolerCheck · countAnswer + statusOf ported from web/lib/rules.ts (DESIGN 5.2 · 6.6).

The eval scripts must use the same counting rule as the web Dispatcher:
answer = number of boxes with conf >= conf_threshold per class (coca-cola -> cola).
"""
from __future__ import annotations

from typing import Any, Mapping

R1_OK_MIN = 20
R1_WARN_MIN = 10
R4_MAX_TOTAL = 45
CLASS_KEY = {"coca-cola": "cola", "fanta": "fanta", "sprite": "sprite"}
RANK = {"OK": 0, "WARN": 1, "ALERT": 2, "INVALID": 3}


def count_answer(raw: Mapping[str, Any]) -> dict[str, int]:
    """Same as countAnswer(raw) in web/lib/rules.ts."""
    out = {"cola": 0, "fanta": 0, "sprite": 0}
    thr = float(raw["conf_threshold"])
    for box in raw.get("boxes", []):
        key = CLASS_KEY.get(box.get("cls"))
        if key and float(box["conf"]) >= thr:
            out[key] += 1
    return out


def worst(statuses: list[str]) -> str:
    """G7 · INVALID > ALERT > WARN > OK."""
    w = "OK"
    for s in statuses:
        if RANK[s] > RANK[w]:
            w = s
    return w


def status_of(a: Mapping[str, int]) -> str:
    """Same as statusOf(a) in web/lib/rules.ts (R1–R4 + G7)."""
    t = a["cola"] + a["fanta"] + a["sprite"]
    n = min(a["cola"], a["fanta"], a["sprite"])
    s: list[str] = []
    if t == 0 or t > R4_MAX_TOTAL:
        s.append("INVALID")
    s.append("OK" if t >= R1_OK_MIN else "WARN" if t >= R1_WARN_MIN else "ALERT")
    if n == 0:
        s.append("ALERT")
    if n in (1, 2):
        s.append("WARN")
    return worst(s)
