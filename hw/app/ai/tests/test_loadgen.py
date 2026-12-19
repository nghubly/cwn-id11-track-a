"""loadgen.py + summarize.py: protocol rules from README "การวัด Serving" and a real HTTP round trip."""
import argparse
import asyncio
import hashlib
import json

import loadgen
import summarize as sm

T0 = 1797300000.0  # fixed epoch for synthetic records


def rec(config="c1", n=1, run=1, start_s=12.0, lat_ms=100.0, error=None, level_start=T0):
    ts = level_start + start_s
    return {"tag": "hw-11a-test00", "config": config, "n": n, "run": run, "user": 0, "item_id": "x",
            "level_start": sm.iso_utc(level_start), "t_start": sm.iso_utc(ts),
            "t_first": sm.iso_utc(ts + 0.01), "t_end": None if error == "timeout" else sm.iso_utc(ts + lat_ms / 1000),
            "status": 0 if error == "timeout" else (200 if error is None else 502),
            "request_id": "a" * 32, "x_upstream": "127.0.0.1:8101", "error": error}


# ---------------------------------------------------------------- data rules
def test_order_follows_readme_formula():
    ids = ["014cb845", "0189efa7", "ffff0000", "12345678"]
    expected = sorted(ids, key=lambda i: hashlib.sha256(f"lkohsvbv7q6s:{i}".encode()).hexdigest())
    assert loadgen.order_ids("lkohsvbv7q6s", ids) == expected


def test_iso_round_trip_keeps_milliseconds():
    s = sm.iso_utc(T0 + 0.123)
    assert s.endswith(".123Z") and abs(sm.parse_utc(s) - (T0 + 0.123)) < 1e-3


def test_nearest_rank_matches_readme_example():
    xs = list(range(1, 21))                      # 20 values → p95 is the 19th, p5 the 1st
    assert sm.nearest_rank(xs, 0.95) == 19
    assert sm.nearest_rank(xs, 0.05) == 1
    assert sm.nearest_rank([], 0.95) is None


def test_load_items_reads_manifest_ids(tmp_path):
    (tmp_path / "manifest.csv").write_text("id,sha256\naa11,x\nbb22,y\n", encoding="utf-8")
    (tmp_path / "aa11.jpg").write_bytes(b"A")
    (tmp_path / "bb22.jpg").write_bytes(b"B")
    assert loadgen.load_items(tmp_path) == {"aa11": b"A", "bb22": b"B"}


# ---------------------------------------------------------------- level / capacity
def test_level_counts_only_the_measured_window():
    recs = [rec(start_s=5.0, lat_ms=5000),         # warm-up: not counted even though slow
            rec(start_s=10.0), rec(start_s=69.999),
            rec(start_s=70.0, lat_ms=5000)]          # after the window: not counted
    st = sm.level_stats(recs)
    assert st["requests"] == 2 and st["p95_ms"] == 100.0 and st["pass"] is True


def test_level_fails_on_one_percent_errors_and_on_slow_p95():
    errs = [rec(start_s=10 + i * 0.5) for i in range(99)] + [rec(start_s=60, error="http_502")]
    assert sm.level_stats(errs)["error_rate_pct"] == 1.0 and sm.level_stats(errs)["pass"] is False
    slow = [rec(start_s=10 + i, lat_ms=1001) for i in range(20)]
    assert sm.level_stats(slow)["pass"] is False
    edge = [rec(start_s=10 + i, lat_ms=1000.0) for i in range(20)]
    assert sm.level_stats(edge)["pass"] is True    # p95 ≤ 1000 ms passes


def test_capacity_uses_first_run_only():
    raw = [rec(n=1, run=1), rec(n=2, run=1),
           rec(n=4, run=1, lat_ms=3000), rec(n=4, run=2)]   # n=4 passes only on the re-run
    out = sm.config_summary(raw, "c1")
    assert out["capacity"] == 2
    assert [(lv["n"], lv["run"]) for lv in out["levels"]] == [(1, 1), (2, 1), (4, 1), (4, 2)]


def test_next_run_counts_existing_runs():
    raw = [rec(n=4, run=1), rec(n=4, run=2), rec(config="c2", n=4, run=5)]
    assert loadgen.next_run(raw, "c1", 4) == 3
    assert loadgen.next_run(raw, "c1", 8) == 1


# ---------------------------------------------------------------- failover
def test_failover_windows_and_in_flight_rule():
    stop = T0 + 30.5
    tl = {"t0_utc": sm.iso_utc(T0), "stop_utc": sm.iso_utc(stop), "n_users": 4}
    raw = [rec("failover", 4, start_s=5, error="http_502"),                    # [0,30)
           rec("failover", 4, start_s=29, lat_ms=3000, error="http_502"),      # in flight at stop → [30,40)
           rec("failover", 4, start_s=29.9, error="timeout"),                 # no t_end, in flight → [30,40)
           rec("failover", 4, start_s=35, error="http_502"),                   # [30,40)
           rec("failover", 4, start_s=41, error="http_502"),                   # [40,90) → fail
           rec("failover", 4, start_s=50)]                                     # success, ignored
    out = sm.failover_summary(raw, tl)
    assert (out["errors_0_30"], out["errors_30_40"], out["errors_40_90"]) == (1, 3, 1)
    assert out["pass"] is False and out["n_users"] == 4


