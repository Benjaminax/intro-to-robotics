"""Vision pipeline orchestrating decode, YOLO detection/pose, ByteTrack, and persistent SAM2."""

from __future__ import annotations

import logging
import threading
import time
import uuid
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

import cv2
import numpy as np

from app.config import Settings
from app.schemas import (
    DetectionItem,
    FrameResultMessage,
    SceneSummary,
    SegmentMaskData,
    SegmentRequest,
    SegmentResultMessage,
    SessionSettingsUpdate,
    StageTimings,
)
from app.vision.detector import RawDetection, YoloDetector
from app.vision.segmenter import Sam2Segmenter
from app.vision.tracker import SessionTracker, TrackedDetection

logger = logging.getLogger("atlas.vision.pipeline")


@dataclass
class SessionConfig:
    """Mutable per-WebSocket-session inference configuration."""

    conf: float
    iou: float
    classes: Optional[List[str]] = None
    tracking_enabled: bool = True
    masks_enabled: bool = True
    mask_tracking: bool = True
    model: str = "yolo26n.pt"


@dataclass
class VisionSession:
    """Isolated state for a single WebSocket client connection."""

    session_id: str
    config: SessionConfig
    tracker: SessionTracker
    lock: threading.Lock = field(default_factory=threading.Lock)
    frame_counter: int = 0
    latest_frame_id: int = 0
    latest_frame_bgr: Optional[np.ndarray] = None
    latest_detections: List[DetectionItem] = field(default_factory=list)
    tracked_mask_id: Optional[int] = None
    tracked_mask_data: Optional[SegmentMaskData] = None
    tracked_mask_misses: int = 0

    def clear_mask(self) -> None:
        with self.lock:
            self.tracked_mask_id = None
            self.tracked_mask_data = None
            self.tracked_mask_misses = 0

    def clear(self) -> None:
        """Release cached frame memory and reset tracker state on disconnect."""
        with self.lock:
            self.latest_frame_bgr = None
            self.latest_detections = []
            self.tracked_mask_id = None
            self.tracked_mask_data = None
            self.tracked_mask_misses = 0
            self.tracker.reset()


def _untracked_to_items(raw: List[RawDetection]) -> List[DetectionItem]:
    return [
        DetectionItem(
            track_id=None,
            class_id=d.class_id,
            class_name=d.class_name,
            conf=round(min(1.0, max(0.0, d.conf)), 4),
            box=[round(float(v), 1) for v in d.xyxy.tolist()],
            keypoints=d.keypoints,
        )
        for d in raw
    ]


def _tracked_to_items(tracked: List[TrackedDetection]) -> List[DetectionItem]:
    return [
        DetectionItem(
            track_id=t.track_id,
            class_id=t.class_id,
            class_name=t.class_name,
            conf=t.conf,
            box=t.box,
            keypoints=t.keypoints,
        )
        for t in tracked
    ]


def build_scene_summary(detections: List[DetectionItem]) -> SceneSummary:
    counts = dict(Counter(det.class_name for det in detections))
    return SceneSummary(counts=counts, total=len(detections))


