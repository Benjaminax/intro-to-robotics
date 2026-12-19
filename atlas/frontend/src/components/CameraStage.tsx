import React, { useEffect, useRef, useState } from "react";
import { Crosshair, Loader2, X } from "lucide-react";
import { clientPointToFramePoint, drawVisionOverlay } from "../lib/drawOverlay";
import { ActiveMask, DetectionItem } from "../types/vision";

interface CameraStageProps {
  videoRef: React.RefObject<HTMLVideoElement>;
  stream: MediaStream | null;
  facingMode: "environment" | "user";
  fitMode: "contain" | "cover";
  detections: DetectionItem[];
  frameSize: { width: number; height: number };
  activeMask: ActiveMask | null;
  selectedTrackId: number | null;
  isSegmenting: boolean;
  masksEnabled: boolean;
  onTapSegment: (params: { trackId?: number | null; point?: [number, number] | null }) => void;
  onClearMask: () => void;
}

export const CameraStage: React.FC<CameraStageProps> = ({
  videoRef,
  stream,
  facingMode,
  fitMode,
  detections,
  frameSize,
  activeMask,
  selectedTrackId,
  isSegmenting,
  masksEnabled,
  onTapSegment,
  onClearMask,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [tapIndicator, setTapIndicator] = useState<{
    x: number;
    y: number;
    ts: number;
  } | null>(null);

  const mirrored = facingMode === "user";

  // Attach MediaStream to <video> cleanly (critical for iOS Safari)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!stream) {
      video.srcObject = null;
      return;
    }

    video.srcObject = stream;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        // Autoplay might wait for gesture; playsInline + muted usually succeeds immediately
      });
    }
  }, [stream, videoRef]);

  // Track stage container size & orientation changes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    window.addEventListener("orientationchange", updateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener("orientationchange", updateSize);
    };
  }, []);

  // Redraw overlay canvas whenever detections, mask, or stage dimensions change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || stageSize.width <= 0 || stageSize.height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetW = Math.round(stageSize.width * dpr);
    const targetH = Math.round(stageSize.height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawVisionOverlay(ctx, stageSize.width, stageSize.height, {
      detections,
      frameWidth: frameSize.width,
      frameHeight: frameSize.height,
      fitMode,
      mirrored,
      activeMask,
      selectedTrackId,
      tapIndicator,
    });
  }, [
    activeMask,
    detections,
    fitMode,
    frameSize.height,
    frameSize.width,
    mirrored,
    selectedTrackId,
    stageSize.height,
    stageSize.width,
    tapIndicator,
  ]);

  // Fade out tap ripple animation after 950ms
  useEffect(() => {
    if (!tapIndicator) return;
    const id = window.setTimeout(() => setTapIndicator(null), 950);
    return () => window.clearTimeout(id);
  }, [tapIndicator]);

  const handleCanvasTap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!masksEnabled || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const framePt = clientPointToFramePoint(
      e.clientX,
      e.clientY,
      rect,
      frameSize.width,
      frameSize.height,
      fitMode,
      mirrored
    );
    if (!framePt) return;

    const [fx, fy] = framePt;
    setTapIndicator({ x: fx, y: fy, ts: performance.now() });

    // Pick smallest bounding box containing the tap point
    let bestDet: DetectionItem | null = null;
    let bestArea = Infinity;
    for (const det of detections) {
      const [x1, y1, x2, y2] = det.box;
      if (fx >= x1 && fx <= x2 && fy >= y1 && fy <= y2) {
        const area = Math.max(1, (x2 - x1) * (y2 - y1));
        if (area < bestArea) {
          bestArea = area;
          bestDet = det;
        }
      }
    }

    onTapSegment({
      trackId: bestDet?.track_id ?? undefined,
      point: [Math.round(fx), Math.round(fy)],
    });
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full bg-black overflow-hidden select-none"
    >
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 w-full h-full ${
          fitMode === "cover" ? "object-cover" : "object-contain"
        } ${mirrored ? "scale-x-[-1]" : ""}`}
      />

      <canvas
        ref={canvasRef}
        onClick={handleCanvasTap}
        className="absolute inset-0 w-full h-full cursor-crosshair"
      />

      {/* Tap-to-segment status / clear pill */}
      <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-2 z-10">
        {isSegmenting && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-black/90 border border-blue-500/50 text-blue-400 text-xs font-medium shadow-lg">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Segmenting (SAM2)...</span>
          </div>
        )}

        {activeMask && !isSegmenting && (
          <button
            type="button"
            onClick={onClearMask}
            className="pointer-events-auto flex items-center gap-1.5 px-3 py-1 rounded-md bg-black/90 border border-blue-500/40 hover:border-blue-400 text-zinc-100 text-xs font-medium shadow-lg active:scale-95 transition"
          >
            <span>
              Mask {activeMask.trackId !== null ? `#${activeMask.trackId}` : ""} (
              {Math.round(activeMask.mask.score * 100)}%)
            </span>
            <X className="h-3.5 w-3.5 text-zinc-400" />
          </button>
        )}
      </div>

      {masksEnabled && !activeMask && !isSegmenting && detections.length > 0 && (
        <div className="pointer-events-none hidden sm:flex items-center gap-1.5 absolute bottom-4 right-4 px-2.5 py-1 rounded-md bg-black/80 border border-atlas-border text-[11px] text-zinc-400">
          <Crosshair className="h-3 w-3 text-blue-400" />
          <span>Click any object to segment</span>
        </div>
      )}
    </div>
  );
};