def test_failover_rerun_never_replaces_the_first_run(tmp_path):
    """README: hw_checker uses the first run → run 1 keeps failover_timeline.json and the summary."""
    main = tmp_path / "failover_timeline.json"
    assert loadgen.timeline_path(main, T0) == main
    main.write_text("{}", encoding="utf-8")
    again = loadgen.timeline_path(main, T0 + 600)
    assert again != main and again.name.startswith("failover_timeline.rerun-") and again.suffix == ".json"
    tl = {"t0_utc": sm.iso_utc(T0), "stop_utc": sm.iso_utc(T0 + 30), "n_users": 4, "run": 1}
    raw = [rec("failover", 4, run=1, start_s=50),
           rec("failover", 4, run=2, start_s=50, error="http_502")]       # the re-run's late error
    assert sm.failover_summary(raw, tl)["pass"] is True


def test_failover_users_formula():
    assert sm.failover_users(0) == 1
    assert sm.failover_users(1) == 1
    assert sm.failover_users(33) == 16


# ---------------------------------------------------------------- real HTTP round trip
async def _fake_nginx(state):
    async def handle(reader, writer):
        try:
            while True:
                head = await reader.readuntil(b"\r\n\r\n")
                length = int([l for l in head.split(b"\r\n") if l.lower().startswith(b"content-length")][0].split(b":")[1])
                body = await reader.readexactly(length)
                state["auth"].add(b"authorization: bearer k3y" in head.lower())
                state["n"] += 1
                status = b"502 Bad Gateway" if body == b"BAD" else b"200 OK"
                payload = b'{"boxes":[]}'
                writer.write(b"HTTP/1.1 " + status + b"\r\nContent-Type: application/json\r\n"
                             b"X-Request-Id: " + (b"%032x" % state["n"]) + b"\r\nX-Upstream: 127.0.0.1:8101\r\n"
                             b"Content-Length: " + str(len(payload)).encode() + b"\r\n\r\n" + payload)
                await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            writer.close()
    return await asyncio.start_server(handle, "127.0.0.1", 0)


def _args(port):
    return argparse.Namespace(host="127.0.0.1", port=port, key="k3y", model="trained")


def test_run_users_records_headers_and_order():
    state = {"n": 0, "auth": set()}
    out = []

    async def go():
        srv = await _fake_nginx(state)
        port = srv.sockets[0].getsockname()[1]
        items = {"a": b"A", "b": b"BAD", "c": b"C"}
        base = {"tag": "hw-11a-test00", "config": "c1", "n": 2, "run": 1}
        await loadgen.run_users(2, 0.3, items, ["a", "b", "c"], _args(port), base, out.append)
        srv.close()
        await srv.wait_closed()
    asyncio.run(go())

    assert state["auth"] == {True}                                 # API key sent on every request
    ok = [r for r in out if r["error"] is None]
    bad = [r for r in out if r["error"]]
    assert ok and bad and all(r["item_id"] == "b" for r in bad) and all(r["error"] == "http_502" for r in bad)
    assert all(len(r["request_id"]) == 32 and r["x_upstream"] == "127.0.0.1:8101" for r in out)
    for u in (0, 1):                                               # ORDER[(u + j) % len(ORDER)]
        seq = [r["item_id"] for r in out if r["user"] == u]
        assert seq == [["a", "b", "c"][(u + j) % 3] for j in range(len(seq))]
    assert set(out[0]) >= {"tag", "request_id", "x_upstream", "status", "error", "config", "n", "run",
                           "user", "item_id", "level_start", "t_start", "t_first", "t_end"}
    json.dumps(out)                                                # every record is JSON-serialisable


def test_unreachable_upstream_is_an_error_with_null_times():
    out = []
    base = {"tag": "t", "config": "c1", "n": 1, "run": 1}
    asyncio.run(loadgen.run_users(1, 0.12, {"a": b"A"}, ["a"], _args(1), base, out.append))
    assert out and all(r["status"] == 0 and r["error"].startswith("connect:") for r in out)
    assert all(r["t_end"] is None and r["request_id"] is None for r in out)


def test_run_users_announces_second_zero():
    """--failover prints t0 through on_start, so gpu-scenes can cut seconds 25–45 of its own video."""
    seen, out = [], []
    base = {"tag": "t", "config": "c3", "n": 1, "run": 1}
    asyncio.run(loadgen.run_users(1, 0.12, {"a": b"A"}, ["a"], _args(1), base, out.append, on_start=seen.append))
    assert len(seen) == 1 and out and all(r["level_start"] == loadgen.iso_utc(seen[0]) for r in out)


def test_web_pool_mirrors_loadgen_pool():
    """nginx.gpu.conf: the web (X-Item-Name) gets its own upstream block with the same 8 servers,
    so its passive failover marks every 82xx itself (DESIGN 5.4) instead of sharing loadgen's state."""
    import re
    from pathlib import Path
    conf = (Path(__file__).resolve().parents[2] / "nginx" / "nginx.gpu.conf").read_text(encoding="utf-8")
    pools = {m[1]: re.findall(r"server\s+(127\.0\.0\.1:\d+)", m[2])
             for m in re.finditer(r"upstream\s+(\w+)\s*\{(.*?)\}", conf, re.S)}
    assert set(pools) == {"yolo", "yolo_web"}
    assert pools["yolo"] == pools["yolo_web"] and len(pools["yolo"]) == 8
    assert re.search(r'map \$http_x_item_name \$hw_pool \{\s*default\s+yolo;\s*"~\."\s+yolo_web;', conf)
    assert "proxy_pass http://$hw_pool;" in conf
