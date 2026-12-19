import React, { useState } from "react";
import { Camera, Cpu, Filter, SlidersHorizontal, X } from "lucide-react";
import { VideoDeviceInfo } from "../hooks/useCamera";
import { VisionSettings } from "../types/vision";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: VisionSettings;
  onUpdateSettings: (next: VisionSettings) => void;
  availableModels: string[];
  availableClasses: string[];
  samEnabledOnServer: boolean;
  devices: VideoDeviceInfo[];
  selectedDeviceId: string | null;
  onSelectDevice: (deviceId: string) => void;
}

const FPS_OPTIONS = [4, 8, 12, 15, 20, 24];
const RES_OPTIONS = [320, 480, 640, 800];
const QUICK_CLASSES = [
  "person",
  "chair",
  "laptop",
  "cell phone",
  "cup",
  "bottle",
  "backpack",
  "car",
  "dog",
  "cat",
];

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  availableModels,
  availableClasses,
  samEnabledOnServer,
  devices,
  selectedDeviceId,
  onSelectDevice,
}) => {
  const [classSearch, setClassSearch] = useState("");

  if (!open) return null;

  const update = (patch: Partial<VisionSettings>) => {
    onUpdateSettings({ ...settings, ...patch });
  };

  const toggleClass = (cls: string) => {
    const exists = settings.classes.includes(cls);
    const nextClasses = exists
      ? settings.classes.filter((c) => c !== cls)
      : [...settings.classes, cls];
    update({ classes: nextClasses });
  };

  const displayClasses = classSearch.trim()
    ? (availableClasses.length > 0 ? availableClasses : QUICK_CLASSES).filter((c) =>
        c.toLowerCase().includes(classSearch.trim().toLowerCase())
      )
    : Array.from(new Set([...settings.classes, ...QUICK_CLASSES]));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-sm h-full bg-atlas-panel border-l border-atlas-border text-zinc-100 flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-atlas-border bg-black">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-blue-500" />
            <h2 className="text-sm font-semibold tracking-tight uppercase">
              Pipeline Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-md bg-atlas-panel border border-atlas-border hover:border-zinc-600 flex items-center justify-center text-zinc-300"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 text-sm">
          {/* Confidence Threshold */}
          <div>
            <div className="flex justify-between mb-1.5">
              <label className="font-medium text-zinc-300">Confidence Threshold</label>
              <span className="font-mono text-blue-400 tabular-nums">
                {settings.conf.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={settings.conf}
              onChange={(e) => update({ conf: parseFloat(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          {/* IoU Threshold */}
          <div>
            <div className="flex justify-between mb-1.5">
              <label className="font-medium text-zinc-300">IoU NMS Threshold</label>
              <span className="font-mono text-blue-400 tabular-nums">
                {settings.iou.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.9}
              step={0.05}
              value={settings.iou}
              onChange={(e) => update({ iou: parseFloat(e.target.value) })}
              className="w-full accent-blue-600"
            />
          </div>

          {/* Stream FPS */}
          <div>
            <label className="block font-medium text-zinc-300 mb-2">Target Send FPS</label>
            <div className="grid grid-cols-6 gap-1.5">
              {FPS_OPTIONS.map((fps) => (
                <button
                  key={fps}
                  type="button"
                  onClick={() => update({ fps })}
                  className={`py-1.5 rounded-md text-xs font-mono border transition ${
                    settings.fps === fps
                      ? "bg-blue-600 border-blue-500 text-white font-semibold"
                      : "bg-black border-atlas-border text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  {fps}
                </button>
              ))}
            </div>
          </div>

          {/* Capture Resolution */}
          <div>
            <label className="block font-medium text-zinc-300 mb-2">
              Frame Resolution (Longest Side)
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {RES_OPTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => update({ resolution: res })}
                  className={`py-1.5 rounded-md text-xs font-mono border transition ${
                    settings.resolution === res
                      ? "bg-blue-600 border-blue-500 text-white font-semibold"
                      : "bg-black border-atlas-border text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  {res}px
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-3 pt-1 border-t border-atlas-border">
            <label className="flex items-center justify-between cursor-pointer pt-2">
              <div>
                <p className="font-medium text-zinc-200">ByteTrack Tracking</p>
                <p className="text-xs text-zinc-500">Persistent track IDs across frames</p>
              </div>
              <input
                type="checkbox"
                checked={settings.trackingEnabled}
                onChange={(e) => update({ trackingEnabled: e.target.checked })}
                className="h-4 w-4 accent-blue-600 rounded"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="font-medium text-zinc-200">SAM2 Tap-to-Segment</p>
                <p className="text-xs text-zinc-500">
                  {samEnabledOnServer
                    ? "Tap any object or point to segment"
                    : "Disabled on server"}
                </p>
              </div>
              <input
                type="checkbox"
                disabled={!samEnabledOnServer}
                checked={settings.masksEnabled && samEnabledOnServer}
                onChange={(e) => update({ masksEnabled: e.target.checked })}
                className="h-4 w-4 accent-blue-600 rounded disabled:opacity-40"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="font-medium text-zinc-200">Persistent Mask Tracking</p>
                <p className="text-xs text-zinc-500">
                  Follow tapped object mask across frames
                </p>
              </div>
              <input
                type="checkbox"
                disabled={!samEnabledOnServer || !settings.masksEnabled}
                checked={settings.maskTracking && settings.masksEnabled && samEnabledOnServer}
                onChange={(e) => update({ maskTracking: e.target.checked })}
                className="h-4 w-4 accent-blue-600 rounded disabled:opacity-40"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="font-medium text-zinc-200">Zone Entry Audio Chime</p>
                <p className="text-xs text-zinc-500">
                  Play subtle beep when a track enters drawn zone
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.zoneBeep}
                onChange={(e) => update({ zoneBeep: e.target.checked })}
                className="h-4 w-4 accent-blue-600 rounded"
              />
            </label>
          </div>

          {/* Video Fit Mode */}
          <div>
            <label className="block font-medium text-zinc-300 mb-2">Preview Fit</label>
            <div className="grid grid-cols-2 gap-2">
              {(["contain", "cover"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => update({ fitMode: mode })}
                  className={`py-1.5 rounded-md text-xs capitalize border transition ${
                    settings.fitMode === mode
                      ? "bg-blue-600 border-blue-500 text-white font-semibold"
                      : "bg-black border-atlas-border text-zinc-400 hover:border-zinc-600"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* YOLO Model Selector */}
          <div>
            <label className="flex items-center gap-1.5 font-medium text-zinc-300 mb-1.5">
              <Cpu className="h-3.5 w-3.5 text-blue-400" /> YOLO Model
            </label>
            <select
              value={settings.model}
              onChange={(e) => update({ model: e.target.value })}
              className="w-full rounded-md bg-black border border-atlas-border px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
            >
              {(availableModels.length > 0
                ? availableModels
                : ["yolo26n.pt", "yolo26s.pt", "yolo11n.pt", "yolo11s.pt"]
              ).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          {/* Camera Device Picker */}
          {devices.length > 0 && (
            <div>
              <label className="flex items-center gap-1.5 font-medium text-zinc-300 mb-1.5">
                <Camera className="h-3.5 w-3.5 text-blue-400" /> Camera Device ({devices.length})
              </label>
              <select
                value={selectedDeviceId ?? ""}
                onChange={(e) => onSelectDevice(e.target.value)}
                className="w-full rounded-md bg-black border border-atlas-border px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
              >
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Class Filter */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="flex items-center gap-1.5 font-medium text-zinc-300">
                <Filter className="h-3.5 w-3.5 text-blue-400" /> Class Filter{" "}
                {settings.classes.length > 0 ? `(${settings.classes.length})` : "(All)"}
              </label>
              {settings.classes.length > 0 && (
                <button
                  type="button"
                  onClick={() => update({ classes: [] })}
                  className="text-xs text-blue-400 hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>
            <input
              type="text"
              value={classSearch}
              onChange={(e) => setClassSearch(e.target.value)}
              placeholder="Filter classes (e.g. person, cup)..."
              className="w-full mb-2 rounded-md bg-black border border-atlas-border px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500"
            />
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
              {displayClasses.slice(0, 30).map((cls) => {
                const active = settings.classes.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleClass(cls)}
                    className={`px-2 py-1 rounded-md text-xs border transition ${
                      active
                        ? "bg-blue-600 border-blue-500 text-white font-semibold"
                        : "bg-black border-atlas-border text-zinc-400 hover:border-zinc-600"
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
