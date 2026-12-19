import React, { useState } from "react";
import {
  AlertTriangle,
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
    <div className="relative flex min-h-full w-full flex-col justify-center overflow-x-hidden overflow-y-auto bg-[#07090d] px-5 py-8 text-zinc-100 sm:py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-950/35 via-transparent to-transparent"
      />
      <div className="relative my-auto flex w-full max-w-lg flex-col gap-6 mx-auto">
        {/* Brand Header */}
        <div className="flex flex-col gap-7">
          <div className="flex justify-center">
            <img
              src="/atlas-wordmark.png"
              alt="ATLAS."
              className="h-8 w-auto select-none object-contain"
              draggable={false}
            />
          </div>

          <div>
            <p className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-blue-300/80">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
              Real-time computer vision
            </p>
            <h1 className="text-3xl font-semibold leading-[1.12] tracking-tight text-white sm:text-4xl">
              Live Camera Detection &amp; Segmentation
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-zinc-400 sm:text-base">
              Turn your camera into a live vision system with object tracking and
              on-demand AI segmentation.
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
          className="group flex w-full items-center justify-between rounded-xl bg-blue-600 px-5 py-4 text-base font-semibold text-white shadow-lg shadow-blue-950/30 transition duration-200 hover:bg-blue-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#07090d]"
        >
          <span className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/10">
              <Camera className="h-4 w-4" />
            </span>
            <span>{isStarting ? "Initializing Camera..." : "Connect Camera"}</span>
          </span>
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
        </button>

        {/* Optional Token Input */}
        <div className="rounded-xl border border-white/[0.09] bg-white/[0.03] p-4">
          <button
            type="button"
            onClick={() => setShowTokenInput((v) => !v)}
            aria-expanded={showTokenInput || Boolean(config?.auth_required)}
            aria-controls="atlas-token-input"
            className="flex w-full items-center justify-between gap-3 text-sm font-medium text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <span className="flex items-center gap-3">
              <span className="grid h-8 w-8 place-items-center rounded-lg border border-white/[0.07] bg-white/[0.03]">
                <Lock className="h-4 w-4 text-zinc-400" />
              </span>
              Access Token {config?.auth_required ? "(Required)" : "(Optional)"}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-blue-300">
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
            <div id="atlas-token-input" className="mt-4 border-t border-white/[0.08] pt-4">
              <input
                type="password"
                value={token}
                onChange={(e) => onTokenChange(e.target.value)}
                placeholder="Enter ATLAS_TOKEN if enabled"
                autoComplete="off"
                aria-label="Access token"
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-400/20"
              />
            </div>
          )}
        </div>

        {/* Backend Status Card */}
        <div className="space-y-4 rounded-xl border border-white/[0.09] bg-white/[0.03] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-3 text-sm font-medium text-zinc-300">
              <span className="grid h-8 w-8 place-items-center rounded-lg border border-white/[0.07] bg-white/[0.03]">
                <Server className="h-4 w-4 text-zinc-400" />
              </span>
              Backend Node
            </span>
            {health ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/[0.08] px-2.5 py-1 text-xs font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Ready
              </span>
            ) : (
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-zinc-400">
                Connecting...
              </span>
            )}
          </div>

          {health && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-2">
              <div className="min-w-0 rounded-xl border border-white/[0.08] bg-black/30 p-3.5">
                <p className="flex items-center gap-2 text-xs font-medium text-zinc-500">
                  <Cpu className="h-3.5 w-3.5 text-zinc-400" /> Hardware
                </p>
                <p className="mt-2 truncate text-[13px] font-medium text-zinc-200">
                  {health.gpu_name || health.device.toUpperCase()}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-white/[0.08] bg-black/30 p-3.5">
                <p className="flex items-center gap-2 text-xs font-medium text-zinc-500">
                  <Layers className="h-3.5 w-3.5 text-zinc-400" /> Pipeline
                </p>
                <p className="mt-2 truncate text-[13px] font-medium text-zinc-200">
                  {health.yolo_model} {health.sam_enabled ? "+ SAM2" : ""}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="relative mx-auto mt-8 max-w-lg text-center text-xs leading-5 text-zinc-500">
        Video stays in memory. Microphone audio is never captured.
      </p>
    </div>
  );
};
