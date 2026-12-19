"""Visual-servoing robot controller demo consuming ATLAS WS /ws/telemetry.

Connects to an active ATLAS backend and computes differential-drive velocity
commands (linear_x, angular_z) to track and follow a target object class or
ByteTrack track_id.

Usage:
    python examples/robot_follower.py --target person
    python examples/robot_follower.py --url ws://127.0.0.1:8000/ws/telemetry --target cup --frame-width 640 --frame-height 480
"""

from __future__ import annotations

import argparse
import asyncio
import json
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

import websockets


@dataclass(frozen=True)
class RobotCommand:
    """Normalized differential-drive command ready for a motor driver or ROS 2 cmd_vel."""

    state: str  # FOLLOW | ALIGN | HOLD | SEARCH
    linear_x: float  # [-1.0, 1.0] m/s normalized forward/back
    angular_z: float  # [-1.0, 1.0] rad/s normalized left(+)/right(-)
    target_track_id: Optional[int]
    target_class: Optional[str]
    err_x: float
    box_height_ratio: float


def compute_visual_servo_command(
    detections: List[Dict[str, Any]],
    frame_width: int,
    frame_height: int,
    target_class: str = "person",
    locked_track_id: Optional[int] = None,
    desired_height_ratio: float = 0.45,
    kp_angular: float = 1.2,
    kp_linear: float = 1.5,
    deadband_x: float = 0.08,
    deadband_h: float = 0.06,
) -> tuple[RobotCommand, Optional[int]]:
    """
    Compute proportional visual-servoing commands from ATLAS detections.

    - Horizontal centering error controls angular_z (turn left/right).
    - Bounding-box height ratio acts as a monocular range proxy for linear_x.
    """
    candidates = [
        d for d in detections if str(d.get("class_name", "")).lower() == target_class.lower()
    ]

    chosen: Optional[Dict[str, Any]] = None
    if locked_track_id is not None:
        chosen = next((d for d in candidates if d.get("track_id") == locked_track_id), None)

    if chosen is None and candidates:
        # Pick the largest (closest) matching object
        chosen = max(
            candidates,
            key=lambda d: max(0.0, d["box"][2] - d["box"][0]) * max(0.0, d["box"][3] - d["box"][1]),
        )

    if chosen is None:
        return (
            RobotCommand(
                state="SEARCH",
                linear_x=0.0,
                angular_z=0.0,
                target_track_id=None,
                target_class=None,
                err_x=0.0,
                box_height_ratio=0.0,
            ),
            None,
        )

    x1, y1, x2, y2 = [float(v) for v in chosen["box"]]
    cx = (x1 + x2) * 0.5
    box_h = max(1.0, y2 - y1)

    # Normalized horizontal error: -1 (far left) .. 0 (centered) .. +1 (far right)
    err_x = (cx - (frame_width * 0.5)) / max(1.0, frame_width * 0.5)
    height_ratio = box_h / max(1.0, float(frame_height))
    err_h = desired_height_ratio - height_ratio

    angular_z = 0.0 if abs(err_x) < deadband_x else max(-1.0, min(1.0, -kp_angular * err_x))
    linear_x = 0.0 if abs(err_h) < deadband_h else max(-0.6, min(0.8, kp_linear * err_h))

    if abs(angular_z) > 0.25 and abs(linear_x) < 0.1:
        state = "ALIGN"
    elif linear_x == 0.0 and angular_z == 0.0:
        state = "HOLD"
    else:
        state = "FOLLOW"

    next_tid = chosen.get("track_id")
    return (
        RobotCommand(
            state=state,
            linear_x=round(linear_x, 3),
            angular_z=round(angular_z, 3),
            target_track_id=int(next_tid) if next_tid is not None else None,
            target_class=str(chosen.get("class_name")),
            err_x=round(err_x, 3),
            box_height_ratio=round(height_ratio, 3),
        ),
        int(next_tid) if next_tid is not None else None,
    )


async def run_follower(
    url: str,
    target_class: str,
    frame_width: int,
    frame_height: int,
    token: str,
) -> None:
    ws_url = f"{url}?token={token}" if token else url
    locked_tid: Optional[int] = None
    print(f"Subscribing to {ws_url} (target='{target_class}')...")

    async with websockets.connect(ws_url) as ws:
        async for raw in ws:
            msg = json.loads(raw)
            if msg.get("type") != "telemetry":
                continue

            detections = msg.get("detections", [])
            cmd, locked_tid = compute_visual_servo_command(
                detections=detections,
                frame_width=frame_width,
                frame_height=frame_height,
                target_class=target_class,
                locked_track_id=locked_tid,
            )
            print(
                f"[frame={msg.get('frame_id'):>4}] state={cmd.state:<6} "
                f"track=#{str(cmd.target_track_id):<4} "
                f"linear_x={cmd.linear_x:+.3f} angular_z={cmd.angular_z:+.3f} "
                f"(err_x={cmd.err_x:+.3f}, h_ratio={cmd.box_height_ratio:.2f})"
            )


def main() -> None:
    parser = argparse.ArgumentParser(description="ATLAS Visual-Servoing Robot Controller")
    parser.add_argument("--url", default="ws://127.0.0.1:8000/ws/telemetry")
    parser.add_argument("--target", default="person", help="COCO class name to track")
    parser.add_argument("--frame-width", type=int, default=640)
    parser.add_argument("--frame-height", type=int, default=480)
    parser.add_argument("--token", default="", help="Optional ATLAS_TOKEN")
    args = parser.parse_args()

    try:
        asyncio.run(
            run_follower(
                url=args.url,
                target_class=args.target,
                frame_width=args.frame_width,
                frame_height=args.frame_height,
                token=args.token,
            )
        )
    except KeyboardInterrupt:
        print("\nStopped robot follower (motors halted).")


if __name__ == "__main__":
    main()
