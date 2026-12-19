"""Tests verifying per-session ByteTrack isolation across concurrent sessions."""

from __future__ import annotations

from typing import List, Optional, Sequence

import cv2
import numpy as np

from app.config import Settings
from app.vision.detector import RawDetection
from app.vision.pipeline import VisionPipeline


class MovingObjectDetector:
    """Produces a deterministic moving box across frames to exercise ByteTrack."""

    def __init__(self) -> None:
        self.requested_model = "yolo11n.pt"
        self.active_model_name = "yolo11n.pt"
        self.device = "cpu"
        self.use_fp16 = False
        self.is_loaded = True
        self.class_names = {0: "person"}
        self._shift = 0.0

    def load_and_warmup(self, model_name: Optional[str] = None) -> str:
        return self.active_model_name

    def detect(
        self,
        frame_bgr: np.ndarray,
        conf: float = 0.35,
        iou: float = 0.45,
        max_det: int = 100,
        classes: Optional[Sequence[str]] = None,
    ) -> List[RawDetection]:
        # Extract encoded x-offset from pixel [0, 0, 0] for deterministic per-session boxes
        x_base = float(frame_bgr[0, 0, 0]) * 2.0
        return [
            RawDetection(
                xyxy=np.array([50.0 + x_base, 50.0, 150.0 + x_base, 250.0], dtype=np.float32),
                conf=0.9,
                class_id=0,
                class_name="person",
            )
        ]


def _encode_frame_with_marker(marker: int) -> bytes:
    img = np.zeros((320, 480, 3), dtype=np.uint8)
    img[0, 0, 0] = marker
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


def test_tracker_sessions_are_completely_isolated() -> None:
    settings = Settings(sam_enabled=False)
    pipeline = VisionPipeline(
        settings=settings,
        detector=MovingObjectDetector(),  # type: ignore[arg-type]
    )

    session_a = pipeline.create_session()
    session_b = pipeline.create_session()

    # Advance session A by 5 frames
    a_ids = []
    for i in range(5):
        res_a = pipeline.process_frame(session_a, _encode_frame_with_marker(i))
        assert res_a.detections[0].track_id is not None
        a_ids.append(res_a.detections[0].track_id)

    # Track ID in session A should persist across smooth motion
    assert len(set(a_ids)) == 1

    # Session B starts fresh: resetting or running session A must not affect session B
    res_b1 = pipeline.process_frame(session_b, _encode_frame_with_marker(10))
    tid_b1 = res_b1.detections[0].track_id
    assert tid_b1 is not None

    # Clear session A and ensure session B continues tracking uninterrupted
    session_a.clear()
    res_b2 = pipeline.process_frame(session_b, _encode_frame_with_marker(11))
    assert res_b2.detections[0].track_id == tid_b1
    assert session_a.latest_frame_bgr is None
    assert session_b.latest_frame_bgr is not None

    session_b.clear()
