import React, { useState } from "react";
import { X } from "lucide-react";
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
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm h-full bg-atlas-panel border-l border-atlas-border text-slate-100 flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-atlas-border">
          <h2 className="text-base font-bold tracking-tight">Vision Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300"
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
              <label className="font-medium text-slate-300">Confidence Threshold</label>
              <span className="font-mono text-sky-300">{settings.conf.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={settings.conf}
              onChange={(e) => update({ conf: parseFloat(e.target.value) })}
              className="w-full accent-sky-400"
            />
          </div>

          {/* IoU Threshold */}
          <div>
            <div className="flex justify-between mb-1.5">
              <label className="font-medium text-slate-300">IoU NMS Threshold</label>
              <span className="font-mono text-sky-300">{settings.iou.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.9}
              step={0.05}
              value={settings.iou}
              onChange={(e) => update({ iou: parseFloat(e.target.value) })}
              className="w-full accent-sky-400"
            />
          </div>

          {/* Stream FPS */}
          <div>
            <label className="block font-medium text-slate-300 mb-2">Target Send FPS</label>
            <div className="grid grid-cols-6 gap-1.5">
              {FPS_OPTIONS.map((fps) => (
                <button
                  key={fps}
                  type="button"
                  onClick={() => update({ fps })}
                  className={`py-1.5 rounded-lg text-xs font-mono border transition ${
                    settings.fps === fps
                      ? "bg-sky-500/20 border-sky-400 text-sky-300 font-bold"
                      : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                  }`}
                >
                  {fps}
                </button>
              ))}
            </div>
          </div>

          {/* Capture Resolution */}
          <div>
            <label className="block font-medium text-slate-300 mb-2">
              Frame Resolution (Longest Side)
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {RES_OPTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => update({ resolution: res })}
                  className={`py-1.5 rounded-lg text-xs font-mono border transition ${
                    settings.resolution === res
                      ? "bg-sky-500/20 border-sky-400 text-sky-300 font-bold"
                      : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                  }`}
                >
                  {res}px
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-3 pt-1">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="font-medium text-slate-200">ByteTrack Tracking</p>
                <p className="text-xs text-slate-400">Persistent track IDs across frames</p>
              </div>
              <input
                type="checkbox"
                checked={settings.trackingEnabled}
                onChange={(e) => update({ trackingEnabled: e.target.checked })}
                className="h-5 w-5 accent-sky-400 rounded"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <p className="font-medium text-slate-200">SAM2 Tap-to-Segment</p>
                <p className="text-xs text-slate-400">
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
                className="h-5 w-5 accent-sky-400 rounded disabled:opacity-40"
              />
            </label>
          </div>

          {/* Video Fit Mode */}
          <div>
            <label className="block font-medium text-slate-300 mb-2">Preview Fit</label>
            <div className="grid grid-cols-2 gap-2">
              {(["contain", "cover"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => update({ fitMode: mode })}
                  className={`py-1.5 rounded-lg text-xs capitalize border transition ${
                    settings.fitMode === mode
                      ? "bg-sky-500/20 border-sky-400 text-sky-300 font-semibold"
                      : "bg-slate-900 border-slate-700 text-slate-400"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* YOLO Model Selector */}
          <div>
            <label className="block font-medium text-slate-300 mb-1.5">YOLO Model</label>
            <select
              value={settings.model}
              onChange={(e) => update({ model: e.target.value })}
              className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400"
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
              <label className="block font-medium text-slate-300 mb-1.5">
                Camera Device ({devices.length})
              </label>
              <select
                value={selectedDeviceId ?? ""}
                onChange={(e) => onSelectDevice(e.target.value)}
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-400"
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
              <label className="font-medium text-slate-300">
                Class Filter {settings.classes.length > 0 ? `(${settings.classes.length})` : "(All)"}
              </label>
              {settings.classes.length > 0 && (
                <button
                  type="button"
                  onClick={() => update({ classes: [] })}
                  className="text-xs text-sky-400 hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>
            <input
              type="text"
              value={classSearch}
              onChange={(e) => setClassSearch(e.target.value)}
              placeholder="Search COCO classes (e.g. person, cup)..."
              className="w-full mb-2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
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
                        ? "bg-sky-500/20 border-sky-400 text-sky-200 font-semibold"
                        : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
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
