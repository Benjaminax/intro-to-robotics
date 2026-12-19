"""On-demand SAM2 segmentation with FP16 CUDA support and polygon/RLE encoding."""

from __future__ import annotations

import logging
import threading
from typing import List, Optional, Sequence, Tuple

import cv2
import numpy as np
import torch

from app.schemas import RLEMask, SegmentMaskData
from app.vision.detector import _fp16_predict_kwargs, _resolve_device

logger = logging.getLogger("atlas.vision.segmenter")


def mask_to_polygons(mask_bool: np.ndarray, epsilon_factor: float = 0.004) -> List[List[List[float]]]:
    """Convert a binary 2D mask into simplified exterior polygon contours."""
    mask_u8 = (mask_bool.astype(np.uint8)) * 255
    contours, _ = cv2.findContours(mask_u8, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    polygons: List[List[List[float]]] = []
    for contour in contours:
        if cv2.contourArea(contour) < 16.0:
            continue
        peri = cv2.arcLength(contour, True)
        approx = cv2.approxPolyDP(contour, max(1.0, epsilon_factor * peri), True)
        pts = approx.reshape(-1, 2)
        if len(pts) >= 3:
            polygons.append([[float(x), float(y)] for x, y in pts])
    return polygons


def mask_to_rle(mask_bool: np.ndarray) -> RLEMask:
    """Encode a 2D boolean mask into row-major run-length counts."""
    h, w = mask_bool.shape[:2]
    flat = mask_bool.astype(np.uint8).ravel()
    if flat.size == 0:
        return RLEMask(size=[h, w], counts=[])

    # Run-length encoding starting with count of 0s
    diffs = np.where(flat[1:] != flat[:-1])[0] + 1
    starts = np.concatenate(([0], diffs))
    ends = np.concatenate((diffs, [flat.size]))
    runs = (ends - starts).tolist()
    if flat[0] == 1:
        runs.insert(0, 0)
    return RLEMask(size=[int(h), int(w)], counts=[int(r) for r in runs])


class Sam2Segmenter:
    """Lazy-loaded, VRAM-safe SAM2 segmenter for tap-to-segment prompts."""

    def __init__(
        self,
        model_name: str = "sam2.1_t.pt",
        device: str = "auto",
        use_fp16: bool = True,
        enabled: bool = True,
    ) -> None:
        self.requested_model = model_name
        self.active_model_name = model_name
        self.device = _resolve_device(device)
        self.use_fp16 = bool(use_fp16 and self.device.startswith("cuda"))
        self.enabled = enabled
        self._lock = threading.Lock()
        self._model = None

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def ensure_loaded(self) -> str:
        """Load SAM2 model on first demand (with sam2_t.pt fallback)."""
        if not self.enabled:
            raise RuntimeError("SAM2 segmentation is disabled in server configuration.")
        if self._model is not None:
            return self.active_model_name

        from ultralytics import SAM

        with self._lock:
            if self._model is not None:
                return self.active_model_name

            candidates = [self.requested_model]
            if self.requested_model != "sam2_t.pt":
                candidates.append("sam2_t.pt")

            last_err: Optional[Exception] = None
            for candidate in candidates:
                try:
                    model = SAM(candidate)
                    if hasattr(model, "to"):
                        model.to(self.device)
                    # Warm up with small dummy frame + center point
                    dummy = np.zeros((256, 256, 3), dtype=np.uint8)
                    with torch.inference_mode():
                        model.predict(
                            source=dummy,
                            points=[[128, 128]],
                            labels=[1],
                            device=self.device,
                            verbose=False,
                            **_fp16_predict_kwargs(self.use_fp16),
                        )
                    if self.device.startswith("cuda"):
                        torch.cuda.synchronize()
                    self._model = model
                    self.active_model_name = candidate
                    logger.info(
                        "SAM2 ready: model=%s device=%s fp16=%s",
                        self.active_model_name,
                        self.device,
                        self.use_fp16,
                    )
                    return self.active_model_name
                except Exception as exc:
                    last_err = exc
                    logger.warning("Failed loading SAM2 candidate '%s': %s", candidate, exc)

            raise RuntimeError(f"Unable to load SAM2 model: {last_err}")

    def segment(
        self,
        frame_bgr: np.ndarray,
        bbox: Optional[Sequence[float]] = None,
        point: Optional[Sequence[float]] = None,
        include_rle: bool = False,
    ) -> SegmentMaskData:
        """Segment an object using bounding box and/or foreground point prompt."""
        self.ensure_loaded()
        assert self._model is not None

        h, w = frame_bgr.shape[:2]
        predict_kwargs: dict = {
            "source": frame_bgr,
            "device": self.device,
            "verbose": False,
            **_fp16_predict_kwargs(self.use_fp16),
        }
        if bbox is not None:
            x1, y1, x2, y2 = [float(v) for v in bbox]
            predict_kwargs["bboxes"] = [[
                max(0.0, min(float(w - 1), x1)),
                max(0.0, min(float(h - 1), y1)),
                max(0.0, min(float(w - 1), x2)),
                max(0.0, min(float(h - 1), y2)),
            ]]
        if point is not None and bbox is None:
            px, py = float(point[0]), float(point[1])
            predict_kwargs["points"] = [[
                max(0.0, min(float(w - 1), px)),
                max(0.0, min(float(h - 1), py)),
            ]]
            predict_kwargs["labels"] = [1]

        with self._lock:
            with torch.inference_mode():
                results = self._model.predict(**predict_kwargs)

        if not results or results[0].masks is None or len(results[0].masks.data) == 0:
            return SegmentMaskData(polygons=[], bbox=None, score=0.0, area_px=0)

        masks_tensor = results[0].masks.data  # (N, Hm, Wm)
        mask_np = masks_tensor[0].detach().cpu().numpy() > 0.5
        if mask_np.shape != (h, w):
            mask_np = cv2.resize(
                mask_np.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST
            ).astype(bool)

        score = 1.0
        if results[0].boxes is not None and results[0].boxes.conf is not None and len(results[0].boxes.conf) > 0:
            score = float(results[0].boxes.conf[0].detach().cpu().item())

        ys, xs = np.where(mask_np)
        out_bbox: Optional[List[float]] = None
        if len(xs) > 0 and len(ys) > 0:
            out_bbox = [float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())]

        polygons = mask_to_polygons(mask_np)
        rle = mask_to_rle(mask_np) if include_rle else None

        return SegmentMaskData(
            polygons=polygons,
            bbox=out_bbox,
            score=round(score, 4),
            area_px=int(mask_np.sum()),
            rle=rle,
        )
