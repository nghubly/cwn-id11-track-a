#!/usr/bin/env python3
"""CoolerCheck load generator (README "การวัด Serving" · แทร็ก A). Run ON the rented machine; it always
shoots at NGINX (http://127.0.0.1:8080) so every request gets a request_id in nginx_access.log.

  export NONCE=lkohsvbv7q6s TAG=hw-11a-lkohsv AI_API_KEY=...      # never printed or saved
  python3 ai/loadgen/loadgen.py capacity --config c1 --hidden-eval ~/hidden_eval   # cluster.sh c1 + nginx_c1.conf
  python3 ai/loadgen/loadgen.py capacity --config c2 --hidden-eval ~/hidden_eval   # cluster.sh c2 + nginx_c2.conf
  python3 ai/loadgen/loadgen.py capacity --config c3 --hidden-eval ~/hidden_eval   # cluster.sh c3 + nginx.gpu.conf
  python3 ai/loadgen/summarize.py                  # failover reads the c3 capacity from summary.json
  python3 ai/loadgen/loadgen.py failover --hidden-eval ~/hidden_eval \
          --stop-cmd "bash app/ai/serve/cluster.sh stop-gpu 1"
  python3 ai/loadgen/summarize.py                  # final summary.json with the failover block

Protocol (fixed by the homework):
  closed loop, think time 0 · user u sends request j with ORDER[(u + j) % len(ORDER)]
  ORDER = ids of manifest.csv sorted by sha256(f"{NONCE}:{id}")
  levels N = 1 2 4 8 16 32 48 64 96 128 192 256 · each level = 10 s warm-up + 60 s measured
  stop after 2 levels in a row fail the SLO (p95 latency <= 1000 ms and error rate < 1 %)
  timeout 60 s · error = HTTP not 200 · timeout · cannot connect
  failover: N_f = max(1, floor(capacity of c3 * 0.5)) users for 90 s, --stop-cmd runs at second 30
Every request (warm-up and errors included) is one line in loadgen_raw.jsonl.
Standard library only (Python 3.8+).
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
from summarize import (  # noqa: E402
    MEASURE_S, WARMUP_S, failover_users, iso_utc, level_stats, read_jsonl,
)

LADDER = [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256]
TIMEOUT_S = 60.0
FAILOVER_S = 90.0
STOP_AT_S = 30.0
GPU1_UPSTREAMS = [f"127.0.0.1:{p}" for p in range(8201, 8205)]


# ---------------------------------------------------------------- data
def order_ids(nonce: str, ids: list[str]) -> list[str]:
    """ORDER = sorted(IDS, key=sha256(f"{NONCE}:{id}")) (README "ค่าที่ได้จาก nonce")."""
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def load_items(hidden_eval: Path) -> dict[str, bytes]:
    """id -> image bytes, ids from manifest.csv, file = <id>.<ext> in the same folder."""
    with (hidden_eval / "manifest.csv").open(encoding="utf-8", newline="") as fh:
        ids = [row["id"] for row in csv.DictReader(fh)]
    files = {p.stem: p for p in hidden_eval.iterdir() if p.name != "manifest.csv"}
    missing = [i for i in ids if i not in files]
    if missing:
        raise SystemExit(f"hidden_eval: {len(missing)} ids in manifest.csv have no file (first: {missing[0]})")
    return {i: files[i].read_bytes() for i in ids}


def build_request(host: str, port: int, key: str, image: bytes, model: str) -> bytes:
    ctype = "image/png" if image[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
    head = (f"POST /v1/detect HTTP/1.1\r\nHost: {host}:{port}\r\nAuthorization: Bearer {key}\r\n"
            f"Content-Type: {ctype}\r\nX-Model: {model}\r\nContent-Length: {len(image)}\r\n"
            "Connection: keep-alive\r\n\r\n")
    return head.encode() + image


# ---------------------------------------------------------------- one HTTP exchange
async def _read_response(reader: asyncio.StreamReader) -> tuple[float, int, dict[str, str], bool]:
    """-> (t_first, status, headers, server_closes). Reads and discards the body."""
    first = await reader.readexactly(1)
    t_first = time.time()
    head = first + await reader.readuntil(b"\r\n\r\n")
    lines = head.decode("latin-1").split("\r\n")
    status = int(lines[0].split(" ", 2)[1])
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    if "content-length" in headers:
        await reader.readexactly(int(headers["content-length"]))
    elif headers.get("transfer-encoding", "").lower() == "chunked":
        while True:
            size = int((await reader.readline()).split(b";")[0].strip() or b"0", 16)
            await reader.readexactly(size + 2)
            if size == 0:
                break
    else:
        return t_first, status, headers, True
    return t_first, status, headers, headers.get("connection", "").lower() == "close"


class Conn:
    """One keep-alive connection per simulated user (reopened after errors)."""

    def __init__(self, host: str, port: int) -> None:
        self.host, self.port = host, port
        self.reader: Optional[asyncio.StreamReader] = None
        self.writer: Optional[asyncio.StreamWriter] = None

    def close(self) -> None:
        if self.writer is not None:
            self.writer.transport.abort()
        self.reader = self.writer = None

    async def send(self, req: bytes) -> tuple[float, int, dict[str, str]]:
        for attempt in (0, 1):
            reused = self.writer is not None
            if not reused:
                self.reader, self.writer = await asyncio.open_connection(self.host, self.port)
            try:
                self.writer.write(req)
                await self.writer.drain()
                t_first, status, headers, closes = await _read_response(self.reader)
            except (ConnectionError, asyncio.IncompleteReadError) as exc:
                self.close()
                # an idle keep-alive connection that NGINX already closed: nothing reached it, resend once
                if reused and attempt == 0 and not getattr(exc, "partial", b""):
                    continue
                raise
            if closes:
                self.close()
            return t_first, status, headers
        raise ConnectionError("unreachable")


# ---------------------------------------------------------------- simulated users
async def run_users(n: int, duration_s: float, items: dict[str, bytes], order: list[str], args: argparse.Namespace,
                    base: dict[str, Any], emit: Callable[[dict[str, Any]], None],
                    on_start: Optional[Callable[[float], None]] = None) -> float:
    """n closed-loop users for duration_s seconds. Returns level_start (epoch). A request that starts
    before the end is followed to its end. Each record goes to emit() as soon as it ends."""
    reqs = {i: build_request(args.host, args.port, args.key, items[i], args.model) for i in set(order)}
    level_start = time.time()
    level_iso = iso_utc(level_start)
    if on_start:
        on_start(level_start)
    end_at = level_start + duration_s

    async def user(u: int) -> None:
        conn = Conn(args.host, args.port)
        j = 0
        while time.time() < end_at:
            item = order[(u + j) % len(order)]
            j += 1
            rec: dict[str, Any] = {**base, "user": u, "item_id": item, "level_start": level_iso,
                                   "request_id": None, "x_upstream": None, "status": 0, "error": None,
                                   "t_first": None}
            t_start = time.time()
            rec["t_start"] = iso_utc(t_start)
            try:
                t_first, status, headers = await asyncio.wait_for(conn.send(reqs[item]), TIMEOUT_S)
                rec.update(status=status, t_first=iso_utc(t_first),
                           request_id=headers.get("x-request-id"), x_upstream=headers.get("x-upstream"))
                if status != 200:
                    rec["error"] = f"http_{status}"
            except asyncio.TimeoutError:
                conn.close()
                rec["error"] = "timeout"
            except (OSError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ValueError) as exc:
                conn.close()
                rec["error"] = f"connect:{type(exc).__name__}"
            t_end = time.time()
            rec["t_end"] = iso_utc(t_end) if rec["status"] else None
            emit(rec)
            if rec["error"] and t_end - t_start < 0.05:
                await asyncio.sleep(0.05)       # door closed: do not spin
        conn.close()

    await asyncio.gather(*(user(u) for u in range(n)))
    return level_start


class RawSink:
    """Appends one JSON line per request to loadgen_raw.jsonl and keeps this level's records."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.fh = path.open("a", encoding="utf-8")
        self.level: list[dict[str, Any]] = []

    def __call__(self, rec: dict[str, Any]) -> None:
        self.fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        self.fh.flush()
        self.level.append(rec)

    def take(self) -> list[dict[str, Any]]:
        out, self.level = self.level, []
        return out


