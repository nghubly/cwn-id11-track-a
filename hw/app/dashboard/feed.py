#!/usr/bin/env python3
"""Live Training Dashboard · data feed. Runs ON the rented machine, read by dashboard/index.html through
an SSH tunnel (README "ระบบหลักฐาน" ขั้นที่ 4):

  python3 app/dashboard/feed.py --hw ~/hw --evidence ~/evidence        # listens on 127.0.0.1:8090 only
  ssh -N -L 8090:127.0.0.1:8090 root@<host> -p <port>                   # on our machine

GET /api/state → {utc, nonce, phase, evidence_sha, gpus[], train[], val[], eval{...}}
  gpus  : nvidia-smi index · util % · memory used/total MiB (re-read on every request, so ≤ 5 s fresh)
  train : results/train/train-log.csv thinned to ≤ 2,000 rows (step, epoch, train_loss)
  val   : results/train/val-log.csv (epoch, step, val_loss, val_metric)
  eval  : per file baseline_predictions / predictions: done / total (manifest) · errors · count per upstream
No secrets are read. Standard library only.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import subprocess
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

TRAIN_MAX_ROWS = 2000


def gpus() -> list[dict[str, Any]]:
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=index,utilization.gpu,memory.used,memory.total",
                              "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=4).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    rows = []
    for line in out.strip().splitlines():
        idx, util, used, total = (x.strip() for x in line.split(","))
        rows.append({"index": int(idx), "util": int(util), "mem_used": int(used), "mem_total": int(total)})
    return rows


def read_csv(path: Path, cols: tuple[str, ...], max_rows: int = 0) -> list[dict[str, Any]]:
    """Rows as floats; with max_rows keep every k-th row (+ the last) so the whole run stays on the chart."""
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    if max_rows and len(rows) > max_rows:
        k = -(-len(rows) // max_rows)
        rows = rows[::k] + ([rows[-1]] if (len(rows) - 1) % k else [])
    out = []
    for r in rows:
        try:
            out.append({c: float(r[c]) if r.get(c) not in (None, "") else None for c in cols})
        except ValueError:
            continue
    return out


def eval_progress(results: Path, total: int) -> dict[str, Any]:
    out: dict[str, Any] = {"total": total}
    for name in ("baseline_predictions", "predictions"):
        path = results / "quality" / f"{name}.jsonl"
        done = errors = 0
        ups: Counter = Counter()
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                rec = json.loads(line)
                done += 1
                errors += rec.get("error") is not None
                if rec.get("x_upstream"):
                    ups[rec["x_upstream"].split(",")[-1].strip()] += 1
        out[name] = {"done": done, "errors": errors, "upstreams": dict(sorted(ups.items()))}
    return out


def manifest_total(results: Path) -> int:
    m = results / "quality" / "manifest.csv"
    return max(0, len(m.read_text(encoding="utf-8").splitlines()) - 1) if m.exists() else 200


def evidence_sha(evidence: Path) -> str:
    try:
        return subprocess.run(["git", "-C", str(evidence), "rev-parse", "--short", "HEAD"],
                              capture_output=True, text=True, timeout=3).stdout.strip() or "-"
    except (OSError, subprocess.SubprocessError):
        return "-"


def state(hw: Path, evidence: Path, nonce: str) -> dict[str, Any]:
    results = hw / "results"
    phase_file = hw / "PHASE"
    return {
        "utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "nonce": nonce,
        "phase": phase_file.read_text(encoding="utf-8").strip() if phase_file.exists() else "-",
        "evidence_sha": evidence_sha(evidence),
        "gpus": gpus(),
        "train": read_csv(results / "train" / "train-log.csv", ("step", "epoch", "train_loss"), TRAIN_MAX_ROWS),
        "val": read_csv(results / "train" / "val-log.csv", ("epoch", "step", "val_loss", "val_metric")),
        "eval": eval_progress(results, manifest_total(results)),
    }


def make_handler(hw: Path, evidence: Path, nonce: str) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            if self.path.split("?")[0] != "/api/state":
                self.send_error(404)
                return
            body = json.dumps(state(hw, evidence, nonce)).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")   # index.html is opened from file://
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: Any) -> None:
            pass
    return Handler


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--hw", type=Path, default=Path.home() / "hw")
    ap.add_argument("--evidence", type=Path, default=Path.home() / "evidence")
    ap.add_argument("--port", type=int, default=8090)
    a = ap.parse_args()
    nonce = os.environ.get("NONCE", "-")
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(a.hw.expanduser(), a.evidence.expanduser(), nonce))
    print(f"feed on http://127.0.0.1:{a.port}/api/state", flush=True)
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
