"""WebSocket load & latency benchmark script for ATLAS Visual Intelligence.

Streams either a sample video file (--video) or synthetic moving-object frames
to /ws/stream and prints p50 / p95 / p99 round-trip and server inference stats.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import time
from typing import List, Optional

import cv2
import numpy as np
import websockets


def _generate_synthetic_jpeg(frame_idx: int, width: int, height: int) -> bytes:
    img = np.full((height, width, 3), 24, dtype=np.uint8)
    x = int((frame_idx * 12) % max(1, width - 140))
    y = int(height * 0.25)
    cv2.rectangle(img, (x, y), (x + 120, y + 180), (60, 190, 250), -1)
    cv2.circle(img, (width // 2, height // 2), 45, (80, 220, 120), -1)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 60])
    if not ok:
        raise RuntimeError("Failed to encode synthetic frame")
    return buf.tobytes()


def _load_video_frames(video_path: str, max_frames: int, max_side: int) -> List[bytes]:
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video file: {video_path}")
    frames: List[bytes] = []
    try:
        while len(frames) < max_frames:
            ok, frame = cap.read()
            if not ok:
                break
            h, w = frame.shape[:2]
            scale = min(1.0, float(max_side) / float(max(h, w)))
            if scale < 1.0:
                frame = cv2.resize(frame, (int(w * scale), int(h * scale)))
            ok_enc, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 60])
            if ok_enc:
                frames.append(buf.tobytes())
    finally:
        cap.release()
    if not frames:
        raise RuntimeError(f"No frames decoded from {video_path}")
    return frames


def _percentile(sorted_vals: List[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, int(round((pct / 100.0) * (len(sorted_vals) - 1))))
    return sorted_vals[idx]


async def run_load_test(
    url: str,
    num_frames: int,
    fps: float,
    video_path: Optional[str],
    max_side: int,
    token: str,
    segment_every: int,
) -> None:
    ws_url = url
    if token:
        sep = "&" if "?" in ws_url else "?"
        ws_url = f"{ws_url}{sep}token={token}"

    video_frames = _load_video_frames(video_path, num_frames, max_side) if video_path else None
    rtts_ms: List[float] = []
    server_ms_list: List[float] = []
    seg_ms_list: List[float] = []

    print(f"Connecting to {ws_url} ({num_frames} frames @ {fps:.1f} FPS)...")
    t_all_start = time.perf_counter()

    async with websockets.connect(ws_url, max_size=8 * 1024 * 1024) as ws:
        interval = 1.0 / max(1.0, fps)
        for idx in range(num_frames):
            t_loop = time.perf_counter()
            if video_frames is not None:
                payload = video_frames[idx % len(video_frames)]
            else:
                payload = _generate_synthetic_jpeg(idx, max_side, int(max_side * 0.75))

            t0 = time.perf_counter()
            await ws.send(payload)
            raw = await ws.recv()
            rtt = (time.perf_counter() - t0) * 1000.0
            msg = json.loads(raw)

            if msg.get("type") == "frame_result":
                rtts_ms.append(rtt)
                server_ms_list.append(float(msg.get("server_ms", 0.0)))
            elif msg.get("type") == "error":
                print(f"[Frame {idx}] Server error: {msg}")

            if segment_every > 0 and (idx + 1) % segment_every == 0:
                t_seg0 = time.perf_counter()
                await ws.send(json.dumps({"type": "segment", "point": [max_side // 2, max_side // 3]}))
                seg_raw = await ws.recv()
                seg_msg = json.loads(seg_raw)
                if seg_msg.get("type") == "segment_result":
                    seg_ms_list.append((time.perf_counter() - t_seg0) * 1000.0)

            elapsed = time.perf_counter() - t_loop
            if elapsed < interval:
                await asyncio.sleep(interval - elapsed)

    total_sec = time.perf_counter() - t_all_start
    rtts_sorted = sorted(rtts_ms)
    srv_sorted = sorted(server_ms_list)

    print("\n=== ATLAS Load Test Results ===")
    print(f"Frames completed : {len(rtts_ms)}/{num_frames}")
    print(f"Total duration   : {total_sec:.2f} s ({len(rtts_ms) / max(0.001, total_sec):.1f} FPS)")
    if rtts_sorted:
        print(
            f"RTT latency (ms) : mean={statistics.mean(rtts_sorted):.1f} | "
            f"p50={_percentile(rtts_sorted, 50):.1f} | "
            f"p95={_percentile(rtts_sorted, 95):.1f} | "
            f"p99={_percentile(rtts_sorted, 99):.1f} | max={max(rtts_sorted):.1f}"
        )
    if srv_sorted:
        print(
            f"Server GPU (ms)  : mean={statistics.mean(srv_sorted):.1f} | "
            f"p50={_percentile(srv_sorted, 50):.1f} | "
            f"p95={_percentile(srv_sorted, 95):.1f} | max={max(srv_sorted):.1f}"
        )
    if seg_ms_list:
        print(
            f"SAM2 segment(ms) : count={len(seg_ms_list)} | "
            f"mean={statistics.mean(seg_ms_list):.1f} | max={max(seg_ms_list):.1f}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="ATLAS WebSocket Load Test")
    parser.add_argument("--url", default="ws://127.0.0.1:8000/ws/stream", help="WebSocket URL")
    parser.add_argument("--frames", type=int, default=60, help="Number of frames to stream")
    parser.add_argument("--fps", type=float, default=12.0, help="Target send FPS")
    parser.add_argument("--video", default=None, help="Optional path to a sample video file")
    parser.add_argument("--max-side", type=int, default=640, help="Longest frame dimension")
    parser.add_argument("--token", default="", help="Optional ATLAS_TOKEN")
    parser.add_argument("--segment-every", type=int, default=0, help="Trigger SAM2 every N frames")
    args = parser.parse_args()

    asyncio.run(
        run_load_test(
            url=args.url,
            num_frames=args.frames,
            fps=args.fps,
            video_path=args.video,
            max_side=args.max_side,
            token=args.token,
            segment_every=args.segment_every,
        )
    )


if __name__ == "__main__":
    main()
