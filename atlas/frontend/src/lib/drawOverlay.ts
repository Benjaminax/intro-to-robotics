import { ActiveMask, DetectionItem, NormalizedZone } from "../types/vision";
import { getTrackColor, hexToRgba } from "./colors";

export interface VideoTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  frameWidth: number;
  frameHeight: number;
  mirrored: boolean;
}

// Standard COCO 17-keypoint skeleton edges
const COCO_SKELETON: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0, 2],
  [1, 3],
  [2, 4],
  [5, 6],
  [5, 7],
  [7, 9],
  [6, 8],
  [8, 10],
  [5, 11],
  [6, 12],
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
];

/**
 * Compute mapping from sent-frame pixel coordinates to CSS canvas coordinates.
 */
export function computeVideoTransform(
  canvasWidth: number,
  canvasHeight: number,
  frameWidth: number,
  frameHeight: number,
  fitMode: "contain" | "cover",
  mirrored: boolean
): VideoTransform {
  const safeFw = Math.max(1, frameWidth);
  const safeFh = Math.max(1, frameHeight);
  const scale =
    fitMode === "cover"
      ? Math.max(canvasWidth / safeFw, canvasHeight / safeFh)
      : Math.min(canvasWidth / safeFw, canvasHeight / safeFh);

  const drawnW = safeFw * scale;
  const drawnH = safeFh * scale;
  return {
    scale,
    offsetX: (canvasWidth - drawnW) / 2,
    offsetY: (canvasHeight - drawnH) / 2,
    frameWidth: safeFw,
    frameHeight: safeFh,
    mirrored,
  };
}

function mapX(x: number, t: VideoTransform): number {
  const raw = t.mirrored ? t.frameWidth - x : x;
  return t.offsetX + raw * t.scale;
}

function mapY(y: number, t: VideoTransform): number {
  return t.offsetY + y * t.scale;
}

/**
 * Convert a pointer tap in client coordinates to frame coordinates.
 */
export function clientPointToFramePoint(
  clientX: number,
  clientY: number,
  canvasRect: DOMRect,
  frameWidth: number,
  frameHeight: number,
  fitMode: "contain" | "cover",
  mirrored: boolean
): [number, number] | null {
  if (canvasRect.width <= 0 || canvasRect.height <= 0 || frameWidth <= 0 || frameHeight <= 0) {
    return null;
  }
  const cx = clientX - canvasRect.left;
  const cy = clientY - canvasRect.top;
  const t = computeVideoTransform(
    canvasRect.width,
    canvasRect.height,
    frameWidth,
    frameHeight,
    fitMode,
    mirrored
  );

  const rawX = (cx - t.offsetX) / t.scale;
  const fx = mirrored ? frameWidth - rawX : rawX;
  const fy = (cy - t.offsetY) / t.scale;

  if (fx < 0 || fx > frameWidth || fy < 0 || fy > frameHeight) {
    return null;
  }
  return [fx, fy];
}

export function isDetectionInsideZone(
  det: DetectionItem,
  zone: NormalizedZone,
  frameWidth: number,
  frameHeight: number
): boolean {
  if (frameWidth <= 0 || frameHeight <= 0) return false;
  const cx = ((det.box[0] + det.box[2]) * 0.5) / frameWidth;
  const cy = ((det.box[1] + det.box[3]) * 0.5) / frameHeight;
  return cx >= zone.x1 && cx <= zone.x2 && cy >= zone.y1 && cy <= zone.y2;
}

export interface OverlayDrawOptions {
  detections: DetectionItem[];
  frameWidth: number;
  frameHeight: number;
  fitMode: "contain" | "cover";
  mirrored: boolean;
  activeMask: ActiveMask | null;
  selectedTrackId: number | null;
  tapIndicator: { x: number; y: number; ts: number } | null;
  zone: NormalizedZone | null;
  zoneInsideCount: number;
  zoneAlertActive: boolean;
}

/**
 * Render bounding boxes, pose skeletons, corner reticles, track IDs, SAM2 mask, and Zone ROI.
 */
