import React from "react";
import {
  Activity,
  Camera,
  Lock,
  Power,
  Scan,
  SlidersHorizontal,
  SwitchCamera,
  Video,
} from "lucide-react";
import { ConnectionState } from "../types/vision";

interface TopBarProps {
  connectionState: ConnectionState;
  rttMs: number;
  isCameraActive: boolean;
  wakeLockActive: boolean;
  hudOpen: boolean;
  zoneDrawMode: boolean;
  hasZone: boolean;
  snapshotSaved: boolean;
  onToggleHud: () => void;
  onToggleZoneDraw: () => void;
  onCaptureSnapshot: () => void;
  onSwitchCamera: () => void;
  onOpenSettings: () => void;
  onDisconnect: () => void;
}

const STATE_STYLES: Record<
  ConnectionState,
  { label: string; dot: string; badge: string }
> = {
  connected: {
    label: "Live",
    dot: "bg-blue-500",
    badge: "border-blue-500/35 bg-black/85 text-blue-400",
  },
  connecting: {
    label: "Connecting",
    dot: "bg-blue-400 animate-pulse",
    badge: "border-blue-500/35 bg-black/85 text-blue-300",
  },
  reconnecting: {
    label: "Reconnecting",
    dot: "bg-amber-400 animate-pulse",
    badge: "border-amber-500/35 bg-black/85 text-amber-300",
  },
  auth_error: {
    label: "Auth Error",
    dot: "bg-red-400",
    badge: "border-red-500/35 bg-black/85 text-red-300",
  },
  disconnected: {
    label: "Offline",
    dot: "bg-zinc-500",
    badge: "border-zinc-700 bg-black/85 text-zinc-400",
  },
};

export const TopBar: React.FC<TopBarProps> = ({
  connectionState,
  rttMs,
  isCameraActive,
  wakeLockActive,
  hudOpen,
  zoneDrawMode,
  hasZone,
  snapshotSaved,
  onToggleHud,
  onToggleZoneDraw,
  onCaptureSnapshot,
  onSwitchCamera,
  onOpenSettings,
  onDisconnect,
}) => {
  const st = STATE_STYLES[connectionState];

  return (
    <header className="pointer-events-auto flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 bg-gradient-to-b from-black/90 via-black/55 to-transparent">
      {/* Left status pills */}
      <div className="flex items-center gap-1.5 min-w-0">
        <img
          src="/atlas-wordmark.png"
          alt="ATLAS."
          className="hidden sm:block h-4 w-auto object-contain mr-1 select-none"
          draggable={false}
        />
        {isCameraActive && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/85 border border-red-500/40 text-red-300 text-xs font-semibold shrink-0">
            <Video className="h-3.5 w-3.5 text-red-500" />
            <span>CAM ON</span>
          </div>
        )}

        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium shrink-0 ${st.badge}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
          <span>{st.label}</span>
          {connectionState === "connected" && rttMs > 0 && (
            <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
              {rttMs}ms
            </span>
          )}
        </div>

        {wakeLockActive && (
          <span
            title="Screen Wake Lock active"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/85 border border-atlas-border text-[11px] text-zinc-400"
          >
            <Lock className="h-3 w-3 text-blue-400" />
            Awake
          </span>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onCaptureSnapshot}
          title="Save Composite Snapshot"
          aria-label="Save snapshot"
          className={`h-9 w-9 rounded-md border flex items-center justify-center active:scale-95 transition ${
            snapshotSaved
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-black/85 border-atlas-border text-zinc-200 hover:border-zinc-600"
          }`}
        >
          <Camera className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleZoneDraw}
          title={zoneDrawMode ? "Cancel Zone Draw" : "Draw Counting Zone"}
          aria-label="Draw detection zone"
          className={`h-9 w-9 rounded-md border flex items-center justify-center active:scale-95 transition ${
            zoneDrawMode || hasZone
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-black/85 border-atlas-border text-zinc-200 hover:border-zinc-600"
          }`}
        >
          <Scan className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onSwitchCamera}
          title="Switch Front/Rear Camera"
          aria-label="Switch camera"
          className="h-9 w-9 rounded-md bg-black/85 border border-atlas-border hover:border-zinc-600 flex items-center justify-center text-zinc-200 active:scale-95 transition"
        >
          <SwitchCamera className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleHud}
          title="Toggle Telemetry HUD"
          aria-label="Toggle telemetry HUD"
          className={`h-9 w-9 rounded-md border flex items-center justify-center active:scale-95 transition ${
            hudOpen
              ? "bg-blue-600 border-blue-500 text-white"
              : "bg-black/85 border-atlas-border text-zinc-200 hover:border-zinc-600"
          }`}
        >
          <Activity className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Open Settings"
          aria-label="Open settings"
          className="h-9 w-9 rounded-md bg-black/85 border border-atlas-border hover:border-zinc-600 flex items-center justify-center text-zinc-200 active:scale-95 transition"
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onDisconnect}
          title="Disconnect Camera"
          aria-label="Disconnect camera"
          className="h-9 w-9 rounded-md bg-black/85 border border-red-500/40 hover:bg-red-500/20 flex items-center justify-center text-red-400 active:scale-95 transition"
        >
          <Power className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};
