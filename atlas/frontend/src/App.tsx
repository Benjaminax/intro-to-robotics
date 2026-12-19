import React, { useCallback, useEffect, useRef, useState } from "react";
import { CameraStage } from "./components/CameraStage";
import { DashboardHud } from "./components/DashboardHud";
import { LandingScreen } from "./components/LandingScreen";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { TopBar } from "./components/TopBar";
import { useCamera } from "./hooks/useCamera";
import { useVisionStream } from "./hooks/useVisionStream";
import { ConfigResponse, HealthResponse, VisionSettings } from "./types/vision";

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

export const App: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [token, setToken] = useState<string>(getInitialToken);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [hudOpen, setHudOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const [settings, setSettings] = useState<VisionSettings>({
    conf: 0.35,
    iou: 0.45,
    classes: [],
    fps: 12,
    resolution: 640,
    trackingEnabled: true,
    masksEnabled: true,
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

  // Fetch /api/health and /api/config at startup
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
        // Backend may still be booting; WS reconnect handles live session
      }
    };

    void loadMeta();
    return () => {
      cancelled = true;
    };
  }, []);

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
  }, [camera, vision]);

  // If server rejects WS token, stop camera cleanly and return to landing with message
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
            onToggleHud={() => setHudOpen((v) => !v)}
            onSwitchCamera={() => void camera.switchFacingMode()}
            onOpenSettings={() => setSettingsOpen(true)}
            onDisconnect={handleDisconnect}
          />

          {vision.lastError && vision.connectionState !== "connected" && (
            <div className="mx-3 mt-1 px-3 py-1.5 rounded-lg bg-red-950/85 border border-red-500/40 text-red-200 text-xs">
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
