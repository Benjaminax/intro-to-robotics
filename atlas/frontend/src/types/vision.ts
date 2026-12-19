export interface DetectionItem {
  track_id: number | null;
  class_id: number;
  class_name: string;
  conf: number;
  box: [number, number, number, number]; // [x1, y1, x2, y2] in sent frame pixel coords
  keypoints?: number[][] | null; // [[x, y, conf], ...] for pose models
}

export interface SceneSummary {
  counts: Record<string, number>;
  total: number;
}

export interface StageTimings {
  decode_ms: number;
  detect_ms: number;
  track_ms: number;
  segment_ms: number;
  serialize_ms: number;
}

export interface SegmentMaskData {
  polygons: number[][][]; // array of polygons, each [[x, y], ...]
  bbox: [number, number, number, number] | null;
  score: number;
  area_px: number;
}

export interface FrameResultMessage {
  type: "frame_result";
  frame_id: number;
  server_ms: number;
  width: number;
  height: number;
  detections: DetectionItem[];
  scene: SceneSummary;
  timings: StageTimings;
  active_mask?: SegmentMaskData | null;
  active_mask_track_id?: number | null;
}

export interface SegmentResultMessage {
  type: "segment_result";
  frame_id: number;
  track_id: number | null;
  point: [number, number] | null;
  width: number;
  height: number;
  server_ms: number;
  mask: SegmentMaskData;
  tracking_locked: boolean;
}

export interface SettingsAckMessage {
  type: "settings_ack";
  conf: number;
  iou: number;
  classes: string[] | null;
  tracking_enabled: boolean;
  masks_enabled: boolean;
  mask_tracking: boolean;
  model: string;
}

export interface PongMessage {
  type: "pong";
  ts: number | null;
}

export interface ServerErrorMessage {
  type: "error";
  code: string;
  message: string;
}

export type ServerWsMessage =
  | FrameResultMessage
  | SegmentResultMessage
  | SettingsAckMessage
  | PongMessage
  | ServerErrorMessage;

export interface HealthResponse {
  status: string;
  device: string;
  cuda_available: boolean;
  gpu_name: string | null;
  vram_total_mb: number | null;
  vram_allocated_mb: number | null;
  vram_reserved_mb: number | null;
  fp16: boolean;
  yolo_model: string;
  yolo_requested_model: string;
  sam_model: string;
  sam_enabled: boolean;
  sam_loaded: boolean;
  versions: Record<string, string>;
}

export interface ConfigResponse {
  yolo_model: string;
  available_yolo_models: string[];
  sam_model: string;
  sam_enabled: boolean;
  conf_threshold: number;
  iou_threshold: number;
  max_detections: number;
  auth_required: boolean;
  class_names: string[];
}

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "auth_error";

export type CameraErrorKind =
  | "permission_denied"
  | "no_camera"
  | "insecure_context"
  | "unsupported_browser"
  | "in_use"
  | "unknown";

export interface CameraErrorState {
  kind: CameraErrorKind;
  title: string;
  message: string;
}

export interface VisionSettings {
  conf: number;
  iou: number;
  classes: string[]; // empty = all classes
  fps: number;
  resolution: number; // longest side px: 320 | 480 | 640 | 800
  trackingEnabled: boolean;
  masksEnabled: boolean;
  maskTracking: boolean;
  zoneBeep: boolean;
  model: string;
  fitMode: "contain" | "cover";
}

export interface StreamMetrics {
  clientFps: number;
  rttMs: number;
  serverMs: number;
  timings: StageTimings;
  droppedFrames: number;
  framesSent: number;
  framesReceived: number;
  lastSegmentMs: number | null;
}

export interface ActiveMask {
  mask: SegmentMaskData;
  width: number;
  height: number;
  trackId: number | null;
  trackingLocked: boolean;
  receivedAt: number;
}

/** Normalized [0..1] region of interest in frame coordinates. */
export interface NormalizedZone {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ZoneStats {
  insideCount: number;
  entriesCount: number;
  alertActive: boolean;
}
