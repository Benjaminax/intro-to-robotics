import React from "react";
import { ChevronDown, ChevronUp, Cpu, Gauge, Layers } from "lucide-react";
import { ConnectionState, SceneSummary, StreamMetrics, ZoneStats } from "../types/vision";

interface DashboardHudProps {
  open: boolean;
  onToggle: () => void;
  connectionState: ConnectionState;
  metrics: StreamMetrics;
  scene: SceneSummary;
  frameSize: { width: number; height: number };
  hasZone: boolean;
  zoneStats: ZoneStats;
}

export const DashboardHud: React.FC<DashboardHudProps> = ({
  open,
  onToggle,
  connectionState,
  metrics,
  scene,
  frameSize,
  hasZone,
  zoneStats,
}) => {
  const sortedCounts = Object.entries(scene.counts).sort((a, b) => b[1] - a[1]);

  return (
    <div className="pointer-events-auto w-full max-w-lg mx-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="rounded-lg border border-atlas-border bg-black/90 backdrop-blur-md shadow-2xl overflow-hidden">
        {/* Compact Always-Visible Summary Header */}
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-atlas-panel/70 transition"
        >
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className="flex items-center gap-1.5 text-blue-400 font-semibold">
              <Gauge className="h-3.5 w-3.5" />
              {metrics.clientFps}{" "}
              <span className="text-zinc-500 font-sans font-normal">FPS</span>
            </span>
            <span className="text-zinc-700">|</span>
            <span className="text-zinc-100 font-semibold">
              {metrics.rttMs}{" "}
              <span className="text-zinc-500 font-sans font-normal">ms RTT</span>
            </span>
            <span className="text-zinc-700">|</span>
            <span className="flex items-center gap-1 text-zinc-200 font-semibold">
              <Cpu className="h-3 w-3 text-blue-400" />
              {metrics.serverMs}
              <span className="text-zinc-500 font-sans font-normal">ms</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600/15 border border-blue-500/35 text-blue-400 text-xs font-semibold tabular-nums">
              <Layers className="h-3 w-3" />
              {scene.total}
            </span>
            {open ? (
              <ChevronDown className="h-4 w-4 text-zinc-400" />
            ) : (
              <ChevronUp className="h-4 w-4 text-zinc-400" />
            )}
          </div>
        </button>

        {/* Expanded Details */}
        {open && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-atlas-border space-y-3 bg-atlas-panel/70">
            {/* Object Class Counts */}
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold mb-1.5">
                Scene Counts ({scene.total} objects)
              </p>
              {sortedCounts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {sortedCounts.map(([cls, count]) => (
                    <span
                      key={cls}
                      className="px-2 py-0.5 rounded bg-black border border-atlas-border text-xs text-zinc-200"
                    >
                      {cls}:{" "}
                      <span className="font-mono text-blue-400 font-semibold tabular-nums">
                        {count}
                      </span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No objects detected in current frame.</p>
              )}
            </div>

            {/* Stage Timings & Stream Diagnostics */}
            <div className="grid grid-cols-5 gap-1.5 text-[11px] font-mono tabular-nums">
              <div className="rounded-md bg-black px-2 py-1.5 border border-atlas-border">
                <div className="text-zinc-500 font-sans">Decode</div>
                <div className="text-zinc-200">{metrics.timings.decode_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-md bg-black px-2 py-1.5 border border-atlas-border">
                <div className="text-zinc-500 font-sans">YOLO</div>
                <div className="text-zinc-200">{metrics.timings.detect_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-md bg-black px-2 py-1.5 border border-atlas-border">
                <div className="text-zinc-500 font-sans">Track</div>
                <div className="text-zinc-200">{metrics.timings.track_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-md bg-black px-2 py-1.5 border border-atlas-border">
                <div className="text-zinc-500 font-sans">SAM2</div>
                <div className="text-zinc-200">{metrics.timings.segment_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-md bg-black px-2 py-1.5 border border-atlas-border">
                <div className="text-zinc-500 font-sans">Pack</div>
                <div className="text-zinc-200">{metrics.timings.serialize_ms.toFixed(1)}ms</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                Status: <strong className="text-zinc-200">{connectionState}</strong>
              </span>
              <span>
                Frame:{" "}
                <strong className="font-mono text-zinc-200">
                  {frameSize.width}x{frameSize.height}
                </strong>
              </span>
              <span>
                Dropped: <strong className="font-mono text-zinc-200">{metrics.droppedFrames}</strong>
              </span>
              {hasZone && (
                <span>
                  Zone:{" "}
                  <strong className="font-mono text-blue-400">
                    {zoneStats.insideCount} ({zoneStats.entriesCount} total)
                  </strong>
                </span>
              )}
              {metrics.lastSegmentMs !== null && (
                <span>
                  Tap Seg: <strong className="font-mono text-blue-400">{metrics.lastSegmentMs}ms</strong>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
