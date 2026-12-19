import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import { Crosshair, Loader2, Scan, X } from "lucide-react";
import {
  clientPointToFramePoint,
  computeVideoTransform,
  drawVisionOverlay,
} from "../lib/drawOverlay";
import { ActiveMask, DetectionItem, NormalizedZone, ZoneStats } from "../types/vision";

export interface CameraStageHandle {
  captureSnapshot: () => Promise<boolean>;
}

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
  zone: NormalizedZone | null;
  zoneDrawMode: boolean;
  zoneStats: ZoneStats;
  onZoneChange: (zone: NormalizedZone | null) => void;
  onFinishZoneDraw: () => void;
  onTapSegment: (params: { trackId?: number | null; point?: [number, number] | null }) => void;
  onClearMask: () => void;
}

export const CameraStage = React.forwardRef<CameraStageHandle, CameraStageProps>(
  (
    {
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
      zone,
      zoneDrawMode,
      zoneStats,
      onZoneChange,
      onFinishZoneDraw,
      onTapSegment,
      onClearMask,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
    const [tapIndicator, setTapIndicator] = useState<{
      x: number;
      y: number;
      ts: number;
    } | null>(null);
    const [draftStart, setDraftStart] = useState<[number, number] | null>(null);
    const [draftZone, setDraftZone] = useState<NormalizedZone | null>(null);

    const mirrored = facingMode === "user";

    useImperativeHandle(
      ref,
      () => ({
        captureSnapshot: async () => {
          const video = videoRef.current;
          const overlay = canvasRef.current;
          if (!video || !overlay || stageSize.width <= 0 || stageSize.height <= 0) {
            return false;
          }
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const outW = Math.round(stageSize.width * dpr);
          const outH = Math.round(stageSize.height * dpr);
          const outCanvas = document.createElement("canvas");
          outCanvas.width = outW;
          outCanvas.height = outH;
          const ctx = outCanvas.getContext("2d");
          if (!ctx) return false;

          ctx.fillStyle = "#000000";
          ctx.fillRect(0, 0, outW, outH);

          const vw = video.videoWidth || frameSize.width;
          const vh = video.videoHeight || frameSize.height;
          const t = computeVideoTransform(outW, outH, vw, vh, fitMode, mirrored);
          const drawW = vw * t.scale;
          const drawH = vh * t.scale;

          ctx.save();
          if (mirrored) {
            ctx.translate(outW, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(video, t.offsetX, t.offsetY, drawW, drawH);
          ctx.restore();

          // Composite overlay canvas on top
          ctx.drawImage(overlay, 0, 0, outW, outH);

          const blob = await new Promise<Blob | null>((resolve) =>
            outCanvas.toBlob(resolve, "image/png")
          );
          if (!blob) return false;

          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
          a.href = url;
          a.download = `atlas-capture-${stamp}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(url), 2000);
          return true;
        },
      }),
      [fitMode, frameSize.height, frameSize.width, mirrored, stageSize.height, stageSize.width, videoRef]
    );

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
          // Ignore autoplay promise rejection
        });
      }
    }, [stream, videoRef]);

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

    const activeDisplayZone = draftZone ?? zone;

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
        zone: activeDisplayZone,
        zoneInsideCount: zoneStats.insideCount,
        zoneAlertActive: zoneStats.alertActive,
      });
    }, [
      activeDisplayZone,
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
      zoneStats.alertActive,
      zoneStats.insideCount,
    ]);

    useEffect(() => {
      if (!tapIndicator) return;
      const id = window.setTimeout(() => setTapIndicator(null), 950);
      return () => window.clearTimeout(id);
    }, [tapIndicator]);

    const toNormPoint = (clientX: number, clientY: number): [number, number] | null => {
      if (!canvasRef.current) return null;
      const rect = canvasRef.current.getBoundingClientRect();
      const pt = clientPointToFramePoint(
        clientX,
        clientY,
        rect,
        frameSize.width,
        frameSize.height,
        fitMode,
        mirrored
      );
      if (!pt) return null;
      return [
        Math.max(0, Math.min(1, pt[0] / frameSize.width)),
        Math.max(0, Math.min(1, pt[1] / frameSize.height)),
      ];
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!zoneDrawMode) return;
      const pt = toNormPoint(e.clientX, e.clientY);
      if (!pt) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftStart(pt);
      setDraftZone({ x1: pt[0], y1: pt[1], x2: pt[0], y2: pt[1] });
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!zoneDrawMode || !draftStart) return;
      const pt = toNormPoint(e.clientX, e.clientY);
      if (!pt) return;
      setDraftZone({
        x1: Math.min(draftStart[0], pt[0]),
        y1: Math.min(draftStart[1], pt[1]),
        x2: Math.max(draftStart[0], pt[0]),
        y2: Math.max(draftStart[1], pt[1]),
      });
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!zoneDrawMode || !draftStart) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (
        draftZone &&
        Math.abs(draftZone.x2 - draftZone.x1) > 0.04 &&
        Math.abs(draftZone.y2 - draftZone.y1) > 0.04
      ) {
        onZoneChange(draftZone);
      }
      setDraftStart(null);
      setDraftZone(null);
      onFinishZoneDraw();
    };

    const handleCanvasTap = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (zoneDrawMode || !masksEnabled || !canvasRef.current) return;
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
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`absolute inset-0 w-full h-full ${
            zoneDrawMode ? "cursor-crosshair touch-none" : "cursor-crosshair"
          }`}
        />

        {/* Floating Status Pills */}
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 z-10 w-full px-4">
          {zoneDrawMode && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-blue-600 text-white text-xs font-medium shadow-lg">
              <Scan className="h-3.5 w-3.5" />
              <span>Drag to draw detection zone</span>
            </div>
          )}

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
                {activeMask.trackingLocked ? " · Locked" : ""}
              </span>
              <X className="h-3.5 w-3.5 text-zinc-400" />
            </button>
          )}

          {zone && !zoneDrawMode && (
            <button
              type="button"
              onClick={() => onZoneChange(null)}
              className={`pointer-events-auto flex items-center gap-1.5 px-3 py-1 rounded-md border text-xs font-medium shadow-lg active:scale-95 transition ${
                zoneStats.alertActive
                  ? "bg-blue-600 border-blue-400 text-white"
                  : "bg-black/90 border-atlas-border text-zinc-200 hover:border-zinc-500"
              }`}
            >
              <span>
                Zone: {zoneStats.insideCount} inside ({zoneStats.entriesCount} entries)
              </span>
              <X className="h-3.5 w-3.5 opacity-80" />
            </button>
          )}
        </div>

        {masksEnabled && !activeMask && !isSegmenting && !zoneDrawMode && detections.length > 0 && (
          <div className="pointer-events-none hidden sm:flex items-center gap-1.5 absolute bottom-4 right-4 px-2.5 py-1 rounded-md bg-black/80 border border-atlas-border text-[11px] text-zinc-400">
            <Crosshair className="h-3 w-3 text-blue-400" />
            <span>Click any object to segment</span>
          </div>
        )}
      </div>
    );
  }
);

CameraStage.displayName = "CameraStage";
