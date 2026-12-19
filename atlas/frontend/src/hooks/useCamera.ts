import { useCallback, useEffect, useRef, useState } from "react";
import { CameraErrorState } from "../types/vision";

export interface VideoDeviceInfo {
  deviceId: string;
  label: string;
}

export interface UseCameraResult {
  stream: MediaStream | null;
  isActive: boolean;
  isStarting: boolean;
  facingMode: "environment" | "user";
  devices: VideoDeviceInfo[];
  selectedDeviceId: string | null;
  error: CameraErrorState | null;
  wakeLockActive: boolean;
  startCamera: (opts?: {
    facingMode?: "environment" | "user";
    deviceId?: string | null;
  }) => Promise<boolean>;
  stopCamera: () => void;
  switchFacingMode: () => Promise<void>;
  selectDevice: (deviceId: string) => Promise<void>;
  clearError: () => void;
}

function classifyMediaError(err: unknown): CameraErrorState {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      kind: "insecure_context",
      title: "HTTPS Required for Camera",
      message:
        "Mobile browsers block camera access over plain HTTP. Open the HTTPS Cloudflare Tunnel or localhost URL instead.",
    };
  }

  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
      case "PermissionDeniedError":
      case "SecurityError":
        return {
          kind: "permission_denied",
          title: "Camera Permission Denied",
          message:
            "Please allow camera access in your browser site settings and tap Connect Camera again.",
        };
      case "NotFoundError":
      case "DevicesNotFoundError":
      case "OverconstrainedError":
        return {
          kind: "no_camera",
          title: "No Camera Found",
          message:
            "No compatible video input device was detected. Check that a camera is connected and not disabled.",
        };
      case "NotReadableError":
      case "TrackStartError":
        return {
          kind: "in_use",
          title: "Camera Busy",
          message:
            "Your camera is already in use by another app or tab. Close the other app and try again.",
        };
      default:
        return {
          kind: "unknown",
          title: `Camera Error (${err.name})`,
          message: err.message || "Unable to access camera stream.",
        };
    }
  }

  return {
    kind: "unknown",
    title: "Camera Initialization Failed",
    message: err instanceof Error ? err.message : String(err),
  };
}

export function useCamera(): UseCameraResult {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [devices, setDevices] = useState<VideoDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [error, setError] = useState<CameraErrorState | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
    setWakeLockActive(false);
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      setWakeLockActive(false);
      return;
    }
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener("release", () => {
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const stopTracks = useCallback((target: MediaStream | null) => {
    if (!target) return;
    for (const track of target.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = all
        .filter((d) => d.kind === "videoinput")
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${idx + 1}`,
        }));
      setDevices(videoInputs);
    } catch {
      // ignore enumeration errors
    }
  }, []);

  const stopCamera = useCallback(() => {
    stopTracks(streamRef.current);
    streamRef.current = null;
    setStream(null);
    void releaseWakeLock();
  }, [releaseWakeLock, stopTracks]);

  const startCamera = useCallback(
    async (opts?: { facingMode?: "environment" | "user"; deviceId?: string | null }) => {
      if (typeof window !== "undefined" && !window.isSecureContext) {
        setError({
          kind: "insecure_context",
          title: "HTTPS Required for Camera",
          message:
            "Phone browsers block camera access on non-HTTPS origins. Open the HTTPS tunnel URL (or localhost on desktop).",
        });
        return false;
      }

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setError({
          kind: "unsupported_browser",
          title: "Unsupported Browser",
          message:
            "This browser does not support navigator.mediaDevices.getUserMedia(). Try Safari (iOS 14+) or Chrome.",
        });
        return false;
      }

      setIsStarting(true);
      setError(null);

      // Always release existing tracks before requesting a new camera (required on iOS Safari)
      stopTracks(streamRef.current);
      streamRef.current = null;
      setStream(null);

      const nextFacing = opts?.facingMode ?? facingMode;
      const nextDeviceId = opts?.deviceId !== undefined ? opts.deviceId : selectedDeviceId;

      const videoConstraints: MediaTrackConstraints = nextDeviceId
        ? {
            deviceId: { exact: nextDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          }
        : {
            facingMode: { ideal: nextFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          };

      try {
        // Never request audio
        let nextStream: MediaStream;
        try {
          nextStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: videoConstraints,
          });
        } catch (constraintErr) {
          // Retry with minimal constraints if ideal/exact device failed
          if (nextDeviceId) {
            nextStream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { facingMode: { ideal: nextFacing } },
            });
          } else {
            throw constraintErr;
          }
        }

        // Guard: strip any audio tracks defensively
        for (const audioTrack of nextStream.getAudioTracks()) {
          audioTrack.stop();
          nextStream.removeTrack(audioTrack);
        }

        streamRef.current = nextStream;
        setStream(nextStream);
        setFacingMode(nextFacing);

        const activeTrack = nextStream.getVideoTracks()[0];
        const settings = activeTrack?.getSettings?.();
        if (settings?.deviceId) {
          setSelectedDeviceId(settings.deviceId);
        }
        if (settings?.facingMode === "user" || settings?.facingMode === "environment") {
          setFacingMode(settings.facingMode);
        }

        await refreshDevices();
        await acquireWakeLock();
        return true;
      } catch (err) {
        setError(classifyMediaError(err));
        return false;
      } finally {
        setIsStarting(false);
      }
    },
    [acquireWakeLock, facingMode, refreshDevices, selectedDeviceId, stopTracks]
  );

  const switchFacingMode = useCallback(async () => {
    const next = facingMode === "environment" ? "user" : "environment";
    setSelectedDeviceId(null);
    await startCamera({ facingMode: next, deviceId: null });
  }, [facingMode, startCamera]);

  const selectDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      await startCamera({ deviceId });
    },
    [startCamera]
  );

  const clearError = useCallback(() => setError(null), []);

  // Re-acquire wake lock when page returns to foreground while streaming
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && streamRef.current) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [acquireWakeLock]);

  // Listen for camera plug/unplug events
  useEffect(() => {
    const mediaDevices = navigator?.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const handler = () => {
      void refreshDevices();
    };
    mediaDevices.addEventListener("devicechange", handler);
    return () => mediaDevices.removeEventListener("devicechange", handler);
  }, [refreshDevices]);

  // Clean teardown on unmount
  useEffect(() => {
    return () => {
      stopTracks(streamRef.current);
      streamRef.current = null;
      void releaseWakeLock();
    };
  }, [releaseWakeLock, stopTracks]);

  return {
    stream,
    isActive: stream !== null,
    isStarting,
    facingMode,
    devices,
    selectedDeviceId,
    error,
    wakeLockActive,
    startCamera,
    stopCamera,
    switchFacingMode,
    selectDevice,
    clearError,
  };
}
