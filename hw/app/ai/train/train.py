#!/usr/bin/env python3
"""CoolerCheck · ai/train/train.py — fine-tune yolo11s.pt on soda-bottles v4 (track A).

What this script does (REQUIREMENTS FR-14 · NFR-07 · PROBLEM §3):
  * fine-tunes ``yolo11s.pt`` on the Training Set (1,547 images) and validates on the
    Validation Set (486 images) only; the Test Set (216 images) is never touched: the
    ``test:`` key is removed from the data.yaml handed to Ultralytics and any train/val
    path that lives inside the test split aborts the run;
  * seeds every library with ``SEED`` (env ``SEED`` or derived from env ``NONCE`` with
    the central formula ``int(sha256(NONCE).hexdigest()[:8], 16)``);
  * writes ``tag`` (env ``TAG`` / ``STUDENT_TAG``) into every log line;
  * trains >= 10 epochs and stops when the time budget is spent (the planner shrinks the
    epoch count + LR schedule after each epoch, a hard limit aborts mid-epoch);
  * callback saves ``weights/baseline.pt`` at the end of epoch 3 (epoch 1 = first);
  * ``train-log.csv``  one line per optimizer step  ``tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb``
  * ``val-log.csv``    one line per epoch           ``tag,ts_utc,epoch,step,val_loss,val_metric`` (mAP50)
  * ``train-config.json`` (written at start, updated at end) and ``model-card.json``;
  * picks ``conf_threshold`` (and optionally ``imgsz``) on the Validation Set only by
    maximising ``status_agreement`` (R1–R4 + G7), tie-break lowest ``wape_total``
    → ``val-selection.json``.

``--dry-run`` needs no GPU, no torch and no ultralytics: it simulates the same loop
(same CSV formats, same budget planner, baseline at epoch 3, conf sweep on synthetic
counts) so the dashboard and the log checks can be exercised on any laptop.

Examples
  NONCE=k7m2qx9d4tza TAG=hw-3a-k7m2qx python3 ai/train/train.py --dry-run
  NONCE=... TAG=... python3 ai/train/train.py --data ~/hw/results/train/data.yaml \\
        --results-dir ~/hw/results --epochs 40 --imgsz 1024 --batch 16 --time-budget-min 50
  python3 ai/train/train.py --select-only --weights ~/hw/results/train/weights/best.pt --data ...
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import platform
import random
import re
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent

BASE_MODEL = "yolo11s.pt"
EXPECTED_TRAIN = 1547
EXPECTED_VAL = 486
MIN_EPOCHS = 10
BASELINE_EPOCH = 3  # 1-based
IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
TRAIN_HEADER = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_HEADER = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]
TAG_RE = re.compile(r"^hw-\d+[ab]-[a-z0-9]{6}$")
# answer field -> accepted raw class names (PROBLEM §2: trust the *name*, not the index)
CLASS_ALIASES = {
    "cola": {"coca-cola", "coca cola", "cocacola", "coke", "cola"},
    "fanta": {"fanta"},
    "sprite": {"sprite"},
}
BRANDS = ("cola", "fanta", "sprite")


# ─────────────────────────────── small utils ────────────────────────────────
def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def log(msg: str) -> None:
    print(f"[train {utc_now()}] {msg}", flush=True)


def die(msg: str, code: int = 2) -> None:
    print(f"[train] ERROR: {msg}", file=sys.stderr, flush=True)
    sys.exit(code)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def seed_from_nonce(nonce: str) -> int:
    return int(hashlib.sha256(nonce.encode()).hexdigest()[:8], 16)


def resolve_identity(args) -> tuple[int, str, str | None]:
    """SEED + tag from CLI/env. Never hard-coded: the nonce is only known on T0."""
    nonce = args.nonce or os.environ.get("NONCE") or None
    seed_env = args.seed if args.seed is not None else os.environ.get("SEED")
    tag = args.tag or os.environ.get("TAG") or os.environ.get("STUDENT_TAG") or ""
    seed: int | None = None
    if seed_env not in (None, ""):
        try:
            seed = int(str(seed_env), 0)
        except ValueError:
            die(f"SEED must be an integer, got {seed_env!r}")
    if nonce:
        if not re.fullmatch(r"[a-z0-9]{12}", nonce):
            log(f"WARN NONCE {nonce!r} is not 12 chars of a–z0–9")
        derived = seed_from_nonce(nonce)
        if seed is not None and seed != derived:
            die(f"SEED={seed} does not match the formula for NONCE ({derived}); unset one of them")
        seed = derived
        if tag and not tag.endswith("-" + nonce[:6]):
            log(f"WARN tag {tag!r} does not end with nonce6 '{nonce[:6]}'")
    if seed is None or not tag:
        if args.dry_run:
            nonce = nonce or "dryrun000000"
            seed = seed if seed is not None else seed_from_nonce(nonce)
            tag = tag or f"hw-0a-{nonce[:6]}"
            log(f"dry-run: using placeholder seed={seed} tag={tag}")
        else:
            die("need SEED (or NONCE) and TAG (or STUDENT_TAG) in env / --seed --tag")
    if not TAG_RE.match(tag):
        log(f"WARN tag {tag!r} does not look like hw-<examinee><a|b>-<nonce6>")
    return seed, tag, nonce


def seed_everything(seed: int, with_torch: bool) -> None:
    os.environ["PYTHONHASHSEED"] = str(seed)
    random.seed(seed)
    try:
        import numpy as np

        np.random.seed(seed % (2**32))
    except ImportError:
        pass
    if with_torch:
        import torch

        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)


class CsvLog:
    """Append-only CSV writer that flushes every line (the dashboard tails these files)."""

    def __init__(self, path: Path, header: list[str], fresh: bool):
        path.parent.mkdir(parents=True, exist_ok=True)
        new = fresh or not path.exists() or path.stat().st_size == 0
        self.f = open(path, "w" if fresh else "a", newline="", encoding="utf-8")
        self.w = csv.writer(self.f)
        if new:
            self.w.writerow(header)
            self.f.flush()
        self.n = 0

    def row(self, values: list) -> None:
        self.w.writerow(values)
        self.f.flush()
        self.n += 1

    def close(self) -> None:
        self.f.close()


# ───────────────────────────── time-budget planner ───────────────────────────
class BudgetExceeded(RuntimeError):
    pass


class BudgetPlanner:
    """After every epoch: shrink the planned epoch count so training + final eval fits the
    budget (never below MIN_EPOCHS, never above the requested epochs). Hard limit aborts."""

    def __init__(self, t0: float, budget_s: float, hard_s: float, min_epochs: int, max_epochs: int):
        self.t0, self.budget_s, self.hard_s = t0, budget_s, hard_s
        self.min_epochs, self.max_epochs = min_epochs, max_epochs
        self.fit_start: float | None = None
        self.epoch_end_times: list[float] = []
        self.warned = False

    def start_fit(self, now: float) -> None:
        self.fit_start = now

    def hard_exceeded(self, now: float) -> bool:
        return now - self.t0 > self.hard_s

    def after_epoch(self, done: int, planned: int, now: float, val_s: float) -> int:
        """Return the (possibly reduced) number of planned epochs."""
        self.epoch_end_times.append(now)
        start = self.fit_start if self.fit_start is not None else self.t0
        mean_epoch = (now - start) / max(done, 1)
        reserve = val_s * 1.5 + 30.0  # final eval of best.pt + stripping/copies
        remaining = self.budget_s - (now - self.t0) - reserve
        fit_more = int(remaining // (mean_epoch * 1.05)) if mean_epoch > 0 else planned - done
        new_plan = min(planned, self.max_epochs, done + max(fit_more, 0))
        if new_plan < self.min_epochs:
            if done < self.min_epochs and not self.warned:
                self.warned = True
                log(
                    f"WARN budget too tight for {self.min_epochs} epochs (mean epoch {mean_epoch:.0f}s); "
                    f"keeping {self.min_epochs} — lower --imgsz/--batch or raise --time-budget-min"
                )
            new_plan = max(self.min_epochs, done)
        return new_plan


# ─────────────────────────── data.yaml + test guard ──────────────────────────
def _list_images(entry: Path) -> list[Path]:
    if entry.is_dir():
        return sorted(p for p in entry.rglob("*") if p.suffix.lower() in IMG_EXT)
    if entry.is_file() and entry.suffix.lower() == ".txt":
        base = entry.parent
        out = []
        for line in entry.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line:
                p = Path(line)
                out.append(p if p.is_absolute() else (base / p).resolve())
        return out
    return []


def _resolve_entry(value: str, root: Path, yaml_dir: Path) -> Path:
    p = Path(os.path.expanduser(str(value)))
    if p.is_absolute():
        return p
    cands = [root / p, yaml_dir / p]
    if str(value).startswith("../"):  # Roboflow export quirk: '../train/images' next to data.yaml
        cands.append(yaml_dir / str(value)[3:])
    for c in cands:
        if c.exists():
            return c.resolve()
    return cands[0].resolve()


def prepare_data_yaml(data_path: Path, work_dir: Path, strict_counts: bool) -> dict:
    """Load data.yaml, drop `test`, resolve absolute train/val, verify no overlap with test."""
    import yaml

    cfg = yaml.safe_load(data_path.read_text(encoding="utf-8")) or {}
    yaml_dir = data_path.resolve().parent
    root = Path(os.path.expanduser(str(cfg.get("path") or yaml_dir)))
    if not root.is_absolute():
        root = (yaml_dir / root).resolve()

    def entries(key: str) -> list[Path]:
        v = cfg.get(key)
        if v in (None, ""):
            return []
        vals = v if isinstance(v, list) else [v]
        return [_resolve_entry(str(x), root, yaml_dir) for x in vals]

    train_e, val_e, test_e = entries("train"), entries("val"), entries("test")
    if not train_e or not val_e:
        die(f"{data_path}: need both 'train' and 'val'")
    test_dirs = [t.parent if t.suffix.lower() == ".txt" else t for t in test_e]
    for e in train_e + val_e:
        parts = {s.lower() for s in e.parts}
        if "test" in parts:
            die(f"refusing to train/validate on a path inside a test split: {e}")
        for t in test_dirs:
            try:
                e.resolve().relative_to(t.resolve())
                die(f"train/val entry {e} lies inside test split {t}")
            except ValueError:
                pass
    train_imgs = [i for e in train_e for i in _list_images(e)]
    val_imgs = [i for e in val_e for i in _list_images(e)]
    test_set = {str(i.resolve()) for e in test_e for i in _list_images(e)}
    leak = [i for i in train_imgs + val_imgs if str(i.resolve()) in test_set]
    if leak:
        die(f"{len(leak)} train/val images are also listed in the test split, e.g. {leak[0]}")
    for name, got, exp in (("train", len(train_imgs), EXPECTED_TRAIN), ("val", len(val_imgs), EXPECTED_VAL)):
        if got != exp:
            msg = f"{name} split has {got} images, expected {exp} (PROBLEM §2)"
            if strict_counts:
                die(msg + " — pass --allow-count-mismatch to override")
            log("WARN " + msg)

    names = cfg.get("names")
    if isinstance(names, list):
        names = {i: n for i, n in enumerate(names)}
    names = {int(k): str(v) for k, v in (names or {}).items()}
    brand_idx = brand_index_map(names)
    missing = [b for b in BRANDS if b not in brand_idx.values()]
    if missing:
        die(f"data.yaml names {names} lack classes for {missing}")

    clean = {
        "path": str(root),
        "train": [str(e) for e in train_e] if len(train_e) > 1 else str(train_e[0]),
        "val": [str(e) for e in val_e] if len(val_e) > 1 else str(val_e[0]),
        "nc": len(names),
        "names": names,
    }  # no 'test' key → Ultralytics can never load it
    work_dir.mkdir(parents=True, exist_ok=True)
    clean_path = work_dir / "data.train.yaml"
    clean_path.write_text(yaml.safe_dump(clean, sort_keys=False, allow_unicode=True), encoding="utf-8")
    log(f"data: train={len(train_imgs)} val={len(val_imgs)} names={names} (test key removed) → {clean_path}")
    return {
        "yaml": clean_path,
        "source_yaml": data_path.resolve(),
        "names": names,
        "brand_idx": brand_idx,
        "train_imgs": train_imgs,
        "val_imgs": val_imgs,
    }


def brand_index_map(names: dict[int, str]) -> dict[int, str]:
    out = {}
    for idx, n in names.items():
        key = n.strip().lower().replace("_", "-")
        for brand, aliases in CLASS_ALIASES.items():
            if key in aliases:
                out[idx] = brand
    return out


def label_path_for(img: Path) -> Path:
    s = str(img)
    k = s.rfind(os.sep + "images" + os.sep)
    if k >= 0:
        s = s[:k] + os.sep + "labels" + os.sep + s[k + len("images") + 2 :]
    return Path(s).with_suffix(".txt")


def gt_counts(img: Path, brand_idx: dict[int, str]) -> dict[str, int]:
    c = {b: 0 for b in BRANDS}
    lp = label_path_for(img)
    if lp.exists():
        for line in lp.read_text(encoding="utf-8").splitlines():
            parts = line.split()
            if parts:
                b = brand_idx.get(int(float(parts[0])))
                if b:
                    c[b] += 1
    return c


# ────────────────────── status rules + conf/imgsz selection ──────────────────
def status_of(c: dict[str, int]) -> str:
    t = c["cola"] + c["fanta"] + c["sprite"]
    n = min(c["cola"], c["fanta"], c["sprite"])
    if t == 0 or t > 45:  # R4
        return "INVALID"
    st = "OK" if t >= 20 else ("WARN" if t >= 10 else "ALERT")  # R1
    if n == 0:  # R2
        st = "ALERT"
    elif n in (1, 2) and st == "OK":  # R3 at least WARN
        st = "WARN"
    return st


def score_counts(preds: list[dict], gts: list[dict]) -> dict:
    m = len(gts)
    agree = sum(status_of(p) == status_of(g) for p, g in zip(preds, gts))
    out = {"status_agreement": round(agree * 100.0 / m, 1) if m else 0.0}
    for b in BRANDS:
        den = sum(g[b] for g in gts)
        num = sum(abs(p[b] - g[b]) for p, g in zip(preds, gts))
        out[f"wape_{b}"] = round(num * 100.0 / den, 1) if den else 0.0
    den = sum(sum(g.values()) for g in gts)
    num = sum(abs(sum(p.values()) - sum(g.values())) for p, g in zip(preds, gts))
    out["wape_total"] = round(num * 100.0 / den, 1) if den else 0.0
    return out


def conf_grid(lo: float, hi: float, step: float) -> list[float]:
    n = int(round((hi - lo) / step))
    return [round(lo + i * step, 4) for i in range(n + 1)]


def sweep(per_imgsz: dict[int, list[list[tuple[str, float]]]], gts: list[dict], grid: list[float]) -> tuple[dict, list]:
    """per_imgsz[imgsz] = per-image list of (brand, conf). Pick best (imgsz, conf)."""
    table = []
    for imgsz, dets in per_imgsz.items():
        for thr in grid:
            preds = []
            for d in dets:
                c = {b: 0 for b in BRANDS}
                for b, conf in d:
                    if conf >= thr:
                        c[b] += 1
                preds.append(c)
            table.append({"imgsz": imgsz, "conf_threshold": thr, **score_counts(preds, gts)})
    best = max(table, key=lambda r: (r["status_agreement"], -r["wape_total"], -abs(r["conf_threshold"] - 0.25), -r["imgsz"]))
    return best, table


def select_on_val(weights: Path, data: dict, imgsz_list: list[int], grid: list[float], device: str,
                  batch: int, out_dir: Path, tag: str) -> dict:
    """conf_threshold/imgsz chosen on the Validation Set only (NFR-07)."""
    from ultralytics import YOLO

    model = YOLO(str(weights))
    mnames = {int(k): v for k, v in model.names.items()}
    m_brand = brand_index_map(mnames)
    gts = [gt_counts(p, data["brand_idx"]) for p in data["val_imgs"]]
    per = {}
    for s in imgsz_list:
        t = time.time()
        dets, paths = [], [str(p) for p in data["val_imgs"]]
        # chunk the list ourselves: ultralytics 8.4 runs a list source as ONE batch (486 × 1024² → CUDA OOM)
        for i in range(0, len(paths), batch):
            for r in model.predict(source=paths[i:i + batch], imgsz=s, conf=min(grid) * 0.5,
                                   device=device, batch=batch, stream=True, verbose=False, max_det=300):
                cls = r.boxes.cls.int().tolist() if r.boxes is not None else []
                cf = r.boxes.conf.tolist() if r.boxes is not None else []
                dets.append([(m_brand[c], f) for c, f in zip(cls, cf) if c in m_brand])
        per[s] = dets
        log(f"select: predicted {len(dets)} val images at imgsz={s} in {time.time() - t:.0f}s")
    best, table = sweep(per, gts, grid)
    write_json(out_dir / "val-selection.json", {
        "tag": tag, "ts_utc": utc_now(), "split": "val", "images": len(gts), "weights": weights.name,
        "objective": "max status_agreement, tie → min wape_total → conf nearest 0.25 → smaller imgsz",
        "selected": best, "table": table,
    })
    log(f"select: imgsz={best['imgsz']} conf_threshold={best['conf_threshold']} "
        f"status_agreement={best['status_agreement']} wape_total={best['wape_total']}")
    return best


# ───────────────────────────── outputs at the end ───────────────────────────
def write_model_card(out_dir: Path, tag: str, train_seconds: float, best_epoch: int | None, dry: bool) -> None:
    files = []
    for name in ("best.pt", "baseline.pt"):
        p = out_dir / "weights" / name
        if p.exists():
            files.append({"name": name, "sha256": sha256_file(p), "bytes": p.stat().st_size})
    card = {"tag": tag, "base_model": BASE_MODEL, "train_seconds": round(train_seconds, 1),
            "best_epoch": best_epoch, "files": files}
    if dry:
        card["dry_run"] = True
    write_json(out_dir / "model-card.json", card)


def plot_curves(out_dir: Path) -> None:
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except Exception:
        log("curves.png skipped (matplotlib not installed)")
        return
    tr = list(csv.DictReader(open(out_dir / "train-log.csv", encoding="utf-8")))
    va = list(csv.DictReader(open(out_dir / "val-log.csv", encoding="utf-8")))
    if not tr:
        return
    fig, ax = plt.subplots(1, 2, figsize=(12, 4.5))
    ax[0].plot([int(r["step"]) for r in tr], [float(r["train_loss"]) for r in tr], lw=0.8, label="train_loss (step)")
    if va:
        ax[0].plot([int(r["step"]) for r in va], [float(r["val_loss"]) for r in va], "o-", label="val_loss (epoch)")
        ax[1].plot([int(r["epoch"]) for r in va], [float(r["val_metric"]) for r in va], "o-", label="val mAP50")
        ax[1].axvline(BASELINE_EPOCH, ls="--", c="gray", label="baseline (epoch 3)")
    ax[0].set_xlabel("optimizer step"); ax[0].set_ylabel("loss"); ax[0].legend(); ax[0].grid(alpha=0.3)
    ax[1].set_xlabel("epoch"); ax[1].set_ylabel("mAP50"); ax[1].legend(); ax[1].grid(alpha=0.3)
    fig.suptitle(f"{tr[0]['tag']} · {BASE_MODEL} fine-tune")
    fig.tight_layout()
    fig.savefig(out_dir / "curves.png", dpi=110)
    plt.close(fig)


def base_config(args, seed: int, tag: str, gpus: int) -> dict:
    return {
        "tag": tag,
        "base_model": BASE_MODEL,
        "method": "finetune",
        "seed": seed,
        "epochs": None,
        "epochs_requested": args.epochs,
        "batch_size": args.batch,
        "learning_rate": args.lr0,
        "optimizer": args.optimizer,
        "nbs": args.nbs or args.batch,
        "image_size": args.imgsz,
        "gpus": gpus,
        "conf_threshold": args.conf_threshold,
        "selected_checkpoint": None,
        "selection_rule": "checkpoint: best val fitness (0.9·mAP50-95+0.1·mAP50) on Validation Set; "
                          "conf_threshold/imgsz: max val status_agreement",
        "baseline_checkpoint": "weights/baseline.pt",
        "baseline_epoch": BASELINE_EPOCH,
        "time_budget_min": args.time_budget_min,
        "hard_limit_min": args.hard_limit_min,
        "test_set_used": False,
        "dry_run": bool(args.dry_run),
        "started_utc": utc_now(),
        "ended_utc": None,
        "train_seconds": None,
        "stop_reason": None,
        "python": platform.python_version(),
    }


# ─────────────────────────────── real training ──────────────────────────────
def run_training(args, seed: int, tag: str, out_dir: Path, work_dir: Path, t0: float) -> None:
    data = prepare_data_yaml(Path(args.data).expanduser(), work_dir, not args.allow_count_mismatch)
    import torch
    import ultralytics
    from ultralytics import YOLO

    seed_everything(seed, with_torch=True)
    if not torch.cuda.is_available() and str(args.device) != "cpu":
        die("CUDA is not available — use --dry-run, or --device cpu for a (very slow) CPU run")
    gpus = len(str(args.device).split(",")) if str(args.device) != "cpu" else 0
    dev_idx = int(str(args.device).split(",")[0]) if gpus else None

    cfg = base_config(args, seed, tag, gpus)
    cfg.update({
        "ultralytics": ultralytics.__version__, "torch": torch.__version__,
        "gpu_name": torch.cuda.get_device_name(dev_idx) if gpus else "cpu",
        "data_yaml": str(data["source_yaml"]), "train_images": len(data["train_imgs"]),
        "val_images": len(data["val_imgs"]), "names": data["names"],
    })
    write_json(out_dir / "train-config.json", cfg)
    if not (out_dir / "data.yaml").exists():
        shutil.copy2(data["source_yaml"], out_dir / "data.yaml")

    (out_dir / "weights").mkdir(parents=True, exist_ok=True)
    tlog = CsvLog(out_dir / "train-log.csv", TRAIN_HEADER, fresh=True)
    vlog = CsvLog(out_dir / "val-log.csv", VAL_HEADER, fresh=True)
    planner = BudgetPlanner(t0, args.time_budget_min * 60, args.hard_limit_min * 60, MIN_EPOCHS, args.epochs)
    st = {"step": 0, "pending": [], "stepped": False, "epoch_t": time.time(), "val_t0": None,
          "best_epoch": None, "best_fit": -1.0, "baseline": False, "mosaic_closed": False, "epochs_done": 0}

    def gpu_mem_mb() -> int:
        return int(torch.cuda.memory_reserved(dev_idx) / 2**20) if gpus else 0

    def lr_of(tr) -> float:
        g = tr.optimizer.param_groups
        return float(g[1]["lr"] if len(g) > 1 else g[0]["lr"])  # group 1 = conv weights (with decay)

    def loss_total(items) -> float:
        """Sum of the batch loss parts: a tensor (ultralytics 8.3) or a dict of name → tensor (8.4+)."""
        if items is None:
            return float("nan")
        parts = items.values() if isinstance(items, dict) else [items]
        return float(sum(float(torch.as_tensor(p).sum().item()) for p in parts))

    def on_train_start(tr):
        planner.start_fit(time.time())
        orig = tr.optimizer_step

        def optimizer_step_logged():
            orig()
            cur = loss_total(tr.loss_items)
            losses = st["pending"] + [cur]
            st["pending"], st["stepped"] = [], True
            st["step"] += 1
            tlog.row([tag, utc_now(), st["step"], tr.epoch + 1, f"{sum(losses) / len(losses):.6f}",
                      f"{lr_of(tr):.8g}", gpu_mem_mb()])
            if planner.hard_exceeded(time.time()):
                raise BudgetExceeded(f"hard limit {args.hard_limit_min} min reached at step {st['step']}")

        tr.optimizer_step = optimizer_step_logged  # instance override: one CSV line per optimizer step

    def on_train_batch_end(tr):
        if st["stepped"]:
            st["stepped"] = False
        elif tr.loss_items is not None:  # gradient-accumulation batch without an optimizer step
            st["pending"].append(loss_total(tr.loss_items))

    def on_train_epoch_end(tr):
        st["val_t0"] = time.time()

    def on_model_save(tr):
        if tr.epoch + 1 == BASELINE_EPOCH and not st["baseline"]:
            from ultralytics.utils.torch_utils import strip_optimizer

            dst = out_dir / "weights" / "baseline.pt"
            shutil.copy2(tr.last, dst)
            strip_optimizer(str(dst))
            st["baseline"] = True
            log(f"baseline.pt saved at end of epoch {BASELINE_EPOCH} (sha256 {sha256_file(dst)[:12]})")

    def on_fit_epoch_end(tr):
        now = time.time()
        ep = tr.epoch + 1
        st["epochs_done"] = ep
        m = tr.metrics or {}
        vl = sum(float(v) for k, v in m.items() if k.startswith("val/"))
        vlog.row([tag, utc_now(), ep, st["step"], f"{vl:.6f}", f"{float(m.get('metrics/mAP50(B)', 0.0)):.6f}"])
        fit = float(tr.fitness) if tr.fitness is not None else -1.0
        if fit > st["best_fit"]:
            st["best_fit"], st["best_epoch"] = fit, ep
        val_s = now - st["val_t0"] if st["val_t0"] else 30.0
        new_plan = planner.after_epoch(ep, tr.epochs, now, val_s)
        if new_plan < tr.epochs:
            log(f"budget: planned epochs {tr.epochs} → {new_plan} (elapsed {(now - t0) / 60:.1f} min)")
            tr.epochs = tr.args.epochs = new_plan
            tr._setup_scheduler()
            tr.scheduler.last_epoch = tr.epoch
            # Ultralytics closes mosaic only at epoch == epochs-close_mosaic; don't skip past it.
            if (tr.args.close_mosaic and ep > new_plan - tr.args.close_mosaic and not st["mosaic_closed"]
                    and hasattr(tr, "_close_dataloader_mosaic") and ep < new_plan):
                tr._close_dataloader_mosaic()
                st["mosaic_closed"] = True
        if ep >= tr.epochs:
            tr.stop = True
        log(f"epoch {ep}/{tr.epochs} val_loss={vl:.4f} mAP50={m.get('metrics/mAP50(B)', 0):.4f} "
            f"elapsed={(now - t0) / 60:.1f}min")

    model = YOLO(args.model)
    for ev, fn in (("on_train_start", on_train_start), ("on_train_batch_end", on_train_batch_end),
                   ("on_train_epoch_end", on_train_epoch_end), ("on_model_save", on_model_save),
                   ("on_fit_epoch_end", on_fit_epoch_end)):
        model.add_callback(ev, fn)

    stop_reason = "completed"
    try:
        model.train(
            data=str(data["yaml"]), epochs=args.epochs, imgsz=args.imgsz, batch=args.batch,
            device=args.device, seed=seed, deterministic=True, optimizer=args.optimizer, lr0=args.lr0,
            nbs=args.nbs or args.batch, workers=args.workers, cache=args.cache or False,
            patience=args.patience, close_mosaic=args.close_mosaic, project=str(work_dir), name="run",
            exist_ok=True, plots=False, val=True, save=True, amp=not args.no_amp, verbose=True,
        )
        if st["epochs_done"] < args.epochs:
            stop_reason = "time_budget"
    except BudgetExceeded as e:
        stop_reason = "hard_limit"
        log(f"WARN {e} — using the last saved checkpoints")
    finally:
        tlog.close()
        vlog.close()

    from ultralytics.utils.torch_utils import strip_optimizer

    tr = model.trainer
    src = Path(tr.best) if tr and Path(tr.best).exists() else (Path(tr.last) if tr else None)
    if not src or not src.exists():
        die("no checkpoint was produced", 3)
    best_dst = out_dir / "weights" / "best.pt"
    shutil.copy2(src, best_dst)
    strip_optimizer(str(best_dst))
    if not st["baseline"]:
        log(f"WARN baseline.pt missing: training ended before epoch {BASELINE_EPOCH}")
    if st["epochs_done"] < MIN_EPOCHS:
        log(f"WARN only {st['epochs_done']} epochs (< {MIN_EPOCHS}) — does not meet NFR-07")
    train_seconds = time.time() - t0

    cfg.update({"epochs": st["epochs_done"], "selected_checkpoint": "weights/best.pt", "best_epoch": st["best_epoch"],
                "optimizer_steps": st["step"], "stop_reason": stop_reason, "train_seconds": round(train_seconds, 1)})
    if not args.skip_select:
        imgsz_list = args.select_imgsz or [args.imgsz]
        best = select_on_val(best_dst, data, imgsz_list, conf_grid(*args.conf_grid), args.device, args.batch, out_dir, tag)
        if args.conf_threshold is None:
            cfg["conf_threshold"] = best["conf_threshold"]
            cfg["image_size"] = best["imgsz"]
        cfg["val_selection"] = {k: best[k] for k in ("status_agreement", "wape_total")}
        cfg["train_image_size"] = args.imgsz
    cfg["ended_utc"] = utc_now()
    write_json(out_dir / "train-config.json", cfg)
    write_model_card(out_dir, tag, train_seconds, st["best_epoch"], dry=False)
    plot_curves(out_dir)
    log(f"done: {st['epochs_done']} epochs · {st['step']} steps · {train_seconds / 60:.1f} min · "
        f"conf_threshold={cfg['conf_threshold']} imgsz={cfg['image_size']} · stop={stop_reason}")


# ───────────────────────────────── dry run ──────────────────────────────────
def run_dry(args, seed: int, tag: str, out_dir: Path, work_dir: Path, t0: float) -> None:
    """CPU-only simulation with identical outputs/formats (placeholder weights)."""
    seed_everything(seed, with_torch=False)
    rng = random.Random(seed)
    n_train, n_val = EXPECTED_TRAIN, EXPECTED_VAL
    if args.data:
        try:
            data = prepare_data_yaml(Path(args.data).expanduser(), work_dir, strict_counts=False)
            n_train, n_val = len(data["train_imgs"]) or n_train, len(data["val_imgs"]) or n_val
        except ImportError:
            log("dry-run: PyYAML missing, data.yaml check skipped")
    cfg = base_config(args, seed, tag, gpus=0)
    cfg.update({"train_images": n_train, "val_images": n_val, "gpu_name": "none (dry-run)"})
    write_json(out_dir / "train-config.json", cfg)
    (out_dir / "weights").mkdir(parents=True, exist_ok=True)
    tlog = CsvLog(out_dir / "train-log.csv", TRAIN_HEADER, fresh=True)
    vlog = CsvLog(out_dir / "val-log.csv", VAL_HEADER, fresh=True)
    planner = BudgetPlanner(t0, args.time_budget_min * 60, args.hard_limit_min * 60, MIN_EPOCHS, args.epochs)
    planner.start_fit(time.time())
    nbs = args.nbs or args.batch
    accumulate = max(round(nbs / args.batch), 1)
    steps_per_epoch = math.ceil(math.ceil(n_train / args.batch) / accumulate)
    total_planned = args.epochs * steps_per_epoch
    step, planned, best_fit, best_epoch, stop_reason = 0, args.epochs, -1.0, None, "completed"
    ep = 0
    try:
        while ep < planned:
            ep += 1
            for _ in range(steps_per_epoch):
                step += 1
                prog = step / total_planned
                loss = 1.2 + 3.0 * math.exp(-4.0 * prog) + rng.gauss(0, 0.08)
                lr = args.lr0 * (min(1.0, step / (3 * steps_per_epoch)) * (1 - 0.99 * prog))
                tlog.row([tag, utc_now(), step, ep, f"{loss:.6f}", f"{lr:.8g}", 0])
                if args.dry_run_sleep:
                    time.sleep(args.dry_run_sleep)
                if planner.hard_exceeded(time.time()):
                    raise BudgetExceeded(f"hard limit reached at step {step}")
            map50 = 0.93 * (1 - math.exp(-ep / 3.0)) + rng.gauss(0, 0.005)
            vl = 1.0 + 2.6 * math.exp(-ep / 4.0) + rng.gauss(0, 0.03)
            vlog.row([tag, utc_now(), ep, step, f"{vl:.6f}", f"{map50:.6f}"])
            if ep == BASELINE_EPOCH:
                (out_dir / "weights" / "baseline.pt").write_text(f"DRY-RUN placeholder baseline epoch {ep} seed {seed}\n")
                log(f"baseline.pt (placeholder) saved at end of epoch {ep}")
            if map50 > best_fit:
                best_fit, best_epoch = map50, ep
            planned_new = planner.after_epoch(ep, planned, time.time(), val_s=0.0)
            if planned_new < planned:
                log(f"budget: planned epochs {planned} → {planned_new}")
                planned, stop_reason = planned_new, "time_budget"
    except BudgetExceeded as e:
        stop_reason = "hard_limit"
        log(f"WARN {e}")
    finally:
        tlog.close()
        vlog.close()
    (out_dir / "weights" / "best.pt").write_text(f"DRY-RUN placeholder best epoch {best_epoch} seed {seed}\n")

    # conf sweep on synthetic val counts — exercises the exact selection code path
    gts, dets = [], []
    for _ in range(n_val):
        g = {b: rng.choice([0, 1, 2, 3, 5, 6, 8]) for b in BRANDS}
        gts.append(g)
        d = []
        for b in BRANDS:
            d += [(b, min(0.99, max(0.05, rng.gauss(0.72, 0.15)))) for _ in range(g[b])]
            d += [(b, rng.uniform(0.02, 0.45)) for _ in range(rng.randint(0, 2))]
        dets.append(d)
    best, table = sweep({args.imgsz: dets}, gts, conf_grid(*args.conf_grid))
    write_json(out_dir / "val-selection.json", {"tag": tag, "ts_utc": utc_now(), "split": "val (synthetic, dry-run)",
                                                "images": n_val, "selected": best, "table": table})
    train_seconds = time.time() - t0
    cfg.update({"epochs": ep, "selected_checkpoint": "weights/best.pt", "best_epoch": best_epoch,
                "optimizer_steps": step, "stop_reason": stop_reason, "train_seconds": round(train_seconds, 1),
                "conf_threshold": args.conf_threshold if args.conf_threshold is not None else best["conf_threshold"],
                "ended_utc": utc_now()})
    write_json(out_dir / "train-config.json", cfg)
    write_model_card(out_dir, tag, train_seconds, best_epoch, dry=True)
    plot_curves(out_dir)
    log(f"dry-run done: {ep} epochs · {step} steps · conf_threshold={cfg['conf_threshold']} → {out_dir}")


# ─────────────────────────────────── CLI ────────────────────────────────────
def parse_args(argv=None):
    p = argparse.ArgumentParser(
        prog="train.py",
        description="Fine-tune yolo11s.pt on soda-bottles v4 (train 1,547 / val 486, never test). "
                    "SEED from env SEED or NONCE, tag from env TAG/STUDENT_TAG.",
        epilog="Outputs in <results-dir>/train/: train-log.csv · val-log.csv · train-config.json · "
               "model-card.json · val-selection.json · curves.png · weights/{baseline,best}.pt",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    rd = os.environ.get("RESULTS_DIR", str(Path.home() / "hw" / "results"))
    p.add_argument("--data", default=os.environ.get("DATA_YAML"),
                   help="data.yaml from prepare_data.py (default: env DATA_YAML or <results-dir>/train/data.yaml)")
    p.add_argument("--results-dir", default=rd, help="results root (env RESULTS_DIR); files go to <dir>/train")
    p.add_argument("--work-dir", default=os.environ.get("TRAIN_WORK_DIR"),
                   help="Ultralytics run dir, outside results/ (default: <results-dir>/../work/train)")
    p.add_argument("--model", default=BASE_MODEL, help="base weights (must be yolo11s.pt for the assignment)")
    p.add_argument("--epochs", type=int, default=int(os.environ.get("EPOCHS", 40)),
                   help=f"max epochs (>= {MIN_EPOCHS}); budget planner may stop earlier, never below {MIN_EPOCHS}")
    p.add_argument("--imgsz", type=int, default=int(os.environ.get("IMGSZ", 1024)), help="training image size")
    p.add_argument("--batch", type=int, default=int(os.environ.get("BATCH", 16)), help="batch size")
    p.add_argument("--nbs", type=int, default=None, help="nominal batch (default = --batch → 1 optimizer step per batch)")
    p.add_argument("--lr0", type=float, default=0.001, help="initial learning rate")
    p.add_argument("--optimizer", default="AdamW", help="explicit optimizer (not 'auto', so lr0 is honoured)")
    p.add_argument("--patience", type=int, default=100, help="early-stopping patience (epochs)")
    p.add_argument("--close-mosaic", type=int, default=5, help="disable mosaic for the last N epochs")
    p.add_argument("--workers", type=int, default=8, help="dataloader workers")
    p.add_argument("--cache", choices=["ram", "disk"], default=None, help="cache images")
    p.add_argument("--no-amp", action="store_true", help="disable mixed precision")
    p.add_argument("--device", default=os.environ.get("TRAIN_DEVICE", "0"), help="CUDA device (track A: one GPU) or 'cpu'")
    p.add_argument("--time-budget-min", type=float, default=float(os.environ.get("TRAIN_BUDGET_MIN", 50)),
                   help="planned wall time for the whole script (phase 'train' must stay <= 60 min)")
    p.add_argument("--hard-limit-min", type=float, default=57.0, help="abort mid-epoch after this many minutes")
    p.add_argument("--conf-threshold", type=float, default=None,
                   help="force conf_threshold instead of selecting it on validation")
    p.add_argument("--conf-grid", type=float, nargs=3, default=[0.05, 0.90, 0.01], metavar=("LO", "HI", "STEP"),
                   help="conf sweep grid on the Validation Set")
    p.add_argument("--select-imgsz", type=int, nargs="*", default=None,
                   help="inference imgsz candidates for the val sweep (default: --imgsz only)")
    p.add_argument("--skip-select", action="store_true", help="skip the val conf/imgsz sweep")
    p.add_argument("--select-only", action="store_true",
                   help="no training: run the val sweep for --weights and update train-config.json")
    p.add_argument("--weights", default=None, help="weights for --select-only (default <results>/train/weights/best.pt)")
    p.add_argument("--allow-count-mismatch", action="store_true", help="do not abort if split sizes != 1547/486")
    p.add_argument("--overwrite", action="store_true", help="overwrite existing train-log.csv/val-log.csv")
    p.add_argument("--seed", default=None, help="override env SEED (must match NONCE formula if NONCE is set)")
    p.add_argument("--nonce", default=None, help="override env NONCE (SEED is derived from it)")
    p.add_argument("--tag", default=None, help="override env TAG / STUDENT_TAG")
    p.add_argument("--dry-run", action="store_true",
                   help="simulate on CPU without torch/ultralytics/GPU (placeholder weights)")
    p.add_argument("--dry-run-sleep", type=float, default=0.0, help="seconds to sleep per simulated step (dashboard demo)")
    a = p.parse_args(argv)
    if a.epochs < MIN_EPOCHS:
        p.error(f"--epochs must be >= {MIN_EPOCHS} (NFR-07)")
    if a.hard_limit_min > 60 or a.time_budget_min > a.hard_limit_min:
        p.error("need --time-budget-min <= --hard-limit-min <= 60")
    if Path(a.model).name != BASE_MODEL:
        log(f"WARN base model {a.model} is not {BASE_MODEL}")
    return a


def main(argv=None) -> None:
    t0 = time.time()
    args = parse_args(argv)
    seed, tag, _ = resolve_identity(args)
    if args.dry_run:
        out_dir = Path(os.environ.get("DRY_RUN_OUT", HERE / "_dryrun" / "train")).resolve()
    else:
        out_dir = (Path(args.results_dir).expanduser() / "train").resolve()
    if args.work_dir:
        work_dir = Path(args.work_dir).expanduser().resolve()
    else:
        work_dir = out_dir.parent / ("work" if args.dry_run else "../work/train")
        work_dir = work_dir.resolve()
    if not args.data and not args.dry_run:
        args.data = str(out_dir / "data.yaml")
    if args.data and not args.dry_run and not Path(args.data).expanduser().exists():
        die(f"data.yaml not found: {args.data} (run ai/train/prepare_data.py first)")
    out_dir.mkdir(parents=True, exist_ok=True)
    log(f"tag={tag} seed={seed} out={out_dir} work={work_dir} dry_run={args.dry_run}")

    if args.select_only:
        if args.dry_run:
            die("--select-only needs real weights; drop --dry-run")
        data = prepare_data_yaml(Path(args.data).expanduser(), work_dir, not args.allow_count_mismatch)
        seed_everything(seed, with_torch=True)
        w = Path(args.weights).expanduser() if args.weights else out_dir / "weights" / "best.pt"
        best = select_on_val(w, data, args.select_imgsz or [args.imgsz], conf_grid(*args.conf_grid),
                             args.device, args.batch, out_dir, tag)
        cfg_path = out_dir / "train-config.json"
        cfg = json.loads(cfg_path.read_text(encoding="utf-8")) if cfg_path.exists() else base_config(args, seed, tag, 1)
        cfg.update({"conf_threshold": best["conf_threshold"], "image_size": best["imgsz"],
                    "val_selection": {k: best[k] for k in ("status_agreement", "wape_total")}})
        write_json(cfg_path, cfg)
        return

    if not args.dry_run and not args.overwrite and (out_dir / "train-log.csv").exists():
        die(f"{out_dir / 'train-log.csv'} exists — pass --overwrite to start a new run")
    (run_dry if args.dry_run else run_training)(args, seed, tag, out_dir, work_dir, t0)


if __name__ == "__main__":
    main()
