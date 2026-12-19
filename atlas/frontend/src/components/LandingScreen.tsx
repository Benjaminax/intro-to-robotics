import React, { useState } from "react";
import {
  AlertTriangle,
  Camera,
  Cpu,
  KeyRound,
  ShieldAlert,
  Sparkles,
  Wifi,
} from "lucide-react";
import { CameraErrorState, ConfigResponse, HealthResponse } from "../types/vision";

interface LandingScreenProps {
  onConnect: () => void;
  isStarting: boolean;
  cameraError: CameraErrorState | null;
  authError: string | null;
  token: string;
  onTokenChange: (token: string) => void;
  health: HealthResponse | null;
  config: ConfigResponse | null;
}

export const LandingScreen: React.FC<LandingScreenProps> = ({
  onConnect,
  isStarting,
  cameraError,
  authError,
  token,
  onTokenChange,
  health,
  config,
}) => {
  const [showTokenInput, setShowTokenInput] = useState(
    Boolean(config?.auth_required || token || authError)
  );

  const isInsecure = typeof window !== "undefined" && !window.isSecureContext;

  return (
    <div className="min-h-full w-full bg-atlas-bg text-slate-100 flex flex-col justify-between px-5 py-8 sm:py-12 overflow-y-auto">
      <div className="max-w-md w-full mx-auto flex flex-col gap-6 my-auto">
        {/* Header / Brand */}
        <div className="flex flex-col items-center text-center gap-3">
          <div className="h-14 w-14 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shadow-lg shadow-sky-500/10">
            <Sparkles className="h-7 w-7 text-sky-400" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-[0.25em] uppercase text-sky-400">
              ATLAS Visual Intelligence
            </p>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Real-Time Mobile Vision
            </h1>
            <p className="mt-2 text-sm text-slate-400 leading-relaxed">
              Stream your phone camera to your GPU workstation for live YOLO detection,
              ByteTrack IDs, and tap-to-segment SAM2 masks.
            </p>
          </div>
        </div>

        {/* Insecure Context Warning */}
        {isInsecure && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex gap-3 items-start">
            <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-200 leading-relaxed">
              <p className="font-semibold text-amber-300">Plain HTTP Detected</p>
              <p className="mt-0.5">
                Mobile browsers block camera access on non-HTTPS URLs. Open the{" "}
                <span className="font-mono text-amber-100">https://*.trycloudflare.com</span>{" "}
                URL printed by the launcher script (or use <span className="font-mono">localhost</span> on desktop).
              </p>
            </div>
          </div>
        )}

        {/* Camera Error Banner */}
        {cameraError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 flex gap-3 items-start">
            <AlertTriangle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs text-red-200 leading-relaxed">
              <p className="font-semibold text-red-300">{cameraError.title}</p>
              <p className="mt-0.5">{cameraError.message}</p>
            </div>
          </div>
        )}

        {/* Auth Error Banner */}
        {authError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 flex gap-3 items-start">
            <KeyRound className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs text-red-200 leading-relaxed">
              <p className="font-semibold text-red-300">Authentication Required</p>
              <p className="mt-0.5">{authError}</p>
            </div>
          </div>
        )}

        {/* Primary CTA */}
        <button
          type="button"
          onClick={onConnect}
          disabled={isStarting}
          className="w-full py-4 px-6 rounded-2xl bg-sky-500 hover:bg-sky-400 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed transition-all text-slate-950 font-bold text-base sm:text-lg shadow-xl shadow-sky-500/25 flex items-center justify-center gap-3"
        >
          <Camera className="h-6 w-6" />
          <span>{isStarting ? "Starting Camera..." : "Connect Camera"}</span>
        </button>

        {/* Optional Token Input */}
        <div className="rounded-xl border border-atlas-border bg-atlas-panel/80 p-3.5">
          <button
            type="button"
            onClick={() => setShowTokenInput((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-medium text-slate-300"
          >
            <span className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              Access Token {config?.auth_required ? "(Required)" : "(Optional)"}
            </span>
            <span className="text-sky-400">{showTokenInput ? "Hide" : "Enter"}</span>
          </button>

          {(showTokenInput || config?.auth_required) && (
            <div className="mt-3">
              <input
                type="password"
                value={token}
                onChange={(e) => onTokenChange(e.target.value)}
                placeholder="Paste ATLAS_TOKEN if enabled on server"
                autoComplete="off"
                className="w-full rounded-lg bg-slate-950/90 border border-slate-700/80 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>
          )}
        </div>

        {/* Backend Status Card */}
        <div className="rounded-xl border border-atlas-border bg-atlas-panel/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-slate-400 font-medium">
              <Wifi className="h-4 w-4 text-emerald-400" />
              Vision Backend
            </span>
            {health ? (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">
                Online
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-medium">
                Checking...
              </span>
            )}
          </div>

          {health && (
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="rounded-lg bg-slate-950/60 p-2.5 border border-slate-800/80">
                <p className="text-slate-500 flex items-center gap-1">
                  <Cpu className="h-3.5 w-3.5" /> Compute
                </p>
                <p className="mt-1 font-medium text-slate-200 truncate">
                  {health.gpu_name || health.device.toUpperCase()}
                </p>
              </div>
              <div className="rounded-lg bg-slate-950/60 p-2.5 border border-slate-800/80">
                <p className="text-slate-500">Models</p>
                <p className="mt-1 font-medium text-slate-200 truncate">
                  {health.yolo_model} {health.sam_enabled ? "+ SAM2" : ""}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-center text-[11px] text-slate-500 mt-6">
        Video stays on-device except downscaled frames for real-time inference. Audio is never captured.
      </p>
    </div>
  );
};