def next_run(raw: list[dict[str, Any]], config: str, n: int) -> int:
    return 1 + max((r["run"] for r in raw if r["config"] == config and r["n"] == n), default=0)


# ---------------------------------------------------------------- commands
def cmd_capacity(args: argparse.Namespace, items: dict[str, bytes], order: list[str]) -> None:
    existing = read_jsonl(args.raw)     # once: every level of this call has a different n
    sink = RawSink(args.raw)
    fails_in_row = 0
    for n in args.levels:
        run = next_run(existing, args.config, n)
        base = {"tag": args.tag, "config": args.config, "n": n, "run": run}
        asyncio.run(run_users(n, WARMUP_S + MEASURE_S, items, order, args, base, sink))
        st = level_stats(sink.take(), args.slo_ms)
        print(f"{args.config} n={n:<3} run={run} requests={st['requests']} p95={st['p95_ms']} ms "
              f"err={st['error_rate_pct']}% rps={st['throughput_rps']} pass={st['pass']}", flush=True)
        fails_in_row = 0 if st["pass"] else fails_in_row + 1
        if fails_in_row == 2:
            print(f"{args.config}: 2 levels in a row failed the SLO, stop", flush=True)
            break


def cmd_failover(args: argparse.Namespace, items: dict[str, bytes], order: list[str]) -> None:
    n = args.users
    if n is None:
        summary = json.loads(args.summary.read_text(encoding="utf-8"))
        n = failover_users(summary["c3"]["capacity"])
    sink = RawSink(args.raw)
    base = {"tag": args.tag, "config": "failover", "n": n, "run": next_run(read_jsonl(args.raw), "failover", n)}
    marks: dict[str, Optional[float]] = {"stop": None, "restart": None}

    async def main() -> float:
        async def stopper() -> None:
            await asyncio.sleep(STOP_AT_S)
            marks["stop"] = time.time()
            subprocess.Popen(args.stop_cmd, shell=True)   # command comes from the operator's CLI
        task = asyncio.ensure_future(stopper())
        # announced at once so a recorder (e2e/gpu-scenes.mjs failover) can cut seconds 25–45 from t0
        t0 = await run_users(n, FAILOVER_S, items, order, args, base, sink, on_start=lambda t: print(
            f"[loadgen] failover n_users={n} t0={iso_utc(t)} stop at +{STOP_AT_S:g} s", flush=True))
        await task
        return t0

    t0 = asyncio.run(main())
    if args.restart_cmd:
        marks["restart"] = time.time()
        subprocess.run(args.restart_cmd, shell=True, check=False)
    timeline = {"tag": args.tag, "t0_utc": iso_utc(t0), "stop_utc": iso_utc(marks["stop"]),
                "restart_utc": iso_utc(marks["restart"]) if marks["restart"] else None,
                "stopped_upstreams": args.stopped, "n_users": n, "run": base["run"]}
    out = timeline_path(args.timeline, t0)
    out.write_text(json.dumps(timeline, indent=2) + "\n", encoding="utf-8")
    errs = sum(1 for r in sink.take() if r["error"])
    print(f"failover n={n} run={base['run']} errors={errs} · timeline → {out}", flush=True)


