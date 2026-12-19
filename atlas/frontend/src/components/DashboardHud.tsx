import React from "react";
import { ChevronDown, ChevronUp, Layers } from "lucide-react";
import { ConnectionState, SceneSummary, StreamMetrics } from "../types/vision";

interface DashboardHudProps {
  open: boolean;
  onToggle: () => void;
  connectionState: ConnectionState;
  metrics: StreamMetrics;
  scene: SceneSummary;
  frameSize: { width: number; height: number };
}

export const DashboardHud: React.FC<DashboardHudProps> = ({
  open,
  onToggle,
  connectionState,
  metrics,
  scene,
  frameSize,
}) => {
  const sortedCounts = Object.entries(scene.counts).sort((a, b) => b[1] - a[1]);

  return (
    <div className="pointer-events-auto w-full max-w-lg mx-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="rounded-2xl border border-slate-700/70 bg-slate-950/82 backdrop-blur-md shadow-2xl overflow-hidden">
        {/* Compact Always-Visible Summary Header */}
        <button
          type="button"
          onClick={onToggle}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-900/50 transition"
        >
          <div className="flex items-center gap-3 text-xs font-mono">
            <span className="text-sky-300 font-semibold">
              {metrics.clientFps} <span className="text-slate-400 font-normal">FPS</span>
            </span>
            <span className="text-slate-600">|</span>
            <span className="text-emerald-300 font-semibold">
              {metrics.rttMs} <span className="text-slate-400 font-normal">ms RTT</span>
            </span>
            <span className="text-slate-600">|</span>
            <span className="text-amber-300 font-semibold">
              {metrics.serverMs} <span className="text-slate-400 font-normal">ms GPU</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-semibold">
              <Layers className="h-3 w-3" />
              {scene.total}
            </span>
            {open ? (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            )}
          </div>
        </button>

        {/* Expanded Details */}
        {open && (
          <div className="px-3.5 pb-3.5 pt-1 border-t border-slate-800/80 space-y-3">
            {/* Object Class Counts */}
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-1.5">
                Scene Counts ({scene.total} objects)
              </p>
              {sortedCounts.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {sortedCounts.map(([cls, count]) => (
                    <span
                      key={cls}
                      className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700/80 text-xs text-slate-200"
                    >
                      {cls}: <span className="font-mono text-sky-300 font-semibold">{count}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No objects detected in current frame.</p>
              )}
            </div>

            {/* Stage Timings & Stream Diagnostics */}
            <div className="grid grid-cols-4 gap-1.5 text-[11px] font-mono">
              <div className="rounded-lg bg-slate-900/80 px-2 py-1.5 border border-slate-800">
                <div className="text-slate-500">Decode</div>
                <div className="text-slate-200">{metrics.timings.decode_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-lg bg-slate-900/80 px-2 py-1.5 border border-slate-800">
                <div className="text-slate-500">YOLO</div>
                <div className="text-slate-200">{metrics.timings.detect_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-lg bg-slate-900/80 px-2 py-1.5 border border-slate-800">
                <div className="text-slate-500">Track</div>
                <div className="text-slate-200">{metrics.timings.track_ms.toFixed(1)}ms</div>
              </div>
              <div className="rounded-lg bg-slate-900/80 px-2 py-1.5 border border-slate-800">
                <div className="text-slate-500">Serial</div>
                <div className="text-slate-200">{metrics.timings.serialize_ms.toFixed(1)}ms</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                Status: <strong className="text-slate-200">{connectionState}</strong>
              </span>
              <span>
                Frame: <strong className="text-slate-200">{frameSize.width}x{frameSize.height}</strong>
              </span>
              <span>
                Dropped: <strong className="text-slate-200">{metrics.droppedFrames}</strong>
              </span>
              {metrics.lastSegmentMs !== null && (
                <span>
                  SAM2: <strong className="text-sky-300">{metrics.lastSegmentMs}ms</strong>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
