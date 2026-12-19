import React, { useState } from "react";
import {
  AlertTriangle,
  Aperture,
  ArrowRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Cpu,
  KeyRound,
  Layers,
  Lock,
  Server,
  ShieldAlert,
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
    <div className="min-h-full w-full bg-black text-zinc-100 flex flex-col justify-between px-5 py-8 sm:py-12 overflow-y-auto">
      <div className="max-w-md w-full mx-auto flex flex-col gap-5 my-auto">
        {/* Brand Header */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center">
              <Aperture className="h-5 w-5 text-blue-500" />
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-blue-500">
                ATLAS
              </span>
              <span className="text-xs font-medium text-zinc-400">
                Visual Intelligence System
              </span>
            </div>
          </div>

          <div className="pt-1">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white leading-tight">
              Live Camera Detection &amp; Segmentation
            </h1>
            <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
              Streams video frames from your phone browser to your GPU workstation for
              real-time object detection, ByteTrack ID persistence, and tap-to-segment
              SAM2 masks.
            </p>
          </div>
        </div>

        {/* Insecure Context Warning */}
        {isInsecure && (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 flex gap-3 items-start">
            <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-200/90 leading-relaxed">
              <p className="font-semibold text-amber-300">HTTPS Required</p>
              <p className="mt-0.5">
                Mobile browsers block camera access on HTTP. Open the{" "}
                <span className="font-mono text-amber-100">https://*.trycloudflare.com</span>{" "}
                URL printed by the launcher (or <span className="font-mono">localhost</span> on desktop).
              </p>
            </div>
          </div>
        )}

        {/* Camera Error Banner */}
        {cameraError && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3.5 flex gap-3 items-start">
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs text-red-200/90 leading-relaxed">
              <p className="font-semibold text-red-300">{cameraError.title}</p>
              <p className="mt-0.5">{cameraError.message}</p>
            </div>
          </div>
        )}

        {/* Auth Error Banner */}
        {authError && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-3.5 flex gap-3 items-start">
            <KeyRound className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs text-red-200/90 leading-relaxed">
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
          className="w-full py-3.5 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 active:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors text-white font-semibold text-base flex items-center justify-between"
        >
          <span className="flex items-center gap-2.5">
            <Camera className="h-5 w-5" />
            <span>{isStarting ? "Initializing Camera..." : "Connect Camera"}</span>
          </span>
          <ArrowRight className="h-4 w-4 opacity-90" />
        </button>

        {/* Optional Token Input */}
        <div className="rounded-lg border border-atlas-border bg-atlas-panel p-3.5">
          <button
            type="button"
            onClick={() => setShowTokenInput((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-medium text-zinc-300"
          >
            <span className="flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-zinc-400" />
              Access Token {config?.auth_required ? "(Required)" : "(Optional)"}
            </span>
            <span className="text-blue-400 flex items-center gap-1">
              {showTokenInput ? (
                <>
                  Hide <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Configure <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </span>
          </button>

          {(showTokenInput || config?.auth_required) && (
            <div className="mt-3">
              <input
                type="password"
                value={token}
                onChange={(e) => onTokenChange(e.target.value)}
                placeholder="Enter ATLAS_TOKEN if enabled"
                autoComplete="off"
                className="w-full rounded-md bg-black border border-atlas-border px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}
        </div>

        {/* Backend Status Card */}
        <div className="rounded-lg border border-atlas-border bg-atlas-panel p-3.5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-zinc-400 font-medium">
              <Server className="h-3.5 w-3.5 text-zinc-400" />
              Backend Node
            </span>
            {health ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-600/15 text-blue-400 border border-blue-500/30 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                Ready
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-zinc-900 text-zinc-500 border border-zinc-800 font-medium">
                Connecting...
              </span>
            )}
          </div>

          {health && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md bg-black p-2.5 border border-atlas-border">
                <p className="text-zinc-500 flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5" /> Hardware
                </p>
                <p className="mt-1 font-medium text-zinc-200 truncate">
                  {health.gpu_name || health.device.toUpperCase()}
                </p>
              </div>
              <div className="rounded-md bg-black p-2.5 border border-atlas-border">
                <p className="text-zinc-500 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5" /> Pipeline
                </p>
                <p className="mt-1 font-medium text-zinc-200 truncate">
                  {health.yolo_model} {health.sam_enabled ? "+ SAM2" : ""}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-center text-[11px] text-zinc-600 mt-6">
        Video frames are processed in memory only. Microphone audio is never captured.
      </p>
    </div>
  );
};