export function drawVisionOverlay(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  options: OverlayDrawOptions
): void {
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const {
    detections,
    frameWidth,
    frameHeight,
    fitMode,
    mirrored,
    activeMask,
    selectedTrackId,
    tapIndicator,
    zone,
    zoneInsideCount,
    zoneAlertActive,
  } = options;

  if (frameWidth <= 0 || frameHeight <= 0) {
    return;
  }

  // 1. Draw active SAM2 segmentation mask first (under bounding box borders)
  if (activeMask && activeMask.mask.polygons.length > 0) {
    const maskT = computeVideoTransform(
      cssWidth,
      cssHeight,
      activeMask.width,
      activeMask.height,
      fitMode,
      mirrored
    );
    const maskColor = getTrackColor(activeMask.trackId, 0);
    ctx.save();
    ctx.beginPath();
    for (const poly of activeMask.mask.polygons) {
      if (poly.length < 3) continue;
      ctx.moveTo(mapX(poly[0][0], maskT), mapY(poly[0][1], maskT));
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(mapX(poly[i][0], maskT), mapY(poly[i][1], maskT));
      }
      ctx.closePath();
    }
    ctx.fillStyle = hexToRgba(maskColor, 0.34);
    ctx.fill("evenodd");
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = maskColor;
    ctx.stroke();
    ctx.restore();
  }

  const t = computeVideoTransform(cssWidth, cssHeight, frameWidth, frameHeight, fitMode, mirrored);

  // 2. Draw Zone ROI if configured
  if (zone) {
    const zxA = mapX(zone.x1 * frameWidth, t);
    const zxB = mapX(zone.x2 * frameWidth, t);
    const zx1 = Math.min(zxA, zxB);
    const zx2 = Math.max(zxA, zxB);
    const zy1 = mapY(zone.y1 * frameHeight, t);
    const zy2 = mapY(zone.y2 * frameHeight, t);
    const zw = Math.max(2, zx2 - zx1);
    const zh = Math.max(2, zy2 - zy1);

    ctx.save();
    ctx.fillStyle = zoneAlertActive
      ? "rgba(37, 99, 235, 0.16)"
      : "rgba(59, 130, 246, 0.06)";
    ctx.fillRect(zx1, zy1, zw, zh);

    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = zoneAlertActive ? "#60A5FA" : "#3B82F6";
    ctx.strokeRect(zx1, zy1, zw, zh);
    ctx.setLineDash([]);

    const zLabel = `ZONE · ${zoneInsideCount}`;
    ctx.font = '600 11px "Inter Tight", system-ui, sans-serif';
    const zTextW = ctx.measureText(zLabel).width;
    ctx.fillStyle = zoneAlertActive ? "#2563EB" : "rgba(0, 0, 0, 0.88)";
    ctx.beginPath();
    ctx.roundRect(zx1, Math.max(4, zy1 - 22), zTextW + 12, 18, 4);
    ctx.fill();
    ctx.strokeStyle = "#3B82F6";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(zLabel, zx1 + 6, Math.max(4, zy1 - 22) + 9.5);
    ctx.restore();
  }

  // 3. Draw detections, pose skeletons, and track labels
  ctx.save();
  ctx.font = '600 12px "Inter Tight", system-ui, -apple-system, sans-serif';
  ctx.textBaseline = "middle";

  for (const det of detections) {
    const [rawX1, rawY1, rawX2, rawY2] = det.box;
    const xA = mapX(rawX1, t);
    const xB = mapX(rawX2, t);
    const x1 = Math.min(xA, xB);
    const x2 = Math.max(xA, xB);
    const y1 = mapY(rawY1, t);
    const y2 = mapY(rawY2, t);
    const bw = Math.max(1, x2 - x1);
    const bh = Math.max(1, y2 - y1);

    const color = getTrackColor(det.track_id, det.class_id);
    const isSelected = selectedTrackId !== null && det.track_id === selectedTrackId;

    // Subtle box fill
    ctx.fillStyle = hexToRgba(color, isSelected ? 0.16 : 0.05);
    ctx.fillRect(x1, y1, bw, bh);

    // Main bounding box
    ctx.lineWidth = isSelected ? 3 : 1.75;
    ctx.strokeStyle = hexToRgba(color, isSelected ? 1 : 0.85);
    ctx.strokeRect(x1, y1, bw, bh);

    // Corner accents
    const corner = Math.min(14, bw * 0.25, bh * 0.25);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1 + corner);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1 + corner, y1);
    ctx.moveTo(x2 - corner, y1);
    ctx.lineTo(x2, y1);
    ctx.lineTo(x2, y1 + corner);
    ctx.moveTo(x1, y2 - corner);
    ctx.lineTo(x1, y2);
    ctx.lineTo(x1 + corner, y2);
    ctx.moveTo(x2 - corner, y2);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2, y2 - corner);
    ctx.stroke();

    // Pose skeleton if model returned keypoints
    if (det.keypoints && det.keypoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = hexToRgba(color, 0.9);
      ctx.lineWidth = 2;
      for (const [a, b] of COCO_SKELETON) {
        const kpA = det.keypoints[a];
        const kpB = det.keypoints[b];
        if (!kpA || !kpB || kpA[2] < 0.35 || kpB[2] < 0.35) continue;
        ctx.beginPath();
        ctx.moveTo(mapX(kpA[0], t), mapY(kpA[1], t));
        ctx.lineTo(mapX(kpB[0], t), mapY(kpB[1], t));
        ctx.stroke();
      }
      ctx.fillStyle = "#FFFFFF";
      for (const kp of det.keypoints) {
        if (kp[2] < 0.35) continue;
        ctx.beginPath();
        ctx.arc(mapX(kp[0], t), mapY(kp[1], t), 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Label pill
    const idPrefix = det.track_id !== null ? `#${det.track_id} ` : "";
    const label = `${idPrefix}${det.class_name} ${Math.round(det.conf * 100)}%`;
    const textW = ctx.measureText(label).width;
    const pillW = textW + 14;
    const pillH = 20;
    const pillX = Math.max(4, Math.min(cssWidth - pillW - 4, x1));
    const pillY = y1 - pillH - 4 >= 4 ? y1 - pillH - 4 : Math.min(cssHeight - pillH - 4, y1 + 4);

    ctx.fillStyle = "rgba(0, 0, 0, 0.88)";
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();

    ctx.lineWidth = 1.25;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pillX + 7, pillY + pillH / 2, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FAFAFA";
    ctx.fillText(label, pillX + 13, pillY + pillH / 2 + 0.5);
  }

  // Brief tap ripple while SAM2 is segmenting
  if (tapIndicator && performance.now() - tapIndicator.ts < 900) {
    const age = (performance.now() - tapIndicator.ts) / 900;
    const px = mapX(tapIndicator.x, t);
    const py = mapY(tapIndicator.y, t);
    const radius = 10 + age * 22;
    ctx.strokeStyle = `rgba(59, 130, 246, ${1 - age})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}
