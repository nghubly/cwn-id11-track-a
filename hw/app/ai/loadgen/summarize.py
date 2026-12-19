#!/usr/bin/env python3
"""summary.json from loadgen_raw.jsonl, using the definitions hw_checker uses (README "การวัด Serving").

  python3 ai/loadgen/summarize.py --raw results/serving/loadgen_raw.jsonl \
      --timeline results/serving/failover_timeline.json --out results/serving/summary.json

Per level (config, n, run):
  counted   = records whose t_start is in [level_start + 10 s, level_start + 70 s)
  error %   = counted errors / counted * 100
  p95_ms    = nearest-rank p95 of latency_ms (t_end - t_start) over counted successes
  rps       = counted successes / 60
  pass      = p95_ms <= SLO and error % < 1
capacity = largest n of a passing level, using run 1 only (0 when none passes).
Failover (config "failover"): errors by t_start window [0,30) [30,40) [40,90) seconds from t0;
a request that started before the stop but had not finished at the stop counts in [30,40).
Standard library only.
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Optional

SLO_P95_MS = 1000.0        # problems/10_coolercheck.md · p95 ของ latency_ms ≤ 1,000 ms
MAX_ERROR_PCT = 1.0        # error rate < 1 %
WARMUP_S = 10.0
MEASURE_S = 60.0
CONFIGS = ("c1", "c2", "c3")


def parse_utc(s: Optional[str]) -> Optional[float]:
    """'2026-12-20T08:15:30.123Z' -> epoch seconds (None stays None)."""
    if s is None:
        return None
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc).timestamp()


def iso_utc(ts: float) -> str:
    """epoch seconds -> ISO 8601 UTC with milliseconds, e.g. 2026-12-20T08:15:30.123Z."""
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def nearest_rank(values: list[float], q: float) -> Optional[float]:
    """xs sorted ascending, p(q) = xs[ceil(q * len(xs)) - 1] (README definition)."""
    if not values:
        return None
    xs = sorted(values)
    return xs[max(0, math.ceil(q * len(xs)) - 1)]


def level_stats(records: list[dict[str, Any]], slo_ms: float = SLO_P95_MS) -> dict[str, Any]:
    """Stats of one level (all records share config, n, run and level_start)."""
    start = parse_utc(records[0]["level_start"])
    lo, hi = start + WARMUP_S, start + WARMUP_S + MEASURE_S
    counted = [r for r in records if lo <= parse_utc(r["t_start"]) < hi]
    ok = [r for r in counted if r["error"] is None]
    lat = [(parse_utc(r["t_end"]) - parse_utc(r["t_start"])) * 1000.0 for r in ok]
    err_pct = (len(counted) - len(ok)) / len(counted) * 100.0 if counted else 100.0
    p95 = nearest_rank(lat, 0.95)
    return {
        "n": records[0]["n"],
        "run": records[0]["run"],
        "requests": len(counted),
        "error_rate_pct": round(err_pct, 3),
        "throughput_rps": round(len(ok) / MEASURE_S, 3),
        "p95_ms": None if p95 is None else round(p95, 1),
        "pass": p95 is not None and p95 <= slo_ms and err_pct < MAX_ERROR_PCT,
    }


def group_levels(raw: Iterable[dict[str, Any]], config: str) -> dict[tuple[int, int], list[dict[str, Any]]]:
    out: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    for r in raw:
        if r["config"] == config:
            out[(r["n"], r["run"])].append(r)
    return dict(sorted(out.items()))


def config_summary(raw: list[dict[str, Any]], config: str, slo_ms: float = SLO_P95_MS) -> dict[str, Any]:
    levels = [level_stats(recs, slo_ms) for recs in group_levels(raw, config).values()]
    passing = [lv["n"] for lv in levels if lv["run"] == 1 and lv["pass"]]
    return {"capacity": max(passing, default=0), "levels": levels}


def failover_summary(raw: list[dict[str, Any]], timeline: dict[str, Any]) -> dict[str, Any]:
    # README: the first run counts and owns failover_timeline.json (a re-run writes .rerun-<t0>.json)
    run, n = timeline.get("run", 1), timeline["n_users"]
    recs = [r for r in raw if r["config"] == "failover" and r["n"] == n and r.get("run", 1) == run]
    t0 = parse_utc(timeline["t0_utc"])
    stop = parse_utc(timeline["stop_utc"])
    windows = {"errors_0_30": 0, "errors_30_40": 0, "errors_40_90": 0}
    for r in recs:
        if r["error"] is None:
            continue
        ts = parse_utc(r["t_start"])
        te = parse_utc(r["t_end"])
        sec = ts - t0
        in_flight_at_stop = ts < stop and (te is None or te > stop)
        if in_flight_at_stop or 30.0 <= sec < 40.0:
            windows["errors_30_40"] += 1
        elif 0.0 <= sec < 30.0:
            windows["errors_0_30"] += 1
        elif 40.0 <= sec < 90.0:
            windows["errors_40_90"] += 1
    return {"n_users": timeline["n_users"], **windows, "pass": windows["errors_40_90"] == 0}


def failover_users(c3_capacity: int) -> int:
    """N_f = max(1, floor(capacity of c3 * 0.5))."""
    return max(1, math.floor(c3_capacity * 0.5))


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def build_summary(raw: list[dict[str, Any]], timeline: Optional[dict[str, Any]], slo_ms: float = SLO_P95_MS) -> dict[str, Any]:
    summary: dict[str, Any] = {"slo": {"p95_latency_ms": slo_ms, "error_rate_pct_lt": MAX_ERROR_PCT}}
    for cfg in CONFIGS:
        summary[cfg] = config_summary(raw, cfg, slo_ms)
    if timeline is not None:
        summary["failover"] = failover_summary(raw, timeline)
    return summary


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--raw", type=Path, default=Path("results/serving/loadgen_raw.jsonl"))
    ap.add_argument("--timeline", type=Path, default=Path("results/serving/failover_timeline.json"))
    ap.add_argument("--out", type=Path, default=Path("results/serving/summary.json"))
    ap.add_argument("--slo-ms", type=float, default=SLO_P95_MS)
    a = ap.parse_args(argv)
    timeline = json.loads(a.timeline.read_text(encoding="utf-8")) if a.timeline.exists() else None
    summary = build_summary(read_jsonl(a.raw), timeline, a.slo_ms)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    caps = " · ".join(f"{c} capacity={summary[c]['capacity']}" for c in CONFIGS)
    print(f"summary → {a.out} · {caps}" + (f" · failover pass={summary['failover']['pass']}" if timeline else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
