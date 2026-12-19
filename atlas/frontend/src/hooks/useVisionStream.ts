import { useCallback, useEffect, useRef, useState } from "react";
import { VisionWsClient } from "../lib/wsClient";
import {
  ActiveMask,
  ConnectionState,
  DetectionItem,
  FrameResultMessage,
  SceneSummary,
  ServerWsMessage,
  StreamMetrics,
  VisionSettings,
} from "../types/vision";

const BACKPRESSURE_TIMEOUT_MS = 150;
const JPEG_QUALITY = 0.6;

const INITIAL_METRICS: StreamMetrics = {
  clientFps: 0,
  rttMs: 0,
  serverMs: 0,
  timings: { decode_ms: 0, detect_ms: 0, track_ms: 0, segment_ms: 0, serialize_ms: 0 },
  droppedFrames: 0,
  framesSent: 0,
  framesReceived: 0,
  lastSegmentMs: null,
};

export interface UseVisionStreamOptions {
  videoRef: React.RefObject<HTMLVideoElement>;
  isCameraActive: boolean;
  token: string;
  settings: VisionSettings;
}

export interface UseVisionStreamResult {
  connectionState: ConnectionState;
  lastError: string | null;
  detections: DetectionItem[];
  scene: SceneSummary;
  frameSize: { width: number; height: number };
  lastFrameId: number;
  activeMask: ActiveMask | null;
  selectedTrackId: number | null;
  isSegmenting: boolean;
  metrics: StreamMetrics;
  connect: () => void;
  disconnect: () => void;
  sendSettings: (next: VisionSettings) => void;
  requestSegment: (params: { trackId?: number | null; point?: [number, number] | null }) => void;
  clearMask: () => void;
}

