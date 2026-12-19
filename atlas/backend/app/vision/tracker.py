"""Per-session isolated ByteTrack tracker."""

from __future__ import annotations

from dataclasses import dataclass
from types import SimpleNamespace
from typing import List, Optional

import numpy as np

from app.vision.detector import RawDetection


@dataclass(frozen=True)
class TrackedDetection:
    """Detection enriched with a session-scoped persistent track ID."""

    track_id: Optional[int]
    class_id: int
    class_name: str
    conf: float
    box: List[float]
    keypoints: Optional[List[List[float]]] = None


class _DetectionsAdapter:
    """Lightweight adapter matching Ultralytics BYTETracker.update() input interface."""

    def __init__(self, xywh: np.ndarray, conf: np.ndarray, cls: np.ndarray) -> None:
        self.xywh = xywh
        self.conf = conf
        self.cls = cls

    def __len__(self) -> int:
        return len(self.conf)

    def __getitem__(self, item: object) -> "_DetectionsAdapter":
        return _DetectionsAdapter(
            xywh=self.xywh[item],
            conf=self.conf[item],
            cls=self.cls[item],
        )


def _xyxy_to_xywh(xyxy: np.ndarray) -> np.ndarray:
    out = np.empty_like(xyxy, dtype=np.float32)
    out[:, 0] = (xyxy[:, 0] + xyxy[:, 2]) * 0.5
    out[:, 1] = (xyxy[:, 1] + xyxy[:, 3]) * 0.5
    out[:, 2] = np.maximum(1.0, xyxy[:, 2] - xyxy[:, 0])
    out[:, 3] = np.maximum(1.0, xyxy[:, 3] - xyxy[:, 1])
    return out


class SessionTracker:
    """
    Isolated ByteTrack tracker bound to a single WebSocket session.
    Two concurrent sessions never share track IDs or Kalman states.
    """

    def __init__(
        self,
        track_high_thresh: float = 0.35,
        track_low_thresh: float = 0.1,
        new_track_thresh: float = 0.45,
        track_buffer: int = 30,
        match_thresh: float = 0.8,
        fuse_score: bool = True,
        frame_rate: int = 15,
    ) -> None:
        from ultralytics.trackers.byte_tracker import BYTETracker

        args = SimpleNamespace(
            track_high_thresh=track_high_thresh,
            track_low_thresh=track_low_thresh,
            new_track_thresh=new_track_thresh,
            track_buffer=track_buffer,
            match_thresh=match_thresh,
            fuse_score=fuse_score,
        )
        try:
            self._tracker = BYTETracker(args)
        except TypeError:
            self._tracker = BYTETracker(args, frame_rate=frame_rate)

    def reset(self) -> None:
        """Reset all active tracks and ID counter for this session."""
        if hasattr(self._tracker, "reset"):
            self._tracker.reset()

    def update(
        self,
        detections: List[RawDetection],
        frame_bgr: np.ndarray,
        class_names: dict[int, str],
    ) -> List[TrackedDetection]:
        """Update ByteTrack state with current frame detections and return tracked objects."""
        if not detections:
            empty_adapter = _DetectionsAdapter(
                xywh=np.zeros((0, 4), dtype=np.float32),
                conf=np.zeros((0,), dtype=np.float32),
                cls=np.zeros((0,), dtype=np.float32),
            )
            self._tracker.update(empty_adapter, frame_bgr)
            return []

        xyxy = np.stack([d.xyxy for d in detections], axis=0).astype(np.float32)
        xywh = _xyxy_to_xywh(xyxy)
        conf = np.array([d.conf for d in detections], dtype=np.float32)
        cls = np.array([d.class_id for d in detections], dtype=np.float32)

        adapter = _DetectionsAdapter(xywh=xywh, conf=conf, cls=cls)
        tracks = self._tracker.update(adapter, frame_bgr)

        tracked: List[TrackedDetection] = []
        if tracks is None or len(tracks) == 0:
            return tracked

        # Ultralytics BYTETracker returns rows: [x1, y1, x2, y2, track_id, score, cls, idx]
        for row in tracks:
            x1, y1, x2, y2 = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            tid = int(row[4])
            score = float(row[5]) if len(row) > 5 else 0.0
            cid = int(row[6]) if len(row) > 6 else 0
            det_idx = int(row[7]) if len(row) > 7 else -1
            cname = class_names.get(cid, str(cid))
            kpts = (
                detections[det_idx].keypoints
                if 0 <= det_idx < len(detections)
                else None
            )
            tracked.append(
                TrackedDetection(
                    track_id=tid,
                    class_id=cid,
                    class_name=cname,
                    conf=round(min(1.0, max(0.0, score)), 4),
                    box=[round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                    keypoints=kpts,
                )
            )
        return tracked
