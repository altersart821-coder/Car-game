import React from 'react';
import { ChevronLeft, ChevronRight, Flame, LogOut, Megaphone, Octagon } from 'lucide-react';

interface DrivingControlsProps {
  speedKmh: number;
  nitro: number;
  carName: string;
  onDriveInput: (patch: {
    throttle?: number;
    brake?: number;
    steer?: number;
    nitro?: boolean;
    handbrake?: boolean;
  }) => void;
  onHorn: () => void;
  onExitCar: () => void;
}

export const DrivingControls: React.FC<DrivingControlsProps> = ({
  speedKmh,
  nitro,
  carName,
  onDriveInput,
  onHorn,
  onExitCar,
}) => {
  return (
    <div className="w-full flex items-end justify-between gap-2 select-none touch-none pointer-events-none">
      {/* Left Side: Landscape Steering Pads */}
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onDriveInput({ steer: -1 });
          }}
          onPointerUp={() => onDriveInput({ steer: 0 })}
          onPointerCancel={() => onDriveInput({ steer: 0 })}
          onPointerLeave={() => onDriveInput({ steer: 0 })}
          className="w-16 h-16 rounded-2xl bg-[#090d16]/90 active:bg-cyan-500 active:text-slate-950 border border-slate-600/80 text-white flex items-center justify-center shadow-lg"
          aria-label="Steer Left"
        >
          <ChevronLeft className="w-8 h-8" />
        </button>
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onDriveInput({ steer: 1 });
          }}
          onPointerUp={() => onDriveInput({ steer: 0 })}
          onPointerCancel={() => onDriveInput({ steer: 0 })}
          onPointerLeave={() => onDriveInput({ steer: 0 })}
          className="w-16 h-16 rounded-2xl bg-[#090d16]/90 active:bg-cyan-500 active:text-slate-950 border border-slate-600/80 text-white flex items-center justify-center shadow-lg"
          aria-label="Steer Right"
        >
          <ChevronRight className="w-8 h-8" />
        </button>
      </div>

      {/* Center Compact Speedometer & Nitro Gauge */}
      <div className="pointer-events-auto bg-[#090d16]/90 border border-slate-700/90 rounded-xl px-3.5 py-2 shadow-lg flex items-center gap-3">
        <div>
          <div className="text-[10px] font-bold text-slate-400 truncate max-w-[140px]">{carName}</div>
          <div className="text-xl font-black text-white tabular-nums leading-none">
            {speedKmh} <span className="text-[11px] font-bold text-cyan-400">KM/H</span>
          </div>
        </div>
        <div className="w-px h-8 bg-slate-800" />
        <div className="w-20">
          <div className="flex items-center justify-between text-[10px] font-bold text-amber-300 mb-1">
            <span>NITRO</span>
            <span>{nitro}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-100"
              style={{ width: `${nitro}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onHorn}
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          title="Horn (H)"
        >
          <Megaphone className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onExitCar}
          className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-extrabold text-xs flex items-center gap-1 cursor-pointer"
          title="Exit Vehicle (F)"
        >
          <LogOut className="w-3.5 h-3.5" />
          Exit
        </button>
      </div>

      {/* Right Side: Nitro, Handbrake, Brake/Rev, Gas Pedals */}
      <div className="pointer-events-auto flex items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onDriveInput({ nitro: true });
            }}
            onPointerUp={() => onDriveInput({ nitro: false })}
            onPointerCancel={() => onDriveInput({ nitro: false })}
            onPointerLeave={() => onDriveInput({ nitro: false })}
            className="w-12 h-11 rounded-xl bg-amber-500/90 active:bg-amber-400 text-slate-950 font-black flex items-center justify-center shadow-lg"
            title="Nitro Boost (Shift)"
          >
            <Flame className="w-5 h-5" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onDriveInput({ handbrake: true });
            }}
            onPointerUp={() => onDriveInput({ handbrake: false })}
            onPointerCancel={() => onDriveInput({ handbrake: false })}
            onPointerLeave={() => onDriveInput({ handbrake: false })}
            className="w-12 h-11 rounded-xl bg-slate-800/95 active:bg-slate-600 border border-slate-600 text-slate-100 text-[10px] font-extrabold flex flex-col items-center justify-center shadow-lg"
            title="Drift / Handbrake (Space)"
          >
            <Octagon className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onDriveInput({ brake: 1 });
          }}
          onPointerUp={() => onDriveInput({ brake: 0 })}
          onPointerCancel={() => onDriveInput({ brake: 0 })}
          onPointerLeave={() => onDriveInput({ brake: 0 })}
          className="w-14 h-16 rounded-2xl bg-rose-950/90 active:bg-rose-500 border border-rose-500/70 text-rose-100 font-extrabold text-[11px] flex items-center justify-center shadow-lg"
        >
          REV
        </button>

        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onDriveInput({ throttle: 1 });
          }}
          onPointerUp={() => onDriveInput({ throttle: 0 })}
          onPointerCancel={() => onDriveInput({ throttle: 0 })}
          onPointerLeave={() => onDriveInput({ throttle: 0 })}
          className="w-16 h-24 rounded-2xl bg-emerald-600/95 active:bg-emerald-400 border border-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center shadow-lg"
        >
          GAS
        </button>
      </div>
    </div>
  );
};
