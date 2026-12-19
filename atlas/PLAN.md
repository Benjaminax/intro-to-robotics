# ATLAS Visual Intelligence — Architecture & Execution Plan

## 1. Overview
**ATLAS Visual Intelligence** is a low-latency, mobile-first real-time computer vision web application. A user opens a single HTTPS URL on any mobile browser (iOS Safari or Android Chrome) or desktop browser, grants camera permission, and streams JPEG-encoded video frames over WebSocket to a Python 3.11 + FastAPI backend running on an NVIDIA RTX 3050 Laptop GPU (4 GB VRAM, CUDA).

The phone renders its own local camera feed smoothly via `<video>` (`getUserMedia`) and draws server-returned detections, ByteTrack persistent track IDs, scene counts, and on-demand SAM2 segmentation masks onto an aligned transparent `<canvas>` overlay.

---

## 2. System Architecture

```
+-------------------------------------------------------------------+
| Phone / Desktop Browser (React 18 + TypeScript + Vite + Tailwind) |
|                                                                   |
|  getUserMedia() ---> <video> (local smooth preview, muted/inline) |
|       |                                                           |
|       +--> Hidden capture <canvas> (640px max side, JPEG q=0.6)   |
|       |         |                                                 |
|       |         | Backpressure: 1 in-flight frame (150ms timeout) |
|       |         v                                                 |
|       |    WebSocket (/ws/stream?token=...)                       |
|       |         |  binary JPEG frames + JSON control/segment msgs |
|       v         v                                                 |
|  Overlay <canvas> <--- JSON {detections, track_id, scene, mask}   |
+-------------------------------------------------------------------+
                              ^
                              | HTTPS / WSS (Single Cloudflare Tunnel
                              | -> Vite dev proxy /ws & /api, or
                              | direct localhost:5173 <-> :8000)
                              v
+-------------------------------------------------------------------+
| FastAPI Vision Backend (Python 3.11, Uvicorn, RTX 3050 CUDA)      |
|                                                                   |
|  WS Session Manager (per-connection Queue(maxsize=1), drops stale)|
|       |                                                           |
|       v  ThreadPoolExecutor (non-blocking event loop)             |
|  VisionPipeline (per-session ByteTrack instance + cached frame)   |
|   ├── Decode (OpenCV imdecode)                                    |
|   ├── Detector (YOLO26n/s or fallback YOLO11n/s, fp16 CUDA)       |
|   ├── Tracker (Ultralytics ByteTrack, persist=True per session)   |
|   └── Segmenter (SAM2 tiny fp16, on-demand tap only, lazy/warmed) |
+-------------------------------------------------------------------+
```

### Key Design Decisions
1. **Single-Origin Tunnel Topology**: Vite proxies `/ws` (WebSocket) and `/api` (HTTP) to FastAPI on `127.0.0.1:8000`. Running `cloudflared tunnel --url http://localhost:5173` exposes **both** frontend and backend through one HTTPS/WSS URL—eliminating mixed-content issues, dual-tunnel auth mismatches, and iOS Safari cross-origin WebSocket blocks.
2. **Latest-Frame-Only Backpressure**:
   - **Client**: Never sends a new frame while a frame is in flight, unless 150 ms has elapsed since the previous frame was sent.
   - **Server**: Each WebSocket session owns an `asyncio.Queue(maxsize=1)` (latest-frame slot). If a new binary frame arrives while the inference worker is busy, the queued stale frame is evicted and replaced with the newest frame.
3. **VRAM Budget (RTX 3050 Laptop, 4096 MiB)**:
   - YOLO nano (`yolo26n.pt` or fallback `yolo11n.pt`) in FP16 consumes ~300–500 MiB VRAM.
   - SAM2 tiny (`sam2.1_t.pt` / `sam2_t.pt` via Ultralytics) in FP16 consumes ~500–800 MiB VRAM and runs **only on demand** when the user taps an object or point, using the session's cached latest BGR frame.
   - Total VRAM stays comfortably under ~1.6 GiB, preventing OOM and thermal throttling over 30+ minute runs.
4. **Per-Session Tracker Isolation**:
   - Because Ultralytics' `model.track(persist=True)` stores tracker state inside `model.predictor.trackers`, sharing one `YOLO` instance across concurrent WebSocket sessions would leak track IDs between clients.
   - Therefore, each WebSocket session maintains its own isolated Ultralytics `BYTETracker` instance (with per-session `frame_id` / state) fed by the shared thread-safe `YOLO` detector (or per-session tracker wrapper), ensuring complete track ID isolation while sharing the single GPU model weights in VRAM.

---

## 3. Folder Tree

