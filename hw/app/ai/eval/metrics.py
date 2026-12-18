"""CoolerCheck · quality metrics (PROBLEM.md section 6).

status_agreement = images whose status(answer) == status(truth) / M x 100
wape_<cls>       = sum |answer - truth| / sum truth x 100 (per class)
wape_total       = sum |T_answer - T_truth| / sum T_truth x 100
A null answer counts as a status mismatch and as 0 for every class.
All values rounded half-up to 1 decimal place.
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Mapping, Optional, Sequence

try:
    from .answer import status_of
except ImportError:  # run as a plain script
    from answer import status_of  # type: ignore[no-redef]

BRANDS = ("cola", "fanta", "sprite")
ZERO = {"cola": 0, "fanta": 0, "sprite": 0}


def round1(num: int, den: int) -> float:
    """num / den x 100 rounded half-up to 1 decimal (exact, no float error)."""
    if den == 0:
        return 0.0
    v = (Decimal(num) * 100 / Decimal(den)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return float(v)


def compute_metrics(answers: Sequence[Optional[Mapping[str, int]]], truths: Sequence[Mapping[str, int]]) -> dict[str, float]:
    if len(answers) != len(truths):
        raise ValueError("answers and truths must have the same length")
    m = len(truths)
    agree = 0
    out: dict[str, float] = {}
    for a, g in zip(answers, truths):
        if a is not None and status_of(a) == status_of(g):
            agree += 1
    out["status_agreement"] = round1(agree, m)
    for b in BRANDS:
        num = sum(abs((a or ZERO)[b] - g[b]) for a, g in zip(answers, truths))
        den = sum(g[b] for g in truths)
        out[f"wape_{b}"] = round1(num, den)
    tot = lambda c: c["cola"] + c["fanta"] + c["sprite"]  # noqa: E731
    out["wape_total"] = round1(sum(abs(tot(a or ZERO) - tot(g)) for a, g in zip(answers, truths)), sum(tot(g) for g in truths))
    return out