class VisionPipeline:
    """Coordinates shared GPU models with isolated per-session trackers and frame caches."""

    def __init__(
        self,
        settings: Settings,
        detector: Optional[YoloDetector] = None,
        segmenter: Optional[Sam2Segmenter] = None,
    ) -> None:
        self.settings = settings
        self.detector = detector or YoloDetector(
            model_name=settings.yolo_model,
            device=settings.device,
            use_fp16=settings.use_fp16,
        )
        self.segmenter = segmenter or Sam2Segmenter(
            model_name=settings.sam_model,
            device=settings.device,
            use_fp16=settings.use_fp16,
            enabled=settings.sam_enabled,
        )

    def startup(self) -> None:
        """Warm up primary YOLO detector at application startup."""
        self.detector.load_and_warmup(self.settings.yolo_model)

    def create_session(self) -> VisionSession:
        """Create an isolated session with its own ByteTrack instance."""
        session_id = uuid.uuid4().hex[:12]
        cfg = SessionConfig(
            conf=self.settings.conf_threshold,
            iou=self.settings.iou_threshold,
            classes=None,
            tracking_enabled=True,
            masks_enabled=self.settings.sam_enabled,
            mask_tracking=True,
            model=self.detector.active_model_name,
        )
        tracker = SessionTracker(
            track_high_thresh=max(0.2, cfg.conf),
            new_track_thresh=min(0.85, max(0.3, cfg.conf + 0.1)),
        )
        return VisionSession(session_id=session_id, config=cfg, tracker=tracker)

    def update_session_settings(
        self, session: VisionSession, update: SessionSettingsUpdate
    ) -> SessionConfig:
        """Apply client-requested settings to a session (including optional model switch)."""
        if update.model and update.model != self.detector.active_model_name:
            logger.info(
                "Session %s requested YOLO model switch: %s -> %s",
                session.session_id,
                self.detector.active_model_name,
                update.model,
            )
            loaded = self.detector.load_and_warmup(update.model)
            session.config.model = loaded

        with session.lock:
            if update.conf is not None:
                session.config.conf = float(update.conf)
            if update.iou is not None:
                session.config.iou = float(update.iou)
            if update.classes is not None:
                cleaned = [c.strip() for c in update.classes if c.strip()]
                session.config.classes = cleaned if cleaned else None
            if update.tracking_enabled is not None:
                was_enabled = session.config.tracking_enabled
                session.config.tracking_enabled = bool(update.tracking_enabled)
                if was_enabled and not session.config.tracking_enabled:
                    session.tracker.reset()
                    session.tracked_mask_id = None
                    session.tracked_mask_data = None
            if update.masks_enabled is not None:
                session.config.masks_enabled = bool(update.masks_enabled)
                if not session.config.masks_enabled:
                    session.tracked_mask_id = None
                    session.tracked_mask_data = None
            if update.mask_tracking is not None:
                session.config.mask_tracking = bool(update.mask_tracking)
                if not session.config.mask_tracking:
                    session.tracked_mask_id = None
                    session.tracked_mask_data = None
            session.config.model = self.detector.active_model_name
            return SessionConfig(
                conf=session.config.conf,
                iou=session.config.iou,
                classes=list(session.config.classes) if session.config.classes else None,
                tracking_enabled=session.config.tracking_enabled,
                masks_enabled=session.config.masks_enabled,
                mask_tracking=session.config.mask_tracking,
                model=session.config.model,
            )

    def process_frame(self, session: VisionSession, jpeg_bytes: bytes) -> FrameResultMessage:
        """Decode JPEG bytes, detect with YOLO, track with ByteTrack, and optionally refresh SAM2."""
        t_start = time.perf_counter()

        # 1. Decode JPEG
        t_dec0 = time.perf_counter()
        arr = np.frombuffer(jpeg_bytes, dtype=np.uint8)
        frame_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame_bgr is None:
            raise ValueError("Failed to decode JPEG frame")
        t_dec1 = time.perf_counter()

        height, width = frame_bgr.shape[:2]

        with session.lock:
            session.frame_counter += 1
            frame_id = session.frame_counter
            cfg = SessionConfig(
                conf=session.config.conf,
                iou=session.config.iou,
                classes=list(session.config.classes) if session.config.classes else None,
                tracking_enabled=session.config.tracking_enabled,
                masks_enabled=session.config.masks_enabled,
                mask_tracking=session.config.mask_tracking,
                model=session.config.model,
            )
            tracked_mask_id = session.tracked_mask_id
            cached_mask_data = session.tracked_mask_data

        if self.settings.debug_save_frames:
            out_dir = Path(self.settings.debug_frame_dir)
            out_dir.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(out_dir / f"{session.session_id}_{frame_id}.jpg"), frame_bgr)

        # 2. YOLO Detection / Pose
        t_det0 = time.perf_counter()
        raw_detections = self.detector.detect(
            frame_bgr=frame_bgr,
            conf=cfg.conf,
            iou=cfg.iou,
            max_det=self.settings.max_detections,
            classes=cfg.classes,
        )
        t_det1 = time.perf_counter()

        # 3. ByteTrack (per-session)
        t_trk0 = time.perf_counter()
        if cfg.tracking_enabled:
            tracked = session.tracker.update(
                detections=raw_detections,
                frame_bgr=frame_bgr,
                class_names=self.detector.class_names,
            )
            items = _tracked_to_items(tracked)
            if not items and raw_detections:
                items = _untracked_to_items(raw_detections)
        else:
            items = _untracked_to_items(raw_detections)
        t_trk1 = time.perf_counter()

        # 4. Optional Persistent SAM2 Mask Tracking (throttled every N frames)
        t_seg0 = time.perf_counter()
        active_mask: Optional[SegmentMaskData] = None
        active_mask_tid: Optional[int] = None

        if (
            tracked_mask_id is not None
            and cfg.masks_enabled
            and cfg.mask_tracking
            and self.settings.sam_enabled
        ):
            target_det = next((d for d in items if d.track_id == tracked_mask_id), None)
            if target_det is not None:
                with session.lock:
                    session.tracked_mask_misses = 0
                if frame_id % self.settings.sam_track_interval == 0 or cached_mask_data is None:
                    try:
                        refreshed = self.segmenter.segment(
                            frame_bgr=frame_bgr,
                            bbox=target_det.box,
                        )
                        with session.lock:
                            session.tracked_mask_data = refreshed
                        active_mask = refreshed
                    except Exception as exc:
                        logger.warning("Persistent SAM2 update failed: %s", exc)
                        active_mask = cached_mask_data
                else:
                    active_mask = cached_mask_data
                active_mask_tid = tracked_mask_id
            else:
                with session.lock:
                    session.tracked_mask_misses += 1
                    if session.tracked_mask_misses > 15:
                        session.tracked_mask_id = None
                        session.tracked_mask_data = None
                        session.tracked_mask_misses = 0
                    else:
                        active_mask = session.tracked_mask_data
                        active_mask_tid = session.tracked_mask_id
        t_seg1 = time.perf_counter()

        # 5. Cache latest frame only (replaces previous reference -> zero memory growth)
        t_ser0 = time.perf_counter()
        with session.lock:
            session.latest_frame_id = frame_id
            session.latest_frame_bgr = frame_bgr
            session.latest_detections = items

        scene = build_scene_summary(items)
        t_ser1 = time.perf_counter()

        decode_ms = (t_dec1 - t_dec0) * 1000.0
        detect_ms = (t_det1 - t_det0) * 1000.0
        track_ms = (t_trk1 - t_trk0) * 1000.0
        segment_ms = (t_seg1 - t_seg0) * 1000.0
        serialize_ms = (t_ser1 - t_ser0) * 1000.0
        total_ms = (t_ser1 - t_start) * 1000.0

        return FrameResultMessage(
            frame_id=frame_id,
            server_ms=round(total_ms, 2),
            width=width,
            height=height,
            detections=items,
            scene=scene,
            timings=StageTimings(
                decode_ms=round(decode_ms, 2),
                detect_ms=round(detect_ms, 2),
                track_ms=round(track_ms, 2),
                segment_ms=round(segment_ms, 2),
                serialize_ms=round(serialize_ms, 2),
            ),
            active_mask=active_mask,
            active_mask_track_id=active_mask_tid,
        )

    def segment_latest(
        self, session: VisionSession, req: SegmentRequest
    ) -> SegmentResultMessage:
        """Run on-demand SAM2 segmentation on the session's cached latest frame."""
        t0 = time.perf_counter()
        with session.lock:
            frame_bgr = session.latest_frame_bgr
            frame_id = session.latest_frame_id
            detections = list(session.latest_detections)
            masks_enabled = session.config.masks_enabled
            mask_tracking = session.config.mask_tracking

        if not masks_enabled or not self.settings.sam_enabled:
            raise RuntimeError("Masks are disabled for this session.")
        if frame_bgr is None:
            raise ValueError("No cached frame available yet for segmentation.")

        bbox: Optional[List[float]] = None
        if req.track_id is not None:
            for det in detections:
                if det.track_id == req.track_id:
                    bbox = det.box
                    break

        if bbox is None and req.point is None:
            raise ValueError(f"Track ID {req.track_id} not found and no fallback point provided.")

        mask_data: SegmentMaskData = self.segmenter.segment(
            frame_bgr=frame_bgr,
            bbox=bbox,
            point=req.point,
        )
        h, w = frame_bgr.shape[:2]
        elapsed_ms = (time.perf_counter() - t0) * 1000.0

        tracking_locked = False
        if req.track_id is not None and req.track_across_frames and mask_tracking:
            with session.lock:
                session.tracked_mask_id = req.track_id
                session.tracked_mask_data = mask_data
                session.tracked_mask_misses = 0
            tracking_locked = True
        else:
            session.clear_mask()

        return SegmentResultMessage(
            frame_id=req.frame_id or frame_id,
            track_id=req.track_id,
            point=req.point,
            width=w,
            height=h,
            server_ms=round(elapsed_ms, 2),
            mask=mask_data,
            tracking_locked=tracking_locked,
        )
