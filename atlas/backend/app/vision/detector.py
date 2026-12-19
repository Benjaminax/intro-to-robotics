"""Ultralytics YOLO object & pose detector with CUDA/FP16, multi-aspect warmup, and TensorRT support."""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence

import numpy as np
import torch

logger = logging.getLogger("atlas.vision.detector")

SUPPORTED_YOLO_MODELS: List[str] = [
    "yolo26n.pt",
    "yolo26s.pt",
    "yolo26n-pose.pt",
    "yolo11n.pt",
    "yolo11s.pt",
    "yolo11n-pose.pt",
]


def discover_available_models() -> List[str]:
    """Return built-in YOLO models plus any exported TensorRT .engine files in backend dir."""
    backend_dir = Path(__file__).resolve().parents[2]
    engines = sorted(p.name for p in backend_dir.glob("*.engine"))
    seen = set()
    ordered: List[str] = []
    for name in [*engines, *SUPPORTED_YOLO_MODELS]:
        if name not in seen:
            seen.add(name)
            ordered.append(name)
    return ordered


@dataclass(frozen=True)
class RawDetection:
    """Single detection output from YOLO before tracking."""

    xyxy: np.ndarray  # shape (4,), float32
    conf: float
    class_id: int
    class_name: str
    keypoints: Optional[List[List[float]]] = None  # [[x, y, conf], ...]


def _resolve_device(requested: str) -> str:
    req = requested.strip().lower()
    if req in ("auto", "cuda", "gpu"):
        if torch.cuda.is_available():
            return "cuda:0"
        if req in ("cuda", "gpu"):
            logger.warning("CUDA requested (%s) but not available; falling back to CPU.", requested)
        else:
            logger.warning("CUDA not available; running YOLO inference on CPU.")
        return "cpu"
    if req.startswith("cuda:") and not torch.cuda.is_available():
        logger.warning("CUDA device %s requested but CUDA is unavailable; falling back to CPU.", req)
        return "cpu"
    return requested


def _fp16_predict_kwargs(use_fp16: bool) -> dict:
    """Return Ultralytics-version-compatible FP16 kwargs without deprecation spam."""
    if not use_fp16:
        return {}
    try:
        from ultralytics.cfg import DEFAULT_CFG

        if hasattr(DEFAULT_CFG, "quantize"):
            return {"quantize": 16}
    except Exception:
        pass
    return {"half": True}


def _fallback_model_name(requested_model: str) -> str:
    lower = requested_model.lower()
    if "pose" in lower:
        return "yolo11n-pose.pt"
    if "s" in lower and ("26s" in lower or "11s" in lower):
        return "yolo11s.pt"
    return "yolo11n.pt"


