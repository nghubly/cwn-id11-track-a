"""prepare_data.py · run_eval.py · dashboard/feed.py on a tiny synthetic dataset (no GPU, no hidden_eval)."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(APP / "dashboard"))
pytest.importorskip("yaml")

import prepare_data  # noqa: E402
import run_eval  # noqa: E402
import feed  # noqa: E402
from loadgen import order_ids  # noqa: E402

NONCE, TAG, KEY = "lkohsvbv7q6s", "hw-11a-lkohsv", "test-key"


def make_dataset(root: Path, n_train: int = 4, n_val: int = 3) -> Path:
    """Roboflow-style layout: data.yaml with ../train/images, labels next to images, a test split."""
    for split, n in (("train", n_train), ("valid", n_val), ("test", 2)):
        (root / split / "images").mkdir(parents=True)
        (root / split / "labels").mkdir(parents=True)
        for i in range(n):
            stem = f"{split}_{i}"
            (root / split / "images" / f"{stem}.jpg").write_bytes(b"\xff\xd8" + stem.encode())
            # i+1 cola · i fanta · 2 sprite ; class 3 = unrelated
            lines = ["0 .5 .5 .1 .1"] * (i + 1) + ["1 .5 .5 .1 .1"] * i + ["2 .5 .5 .1 .1"] * 2 + ["3 .5 .5 .1 .1"]
            (root / split / "labels" / f"{stem}.txt").write_text("\n".join(lines))
    (root / "data.yaml").write_text("train: ../train/images\nval: ../valid/images\ntest: ../test/images\n"
                                    "nc: 4\nnames: ['coca-cola', 'fanta', 'sprite', 'other']\n")
    return root / "data.yaml"


def test_prepare_data_writes_split_card_yaml(tmp_path):
    data = make_dataset(tmp_path / "ds")
    res = tmp_path / "results"
    assert prepare_data.main(["--data", str(data), "--results-dir", str(res), "--allow-count-mismatch"]) == 0
    split = json.loads((res / "train" / "split.json").read_text())
    assert [e["id"] for e in split["train"]] == [f"train_{i}" for i in range(4)]
    assert [e["id"] for e in split["val"]] == [f"valid_{i}" for i in range(3)]
    img = tmp_path / "ds" / "valid" / "images" / "valid_0.jpg"
    assert split["val"][0]["sha256"] == hashlib.sha256(img.read_bytes()).hexdigest()
    assert not any(e["id"].startswith("test") for p in split.values() for e in p)
    card = (res / "train" / "DATA-CARD.md").read_text(encoding="utf-8")
    # val: cola 1+2+3=6 · fanta 0+1+2=3 · sprite 6 · total 15 (class 'other' ignored)
    assert "| val | 3 | 6 | 3 | 6 | 15 | 5.0 | 7 |" in card
    # rent.sh trains from results/train/data.yaml: it must find every image from ITS folder, never the test split
    import yaml
    from train import prepare_data_yaml
    copied = res / "train" / "data.yaml"
    assert "test" not in yaml.safe_load(copied.read_text(encoding="utf-8"))
    again = prepare_data_yaml(copied, tmp_path / "work2", strict_counts=False)
    assert (len(again["train_imgs"]), len(again["val_imgs"])) == (4, 3)


def test_prepare_data_k6_pass_and_fail(tmp_path):
    data = make_dataset(tmp_path / "ds")
    res = tmp_path / "results"
    man = tmp_path / "manifest.csv"
    man.write_text("id,sha256\nh1," + "0" * 64 + "\n")
    prepare_data.main(["--data", str(data), "--results-dir", str(res), "--allow-count-mismatch", "--hidden-manifest", str(man)])
    assert "ผ่าน" in (res / "train" / "DATA-CARD.md").read_text(encoding="utf-8")
    leaked = hashlib.sha256((tmp_path / "ds" / "train" / "images" / "train_1.jpg").read_bytes()).hexdigest()
    man.write_text(f"id,sha256\nh1,{leaked}\n")
    with pytest.raises(SystemExit, match="K6 FAIL"):
        prepare_data.main(["--data", str(data), "--results-dir", str(res), "--allow-count-mismatch", "--hidden-manifest", str(man)])


def test_prepare_data_refuses_wrong_counts(tmp_path):
    data = make_dataset(tmp_path / "ds")
    with pytest.raises(SystemExit):
        prepare_data.main(["--data", str(data), "--results-dir", str(tmp_path / "r")])


class FakeNginx(BaseHTTPRequestHandler):
    """Counts boxes from the image body: b'n=<cola>,<fanta>,<sprite>'; 'fail' → 502."""
    seen: list = []
    lock = threading.Lock()

    def do_POST(self):  # noqa: N802
        body = self.rfile.read(int(self.headers["Content-Length"]))
        with self.lock:
            FakeNginx.seen.append((self.headers.get("X-Model"), self.headers.get("Authorization"), body))
            rid = f"r{len(FakeNginx.seen)}"
        if b"fail" in body:
            self.send_response(502)
            self.send_header("X-Request-Id", rid)
            self.end_headers()
            return
        c, f, s = (int(x) for x in body.split(b"=")[1].split(b","))
        boxes = ([{"cls": "coca-cola", "conf": .9, "xyxy": [0, 0, 1, 1]}] * c + [{"cls": "fanta", "conf": .9, "xyxy": [0, 0, 1, 1]}] * f
                 + [{"cls": "sprite", "conf": .9, "xyxy": [0, 0, 1, 1]}] * s + [{"cls": "sprite", "conf": .05, "xyxy": [0, 0, 1, 1]}])
        out = json.dumps({"boxes": boxes, "conf_threshold": 0.25, "imgsz": 1024}).encode()
        self.send_response(200)
        self.send_header("X-Request-Id", rid)
        self.send_header("X-Upstream", "127.0.0.1:8101" if len(FakeNginx.seen) % 2 else "127.0.0.1:8201")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


@pytest.fixture()
def nginx():
    FakeNginx.seen = []
    srv = ThreadingHTTPServer(("127.0.0.1", 0), FakeNginx)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_address[1]
    srv.shutdown()


def test_run_eval_hidden_order_schema_and_errors(tmp_path, nginx, monkeypatch):
    hid = tmp_path / "hidden_eval"
    hid.mkdir()
    imgs = {"a1": b"\xff\xd8n=9,7,5", "b2": b"\xff\xd8n=12,12,0", "c3": b"\xff\xd8fail", "d4": b"\xff\xd8n=1,1,1"}
    rows = []
    for i, b in imgs.items():
        (hid / f"{i}.jpg").write_bytes(b)
        rows.append(f"{i},{hashlib.sha256(b).hexdigest()}")
    (hid / "manifest.csv").write_text("id,sha256\n" + "\n".join(rows) + "\n")
    monkeypatch.setenv("NONCE", NONCE)
    monkeypatch.setenv("TAG", TAG)
    monkeypatch.setenv("AI_API_KEY", KEY)
    res = tmp_path / "results"
    args = ["--set", "hidden", "--hidden-eval", str(hid), "--results-dir", str(res), "--port", str(nginx)]
    run_eval.main(args + ["--model", "baseline"])
    run_eval.main(args + ["--model", "trained"])
    lines = [json.loads(x) for x in (res / "quality" / "predictions.jsonl").read_text().splitlines()]
    assert [ln["id"] for ln in lines] == order_ids(NONCE, list(imgs))
    by = {ln["id"]: ln for ln in lines}
    assert by["a1"]["answer"] == {"cola": 9, "fanta": 7, "sprite": 5}       # conf 0.05 box not counted
    assert by["c3"]["answer"] is None and by["c3"]["error"] == "http_502" and by["c3"]["status"] == 502
    assert set(lines[0]) == {"tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error"}
    assert all(ln["tag"] == TAG and ln["model"] == "trained" and ln["t_send"].endswith("Z") for ln in lines)
    assert len((res / "quality" / "baseline_predictions.jsonl").read_text().splitlines()) == 4
    assert len(FakeNginx.seen) == 8                                              # 1 request per item per model
    assert {m for m, _, _ in FakeNginx.seen} == {"baseline", "trained"}
    assert all(auth == f"Bearer {KEY}" for _, auth, _ in FakeNginx.seen)
    with pytest.raises(SystemExit, match="already has trained"):              # never re-send
        run_eval.main(args + ["--model", "trained"])


def test_run_eval_val_truth_and_metrics(tmp_path, nginx, monkeypatch):
    data = make_dataset(tmp_path / "ds")
    for i in range(3):   # image body tells the fake server what to answer: exact for 0/1, off by one for 2
        ans = f"{i + 1},{i},2" if i < 2 else f"{i + 1},{i},3"
        (tmp_path / "ds" / "valid" / "images" / f"valid_{i}.jpg").write_bytes(b"\xff\xd8n=" + ans.encode())
    monkeypatch.setenv("NONCE", NONCE)
    monkeypatch.setenv("STUDENT_TAG", TAG)
    monkeypatch.delenv("TAG", raising=False)
    monkeypatch.setenv("AI_API_KEY", KEY)
    monkeypatch.setenv("TMPDIR", str(tmp_path))
    res = tmp_path / "results"
    for model in ("baseline", "trained"):
        run_eval.main(["--set", "val", "--model", model, "--data", str(data), "--results-dir", str(res), "--port", str(nginx)])
    lines = [json.loads(x) for x in (res / "train" / "val_predictions.jsonl").read_text().splitlines()]
    assert len(lines) == 6 and {ln["model"] for ln in lines} == {"baseline", "trained"}
    assert {ln["id"]: ln["truth"] for ln in lines}["valid_2"] == {"cola": 3, "fanta": 2, "sprite": 2}
    m = json.loads((res / "train" / "val-metrics.json").read_text())
    # truths: (1,0,2) T3 ALERT · (2,1,2) T5 ALERT · (3,2,2) T7 ALERT ; answer for valid_2 (3,2,3) T8 ALERT
    assert m["trained"]["status_agreement"] == 100.0
    assert m["trained"]["wape_sprite"] == round(100 / 6, 1)       # 1 / 6
    assert m["trained"]["wape_total"] == 6.7                       # 1 / 15


def test_feed_state(tmp_path):
    hw = tmp_path / "hw"
    tr = hw / "results" / "train"
    tr.mkdir(parents=True)
    (tr / "train-log.csv").write_text("tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb\n"
                                      f"{TAG},t,1,0.1,2.5,0.01,100\n{TAG},t,2,0.2,,0.01,100\n")
    (tr / "val-log.csv").write_text(f"tag,ts_utc,epoch,step,val_loss,val_metric\n{TAG},t,1,10,2.1,0.4\n")
    q = hw / "results" / "quality"
    q.mkdir()
    (q / "manifest.csv").write_text("id,sha256\na,x\nb,y\nc,z\n")
    (q / "predictions.jsonl").write_text(json.dumps({"x_upstream": "127.0.0.1:8201, 127.0.0.1:8101", "error": None}) + "\n"
                                         + json.dumps({"x_upstream": None, "error": "timeout"}) + "\n")
    (hw / "PHASE").write_text("eval\n")
    s = feed.state(hw, tmp_path / "no-evidence", NONCE)
    assert s["phase"] == "eval" and s["nonce"] == NONCE and s["evidence_sha"] == "-"
    assert s["train"] == [{"step": 1.0, "epoch": 0.1, "train_loss": 2.5}, {"step": 2.0, "epoch": 0.2, "train_loss": None}]
    assert s["val"][0] == {"epoch": 1.0, "step": 10.0, "val_loss": 2.1, "val_metric": 0.4}
    assert s["eval"]["total"] == 3
    assert s["eval"]["predictions"] == {"done": 2, "errors": 1, "upstreams": {"127.0.0.1:8101": 1}}
    assert s["eval"]["baseline_predictions"]["done"] == 0


def test_feed_thins_long_train_log(tmp_path):
    p = tmp_path / "train-log.csv"
    p.write_text("step,epoch,train_loss\n" + "".join(f"{i},{i // 100},{1 / i}\n" for i in range(1, 4502)))
    rows = feed.read_csv(p, ("step", "epoch", "train_loss"), 2000)
    assert len(rows) <= 2001 and rows[0]["step"] == 1.0 and rows[-1]["step"] == 4501.0


def test_compare_recomputes_val_and_flags_bad_answer(tmp_path, capsys):
    import compare
    tr = tmp_path / "train"
    tr.mkdir()
    raw = {"boxes": [{"cls": "coca-cola", "conf": .9}] * 8 + [{"cls": "fanta", "conf": .9}] * 6 + [{"cls": "sprite", "conf": .9}] * 6,
           "conf_threshold": 0.25}
    good = {"model": "trained", "id": "v1", "raw": raw, "answer": {"cola": 8, "fanta": 6, "sprite": 6},
            "truth": {"cola": 8, "fanta": 6, "sprite": 5}, "error": None}
    bad = dict(good, model="baseline", answer={"cola": 1, "fanta": 1, "sprite": 1})
    (tr / "val_predictions.jsonl").write_text(json.dumps(good) + "\n" + json.dumps(bad) + "\n")
    (tr / "train-log.csv").write_text("tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb\nt,x,1,1,2.0,0,0\nt,x,2,1,1.0,0,0\n")
    (tr / "val-log.csv").write_text("tag,ts_utc,epoch,step,val_loss,val_metric\nt,x,1,2,1.7,0.5\n")
    compare.main(["--results-dir", str(tmp_path)])
    out = capsys.readouterr().out
    assert "| trained | 1 | 0 | 0.0 | 0.0 | 0.0 | 20.0 | 5.3 |" in out      # OK vs WARN · sprite 1/5 · total 1/19
    assert "baseline/v1: answer" in out                                      # M3b mismatch reported
    assert "| 1 | 1.5000 | 1.7000 | 0.5000 |" in out
