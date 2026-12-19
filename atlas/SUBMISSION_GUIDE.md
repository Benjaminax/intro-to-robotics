# ATLAS Visual Intelligence — Intro to Robotics & AI Submission Guide

This document organizes everything needed to submit, demonstrate, and defend **ATLAS Visual Intelligence** for an **Intro to Robotics & AI** course.

---

## 1. Project Summary & Course Alignment

**Title:** ATLAS Visual Intelligence — Real-Time Mobile Vision & Visual-Servoing Pipeline  
**Problem Statement:** Edge robots and student lab setups often lack onboard GPU compute for modern vision foundation models, while running high-accuracy detection, multi-object tracking, and segmentation directly in a phone browser is slow and battery-intensive.  
**Solution:** ATLAS turns any smartphone browser into a zero-install wireless perception sensor that streams downscaled frames over secure WebSockets (`wss://`) to a GPU workstation (NVIDIA RTX 3050, CUDA FP16), runs real-time **YOLO26** detection/pose + **ByteTrack** tracking + on-demand **SAM2** segmentation, overlays results on the phone, and broadcasts structured telemetry (`WS /ws/telemetry`) for robotic control.

### Mapping to Intro to Robotics & AI Concepts
| Course Area | Implementation in ATLAS | Source Files |
|---|---|---|
| **Perception / Computer Vision** | Ultralytics YOLO26 object detection & 17-keypoint pose estimation | [detector.py](backend/app/vision/detector.py) |
| **State Estimation & Association** | ByteTrack (Kalman filter motion prediction + Hungarian/LAP assignment) | [tracker.py](backend/app/vision/tracker.py) |
| **Foundation-Model Segmentation** | Promptable SAM2 (`sam2.1_t.pt`) in FP16 with persistent track-ID mask following | [segmenter.py](backend/app/vision/segmenter.py), [pipeline.py](backend/app/vision/pipeline.py) |
| **Human-Robot Interaction (HRI)** | Tap-to-segment UI, interactive Zone ROI counting, live telemetry HUD | [CameraStage.tsx](frontend/src/components/CameraStage.tsx), [DashboardHud.tsx](frontend/src/components/DashboardHud.tsx) |
| **Robot Control / Visual Servoing** | Proportional `(linear_x, angular_z)` controller consuming `/ws/telemetry` | [robot_follower.py](backend/examples/robot_follower.py) |

---

## 2. System Architecture

```
+-------------------------------------------------------------------+
| Mobile Sensor Node (iPhone Safari / Android Chrome, React + TS)   |
|  getUserMedia() -> local <video> (smooth 30/60fps display)        |
|       -> downscale to 640px JPEG (q=0.6, 150ms backpressure)      |
|       -> WS /ws/stream (wss://)                                   |
|  <canvas> overlay <- JSON {boxes, track_ids, pose, SAM2 mask}     |
+-------------------------------------------------------------------+
                              |
                              v  HTTPS / WSS (Cloudflare Tunnel)
+-------------------------------------------------------------------+
| Compute Brain (FastAPI + Python 3.11 + RTX 3050 CUDA FP16)        |
|  1. Size-1 asyncio.Queue per session (drops stale frames)         |
|  2. ThreadPoolExecutor (keeps event loop non-blocking)            |
|  3. Decode -> YOLO26 -> Per-Session ByteTrack -> Throttled SAM2   |
|  4. Broadcasts JSON telemetry to WS /ws/telemetry                 |
+-------------------------------------------------------------------+
                              |
                              v  WS /ws/telemetry
+-------------------------------------------------------------------+
| Robotics Control Demo (examples/robot_follower.py)                |
|  Reads target bounding box + track_id -> proportional controller  |
|  Outputs normalized (linear_x, angular_z) + SEARCH/ALIGN/FOLLOW   |
+-------------------------------------------------------------------+
```

---

## 3. Visual-Servoing Robot Controller Demo (Optional Control Component)

If your grading rubric requires **decision-making or robot motion control** (in addition to perception), run the included proportional visual-servoing script [backend/examples/robot_follower.py](backend/examples/robot_follower.py) while your phone streams:

```powershell
# Terminal 1: start ATLAS
cd atlas
.\scripts\dev.ps1

# Terminal 2: start the robot follower consumer
cd atlas\backend
.\.venv\Scripts\python.exe examples\robot_follower.py --target person
```

