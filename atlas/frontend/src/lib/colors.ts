const TRACK_PALETTE = [
  "#3B82F6", // blue
  "#10B981", // emerald
  "#F59E0B", // amber
  "#EC4899", // pink
  "#06B6D4", // cyan
  "#8B5CF6", // violet
  "#F97316", // orange
  "#84CC16", // lime
  "#60A5FA", // light blue
  "#14B8A6", // teal
  "#F43F5E", // rose
  "#EAB308", // yellow
];

/**
 * Deterministic color per track ID (or class fallback when untracked).
 */
export function getTrackColor(trackId: number | null, classId = 0): string {
  if (trackId !== null && trackId >= 0) {
    return TRACK_PALETTE[trackId % TRACK_PALETTE.length];
  }
  return TRACK_PALETTE[Math.abs(classId) % TRACK_PALETTE.length];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) {
    return `rgba(59, 130, 246, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
