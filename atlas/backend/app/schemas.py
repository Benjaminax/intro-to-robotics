"""Pydantic schemas for REST endpoints and WebSocket messages."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field, model_validator


class DetectionItem(BaseModel):
    """Single detected and optionally tracked object."""

    track_id: Optional[int] = None
    class_id: int
    class_name: str
    conf: float = Field(ge=0.0, le=1.0)
    box: List[float] = Field(min_length=4, max_length=4)  # [x1, y1, x2, y2]
    keypoints: Optional[List[List[float]]] = None  # [[x, y, conf], ...] for pose models


class SceneSummary(BaseModel):
    """Per-class counts and total count for the current frame."""

    counts: Dict[str, int] = Field(default_factory=dict)
    total: int = 0


class StageTimings(BaseModel):
    """Per-stage processing latency in milliseconds."""

    decode_ms: float = 0.0
    detect_ms: float = 0.0
    track_ms: float = 0.0
    segment_ms: float = 0.0
    serialize_ms: float = 0.0


class RLEMask(BaseModel):
    """Uncompressed row-major run-length encoding for compact mask transport."""

    size: List[int] = Field(min_length=2, max_length=2)  # [height, width]
    counts: List[int] = Field(default_factory=list)


class SegmentMaskData(BaseModel):
    """Segmentation output containing polygon contours and optional RLE."""

    polygons: List[List[List[float]]] = Field(default_factory=list)
    bbox: Optional[List[float]] = None
    score: float = 0.0
    area_px: int = 0
    rle: Optional[RLEMask] = None


class FrameResultMessage(BaseModel):
    """Server-to-client detection + tracking + optional tracked-mask result."""

    type: Literal["frame_result"] = "frame_result"
    frame_id: int
    server_ms: float
    width: int
    height: int
    detections: List[DetectionItem] = Field(default_factory=list)
    scene: SceneSummary = Field(default_factory=SceneSummary)
    timings: StageTimings = Field(default_factory=StageTimings)
    active_mask: Optional[SegmentMaskData] = None
    active_mask_track_id: Optional[int] = None


class SegmentRequest(BaseModel):
    """Client-to-server request to segment a tracked object or point via SAM2."""

    type: Literal["segment"] = "segment"
    frame_id: Optional[int] = None
    track_id: Optional[int] = None
    point: Optional[List[float]] = Field(default=None, min_length=2, max_length=2)
    track_across_frames: bool = True

    @model_validator(mode="after")
    def _validate_target(self) -> "SegmentRequest":
        if self.track_id is None and self.point is None:
            raise ValueError("Either track_id or point must be provided for segmentation")
        return self


class ClearMaskRequest(BaseModel):
    """Client-to-server request to stop persistent SAM2 mask tracking."""

    type: Literal["clear_mask"] = "clear_mask"


class SegmentResultMessage(BaseModel):
    """Server-to-client segmentation response."""

    type: Literal["segment_result"] = "segment_result"
    frame_id: int
    track_id: Optional[int] = None
    point: Optional[List[float]] = None
    width: int
    height: int
    server_ms: float
    mask: SegmentMaskData
    tracking_locked: bool = False


class SessionSettingsUpdate(BaseModel):
    """Client-to-server per-session settings update over WebSocket."""

    type: Literal["settings"] = "settings"
    conf: Optional[float] = Field(default=None, ge=0.01, le=0.99)
    iou: Optional[float] = Field(default=None, ge=0.05, le=0.99)
    classes: Optional[List[str]] = None
    tracking_enabled: Optional[bool] = None
    masks_enabled: Optional[bool] = None
    mask_tracking: Optional[bool] = None
    model: Optional[str] = None


class SettingsAckMessage(BaseModel):
    """Server acknowledgement of applied session settings."""

    type: Literal["settings_ack"] = "settings_ack"
    conf: float
    iou: float
    classes: Optional[List[str]] = None
    tracking_enabled: bool
    masks_enabled: bool
    mask_tracking: bool = True
    model: str


class PingMessage(BaseModel):
    """Keepalive ping from client."""

    type: Literal["ping"] = "ping"
    ts: Optional[float] = None


class PongMessage(BaseModel):
    """Keepalive pong response."""

    type: Literal["pong"] = "pong"
    ts: Optional[float] = None


class ErrorMessage(BaseModel):
    """Structured error pushed to client over WebSocket."""

    type: Literal["error"] = "error"
    code: str
    message: str


class HealthResponse(BaseModel):
    """Response schema for GET /health."""

    status: str
    device: str
    cuda_available: bool
    gpu_name: Optional[str] = None
    vram_total_mb: Optional[float] = None
    vram_allocated_mb: Optional[float] = None
    vram_reserved_mb: Optional[float] = None
    fp16: bool
    yolo_model: str
    yolo_requested_model: str
    sam_model: str
    sam_enabled: bool
    sam_loaded: bool
    versions: Dict[str, str]


class ConfigResponse(BaseModel):
    """Response schema for GET /config."""

    yolo_model: str
    available_yolo_models: List[str]
    sam_model: str
    sam_enabled: bool
    conf_threshold: float
    iou_threshold: float
    max_detections: int
    auth_required: bool
    class_names: List[str]