### How the Controller Works
1. Subscribes to `ws://127.0.0.1:8000/ws/telemetry` and locks onto a `target` class (e.g., `person` or `cup`) using its ByteTrack `track_id`.
2. **Angular Control (`angular_z`)**: Computes normalized horizontal bounding-box offset `err_x` from the frame center and applies proportional steering `angular_z = -Kp * err_x` (with a deadband to prevent oscillation).
3. **Linear Control (`linear_x`)**: Uses bounding-box height ratio (`box_height / frame_height`) as a monocular range proxy against `desired_height_ratio = 0.45` (`FORWARD` if too far/small, `HOLD` at target distance, `BACK` if too close).
4. **Safety Fallback (`SEARCH`)**: Outputs `linear_x = 0, angular_z = 0` immediately if the target leaves the field of view.

---

## 4. Measured Performance Benchmarks (NVIDIA RTX 3050 Laptop GPU)

Verified via [backend/tests/load_test.py](backend/tests/load_test.py) (`30` frames @ `15 FPS`, `640px`, FP16 CUDA, SAM2 triggered every `15` frames):

| Metric | Measured Result | Target |
|---|---|---|
| **YOLO26n Server GPU Latency** | **39.4 ms** mean / **31.8 ms** p50 / 53.0 ms p95 | < 40 ms |
| **End-to-End WebSocket RTT (Local)** | **41.8 ms** mean / **33.6 ms** p50 / 55.1 ms p95 | < 250 ms |
| **SAM2 (`sam2.1_t.pt`, FP16) Tap** | ~120–153 ms steady-state (~1.35 s first lazy load) | On-demand |
| **YOLO26n Idle VRAM** | ~47 MB allocated / ~74 MB reserved (of 4096 MB) | Fits 4 GB |
| **Automated Unit Tests (`pytest`)** | **8 / 8 passed** (schemas, pipeline, auth, tracker isolation) | 100% pass |

---

## 5. Pre-Submission & Live Demo Checklist

### A. Rubric & Report Check
- [ ] **If your syllabus is AI / Perception focused**: Use [PLAN.md](PLAN.md), [README.md](README.md), and Section 4 benchmarks directly in your technical report / slide deck.
- [ ] **If your syllabus requires Robot Control / Autonomy**: Include [backend/examples/robot_follower.py](backend/examples/robot_follower.py) in your demo and explain how perception feeds `(linear_x, angular_z)` commands over `/ws/telemetry`.

### B. Live Classroom Demo Prep (Avoiding Wi-Fi Surprises)
- [ ] **Test in the actual room** (or tether your laptop to your phone's mobile hotspot) before class—university Wi-Fi networks sometimes block Cloudflare Quick Tunnels (`*.trycloudflare.com`) or peer-to-peer LAN traffic.
- [ ] **Record a 30–60 second backup video** showing:
  1. Running `.\scripts\dev.ps1` and scanning the QR code.
  2. Live YOLO26 bounding boxes + persistent `#ID` ByteTrack labels on your phone.
  3. Tapping an object to trigger SAM2 segmentation (and moving the camera to show persistent mask tracking).
  4. Drawing a Zone ROI and saving a composite snapshot PNG.
  5. *(Optional)* Terminal output of `robot_follower.py` reacting as you move an object left/right/closer/farther.
- [ ] **Keep your laptop plugged into AC power** and set Windows Sleep (when plugged in) to **Never**, because the laptop GPU runs all inference while the phone is connected.

---

## 6. Professor / TA Q&A Talking Points

1. **"Why didn't you run YOLO and SAM2 directly on the phone?"**  
   Running YOLO + ByteTrack + SAM2 in the browser via WebGPU/WASM is much slower across mobile devices and drains battery quickly. Offloading inference to our laptop's **RTX 3050 CUDA GPU in FP16** keeps server inference around **32 ms** while leaving the phone UI responsive at native camera refresh rate.
2. **"What happens if Wi-Fi slows down — doesn't video lag build up?"**  
   No. The client enforces a **1-frame-in-flight rule** (with a `150 ms` timeout), and the server uses a **size-1 `asyncio.Queue`** per WebSocket session that immediately evicts stale frames whenever inference is busy. This guarantees the phone always sees predictions for the *latest* frame rather than a multi-second backlog.
3. **"How do you fit YOLO + SAM2 inside 4 GB of VRAM without crashing?"**  
   Both models run in **FP16**, YOLO uses the lightweight nano checkpoint (`yolo26n.pt`), and SAM2 (`sam2.1_t.pt`) loads lazily **only on demand** when a user taps an object and refreshes on a configurable frame interval (`ATLAS_SAM_TRACK_INTERVAL=3`) for a single locked track ID.
4. **"How do multiple connected phones avoid mixing up tracking IDs?"**  
   Each WebSocket connection allocates an isolated `VisionSession` with its own `SessionTracker` (`BYTETracker` instance) and clears cached frames on disconnect, while sharing only the read-only model weights on the GPU.
