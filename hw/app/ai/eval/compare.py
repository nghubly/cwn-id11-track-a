#!/usr/bin/env python3
"""CoolerCheck · numbers for COMPARE.md (M4), recomputed from the files hw_checker reads.

  python3 ai/eval/compare.py --results-dir hw/results

* validation metrics of baseline and trained, recomputed from results/train/val_predictions.jsonl
  (answer recomputed from raw, so it also checks M3b) with the PROBLEM §6 formulas;
* per-epoch train_loss (mean of the steps of that epoch) next to val_loss from train-log.csv / val-log.csv
  for the overfitting paragraph (M4c);
* hidden-set ids where trained and baseline disagree on status, as candidates to look at by eye for M4b
  (the truth of the hidden set is secret: only an image you checked yourself may be listed as wrong).
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from answer import count_answer, status_of  # noqa: E402
from metrics import compute_metrics  # noqa: E402

KEYS = ("status_agreement", "wape_cola", "wape_fanta", "wape_sprite", "wape_total")


def jsonl(path: Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()] if path.exists() else []


def val_table(lines: list[dict]) -> tuple[dict[str, dict], list[str]]:
    by_model: dict[str, list[dict]] = defaultdict(list)
    problems = []
    for ln in lines:
        if ln.get("error") is None:
            again = count_answer(ln["raw"])
            if again != ln["answer"]:
                problems.append(f"{ln['model']}/{ln['id']}: answer {ln['answer']} != recomputed {again}")
        by_model[ln["model"]].append(ln)
    out = {}
    for model, ls in by_model.items():
        out[model] = {"M": len(ls), "errors": sum(ln.get("error") is not None for ln in ls),
                      **compute_metrics([ln["answer"] for ln in ls], [ln["truth"] for ln in ls])}
    return out, problems


def loss_by_epoch(train_csv: Path, val_csv: Path) -> list[tuple[int, float, float | None, float | None]]:
    steps: dict[int, list[float]] = defaultdict(list)
    if train_csv.exists():
        for r in csv.DictReader(train_csv.open(encoding="utf-8")):
            if r.get("train_loss"):
                steps[int(float(r["epoch"]))].append(float(r["train_loss"]))
    val = {}
    if val_csv.exists():
        for r in csv.DictReader(val_csv.open(encoding="utf-8")):
            val[int(float(r["epoch"]))] = (float(r["val_loss"]) if r.get("val_loss") else None,
                                           float(r["val_metric"]) if r.get("val_metric") else None)
    return [(e, sum(v) / len(v), *val.get(e, (None, None))) for e, v in sorted(steps.items())]


def disagreements(q: Path) -> list[tuple[str, str, str]]:
    base = {ln["id"]: ln for ln in jsonl(q / "baseline_predictions.jsonl")}
    out = []
    for ln in jsonl(q / "predictions.jsonl"):
        b = base.get(ln["id"])
        st = status_of(ln["answer"]) if ln["answer"] else "ERROR"
        bs = status_of(b["answer"]) if b and b["answer"] else "ERROR"
        if st != bs:
            out.append((ln["id"], bs, st))
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--results-dir", type=Path, default=Path("results"))
    a = ap.parse_args(argv)
    r = a.results_dir
    table, problems = val_table(jsonl(r / "train" / "val_predictions.jsonl"))
    print("## validation (คำนวณซ้ำจาก val_predictions.jsonl)\n")
    print("| โมเดล | M | error | " + " | ".join(f"`{k}`" for k in KEYS) + " |")
    print("|---|---|---|" + "---|" * len(KEYS))
    for model in ("baseline", "trained"):
        if model in table:
            t = table[model]
            print(f"| {model} | {t['M']} | {t['errors']} | " + " | ".join(f"{t[k]:.1f}" for k in KEYS) + " |")
    if problems:
        print("\nM3b: answer ไม่ตรงกับที่คำนวณจาก raw:\n" + "\n".join(f"- {p}" for p in problems))
    print("\n## loss ต่อ epoch (train_loss = ค่าเฉลี่ยของ step ใน epoch)\n")
    print("| epoch | train_loss | val_loss | val mAP50 |\n|---|---|---|---|")
    for e, tl, vl, vm in loss_by_epoch(r / "train" / "train-log.csv", r / "train" / "val-log.csv"):
        print(f"| {e} | {tl:.4f} | {'' if vl is None else f'{vl:.4f}'} | {'' if vm is None else f'{vm:.4f}'} |")
    d = disagreements(r / "quality")
    print(f"\n## ชุดวัดผลลับ: {len(d)} id ที่ trained กับ baseline ให้สถานะต่างกัน (ต้องเปิดภาพดูเองก่อนอ้างว่าผิด)\n")
    for i, bs, st in d:
        print(f"- `{i}` baseline {bs} → trained {st}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
