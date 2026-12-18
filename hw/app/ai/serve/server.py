"""CoolerCheck GPU inference API with a small cross-request batch window.

Each serving process handles one GPU. Set CUDA_VISIBLE_DEVICES before starting
it, and set GPU_ID to the physical GPU number included in responses.
"""
from __future__ import annotations

import asyncio
import io
import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from PIL import Image, UnidentifiedImageError

def _visible_gpu_id() -> str:
    """Resolve a useful physical id when the launcher did not set GPU_ID."""
    visible = os.getenv("CUDA_VISIBLE_DEVICES", "0").split(",", 1)[0].strip()
    try:
        return str(int(visible))
    except ValueError:
        return "0"


MAX_BATCH = max(1, int(os.getenv("MAX_BATCH", "32")))
BATCH_WAIT_MS = max(0, int(os.getenv("BATCH_WAIT_MS", "5")))
RESULTS_DIR = Path(os.getenv("RESULTS_DIR", "results"))
MODEL_DIR = Path(os.getenv("MODEL_DIR", str(RESULTS_DIR / "train" / "weights")))
MODEL_PATHS = {
    "trained": Path(os.getenv("TRAINED_MODEL", str(MODEL_DIR / "best.pt"))),
    "baseline": Path(os.getenv("BASELINE_MODEL", str(MODEL_DIR / "baseline.pt"))),
}


def _inference_settings() -> tuple[int, float]:
    """Use the single validation-selected settings emitted by train.py."""
    config_path = Path(os.getenv("TRAIN_CONFIG", str(RESULTS_DIR / "train" / "train-config.json")))
    config: dict[str, Any] = {}
    try:
        config = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        pass
    imgsz = int(os.getenv("IMGSZ", str(config.get("image_size", config.get("imgsz", 1280)))))
    threshold = float(os.getenv("CONF_THRESHOLD", str(config.get("conf_threshold", 0.35))))
    return imgsz, threshold


IMG_SIZE, CONF_THRESHOLD = _inference_settings()
RETURN_CONF_MIN = 0.10
GPU_ID = int(os.getenv("GPU_ID", _visible_gpu_id()))


@dataclass
class _Job:
    image: Image.Image
    model_name: str
    future: asyncio.Future[dict[str, Any]]


app = FastAPI(title="CoolerCheck inference", version="1.0")
_queue: asyncio.Queue[_Job] | None = None
_worker_task: asyncio.Task[None] | None = None
_models: dict[str, Any] = {}
_model_lock = asyncio.Lock()


def _load_model(name: str) -> Any:
    """Load the selected Ultralytics checkpoint on first use, not at import."""
    path = MODEL_PATHS[name]
    if not path.is_file():
        raise FileNotFoundError(f"model checkpoint not found: {path}")
    from ultralytics import YOLO  # Imported lazily so CPU-only tests can import.

    return YOLO(str(path))


async def _get_model(name: str) -> Any:
    if name in _models:
        return _models[name]
    async with _model_lock:
        if name not in _models:
            _models[name] = await asyncio.to_thread(_load_model, name)
    return _models[name]


def _class_name(names: Any, class_id: int) -> str:
    if isinstance(names, dict):
        value = str(names.get(class_id, names.get(str(class_id), class_id)))
    else:
        try:
            value = str(names[class_id])
        except (IndexError, KeyError, TypeError):
            value = str(class_id)
    normalized = value.strip().lower().replace("_", "-").replace(" ", "-")
    aliases = {"coke": "coca-cola", "cola": "coca-cola", "cocacola": "coca-cola", "coca-cola": "coca-cola"}
    return aliases.get(normalized, normalized)


