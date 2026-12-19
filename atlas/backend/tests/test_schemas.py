"""Unit tests for Pydantic schemas and settings parsing."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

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


def test_frame_result_schema_valid() -> None:
    msg = FrameResultMessage(
        frame_id=7,
        server_ms=14.2,
        width=640,
        height=480,
        detections=[
            DetectionItem(
                track_id=1,
                class_id=0,
                class_name="person",
                conf=0.92,
                box=[10.0, 20.0, 200.0, 400.0],
            )
        ],
        scene=SceneSummary(counts={"person": 1}, total=1),
        timings=StageTimings(decode_ms=1.5, detect_ms=9.8, track_ms=1.2, serialize_ms=0.4),
    )
    payload = msg.model_dump()
    assert payload["type"] == "frame_result"
    assert payload["frame_id"] == 7
    assert payload["scene"]["total"] == 1
    assert payload["detections"][0]["track_id"] == 1


def test_segment_request_requires_track_id_or_point() -> None:
    with pytest.raises(ValidationError):
        SegmentRequest(frame_id=1)

    req_by_track = SegmentRequest(frame_id=1, track_id=4)
    assert req_by_track.track_id == 4

    req_by_point = SegmentRequest(frame_id=1, point=[120.0, 240.0])
    assert req_by_point.point == [120.0, 240.0]


def test_segment_result_schema() -> None:
    res = SegmentResultMessage(
        frame_id=3,
        track_id=2,
        point=[100.0, 100.0],
        width=640,
        height=480,
        server_ms=32.5,
        mask=SegmentMaskData(
            polygons=[[[10.0, 10.0], [50.0, 10.0], [50.0, 50.0]]],
            bbox=[10.0, 10.0, 50.0, 50.0],
            score=0.94,
            area_px=1600,
        ),
    )
    assert res.type == "segment_result"
    assert len(res.mask.polygons[0]) == 3


def test_settings_update_bounds() -> None:
    upd = SessionSettingsUpdate(conf=0.5, iou=0.4, classes=["person", "cup"])
    assert upd.conf == 0.5
    with pytest.raises(ValidationError):
        SessionSettingsUpdate(conf=1.5)


def test_config_cors_parsing() -> None:
    s1 = Settings(cors_origins="*")
    assert s1.parsed_cors_origins() == ["*"]
    s2 = Settings(cors_origins="https://a.example.com, https://b.example.com")
    assert s2.parsed_cors_origins() == ["https://a.example.com", "https://b.example.com"]