def timeline_path(path: Path, t0: float) -> Path:
    """README: hw_checker uses the FIRST run → the first failover owns failover_timeline.json; a re-run
    (e.g. to record the GIF again) goes to failover_timeline.rerun-<t0>.json and never overwrites it."""
    if not path.exists():
        return path
    return path.with_name(f"{path.stem}.rerun-{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime(t0))}{path.suffix}")


def parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("capacity", "failover"):
        p = sub.add_parser(name)
        p.add_argument("--hidden-eval", type=Path, required=True, help="folder with manifest.csv and the images")
        p.add_argument("--raw", type=Path, default=Path("results/serving/loadgen_raw.jsonl"))
        p.add_argument("--host", default="127.0.0.1")
        p.add_argument("--port", type=int, default=8080)
        p.add_argument("--model", default="trained", choices=["trained", "baseline"])
        p.add_argument("--slo-ms", type=float, default=1000.0)
        if name == "capacity":
            p.add_argument("--config", required=True, choices=["c1", "c2", "c3"])
            p.add_argument("--levels", type=lambda s: [int(x) for x in s.split(",")], default=LADDER,
                           help="comma list, default the homework ladder (only change for local tests)")
        else:
            p.add_argument("--users", type=int, help="default N_f from --summary (c3 capacity × 0.5)")
            p.add_argument("--summary", type=Path, default=Path("results/serving/summary.json"))
            p.add_argument("--stop-cmd", required=True, help="stops every GPU 1 process at second 30")
            p.add_argument("--restart-cmd", help="optional, run after the 90 s")
            p.add_argument("--stopped", type=lambda s: s.split(","), default=GPU1_UPSTREAMS)
            p.add_argument("--timeline", type=Path, default=Path("results/serving/failover_timeline.json"))
    a = ap.parse_args(argv)
    a.nonce = os.environ.get("NONCE", "")
    a.tag = os.environ.get("TAG") or os.environ.get("STUDENT_TAG", "")
    a.key = os.environ.get("AI_API_KEY", "")
    if not (a.nonce and a.tag and a.key):
        ap.error("set env NONCE, TAG (or STUDENT_TAG) and AI_API_KEY")
    return a


def main(argv: Optional[list[str]] = None) -> int:
    args = parse_args(argv)
    items = load_items(args.hidden_eval)
    order = order_ids(args.nonce, list(items))
    {"capacity": cmd_capacity, "failover": cmd_failover}[args.cmd](args, items, order)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
