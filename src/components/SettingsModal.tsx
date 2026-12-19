import React, { useRef } from 'react';
import { Camera, CloudRain, Cpu, Maximize2, Sliders, Sun, Volume2, VolumeX } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import type { TimePreset } from '../game/CityEngine.ts';
import type { GraphicsQuality, WeatherMode } from '../shared/types.ts';

interface SettingsModalProps {
  graphics: GraphicsQuality;
  timePreset: TimePreset;
  weather: WeatherMode | 'auto';
  cameraSensitivity: number;
  autoOrbitSpeed: number;
  muted: boolean;
  fps: number;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onChangeGraphics: (q: GraphicsQuality) => void;
  onChangeTime: (t: TimePreset) => void;
  onChangeWeather: (w: WeatherMode | 'auto') => void;
  onChangeCameraSensitivity: (v: number) => void;
  onChangeAutoOrbitSpeed: (v: number) => void;
  onToggleMute: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  graphics,
  timePreset,
  weather,
  cameraSensitivity,
  autoOrbitSpeed,
  muted,
  fps,
  isFullscreen = false,
  onToggleFullscreen,
  onChangeGraphics,
  onChangeTime,
  onChangeWeather,
  onChangeCameraSensitivity,
  onChangeAutoOrbitSpeed,
  onToggleMute,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const toggleFullscreen = async () => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
      return;
    }
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Optional in sandboxed frames
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="w-[88vw] max-w-[420px] sm:w-[76vw] sm:max-w-[480px] lg:w-full lg:max-w-xl h-full lg:h-auto lg:max-h-[90vh] bg-[#0b101b] border-l lg:border border-slate-700 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-3 sm:px-4 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sliders className="w-5 h-5 text-cyan-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-extrabold text-white truncate">Camera, Graphics & Audio</h2>
          </div>
          <ModalCloseButton onClose={onClose} label="Close Settings" />
        </div>

        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4 space-y-3.5"
        >
          {/* Camera Sensitivity & Orbit Speed */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-3">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-cyan-400" />
              Camera Speed & Touch Sensitivity
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-slate-300 font-semibold">
                <span>Touch / Mouse Sensitivity</span>
                <span className="text-cyan-300 font-bold tabular-nums">{cameraSensitivity.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={3.0}
                step={0.1}
                value={cameraSensitivity}
                onChange={(e) => onChangeCameraSensitivity(parseFloat(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-slate-300 font-semibold">
                <span>Idle Auto-Rotate Speed</span>
                <span className="text-amber-300 font-bold tabular-nums">
                  {autoOrbitSpeed <= 0.01 ? 'Off (Free-Fire)' : `${autoOrbitSpeed.toFixed(2)} rad/s`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3.5}
                step={0.1}
                value={autoOrbitSpeed}
                onChange={(e) => onChangeAutoOrbitSpeed(parseFloat(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Graphics Quality */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-cyan-400" />
                Graphics & Frame Rate Target
              </div>
              <span className="text-[11px] font-bold text-emerald-400 tabular-nums">{fps} FPS</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Auto 60FPS' },
                  { id: 'low', label: 'Battery' },
                  { id: 'medium', label: 'Balanced' },
                  { id: 'high', label: 'Ultra 3D' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onChangeGraphics(g.id)}
                  className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    graphics === g.id
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {/* Day / Night Cycle */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Sun className="w-4 h-4 text-amber-300" />
              Day & Night Cycle
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: 'cycle', label: 'Live 24h' },
                  { id: 'dawn', label: 'Dawn' },
                  { id: 'noon', label: 'Noon' },
                  { id: 'sunset', label: 'Sunset' },
                  { id: 'night', label: 'Night' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTime(t.id)}
                  className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    timePreset === t.id
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Weather */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <CloudRain className="w-4 h-4 text-sky-400" />
              Dynamic Weather
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'clear', label: 'Clear' },
                  { id: 'sunset', label: 'Golden' },
                  { id: 'overcast', label: 'Cloudy' },
                  { id: 'rain', label: 'Rain' },
                ] as const
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onChangeWeather(w.id)}
                  className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    weather === w.id
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          {/* Audio & Fullscreen */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onToggleMute}
              className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
              {muted ? 'Sound Effects: Off' : 'Sound Effects: On'}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="py-2.5 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Mode'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