class YoloDetector:
    """Thread-safe wrapper around Ultralytics YOLO (.pt or TensorRT .engine)."""

    def __init__(
        self,
        model_name: str = "yolo26n.pt",
        device: str = "auto",
        use_fp16: bool = True,
    ) -> None:
        self.requested_model = model_name
        self.active_model_name = model_name
        self.device = _resolve_device(device)
        self.use_fp16 = bool(use_fp16 and self.device.startswith("cuda"))
        self._lock = threading.Lock()
        self._model = None
        self._class_names: Dict[int, str] = {}
        self._is_engine = False

    def load_and_warmup(self, model_name: Optional[str] = None) -> str:
        """Load YOLO weights (.pt or .engine) with fallback and multi-aspect warmup."""
        from ultralytics import YOLO

        target = model_name or self.requested_model
        with self._lock:
            loaded_name = target
            try:
                model, is_engine = self._instantiate_and_warmup(target, YOLO)
            except Exception as exc:
                fallback = _fallback_model_name(target)
                if fallback == target:
                    raise
                logger.warning(
                    "Failed to load YOLO model '%s' (%s). Falling back to '%s'.",
                    target,
                    exc,
                    fallback,
                )
                loaded_name = fallback
                model, is_engine = self._instantiate_and_warmup(fallback, YOLO)

            if self._model is not None:
                del self._model
                if self.device.startswith("cuda"):
                    torch.cuda.empty_cache()

            self._model = model
            self._is_engine = is_engine
            self.active_model_name = loaded_name
            names = getattr(model, "names", {}) or {}
            self._class_names = {int(k): str(v) for k, v in names.items()}
            logger.info(
                "YOLO ready: model=%s engine=%s device=%s fp16=%s classes=%d",
                self.active_model_name,
                self._is_engine,
                self.device,
                self.use_fp16,
                len(self._class_names),
            )
            return self.active_model_name

    def _instantiate_and_warmup(self, model_name: str, yolo_cls: type) -> tuple[object, bool]:
        is_engine = model_name.lower().endswith(".engine")
        model = yolo_cls(model_name)
        if not is_engine and hasattr(model, "to"):
            model.to(self.device)

        # Warm up square + landscape + portrait phone frame shapes to eliminate frame-1 cuDNN stall
        warmup_shapes = [(640, 640)] if is_engine else [(640, 640), (480, 640), (640, 480)]
        for h, w in warmup_shapes:
            dummy = np.zeros((h, w, 3), dtype=np.uint8)
            model.predict(
                source=dummy,
                imgsz=640,
                conf=0.25,
                iou=0.45,
                device=self.device,
                verbose=False,
                **_fp16_predict_kwargs(self.use_fp16 and not is_engine),
            )

        if self.device.startswith("cuda"):
            torch.cuda.synchronize()
        return model, is_engine

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    @property
    def class_names(self) -> Dict[int, str]:
        return dict(self._class_names)

    def resolve_class_ids(self, allowed_classes: Optional[Sequence[str]]) -> Optional[List[int]]:
        """Map requested class names to integer class IDs, or None for all classes."""
        if not allowed_classes:
            return None
        normalized = {c.strip().lower() for c in allowed_classes if c.strip()}
        if not normalized:
            return None
        return [cid for cid, cname in self._class_names.items() if cname.lower() in normalized]

    def detect(
        self,
        frame_bgr: np.ndarray,
        conf: float = 0.35,
        iou: float = 0.45,
        max_det: int = 100,
        classes: Optional[Sequence[str]] = None,
    ) -> List[RawDetection]:
        """Run YOLO inference on a single BGR numpy image."""
        if self._model is None:
            raise RuntimeError("Detector model is not loaded. Call load_and_warmup() first.")

        class_ids = self.resolve_class_ids(classes)
        if classes is not None and len(classes) > 0 and class_ids is not None and len(class_ids) == 0:
            return []

        h, w = frame_bgr.shape[:2]
        imgsz = 640 if self._is_engine else max(320, min(1280, ((max(h, w) + 31) // 32) * 32))

        with self._lock:
            results = self._model.predict(
                source=frame_bgr,
                imgsz=imgsz,
                conf=conf,
                iou=iou,
                max_det=max_det,
                classes=class_ids,
                device=self.device,
                verbose=False,
                **_fp16_predict_kwargs(self.use_fp16 and not self._is_engine),
            )

        if not results:
            return []

        r0 = results[0]
        boxes = r0.boxes
        if boxes is None or len(boxes) == 0:
            return []

        xyxy_arr = boxes.xyxy.detach().cpu().numpy().astype(np.float32)
        conf_arr = boxes.conf.detach().cpu().numpy().astype(np.float32)
        cls_arr = boxes.cls.detach().cpu().numpy().astype(np.int32)

        kpts_arr = None
        if getattr(r0, "keypoints", None) is not None and r0.keypoints.data is not None:
            if len(r0.keypoints.data) == len(xyxy_arr):
                kpts_arr = r0.keypoints.data.detach().cpu().numpy().astype(np.float32)

        detections: List[RawDetection] = []
        for idx in range(len(xyxy_arr)):
            cid = int(cls_arr[idx])
            cname = self._class_names.get(cid, str(cid))
            kpts: Optional[List[List[float]]] = None
            if kpts_arr is not None:
                kpts = [
                    [round(float(kp[0]), 1), round(float(kp[1]), 1), round(float(kp[2]), 3)]
                    for kp in kpts_arr[idx]
                ]
            detections.append(
                RawDetection(
                    xyxy=xyxy_arr[idx],
                    conf=float(conf_arr[idx]),
                    class_id=cid,
                    class_name=cname,
                    keypoints=kpts,
                )
            )
        return detections