def _infer_batch(model: Any, images: list[Image.Image]) -> list[dict[str, Any]]:
    """Run one model batch; Ultralytics scales xyxy back to source dimensions."""
    results = model.predict(
        source=images,
        imgsz=IMG_SIZE,
        conf=RETURN_CONF_MIN,
        verbose=False,
        device=0,
    )
    output: list[dict[str, Any]] = []
    for result in results:
        boxes: list[dict[str, Any]] = []
        raw_boxes = getattr(result, "boxes", None)
        if raw_boxes is not None:
            xyxy = raw_boxes.xyxy.tolist()
            confs = raw_boxes.conf.tolist()
            classes = raw_boxes.cls.tolist()
            names = getattr(result, "names", getattr(model, "names", {}))
            for coords, confidence, class_id in zip(xyxy, confs, classes):
                confidence = float(confidence)
                if confidence < RETURN_CONF_MIN:
                    continue
                # Preserve source-image pixel coordinates, rounded to integers.
                boxes.append({
                    "cls": _class_name(names, int(class_id)),
                    "conf": round(confidence, 4),
                    "xyxy": [int(round(float(value))) for value in coords],
                })
        output.append({
            "boxes": boxes,
            "conf_threshold": CONF_THRESHOLD,
            "imgsz": IMG_SIZE,
            "model": "",
            "gpu": GPU_ID,
        })
    return output


async def _infer(model_name: str, images: list[Image.Image]) -> list[dict[str, Any]]:
    model = await _get_model(model_name)
    # GPU inference is synchronous and must not block the event loop.
    return await asyncio.to_thread(_infer_batch, model, images)


async def _batch_worker() -> None:
    assert _queue is not None
    while True:
        first = await _queue.get()
        jobs = [first]
        deadline = asyncio.get_running_loop().time() + BATCH_WAIT_MS / 1000
        while len(jobs) < MAX_BATCH:
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                break
            try:
                jobs.append(await asyncio.wait_for(_queue.get(), timeout=remaining))
            except asyncio.TimeoutError:
                break

        # A batch may only contain one checkpoint; split mixed requests while
        # retaining request order within each checkpoint.
        groups: dict[str, list[_Job]] = {}
        for job in jobs:
            groups.setdefault(job.model_name, []).append(job)
        for model_name, group in groups.items():
            try:
                results = await _infer(model_name, [job.image for job in group])
                for job, result in zip(group, results):
                    result["model"] = model_name
                    if not job.future.done():
                        job.future.set_result(result)
                if len(results) != len(group):
                    raise RuntimeError("inference returned an unexpected number of results")
            except Exception as exc:
                for job in group:
                    if not job.future.done():
                        job.future.set_exception(exc)
            finally:
                for _ in group:
                    _queue.task_done()


@app.on_event("startup")
async def _startup() -> None:
    global _queue, _worker_task
    _queue = asyncio.Queue()
    _worker_task = asyncio.create_task(_batch_worker())


@app.on_event("shutdown")
async def _shutdown() -> None:
    global _worker_task
    if _worker_task is not None:
        _worker_task.cancel()
        try:
            await _worker_task
        except asyncio.CancelledError:
            pass
        _worker_task = None


@app.get("/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "gpu": GPU_ID, "loaded_models": sorted(_models)}


@app.post("/v1/detect")
async def detect(request: Request) -> JSONResponse:
    model_name = request.headers.get("x-model", "trained").strip().lower()
    if model_name not in MODEL_PATHS:
        raise HTTPException(status_code=400, detail="X-Model must be trained or baseline")
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type not in {"image/jpeg", "image/png"}:
        raise HTTPException(status_code=400, detail="Content-Type must be image/jpeg or image/png")
    body = await request.body()
    if not body:
        raise HTTPException(status_code=400, detail="empty image body")
    if len(body) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="image exceeds 5 MiB")
    try:
        with Image.open(io.BytesIO(body)) as decoded:
            if decoded.format not in {"JPEG", "PNG"}:
                raise HTTPException(status_code=400, detail="unsupported image format")
            decoded.load()
            image = decoded.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="unable to decode image") from exc

    if _queue is None:
        # ASGI lifespan normally creates it; this keeps direct endpoint tests usable.
        await _startup()
    assert _queue is not None
    future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
    await _queue.put(_Job(image=image, model_name=model_name, future=future))
    try:
        response = await future
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"inference failed: {exc}") from exc
    return JSONResponse(response)