```
atlas/
├── README.md
├── PLAN.md
├── .env.example
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── __init__.py
│   │   ├── config.py              # pydantic-settings configuration
│   │   ├── schemas.py             # Pydantic models for WS, REST, detections, masks
│   │   ├── main.py                # FastAPI app, lifespan model warmup, /health, /config
│   │   ├── ws.py                  # WS /ws/stream endpoint, auth, latest-frame queue, session lifecycle
│   │   └── vision/
│   │       ├── __init__.py
│   │       ├── detector.py        # YOLO loader (YOLO26 -> YOLO11 fallback), warmup, CUDA/fp16
│   │       ├── tracker.py         # Per-session isolated ByteTrack wrapper
│   │       ├── segmenter.py       # SAM2 tiny on-demand fp16 segmenter + RLE/polygon mask encoding
│   │       └── pipeline.py        # Orchestrates decode -> detect -> track -> segment -> timing
│   └── tests/
│       ├── test_schemas.py
│       ├── test_pipeline.py
│       ├── test_tracker_isolation.py
│       └── load_test.py           # Streams synthetic/sample video frames over WS, prints latency stats
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts             # Dev server + /api & /ws proxy to backend
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── types/
│       │   └── vision.ts          # TypeScript interfaces matching backend schemas
│       ├── lib/
│       │   ├── wsClient.ts        # Reconnecting WebSocket client + token + binary/JSON protocol
│       │   ├── colors.ts          # Deterministic color palette per track_id
│       │   └── drawOverlay.ts     # Aspect-ratio-aware box, label, track ID, mask renderer
│       ├── hooks/
│       │   ├── useCamera.ts       # getUserMedia, facingMode, enumerateDevices, WakeLock, errors
│       │   └── useVisionStream.ts # Frame capture loop, 150ms backpressure, metrics, tap-to-segment
│       └── components/
│           ├── LandingScreen.tsx  # Hero "Connect Camera" + optional token/error display
│           ├── CameraStage.tsx    # Video + aligned overlay canvas + tap handling + active badge
│           ├── TopBar.tsx         # Connection pill, camera active indicator, switch/settings/HUD
│           ├── DashboardHud.tsx   # Collapsible mobile telemetry: FPS, RTT, inference ms, counts
│           └── SettingsDrawer.tsx # Thresholds, class filter, FPS, resolution, tracking/mask/model
└── scripts/
    ├── dev.ps1                    # Windows PowerShell one-command launcher + QR/URL printer
    └── dev.sh                     # Linux/macOS bash one-command launcher + QR/URL printer
```

---

## 4. Milestones

| Milestone | Scope | Verification Criteria |
|---|---|---|
| **M1: Backend Skeleton** | `config.py`, `schemas.py`, `detector.py`, `main.py`, `ws.py` echo/inference, `.venv` with CUDA PyTorch + Ultralytics. | `GET /health` reports RTX 3050 CUDA, YOLO model warms up, unit/smoke test runs inference on a test image under 40ms. |
| **M2: Frontend Camera** | Vite + React + TS + Tailwind setup, `LandingScreen`, `useCamera`, `CameraStage`, front/rear switch + `enumerateDevices()` picker, error states, wake lock. | `npm run build` succeeds, camera preview works on localhost desktop and mobile viewport emulation with clean track teardown. |
| **M3: Streaming Loop** | Binary JPEG frame capture (640px, q=0.6, 12 FPS, 150ms backpressure), `WS /ws/stream` inference pipeline, overlay canvas bounding boxes + aspect/orientation scaling. | Live boxes render smoothly on overlay canvas over video; latency/FPS metrics populate in real time. |
| **M4: ByteTrack & HUD** | Per-session `SessionTracker` (ByteTrack), persistent track IDs, deterministic color per track ID, collapsible `DashboardHud` with object/class counts & stage timings. | Track IDs remain stable across frames; two simultaneous WS sessions never share or collide track IDs; HUD displays live counts. |
| **M5: SAM2 Tap-to-Segment** | `segmenter.py` with SAM2 tiny fp16 (`sam2.1_t.pt` / `sam2_t.pt`), cached latest frame per session, WS `segment` request/response with polygon contours + overlay rendering. | Tapping a tracked box or arbitrary point returns a polygon mask overlay within budget without blowing 4 GB VRAM. |
| **M6: Tunnel, Auth & Polish** | `ATLAS_TOKEN` auth on WS/REST, auto-reconnect with exponential backoff, `SettingsDrawer` (conf, IoU, class filter, FPS, resolution, tracking/masks/model), `dev.ps1` + `dev.sh` with `cloudflared` & terminal QR code. | One-command launch prints HTTPS URL + QR code; settings updates apply live over WS; reconnects cleanly after drop. |
| **M7: Tests & Documentation** | `test_schemas.py`, `test_pipeline.py`, `test_tracker_isolation.py`, `load_test.py`, comprehensive `README.md` (Windows/Linux/macOS, CUDA install, phone testing, iOS Safari troubleshooting). | `pytest` passes all unit tests; `load_test.py` streams frames over WS and prints p50/p95 latency stats; production frontend build passes. |
