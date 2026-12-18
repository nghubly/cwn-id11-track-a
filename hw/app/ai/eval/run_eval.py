#!/usr/bin/env python3
"""CoolerCheck · quality runs through NGINX (README "การวัดคุณภาพบนชุดวัดผลลับ" · M3 · C2).

  export NONCE=lkohsvbv7q6s TAG=hw-11a-lkohsv AI_API_KEY=...
  # C2 · hidden set, baseline then trained → results/quality/{baseline_predictions,predictions}.jsonl
  python3 ai/eval/run_eval.py --set hidden --model baseline --hidden-eval ~/hidden_eval
  python3 ai/eval/run_eval.py --set hidden --model trained  --hidden-eval ~/hidden_eval
  # M3 · own validation set (with truth) → results/train/val_predictions.jsonl + val-metrics.json
  python3 ai/eval/run_eval.py --set val --model baseline --data ~/datasets/soda-bottles-4/data.yaml
  python3 ai/eval/run_eval.py --set val --model trained  --data ~/datasets/soda-bottles-4/data.yaml

Rules: items in ORDER (sha256(f"{NONCE}:{id}")) · 4 requests in flight · exactly 1 request per item, never
retried · always http://127.0.0.1:8080 (NGINX, never an upstream) · timeout 60 s · a failed item keeps its
line with `error` and `answer: null` (counts as wrong). The same server settings (imgsz, conf_threshold) serve
both models, so baseline and trained differ only in X-Model. Standard library only.
"""
from __future__ import annotations

import argparse
import http.client
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Callable, Optional

AI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AI / "eval"))
sys.path.insert(0, str(AI / "loadgen"))
from answer import count_answer  # noqa: E402
from loadgen import load_items, order_ids  # noqa: E402
from metrics import compute_metrics  # noqa: E402
from summarize import iso_utc  # noqa: E402

CONCURRENCY = 4
TIMEOUT_S = 60.0
OUT = {("hidden", "baseline"): "quality/baseline_predictions.jsonl",
       ("hidden", "trained"): "quality/predictions.jsonl",
       ("val", "baseline"): "train/val_predictions.jsonl",
       ("val", "trained"): "train/val_predictions.jsonl"}


