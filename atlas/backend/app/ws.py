"""WebSocket /ws/stream & /ws/telemetry endpoints with auth and latest-frame queue."""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Optional, Set, Tuple

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import Settings
from app.schemas import (
    ErrorMessage,
    PingMessage,
    PongMessage,
    SegmentRequest,
    SessionSettingsUpdate,
    SettingsAckMessage,
)
from app.vision.pipeline import VisionPipeline, VisionSession

logger = logging.getLogger("atlas.ws")

router = APIRouter()


class TelemetryHub:
    """Broadcasts lightweight JSON detection summaries to robotics/external subscribers."""

    def __init__(self) -> None:
        self._subscribers: Set[asyncio.Queue[str]] = set()

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=4)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        self._subscribers.discard(q)

    def publish(self, payload: str) -> None:
        for q in list(self._subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass


def _extract_ws_token(websocket: WebSocket) -> str:
    query_token = websocket.query_params.get("token", "").strip()
    if query_token:
        return query_token
    auth_header = websocket.headers.get("authorization", "").strip()
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return ""


def _is_authorized(expected_token: str, provided_token: str) -> bool:
    if not expected_token:
        return True
    return hmac.compare_digest(expected_token, provided_token)


@router.websocket("/ws/telemetry")
async def telemetry_endpoint(websocket: WebSocket) -> None:
    """
    Read-only WebSocket feed for robotics/automation scripts (e.g. ROS 2 bridge)
    streaming live JSON detections and scene counts from active camera sessions.
    """
    settings: Settings = websocket.app.state.settings
    hub: TelemetryHub = websocket.app.state.telemetry_hub

    await websocket.accept()
    if not _is_authorized(settings.token, _extract_ws_token(websocket)):
        await websocket.send_text(
            ErrorMessage(code="unauthorized", message="Invalid or missing ATLAS_TOKEN").model_dump_json()
        )
        await websocket.close(code=4401, reason="Unauthorized")
        return

    queue = hub.subscribe()
    try:
        while True:
            msg = await queue.get()
            await websocket.send_text(msg)
    except WebSocketDisconnect:
        pass
    finally:
        hub.unsubscribe(queue)


@router.websocket("/ws/stream")
async def stream_endpoint(websocket: WebSocket) -> None:
    """
    Bidirectional vision stream:
    - Binary messages: JPEG frame bytes -> queued in size-1 latest-frame slot -> JSON FrameResultMessage
    - Text messages: JSON 'segment', 'clear_mask', 'settings', or 'ping'
    """
    settings: Settings = websocket.app.state.settings
    pipeline: VisionPipeline = websocket.app.state.pipeline
    executor: ThreadPoolExecutor = websocket.app.state.executor
    hub: TelemetryHub = websocket.app.state.telemetry_hub

    await websocket.accept()

    provided = _extract_ws_token(websocket)
    if not _is_authorized(settings.token, provided):
        logger.warning("Rejected unauthorized WS connection from %s", websocket.client)
        err = ErrorMessage(code="unauthorized", message="Invalid or missing ATLAS_TOKEN")
        await websocket.send_text(err.model_dump_json())
        await websocket.close(code=4401, reason="Unauthorized")
        return

    session: VisionSession = pipeline.create_session()
    logger.info("WS session started: %s (client=%s)", session.session_id, websocket.client)

    latest_queue: asyncio.Queue[Optional[Tuple[int, bytes]]] = asyncio.Queue(maxsize=1)
    send_lock = asyncio.Lock()
    loop = asyncio.get_running_loop()
    seq = 0

    async def safe_send_text(payload: str) -> None:
        async with send_lock:
            await websocket.send_text(payload)

    async def inference_worker() -> None:
        try:
            while True:
                item = await latest_queue.get()
                if item is None:
                    break
                _, jpeg_bytes = item
                try:
                    result = await loop.run_in_executor(
                        executor, pipeline.process_frame, session, jpeg_bytes
                    )
                    serialized = result.model_dump_json()
                    await safe_send_text(serialized)
                    if hub._subscribers:
                        hub.publish(
                            json.dumps(
                                {
                                    "type": "telemetry",
                                    "session_id": session.session_id,
                                    "frame_id": result.frame_id,
                                    "server_ms": result.server_ms,
                                    "scene": result.scene.model_dump(),
                                    "detections": [d.model_dump() for d in result.detections],
                                }
                            )
                        )
                except ValueError as exc:
                    err = ErrorMessage(code="invalid_frame", message=str(exc))
                    await safe_send_text(err.model_dump_json())
                except Exception as exc:
                    logger.exception(
                        "Inference error in session %s: %s", session.session_id, exc
                    )
                    err = ErrorMessage(code="inference_error", message=str(exc))
                    await safe_send_text(err.model_dump_json())
        except asyncio.CancelledError:
            raise

    worker_task = asyncio.create_task(inference_worker())

    async def handle_text_message(raw_text: str) -> None:
        try:
            payload = json.loads(raw_text)
        except json.JSONDecodeError:
            await safe_send_text(
                ErrorMessage(code="bad_json", message="Malformed JSON message").model_dump_json()
            )
            return

        msg_type = payload.get("type")
        if msg_type == "ping":
            ping = PingMessage.model_validate(payload)
            await safe_send_text(PongMessage(ts=ping.ts).model_dump_json())
            return

        if msg_type == "clear_mask":
            session.clear_mask()
            return

        if msg_type == "settings":
            try:
                upd = SessionSettingsUpdate.model_validate(payload)
                applied = await loop.run_in_executor(
                    executor, pipeline.update_session_settings, session, upd
                )
                ack = SettingsAckMessage(
                    conf=applied.conf,
                    iou=applied.iou,
                    classes=applied.classes,
                    tracking_enabled=applied.tracking_enabled,
                    masks_enabled=applied.masks_enabled,
                    mask_tracking=applied.mask_tracking,
                    model=applied.model,
                )
                await safe_send_text(ack.model_dump_json())
            except Exception as exc:
                await safe_send_text(
                    ErrorMessage(code="settings_error", message=str(exc)).model_dump_json()
                )
            return

        if msg_type == "segment":
            try:
                seg_req = SegmentRequest.model_validate(payload)
                seg_res = await loop.run_in_executor(
                    executor, pipeline.segment_latest, session, seg_req
                )
                await safe_send_text(seg_res.model_dump_json())
            except Exception as exc:
                await safe_send_text(
                    ErrorMessage(code="segment_error", message=str(exc)).model_dump_json()
                )
            return

        await safe_send_text(
            ErrorMessage(
                code="unknown_message",
                message=f"Unsupported message type: {msg_type}",
            ).model_dump_json()
        )

    try:
        while True:
            message = await websocket.receive()
            msg_kind = message.get("type")
            if msg_kind == "websocket.disconnect":
                break

            binary_data = message.get("bytes")
            if binary_data is not None:
                seq += 1
                if latest_queue.full():
                    try:
                        latest_queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                latest_queue.put_nowait((seq, binary_data))
                continue

            text_data = message.get("text")
            if text_data is not None:
                await handle_text_message(text_data)
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("WS session %s closed with error: %s", session.session_id, exc)
    finally:
        if latest_queue.full():
            try:
                latest_queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            latest_queue.put_nowait(None)
        except asyncio.QueueFull:
            pass
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass
        session.clear()
        logger.info("WS session cleaned up: %s", session.session_id)
