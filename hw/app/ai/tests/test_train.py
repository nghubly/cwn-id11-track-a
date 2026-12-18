"""ai/train/train.py · ฟังก์ชันที่ไม่ต้องใช้ GPU + dry-run ทั้งเส้นทาง."""
import csv
import itertools
import json

import pytest

import train as T
from eval.answer import status_of as web_status_of


def test_seed_from_nonce_formula():
    import hashlib
    n = "k7m2qx9d4tza"
    assert T.seed_from_nonce(n) == int(hashlib.sha256(n.encode()).hexdigest()[:8], 16)


def test_status_of_matches_web_rules():
    for a, f, s in itertools.product(range(0, 25, 1), range(0, 25, 3), range(0, 8)):
        c = {"cola": a, "fanta": f, "sprite": s}
        assert T.status_of(c) == web_status_of(c), c


def test_score_counts_problem_example():
    C = lambda a, f, s: {"cola": a, "fanta": f, "sprite": s}  # noqa: E731
    out = T.score_counts([C(8, 6, 5), C(12, 11, 0), C(3, 3, 4), C(10, 9, 8)],
                         [C(8, 6, 6), C(12, 12, 0), C(3, 3, 3), C(10, 9, 8)])
    assert out["status_agreement"] == 50.0
    assert out["wape_sprite"] == 11.8
    assert out["wape_total"] == 3.8


def test_epochs_below_min_rejected():
    with pytest.raises(SystemExit):
        T.parse_args(["--epochs", "5", "--dry-run"])


def test_dry_run_outputs(tmp_path, monkeypatch):
    out = tmp_path / "train"
    monkeypatch.setenv("DRY_RUN_OUT", str(out))
    monkeypatch.setenv("NONCE", "k7m2qx9d4tza")
    monkeypatch.setenv("TAG", "hw-11a-k7m2qx")
    monkeypatch.delenv("SEED", raising=False)
    T.main(["--dry-run", "--epochs", "10", "--batch", "64"])
    for f in ("train-log.csv", "val-log.csv", "train-config.json", "model-card.json", "val-selection.json",
              "weights/baseline.pt", "weights/best.pt"):
        assert (out / f).exists(), f
    with open(out / "val-log.csv", newline="") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) >= T.MIN_EPOCHS
    assert all(r["tag"] == "hw-11a-k7m2qx" for r in rows)
    cfg = json.loads((out / "train-config.json").read_text())
    assert 0.05 <= cfg["conf_threshold"] <= 0.90
    assert cfg["seed"] == T.seed_from_nonce("k7m2qx9d4tza")
