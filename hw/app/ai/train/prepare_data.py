#!/usr/bin/env python3
"""CoolerCheck · M1 (phase `setup`): download soda-bottles v4, then write split.json · DATA-CARD.md · data.yaml.

  export ROBOFLOW_API_KEY=...                      # read once, removed from env, never printed or saved
  python3 ai/train/prepare_data.py --download ~/datasets/soda-bottles-4 --results-dir ~/hw/results \
          --hidden-manifest ~/hidden_eval/manifest.csv
  python3 ai/train/prepare_data.py --data ~/datasets/soda-bottles-4/data.yaml --results-dir ~/hw/results

Uses train.py's prepare_data_yaml(): train = Training Set (1,547) · val = Validation Set (486) · the Test Set
(216) is refused. split.json = {"train": [{"id", "sha256"}], "val": [...]} with id = image file stem and
sha256 of the image file (README "รูปแบบของไฟล์ผล"). With --hidden-manifest it also runs the K6 check:
no train/val image may have the sha256 of a hidden_eval image.
"""
from __future__ import annotations

import argparse
import csv
import os
import shutil
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "eval"))
from answer import status_of  # noqa: E402  (same R1–R4 + G7 as the web)
from train import BRANDS, gt_counts, log, prepare_data_yaml, sha256_file, write_json  # noqa: E402

WORKSPACE, PROJECT, VERSION = "roboflow-100", "soda-bottles", 4


def download(dest: Path) -> Path:
    """Roboflow export in YOLO format (needs `pip install roboflow`). Returns the data.yaml path."""
    key = os.environ.pop("ROBOFLOW_API_KEY", "")
    if not key:
        raise SystemExit("set ROBOFLOW_API_KEY")
    from roboflow import Roboflow
    ds = Roboflow(api_key=key).workspace(WORKSPACE).project(PROJECT).version(VERSION).download(
        "yolov8", location=str(dest))
    return Path(ds.location) / "data.yaml"


def split_entries(images: list[Path]) -> list[dict[str, str]]:
    ids = [p.stem for p in images]
    dup = [i for i, n in Counter(ids).items() if n > 1]
    if dup:
        raise SystemExit(f"duplicate image ids (file stems) in one split, e.g. {dup[0]}")
    return [{"id": p.stem, "sha256": sha256_file(p)} for p in images]


def k6_overlap(split: dict, manifest: Path) -> list[str]:
    """ids of train/val images whose sha256 is also in the hidden_eval manifest (must be empty)."""
    with manifest.open(encoding="utf-8", newline="") as fh:
        hidden = {row["sha256"].strip().lower() for row in csv.DictReader(fh)}
    return [e["id"] for part in ("train", "val") for e in split[part] if e["sha256"] in hidden]


def describe(images: list[Path], brand_idx: dict[int, str]) -> dict:
    counts = [gt_counts(p, brand_idx) for p in images]
    boxes = {b: sum(c[b] for c in counts) for b in BRANDS}
    totals = [sum(c.values()) for c in counts]
    return {
        "images": len(images),
        "boxes": boxes,
        "boxes_total": sum(totals),
        "mean_per_image": round(sum(totals) / len(images), 1) if images else 0.0,
        "max_per_image": max(totals, default=0),
        "status": Counter(status_of(c) for c in counts),
    }


def data_card(stats: dict[str, dict], source_yaml: Path, k6: str) -> str:
    rows = []
    for part, s in stats.items():
        rows.append(f"| {part} | {s['images']:,} | {s['boxes']['cola']:,} | {s['boxes']['fanta']:,} | "
                    f"{s['boxes']['sprite']:,} | {s['boxes_total']:,} | {s['mean_per_image']} | {s['max_per_image']} |")
    st_rows = [f"| {part} | " + " | ".join(str(s["status"].get(k, 0)) for k in ("OK", "WARN", "ALERT", "INVALID")) + " |"
               for part, s in stats.items()]
    return "\n".join([
        "# DATA-CARD · CoolerCheck (soda-bottles v4)",
        "",
        f"ที่มา: Roboflow Universe `{WORKSPACE}/{PROJECT}` รุ่น {VERSION} · CC BY 4.0 · รูปแบบ YOLO · `data.yaml` ต้นฉบับ: `{source_yaml.name}`",
        "",
        "train = Training Set ทั้งหมด · val = Validation Set ทั้งหมด · **Test Set (216 ภาพ) ไม่ใช้** ทั้งเทรน เลือก checkpoint และเลือก `conf_threshold`",
        "",
        "## จำนวนภาพและกรอบต่อคลาส",
        "",
        "| split | ภาพ | cola (`coca-cola`) | fanta | sprite | กรอบรวม | เฉลี่ยต่อภาพ | มากสุดต่อภาพ |",
        "|---|---|---|---|---|---|---|---|",
        *rows,
        "",
        "## สถานะจากเฉลย (R1–R4 + G7)",
        "",
        "| split | OK | WARN | ALERT | INVALID |",
        "|---|---|---|---|---|",
        *st_rows,
        "",
        f"## K6 (ไม่ซ้ำกับชุดวัดผลลับ)\n\n{k6}",
        "",
    ])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--download", type=Path, help="folder to download the dataset into")
    src.add_argument("--data", type=Path, help="data.yaml of an already downloaded dataset")
    ap.add_argument("--results-dir", type=Path, default=Path("results"))
    ap.add_argument("--hidden-manifest", type=Path, help="hidden_eval/manifest.csv for the K6 check")
    ap.add_argument("--allow-count-mismatch", action="store_true", help="only for small rehearsal datasets")
    a = ap.parse_args(argv)

    data_yaml = download(a.download) if a.download else a.data
    out = a.results_dir / "train"
    data = prepare_data_yaml(data_yaml, out / "_work", not a.allow_count_mismatch)
    split = {"train": split_entries(data["train_imgs"]), "val": split_entries(data["val_imgs"])}

    k6 = "ยังไม่ได้ตรวจ (ไม่ได้ส่ง --hidden-manifest)"
    if a.hidden_manifest:
        leaked = k6_overlap(split, a.hidden_manifest)
        if leaked:
            raise SystemExit(f"K6 FAIL: {len(leaked)} train/val images are in hidden_eval, e.g. {leaked[0]}")
        k6 = f"ผ่าน · sha256 ของภาพ train + val ({len(split['train']) + len(split['val']):,} ภาพ) ไม่ตรงกับ `manifest.csv` ของชุดวัดผลลับเลย"

    write_json(out / "split.json", split)
    # the resolved copy (absolute train/val, no `test` key), not Roboflow's own file: its relative
    # '../train/images' would point nowhere from results/train/, and rent.sh trains from this file
    shutil.copy2(data["yaml"], out / "data.yaml")
    stats = {"train": describe(data["train_imgs"], data["brand_idx"]), "val": describe(data["val_imgs"], data["brand_idx"])}
    (out / "DATA-CARD.md").write_text(data_card(stats, data["source_yaml"], k6), encoding="utf-8")
    log(f"split.json train={len(split['train'])} val={len(split['val'])} · DATA-CARD.md · data.yaml → {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
