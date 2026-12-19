# ATLAS Visual Intelligence

Real-time mobile-first computer vision web application. Open a single HTTPS URL on **any phone** (iPhone Safari or Android Chrome), grant camera permission, and stream JPEG frames over WebSocket to a **Python 3.11 + FastAPI + CUDA** backend running on your laptop GPU (**NVIDIA RTX 3050**, 4 GB VRAM).

No native app, no Camo, no phone installs required.

---

## Key Capabilities
- **Smooth Local Preview + Zero-Lag Overlay**: Phone `<video>` plays locally while detections, persistent ByteTrack IDs, pose skeletons, Zone ROIs, and SAM2 masks render on an aspect-ratio- and rotation-aware `<canvas>` overlay.
- **Latest-Frame-Only Backpressure**: Client waits for the previous result (or 150 ms timeout), and the server uses a per-session size-1 `asyncio.Queue` that drops stale frames so latency never accumulates.
- **CUDA + FP16 Optimized for RTX 3050 (4 GB VRAM)**:
  - **Detection & Pose**: Ultralytics YOLO (`yolo26n.pt` by default, with `yolo26n-pose.pt`, `yolo11n-pose.pt`, and TensorRT `.engine` support; auto-falls back to `yolo11n` if needed) with multi-aspect (`640x640`, `480x640`, `640x480`) startup warmup.
  - **Tracking**: Per-session isolated Ultralytics **ByteTrack** (`SessionTracker`). Two phones connected simultaneously never share or collide track IDs.
  - **Persistent SAM2 Tracking**: **SAM2** (`sam2.1_t.pt` / `sam2_t.pt`) in FP16 loads on demand when tapped and optionally follows the tapped `track_id` across frames (`ATLAS_SAM_TRACK_INTERVAL=3`).
- **Interactive Zone Counting & Snapshot Export**: Draw a region-of-interest zone directly on the live feed to count occupancy & entries (with optional audio chime), or export a composite PNG snapshot (`video + overlay`).
- **Robotics Telemetry Stream (`WS /ws/telemetry`)**: Subscribe any external Python/ROS 2 bridge to `/ws/telemetry` for real-time JSON detections and scene counts from active camera sessions.
- **Single-Origin HTTPS Tunnel & Prod Mode**: Vite proxies `/api/*` and `/ws/*` to FastAPI (`127.0.0.1:8000`) in dev mode, or pass `-Prod` / `--prod` to serve `frontend/dist` directly from FastAPI. Supports Quick Tunnels or persistent Named Tunnels (`ATLAS_TUNNEL_TOKEN`).

---

## Sensible Assumptions & Defaults
- **Single-Origin Proxy**: Frontend calls `/api/health`, `/api/config`, and `/ws/stream`, which Vite proxies to `127.0.0.1:8000`. Override with `VITE_API_BASE` / `VITE_WS_BASE` if deploying frontend and backend separately.
- **Model Fallback**: `ATLAS_YOLO_MODEL=yolo26n.pt` is tried first and falls back to `yolo11n.pt` (or `yolo11s.pt` for `s` models) if unavailable in the installed Ultralytics release.
- **On-Demand SAM2**: `sam2.1_t.pt` (falling back to `sam2_t.pt`) loads lazily on the first tap-to-segment request so startup stays fast and idle VRAM stays minimal (~400 MiB for YOLO alone, ~1.2 GiB total after SAM2 is triggered).
- **Privacy**: Audio is never requested (`audio: false`), and frames are kept strictly in RAM (never written to disk unless `ATLAS_DEBUG_SAVE_FRAMES=true`).
- **Auth**: `ATLAS_TOKEN` defaults to empty for frictionless LAN/local testing; set it in `.env` before sharing a public tunnel URL.

---

## Setup Instructions

### Prerequisites
- **Python 3.11**
- **Node.js 18+** and **npm**
- **NVIDIA GPU Driver** with CUDA 12.x (for RTX 3050 GPU acceleration; falls back to CPU with a warning if unavailable)
- **Cloudflare Tunnel (`cloudflared`)** for HTTPS phone access (or `ngrok` as an alternative)

### 1. Windows (PowerShell)

```powershell
cd atlas

# Copy environment template (optional: set ATLAS_TOKEN)
Copy-Item .env.example .env

# Create Python 3.11 virtual environment inside backend/.venv
py -3.11 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install --upgrade pip

# Install PyTorch with CUDA 12.6 for RTX 3050
backend\.venv\Scripts\pip.exe install torch torchvision --index-url https://download.pytorch.org/whl/cu126

# Install backend dependencies
backend\.venv\Scripts\pip.exe install -r backend\requirements.txt

# Install frontend dependencies
Push-Location frontend
npm install
Pop-Location

# Install cloudflared (for phone HTTPS tunnel)
winget install Cloudflare.cloudflared
```

### 2. Linux / macOS (Bash)

```bash
cd atlas

# Copy environment template
cp .env.example .env

# Create Python 3.11 virtual environment
python3.11 -m venv backend/.venv
backend/.venv/bin/python -m pip install --upgrade pip

# Install PyTorch (CUDA 12.6 on Linux NVIDIA GPUs; standard wheel on macOS)
backend/.venv/bin/pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126

# Install backend dependencies
backend/.venv/bin/pip install -r backend/requirements.txt

# Install frontend dependencies
(cd frontend && npm install)

# Install cloudflared:
# macOS: brew install cloudflared
# Debian/Ubuntu: see https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
```

---

## Running ATLAS

### One-Command Launch (Recommended for Phone Testing)

**Windows (PowerShell):**
```powershell
.\scripts\dev.ps1
```

