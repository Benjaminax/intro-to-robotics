"""Unit tests for VisionPipeline, FastAPI endpoints, and WebSocket stream protocol."""

from __future__ import annotations

from typing import List, Optional, Sequence

import cv2
import numpy as np
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.schemas import SegmentMaskData, SegmentRequest
from app.vision.detector import RawDetection
from app.vision.pipeline import VisionPipeline


class FakeDetector:
    """Deterministic fake YOLO detector for fast unit tests without GPU weights."""

    def __init__(self) -> None:
        self.requested_model = "yolo26n.pt"
        self.active_model_name = "yolo26n.pt"
        self.device = "cpu"
        self.use_fp16 = False
        self.is_loaded = False
        self.class_names = {0: "person", 39: "bottle", 41: "cup"}

    def load_and_warmup(self, model_name: Optional[str] = None) -> str:
        if model_name:
            self.active_model_name = model_name
        self.is_loaded = True
        return self.active_model_name

    def detect(
        self,
        frame_bgr: np.ndarray,
        conf: float = 0.35,
        iou: float = 0.45,
        max_det: int = 100,
        classes: Optional[Sequence[str]] = None,
    ) -> List[RawDetection]:
        dets = [
            RawDetection(
                xyxy=np.array([60.0, 40.0, 220.0, 340.0], dtype=np.float32),
                conf=0.91,
                class_id=0,
                class_name="person",
            ),
            RawDetection(
                xyxy=np.array([300.0, 180.0, 360.0, 290.0], dtype=np.float32),
                conf=0.82,
                class_id=41,
                class_name="cup",
            ),
        ]
        if classes:
            allowed = {c.lower() for c in classes}
            dets = [d for d in dets if d.class_name.lower() in allowed]
        return [d for d in dets if d.conf >= conf][:max_det]


class FakeSegmenter:
    """Deterministic fake SAM2 segmenter."""

    def __init__(self) -> None:
        self.requested_model = "sam2.1_t.pt"
        self.active_model_name = "sam2.1_t.pt"
        self.is_loaded = False

    def segment(
        self,
        frame_bgr: np.ndarray,
        bbox: Optional[Sequence[float]] = None,
        point: Optional[Sequence[float]] = None,
    ) -> SegmentMaskData:
        self.is_loaded = True
        box = [float(v) for v in bbox] if bbox else [10.0, 10.0, 100.0, 100.0]
        return SegmentMaskData(
            polygons=[
                [
                    [box[0], box[1]],
                    [box[2], box[1]],
                    [box[2], box[3]],
                    [box[0], box[3]],
                ]
            ],
            bbox=box,
            score=0.96,
            area_px=5000,
        )


def _make_jpeg(width: int = 640, height: int = 480) -> bytes:
    img = np.zeros((height, width, 3), dtype=np.uint8)
    cv2.rectangle(img, (60, 40), (220, 340), (255, 255, 255), -1)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


def test_pipeline_process_and_segment() -> None:
    settings = Settings(token="", sam_enabled=True)
    pipeline = VisionPipeline(
        settings=settings,
        detector=FakeDetector(),  # type: ignore[arg-type]
        segmenter=FakeSegmenter(),  # type: ignore[arg-type]
    )
    pipeline.startup()
    session = pipeline.create_session()
    jpeg = _make_jpeg()

    res = pipeline.process_frame(session, jpeg)
    assert res.frame_id == 1
    assert res.width == 640
    assert res.height == 480
    assert res.scene.total == 2
    assert res.scene.counts == {"person": 1, "cup": 1}

    tid = res.detections[0].track_id
    seg = pipeline.segment_latest(session, SegmentRequest(frame_id=1, track_id=tid))
    assert seg.track_id == tid
    assert seg.mask.score == 0.96
    assert len(seg.mask.polygons) == 1

    session.clear()
    assert session.latest_frame_bgr is None


def test_ws_stream_auth_and_end_to_end() -> None:
    settings = Settings(token="secret123", sam_enabled=True)
    pipeline = VisionPipeline(
        settings=settings,
        detector=FakeDetector(),  # type: ignore[arg-type]
        segmenter=FakeSegmenter(),  # type: ignore[arg-type]
    )
    app = create_app(settings_override=settings, pipeline_override=pipeline)

    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"

        cfg = client.get("/config")
        assert cfg.status_code == 200
        assert cfg.json()["auth_required"] is True

        # Unauthorized WS rejected with error + close code 4401
        with client.websocket_connect("/ws/stream") as ws:
            err = ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "unauthorized"

        # Authorized WS processes JPEG + settings + segment + ping
        with client.websocket_connect("/ws/stream?token=secret123") as ws:
            ws.send_json({"type": "ping", "ts": 12345})
            pong = ws.receive_json()
            assert pong == {"type": "pong", "ts": 12345.0}

            ws.send_bytes(_make_jpeg())
            frame_res = ws.receive_json()
            assert frame_res["type"] == "frame_result"
            assert frame_res["scene"]["total"] == 2

            ws.send_json({"type": "settings", "classes": ["cup"], "conf": 0.5})
            ack = ws.receive_json()
            assert ack["type"] == "settings_ack"
            assert ack["classes"] == ["cup"]

            ws.send_bytes(_make_jpeg())
            filtered_res = ws.receive_json()
            assert filtered_res["scene"]["counts"] == {"cup": 1}

            ws.send_json({"type": "segment", "point": [320, 220]})
            seg_res = ws.receive_json()
            assert seg_res["type"] == "segment_result"
            assert seg_res["mask"]["score"] == 0.96
