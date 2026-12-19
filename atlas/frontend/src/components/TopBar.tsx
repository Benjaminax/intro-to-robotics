import React from "react";
import {
  Activity,
  Power,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { ConnectionState } from "../types/vision";

interface TopBarProps {
  connectionState: ConnectionState;
  rttMs: number;
  isCameraActive: boolean;
  wakeLockActive: boolean;
  hudOpen: boolean;
  onToggleHud: () => void;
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
    dot: "bg-emerald-400",
    badge: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  },
  connecting: {
    label: "Connecting",
    dot: "bg-sky-400 animate-pulse",
    badge: "border-sky-500/30 bg-sky-500/15 text-sky-300",
  },
  reconnecting: {
    label: "Reconnecting",
    dot: "bg-amber-400 animate-pulse",
    badge: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  },
  auth_error: {
    label: "Auth Error",
    dot: "bg-red-400",
    badge: "border-red-500/30 bg-red-500/15 text-red-300",
  },
  disconnected: {
    label: "Offline",
    dot: "bg-slate-400",
    badge: "border-slate-600/40 bg-slate-800/80 text-slate-300",
  },
};

export const TopBar: React.FC<TopBarProps> = ({
  connectionState,
  rttMs,
  isCameraActive,
  wakeLockActive,
  hudOpen,
  onToggleHud,
  onSwitchCamera,
  onOpenSettings,
  onDisconnect,
}) => {
  const st = STATE_STYLES[connectionState];

  return (
    <header className="pointer-events-auto flex items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 bg-gradient-to-b from-slate-950/85 via-slate-950/50 to-transparent">
      {/* Left status pills */}
      <div className="flex items-center gap-2 min-w-0">
        {isCameraActive && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-200 text-xs font-semibold shrink-0">
            <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
            <span>CAM ACTIVE</span>
          </div>
        )}

        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium shrink-0 ${st.badge}`}
        >
          <span className={`h-2 w-2 rounded-full ${st.dot}`} />
          <span>{st.label}</span>
          {connectionState === "connected" && rttMs > 0 && (
            <span className="font-mono text-[11px] opacity-80">{rttMs}ms</span>
          )}
        </div>

        {wakeLockActive && (
          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-slate-900/80 border border-slate-700/60 text-[10px] text-slate-400">
            WakeLock
          </span>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onSwitchCamera}
          title="Switch Front/Rear Camera"
          aria-label="Switch camera"
          className="h-9 w-9 rounded-full bg-slate-900/80 border border-slate-700/70 hover:bg-slate-800 flex items-center justify-center text-slate-200 active:scale-95 transition"
        >
          <RefreshCw className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleHud}
          title="Toggle Telemetry HUD"
          aria-label="Toggle telemetry HUD"
          className={`h-9 w-9 rounded-full border flex items-center justify-center active:scale-95 transition ${
            hudOpen
              ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
              : "bg-slate-900/80 border-slate-700/70 text-slate-200 hover:bg-slate-800"
          }`}
        >
          <Activity className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Open Settings"
          aria-label="Open settings"
          className="h-9 w-9 rounded-full bg-slate-900/80 border border-slate-700/70 hover:bg-slate-800 flex items-center justify-center text-slate-200 active:scale-95 transition"
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onDisconnect}
          title="Disconnect Camera"
          aria-label="Disconnect camera"
          className="h-9 w-9 rounded-full bg-red-500/20 border border-red-500/40 hover:bg-red-500/30 flex items-center justify-center text-red-300 active:scale-95 transition"
        >
          <Power className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};