def call(host: str, port: int, key: str, model: str, image: bytes) -> dict[str, Any]:
    """One POST /v1/detect. Returns the schema fields that come from the exchange."""
    ctype = "image/png" if image[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
    out: dict[str, Any] = {"request_id": None, "x_upstream": None, "status": 0, "raw": None, "error": None}
    t_send = time.time()
    try:
        conn = http.client.HTTPConnection(host, port, timeout=TIMEOUT_S)
        conn.request("POST", "/v1/detect", body=image, headers={
            "Authorization": f"Bearer {key}", "Content-Type": ctype, "X-Model": model})
        resp = conn.getresponse()
        body = resp.read()
        conn.close()
        out.update(status=resp.status, request_id=resp.getheader("X-Request-Id"),
                   x_upstream=resp.getheader("X-Upstream"))
        if resp.status != 200:
            out["error"] = f"http_{resp.status}"
        elif time.time() - t_send > TIMEOUT_S:
            out["error"] = "timeout"
        else:
            out["raw"] = json.loads(body)
    except TimeoutError:
        out["error"] = "timeout"
    except OSError as exc:            # socket.timeout is an OSError on Python < 3.10
        out["error"] = "timeout" if "timed out" in str(exc) else f"connect:{type(exc).__name__}"
    except ValueError:
        out["error"] = "bad_json"
    out["t_send"], out["t_recv"] = iso_utc(t_send), iso_utc(time.time())
    return out


def to_line(tag: str, item_id: str, model: str, res: dict[str, Any], truth: Optional[dict] = None) -> dict[str, Any]:
    answer = None
    if res["error"] is None:
        try:
            answer = count_answer(res["raw"])
        except (KeyError, TypeError, ValueError):
            res["error"] = "bad_raw"
    line = {"tag": tag, "id": item_id, "model": model, "request_id": res["request_id"],
            "x_upstream": res["x_upstream"], "t_send": res["t_send"], "t_recv": res["t_recv"],
            "status": res["status"], "raw": res["raw"], "answer": answer, "error": res["error"]}
    if truth is not None:
        line["truth"] = truth
    return line


def run(order: list[str], items: dict[str, bytes], send: Callable[[bytes], dict[str, Any]],
        make_line: Callable[[str, dict[str, Any]], dict[str, Any]], out_fh, progress: Callable[[int, int], None]) -> list[dict]:
    """Send every id once, CONCURRENCY in flight (started in ORDER), write the lines in ORDER."""
    lines: list[dict] = []
    with ThreadPoolExecutor(CONCURRENCY) as pool:
        futures = [pool.submit(send, items[i]) for i in order]
        for item_id, fut in zip(order, futures):
            lines.append(make_line(item_id, fut.result()))
            out_fh.write(json.dumps(lines[-1], ensure_ascii=False) + "\n")
            out_fh.flush()
            progress(len(lines), len(order))
    return lines


def val_items(data_yaml: Path) -> tuple[dict[str, bytes], dict[str, dict]]:
    sys.path.insert(0, str(AI / "train"))
    from train import gt_counts, prepare_data_yaml   # needs PyYAML (installed with ultralytics)
    data = prepare_data_yaml(data_yaml, Path(os.environ.get("TMPDIR", "/tmp")) / "cc-eval", strict_counts=False)
    items = {p.stem: p.read_bytes() for p in data["val_imgs"]}
    truth = {p.stem: gt_counts(p, data["brand_idx"]) for p in data["val_imgs"]}
    return items, truth


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--set", required=True, choices=["hidden", "val"])
    ap.add_argument("--model", required=True, choices=["baseline", "trained"])
    ap.add_argument("--hidden-eval", type=Path, help="folder with manifest.csv + images (--set hidden)")
    ap.add_argument("--data", type=Path, help="dataset data.yaml (--set val)")
    ap.add_argument("--results-dir", type=Path, default=Path("results"))
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    a = ap.parse_args(argv)
    nonce, key = os.environ.get("NONCE", ""), os.environ.get("AI_API_KEY", "")
    tag = os.environ.get("TAG") or os.environ.get("STUDENT_TAG", "")
    if not (nonce and tag and key):
        ap.error("set env NONCE, TAG (or STUDENT_TAG) and AI_API_KEY")

    truth: dict[str, dict] = {}
    if a.set == "hidden":
        if not a.hidden_eval:
            ap.error("--set hidden needs --hidden-eval")
        items = load_items(a.hidden_eval)
    else:
        if not a.data:
            ap.error("--set val needs --data")
        items, truth = val_items(a.data)
    order = order_ids(nonce, list(items))

    out_path = a.results_dir / OUT[(a.set, a.model)]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if out_path.exists() and any(json.loads(ln).get("model") == a.model
                                 for ln in out_path.read_text(encoding="utf-8").splitlines() if ln.strip()):
        raise SystemExit(f"{out_path} already has {a.model} lines: each item is sent once (move the file away first)")
    send = lambda img: call(a.host, a.port, key, a.model, img)  # noqa: E731
    make = lambda i, res: to_line(tag, i, a.model, res, truth.get(i) if truth else None)  # noqa: E731
    prog = lambda done, total: print(f"\r{a.set}/{a.model} {done}/{total}", end="", flush=True)  # noqa: E731
    with out_path.open("a", encoding="utf-8") as fh:   # val: baseline + trained share one file
        lines = run(order, items, send, make, fh, prog)
    errors = sum(1 for ln in lines if ln["error"])
    print(f"\n{out_path}: {len(lines)} lines · errors {errors}")
    if a.set == "val":
        m = compute_metrics([ln["answer"] for ln in lines], [ln["truth"] for ln in lines])
        mpath = a.results_dir / "train" / "val-metrics.json"
        allm = json.loads(mpath.read_text(encoding="utf-8")) if mpath.exists() else {}
        allm[a.model] = {"images": len(lines), "errors": errors, **m}
        mpath.write_text(json.dumps(allm, indent=2) + "\n", encoding="utf-8")
        print(f"{a.model}: {m} → {mpath}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