**Linux / macOS:**
```bash
chmod +x scripts/dev.sh
./scripts/dev.sh
```

This starts:
1. FastAPI + CUDA YOLO backend on `http://0.0.0.0:8000`
2. Vite React frontend + proxy on `http://localhost:5173`
3. Cloudflare Quick Tunnel (`https://<random>.trycloudflare.com`) and prints the phone URL + **QR code** directly in your terminal.

Options:
- Desktop-only testing without a tunnel: `.\scripts\dev.ps1 -NoTunnel` (or `./scripts/dev.sh --no-tunnel`)
- Single-server production mode (serves `frontend/dist` from FastAPI): `.\scripts\dev.ps1 -Prod` (or `./scripts/dev.sh --prod`)
- Use `ngrok` instead of `cloudflared`: `.\scripts\dev.ps1 -TunnelProvider ngrok` (or `./scripts/dev.sh --ngrok`)
- Export a TensorRT `.engine` for maximum RTX 3050 speed (~5–10 ms inference):
  ```powershell
  cd atlas\backend
  .\.venv\Scripts\yolo.exe export model=yolo26n.pt format=engine half=True imgsz=640
  ```
  Then pick `yolo26n.engine` in the Settings drawer or set `ATLAS_YOLO_MODEL=yolo26n.engine` in `.env`.

### Phone Testing Steps
1. Run `.\scripts\dev.ps1` (or `./scripts/dev.sh`) and wait for `OPEN THIS HTTPS URL ON YOUR PHONE` + the QR code.
2. Scan the QR code with your iPhone or Android camera (or paste the `https://*.trycloudflare.com` URL into Safari / Chrome).
   - If you configured `ATLAS_TOKEN` in `.env`, the printed URL automatically includes `?token=...`, or you can type it in the **Access Token** field on the landing screen.
3. Tap **Connect Camera** and allow camera permission.
4. Point at objects to see live bounding boxes, confidence scores, and persistent ByteTrack `#ID` badges.
5. **Tap any object** (or anywhere on the video) to run on-demand **SAM2** segmentation and render its mask.
6. Use the top bar buttons to:
   - Switch **Front / Rear** camera
   - Open the collapsible **Telemetry HUD** (FPS, RTT ms, GPU ms, per-stage timings, class counts)
   - Open the **Settings Drawer** (confidence, IoU, class filter, FPS, resolution, tracking toggle, mask toggle, YOLO model selector, camera device picker)

---

## Running Tests & Benchmarks

### Unit Tests (Schema, Pipeline, Auth, Tracker Isolation)
**Windows:**
```powershell
Push-Location atlas\backend
.\.venv\Scripts\python.exe -m pytest -v
Pop-Location
```

**Linux / macOS:**
```bash
cd atlas/backend
.venv/bin/python -m pytest -v
```

### WebSocket Load & Latency Test
With the backend running (`uvicorn app.main:app --host 0.0.0.0 --port 8000`), run:
```powershell
# Synthetic frames @ 12 FPS
atlas\backend\.venv\Scripts\python.exe atlas\backend\tests\load_test.py --frames 60 --fps 12

# Or stream an actual MP4 video and trigger SAM2 every 20 frames
atlas\backend\.venv\Scripts\python.exe atlas\backend\tests\load_test.py --video path\to\sample.mp4 --frames 120 --fps 12 --segment-every 20
```

---

## Troubleshooting

### 1. Camera button fails with "HTTPS Required" on phone
Mobile browsers (iOS Safari and Android Chrome) block `navigator.mediaDevices.getUserMedia()` on non-HTTPS origins like `http://192.168.1.50:5173`. Always open the **`https://*.trycloudflare.com`** (or `ngrok` HTTPS) URL on your phone. Plain `http://localhost:5173` works on the laptop itself.

### 2. iOS Safari Video Preview / Camera Switch Quirks
- **Black screen or fullscreen takeover**: ATLAS sets `playsInline`, `muted`, and `autoPlay` on `<video>` and explicitly invokes `video.play()`.
- **Switching front/rear camera freezes**: iOS Safari refuses to open a second camera while the first `MediaStreamTrack` is still active. `useCamera.ts` stops every existing track before calling `getUserMedia` for the new camera.
- **Device picker labels show empty initially**: iOS Safari hides camera device labels until permission is granted; ATLAS automatically re-runs `enumerateDevices()` right after stream acquisition.

### 3. Mixed Content / WebSocket over `wss://`
Browsers block `ws://` connections from an `https://` page. `wsClient.ts` automatically selects `wss://` when `window.location.protocol === "https:"` and routes through Vite's `/ws` WebSocket proxy (`ws: true`, `allowedHosts: true`), so no manual WS URL configuration is needed.

### 4. First SAM2 Tap Takes ~1–2 Seconds
By design, SAM2 (`sam2.1_t.pt`) lazy-loads and warms up on the **first** tap-to-segment request to keep startup fast and avoid reserving extra VRAM until needed. Subsequent taps run in tens of milliseconds in FP16 on the RTX 3050.

### 5. `yolo26n.pt` Not Found / Offline
If `yolo26n.pt` is not yet supported by your installed `ultralytics` version or fails to fetch, `YoloDetector` automatically falls back to `yolo11n.pt`. Make sure your laptop has internet access on first run so Ultralytics can download the `.pt` checkpoint into its cache.

### 6. Unauthorized (4401) Error on Phone
If `ATLAS_TOKEN` is set in `.env`, ensure your phone URL includes `?token=YOUR_TOKEN` or enter the token in the **Access Token** box on the landing screen.
