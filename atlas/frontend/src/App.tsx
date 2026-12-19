import React, { useCallback, useEffect, useRef, useState } from "react";
import { CameraStage, CameraStageHandle } from "./components/CameraStage";
import { DashboardHud } from "./components/DashboardHud";
import { LandingScreen } from "./components/LandingScreen";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { TopBar } from "./components/TopBar";
import { useCamera } from "./hooks/useCamera";
import { useVisionStream } from "./hooks/useVisionStream";
import { isDetectionInsideZone } from "./lib/drawOverlay";
import {
  ConfigResponse,
  HealthResponse,
  NormalizedZone,
  VisionSettings,
  ZoneStats,
} from "./types/vision";

function getInitialToken(): string {
  if (typeof window === "undefined") return "";
  const urlToken = new URLSearchParams(window.location.search).get("token");
  if (urlToken) {
    try {
      window.localStorage.setItem("atlas_token", urlToken);
    } catch {
      // ignore storage failure
    }
    return urlToken;
  }
  try {
    return window.localStorage.getItem("atlas_token") ?? "";
  } catch {
    return "";
  }
}

function getApiBase(): string {
  const envBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim();
  return envBase ? envBase.replace(/\/+$/, "") : "/api";
}

function playZoneChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    window.setTimeout(() => void ctx.close(), 250);
  } catch {
    // Ignore audio context restriction
  }
}