export function useVisionStream({
  videoRef,
  isCameraActive,
  token,
  settings,
}: UseVisionStreamOptions): UseVisionStreamResult {
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [lastError, setLastError] = useState<string | null>(null);
  const [detections, setDetections] = useState<DetectionItem[]>([]);
  const [scene, setScene] = useState<SceneSummary>({ counts: {}, total: 0 });
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 480,
  });
  const [lastFrameId, setLastFrameId] = useState(0);
  const [activeMask, setActiveMask] = useState<ActiveMask | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<number | null>(null);
  const [isSegmenting, setIsSegmenting] = useState(false);
  const [metrics, setMetrics] = useState<StreamMetrics>(INITIAL_METRICS);

  const clientRef = useRef<VisionWsClient | null>(null);
  const settingsRef = useRef<VisionSettings>(settings);
  settingsRef.current = settings;

  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inFlightRef = useRef(false);
  const lastSentAtRef = useRef(0);
  const lastCaptureLoopAtRef = useRef(0);
  const capturingRef = useRef(false);
  const sentTimestampsRef = useRef<number[]>([]);
  const recvTimestampsRef = useRef<number[]>([]);
  const droppedRef = useRef(0);
  const sentCountRef = useRef(0);
  const recvCountRef = useRef(0);
  const lastFrameIdRef = useRef(0);

  const pushSettingsToServer = useCallback((cfg: VisionSettings) => {
    clientRef.current?.sendJson({
      type: "settings",
      conf: cfg.conf,
      iou: cfg.iou,
      classes: cfg.classes.length > 0 ? cfg.classes : [],
      tracking_enabled: cfg.trackingEnabled,
      masks_enabled: cfg.masksEnabled,
      mask_tracking: cfg.maskTracking,
      model: cfg.model,
    });
  }, []);

  const handleServerMessage = useCallback((msg: ServerWsMessage) => {
    const now = performance.now();

    if (msg.type === "frame_result") {
      const frameMsg = msg as FrameResultMessage;
      inFlightRef.current = false;
      recvCountRef.current += 1;
      lastFrameIdRef.current = frameMsg.frame_id;

      const sentAt = sentTimestampsRef.current.shift();
      const rtt = sentAt !== undefined ? Math.max(1, now - sentAt) : 0;

      recvTimestampsRef.current.push(now);
      while (
        recvTimestampsRef.current.length > 0 &&
        now - recvTimestampsRef.current[0] > 1000
      ) {
        recvTimestampsRef.current.shift();
      }

      setDetections(frameMsg.detections);
      setScene(frameMsg.scene);
      setFrameSize({ width: frameMsg.width, height: frameMsg.height });
      setLastFrameId(frameMsg.frame_id);

      // Update persistent SAM2 tracked mask if included in frame_result
      if (frameMsg.active_mask) {
        setActiveMask({
          mask: frameMsg.active_mask,
          width: frameMsg.width,
          height: frameMsg.height,
          trackId: frameMsg.active_mask_track_id ?? null,
          trackingLocked: true,
          receivedAt: now,
        });
        setSelectedTrackId(frameMsg.active_mask_track_id ?? null);
      } else if (
        frameMsg.active_mask_track_id === null &&
        settingsRef.current.maskTracking
      ) {
        // Only clear automatically if server stopped tracking a previously locked track
        setActiveMask((prev) => (prev?.trackingLocked ? null : prev));
        setSelectedTrackId((prev) => (prev !== null ? null : prev));
      }

      setMetrics((prev) => ({
        ...prev,
        clientFps: recvTimestampsRef.current.length,
        rttMs: rtt > 0 ? Math.round(rtt) : prev.rttMs,
        serverMs: Number(frameMsg.server_ms.toFixed(1)),
        timings: frameMsg.timings,
        droppedFrames: droppedRef.current,
        framesSent: sentCountRef.current,
        framesReceived: recvCountRef.current,
      }));
      return;
    }

    if (msg.type === "segment_result") {
      setIsSegmenting(false);
      setActiveMask({
        mask: msg.mask,
        width: msg.width,
        height: msg.height,
        trackId: msg.track_id,
        trackingLocked: msg.tracking_locked,
        receivedAt: now,
      });
      setSelectedTrackId(msg.track_id);
      setMetrics((prev) => ({
        ...prev,
        lastSegmentMs: Number(msg.server_ms.toFixed(1)),
      }));
      return;
    }

    if (msg.type === "error") {
      setIsSegmenting(false);
      setLastError(`${msg.code}: ${msg.message}`);
    }
  }, []);

  useEffect(() => {
    const client = new VisionWsClient({
      token,
      onStateChange: (state) => {
        setConnectionState(state);
        if (state === "connected") {
          setLastError(null);
          inFlightRef.current = false;
          sentTimestampsRef.current = [];
          pushSettingsToServer(settingsRef.current);
        }
      },
      onMessage: handleServerMessage,
      onError: (reason) => setLastError(reason),
    });
    clientRef.current = client;

    return () => {
      client.disconnect();
      clientRef.current = null;
    };
  }, [handleServerMessage, pushSettingsToServer]);

  useEffect(() => {
    clientRef.current?.setToken(token);
  }, [token]);

  const connect = useCallback(() => {
    setLastError(null);
    inFlightRef.current = false;
    sentTimestampsRef.current = [];
    clientRef.current?.connect();
  }, []);

  const disconnect = useCallback(() => {
    clientRef.current?.disconnect();
    inFlightRef.current = false;
    setDetections([]);
    setScene({ counts: {}, total: 0 });
    setActiveMask(null);
    setSelectedTrackId(null);
  }, []);

  const sendSettings = useCallback(
    (next: VisionSettings) => {
      pushSettingsToServer(next);
    },
    [pushSettingsToServer]
  );

  const requestSegment = useCallback(
    ({ trackId, point }: { trackId?: number | null; point?: [number, number] | null }) => {
      if (!clientRef.current?.isOpen() || !settingsRef.current.masksEnabled) {
        return;
      }
      setIsSegmenting(true);
      if (trackId !== undefined && trackId !== null) {
        setSelectedTrackId(trackId);
      }
      clientRef.current.sendJson({
        type: "segment",
        frame_id: lastFrameIdRef.current || undefined,
        track_id: trackId ?? undefined,
        point: point ?? undefined,
        track_across_frames: settingsRef.current.maskTracking,
      });
    },
    []
  );

  const clearMask = useCallback(() => {
    setActiveMask(null);
    setSelectedTrackId(null);
    clientRef.current?.sendJson({ type: "clear_mask" });
  }, []);

  useEffect(() => {
    if (!isCameraActive || connectionState !== "connected") {
      return;
    }

    if (!captureCanvasRef.current) {
      captureCanvasRef.current = document.createElement("canvas");
    }

    let rafId = 0;
    let stopped = false;

    const tick = () => {
      if (stopped) return;
      rafId = window.requestAnimationFrame(tick);

      const video = videoRef.current;
      const client = clientRef.current;
      if (!video || !client?.isOpen()) return;
      if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return;

      const now = performance.now();
      const cfg = settingsRef.current;
      const minIntervalMs = 1000 / Math.max(1, cfg.fps);

      if (now - lastCaptureLoopAtRef.current < minIntervalMs) {
        return;
      }

      if (inFlightRef.current && now - lastSentAtRef.current < BACKPRESSURE_TIMEOUT_MS) {
        return;
      }
      if (capturingRef.current) {
        return;
      }

      if (inFlightRef.current) {
        droppedRef.current += 1;
        if (sentTimestampsRef.current.length > 2) {
          sentTimestampsRef.current.shift();
        }
      }

      lastCaptureLoopAtRef.current = now;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const maxSide = Math.max(vw, vh);
      const scale = maxSide > cfg.resolution ? cfg.resolution / maxSide : 1;
      const targetW = Math.max(2, Math.round((vw * scale) / 2) * 2);
      const targetH = Math.max(2, Math.round((vh * scale) / 2) * 2);

      const canvas = captureCanvasRef.current!;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, targetW, targetH);
      capturingRef.current = true;

      canvas.toBlob(
        async (blob) => {
          try {
            if (!blob || stopped || !clientRef.current?.isOpen()) return;
            const buffer = await blob.arrayBuffer();
            if (stopped || !clientRef.current?.isOpen()) return;

            const sendTs = performance.now();
            const ok = clientRef.current.sendFrame(buffer);
            if (ok) {
              inFlightRef.current = true;
              lastSentAtRef.current = sendTs;
              sentCountRef.current += 1;
              sentTimestampsRef.current.push(sendTs);
              if (sentTimestampsRef.current.length > 8) {
                sentTimestampsRef.current.shift();
              }
            }
          } finally {
            capturingRef.current = false;
          }
        },
        "image/jpeg",
        JPEG_QUALITY
      );
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      stopped = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [connectionState, isCameraActive, videoRef]);

  return {
    connectionState,
    lastError,
    detections,
    scene,
    frameSize,
    lastFrameId,
    activeMask,
    selectedTrackId,
    isSegmenting,
    metrics,
    connect,
    disconnect,
    sendSettings,
    requestSegment,
    clearMask,
  };
}
