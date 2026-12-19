const TRACK_PALETTE = [
  "#38BDF8", // sky
  "#34D399", // emerald
  "#FBBF24", // amber
  "#F472B6", // pink
  "#A78BFA", // violet
  "#FB7185", // rose
  "#2DD4BF", // teal
  "#FB923C", // orange
  "#60A5FA", // blue
  "#A3E635", // lime
  "#E879F9", // fuchsia
  "#22D3EE", // cyan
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
    return `rgba(56, 189, 248, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