export const App: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<CameraStageHandle>(null);

  const [isSplashVisible, setIsSplashVisible] = useState(true);
  const [token, setToken] = useState<string>(getInitialToken);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [hudOpen, setHudOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [snapshotSaved, setSnapshotSaved] = useState<boolean>(false);

  const [zone, setZone] = useState<NormalizedZone | null>(null);
  const [zoneDrawMode, setZoneDrawMode] = useState<boolean>(false);
  const [zoneStats, setZoneStats] = useState<ZoneStats>({
    insideCount: 0,
    entriesCount: 0,
    alertActive: false,
  });
  const seenInZoneRef = useRef<Set<number>>(new Set());
  const prevInsideRef = useRef<number>(0);

  const [settings, setSettings] = useState<VisionSettings>({
    conf: 0.35,
    iou: 0.45,
    classes: [],
    fps: 12,
    resolution: 640,
    trackingEnabled: true,
    masksEnabled: true,
    maskTracking: true,
    zoneBeep: false,
    model: "yolo26n.pt",
    fitMode: "contain",
  });

  const camera = useCamera();

  const vision = useVisionStream({
    videoRef,
    isCameraActive: camera.isActive,
    token,
    settings,
  });

  useEffect(() => {
    const timeout = window.setTimeout(() => setIsSplashVisible(false), 1200);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    const apiBase = getApiBase();
    let cancelled = false;

    const loadMeta = async () => {
      try {
        const [healthRes, configRes] = await Promise.all([
          fetch(`${apiBase}/health`),
          fetch(`${apiBase}/config`),
        ]);
        if (cancelled) return;
        if (healthRes.ok) {
          const h = (await healthRes.json()) as HealthResponse;
          setHealth(h);
        }
        if (configRes.ok) {
          const c = (await configRes.json()) as ConfigResponse;
          setConfig(c);
          setSettings((prev) => ({
            ...prev,
            conf: c.conf_threshold,
            iou: c.iou_threshold,
            model: c.yolo_model,
            masksEnabled: c.sam_enabled,
          }));
        }
      } catch {
        // Backend may still be booting
      }
    };

    void loadMeta();
    return () => {
      cancelled = true;
    };
  }, []);

  // Track Zone ROI occupancy & entry counts across detections
  useEffect(() => {
    if (!zone) {
      seenInZoneRef.current.clear();
      prevInsideRef.current = 0;
      setZoneStats({ insideCount: 0, entriesCount: 0, alertActive: false });
      return;
    }

    let inside = 0;
    let newEntries = 0;
    for (const det of vision.detections) {
      if (isDetectionInsideZone(det, zone, vision.frameSize.width, vision.frameSize.height)) {
        inside += 1;
        if (det.track_id !== null && !seenInZoneRef.current.has(det.track_id)) {
          seenInZoneRef.current.add(det.track_id);
          newEntries += 1;
        }
      }
    }

    const enteredUntracked = inside > prevInsideRef.current && newEntries === 0;
    prevInsideRef.current = inside;

    if ((newEntries > 0 || enteredUntracked) && settings.zoneBeep) {
      playZoneChime();
    }

    setZoneStats((prev) => ({
      insideCount: inside,
      entriesCount: prev.entriesCount + newEntries,
      alertActive: inside > 0,
    }));
  }, [settings.zoneBeep, vision.detections, vision.frameSize.height, vision.frameSize.width, zone]);

  const handleTokenChange = useCallback((nextToken: string) => {
    setToken(nextToken);
    try {
      window.localStorage.setItem("atlas_token", nextToken);
    } catch {
      // ignore
    }
  }, []);

  const handleConnect = useCallback(async () => {
    const ok = await camera.startCamera();
    if (ok) {
      vision.connect();
    }
  }, [camera, vision]);

  const handleDisconnect = useCallback(() => {
    vision.disconnect();
    camera.stopCamera();
    setSettingsOpen(false);
    setZoneDrawMode(false);
  }, [camera, vision]);

  useEffect(() => {
    if (vision.connectionState === "auth_error" && camera.isActive) {
      camera.stopCamera();
    }
  }, [camera, vision.connectionState]);

  const handleUpdateSettings = useCallback(
    (next: VisionSettings) => {
      setSettings(next);
      vision.sendSettings(next);
    },
    [vision]
  );

  const handleCaptureSnapshot = useCallback(async () => {
    const ok = await stageRef.current?.captureSnapshot();
    if (ok) {
      setSnapshotSaved(true);
      window.setTimeout(() => setSnapshotSaved(false), 1100);
    }
  }, []);

  if (isSplashVisible) {
    return (
      <div
        className="atlas-splash relative grid min-h-full w-full place-items-center overflow-hidden bg-[#07090d]"
        role="status"
        aria-label="Starting ATLAS Visual Intelligence"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-blue-950/40 via-[#07090d] to-[#07090d]"
        />
        <div className="relative flex flex-col items-center px-6">
          <img
            src="/atlas-wordmark.png"
            alt="ATLAS"
            className="atlas-splash-logo h-14 w-auto select-none object-contain sm:h-16"
            draggable={false}
          />
          <div
            aria-hidden="true"
            className="mt-10 h-px w-36 overflow-hidden rounded-full bg-blue-950"
          >
            <span className="atlas-splash-progress block h-full w-full origin-left bg-blue-400" />
          </div>
          <p className="mt-4 text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">
            Initializing visual intelligence
          </p>
        </div>
      </div>
    );
  }

  if (!camera.isActive) {
    return (
      <LandingScreen
        onConnect={handleConnect}
        isStarting={camera.isStarting}
        cameraError={camera.error}
        authError={
          vision.connectionState === "auth_error"
            ? vision.lastError || "Invalid or missing ATLAS_TOKEN"
            : null
        }
        token={token}
        onTokenChange={handleTokenChange}
        health={health}
        config={config}
      />
    );
  }

  return (
    <div className="relative h-full w-full bg-black overflow-hidden">
      {/* Live Camera + Overlay Canvas */}
      <CameraStage
        ref={stageRef}
        videoRef={videoRef}
        stream={camera.stream}
        facingMode={camera.facingMode}
        fitMode={settings.fitMode}
        detections={vision.detections}
        frameSize={vision.frameSize}
        activeMask={vision.activeMask}
        selectedTrackId={vision.selectedTrackId}
        isSegmenting={vision.isSegmenting}
        masksEnabled={settings.masksEnabled && (config?.sam_enabled ?? true)}
        zone={zone}
        zoneDrawMode={zoneDrawMode}
        zoneStats={zoneStats}
        onZoneChange={(z) => {
          seenInZoneRef.current.clear();
          setZone(z);
        }}
        onFinishZoneDraw={() => setZoneDrawMode(false)}
        onTapSegment={vision.requestSegment}
        onClearMask={vision.clearMask}
      />

      {/* Floating Top Controls + Bottom Telemetry HUD */}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between z-20">
        <div>
          <TopBar
            connectionState={vision.connectionState}
            rttMs={vision.metrics.rttMs}
            isCameraActive={camera.isActive}
            wakeLockActive={camera.wakeLockActive}
            hudOpen={hudOpen}
            zoneDrawMode={zoneDrawMode}
            hasZone={zone !== null}
            snapshotSaved={snapshotSaved}
            onToggleHud={() => setHudOpen((v) => !v)}
            onToggleZoneDraw={() => setZoneDrawMode((v) => !v)}
            onCaptureSnapshot={() => void handleCaptureSnapshot()}
            onSwitchCamera={() => void camera.switchFacingMode()}
            onOpenSettings={() => setSettingsOpen(true)}
            onDisconnect={handleDisconnect}
          />

          {vision.lastError && vision.connectionState !== "connected" && (
            <div className="mx-3 mt-1 px-3 py-1.5 rounded-md bg-red-950/90 border border-red-500/40 text-red-200 text-xs">
              {vision.lastError}
            </div>
          )}
        </div>

        <DashboardHud
          open={hudOpen}
          onToggle={() => setHudOpen((v) => !v)}
          connectionState={vision.connectionState}
          metrics={vision.metrics}
          scene={vision.scene}
          frameSize={vision.frameSize}
          hasZone={zone !== null}
          zoneStats={zoneStats}
        />
      </div>

      {/* Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        availableModels={config?.available_yolo_models ?? []}
        availableClasses={config?.class_names ?? []}
        samEnabledOnServer={config?.sam_enabled ?? true}
        devices={camera.devices}
        selectedDeviceId={camera.selectedDeviceId}
        onSelectDevice={(id) => void camera.selectDevice(id)}
      />
    </div>
  );
};

export default App;
