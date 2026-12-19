import React, { useRef, useState } from 'react';

interface TouchJoystickProps {
  onChange: (x: number, y: number, sprint: boolean) => void;
  rotatedLandscape?: boolean;
  compact?: boolean;
}

export const TouchJoystick: React.FC<TouchJoystickProps> = ({
  onChange,
  rotatedLandscape = false,
  compact = false,
}) => {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [sprint, setSprint] = useState(false);

  const maxRadius = compact ? 34 : 42;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const sx = clientX - cx;
    const sy = clientY - cy;
    const dx = rotatedLandscape ? sy : sx;
    const dy = rotatedLandscape ? -sx : sy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxRadius);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    setKnob({ x: kx, y: ky });

    const normX = Math.abs(kx / maxRadius) < 0.06 ? 0 : kx / maxRadius;
    const normY = Math.abs(ky / maxRadius) < 0.06 ? 0 : ky / maxRadius;
    onChange(normX, normY, sprint || dist > maxRadius * 0.85);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onChange(0, 0, false);
  };

  return (
    <div
      data-testid="touch-joystick"
      className="flex items-end gap-2 mb-3 sm:mb-4 select-none touch-none pointer-events-auto"
    >
      <div
        ref={baseRef}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          pointerIdRef.current = e.pointerId;
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          reset();
        }}
        onPointerCancel={reset}
        className={`relative rounded-full bg-[#090d16]/85 border border-slate-600/80 flex items-center justify-center shadow-lg ${
          compact ? 'w-24 h-24' : 'w-28 h-28'
        }`}
      >
        <div
          className={`rounded-full border border-slate-700/70 pointer-events-none ${
            compact ? 'w-14 h-14' : 'w-16 h-16'
          }`}
        />
        <div
          style={{
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
          className={`absolute rounded-full bg-cyan-400/90 border-2 border-white shadow-md pointer-events-none ${
            compact ? 'w-9 h-9' : 'w-11 h-11'
          }`}
        />
      </div>

      <button
        type="button"
        onPointerDown={(e) => {
          e.stopPropagation();
          setSprint(true);
          onChange(knob.x / maxRadius, knob.y / maxRadius, true);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          setSprint(false);
          onChange(knob.x / maxRadius, knob.y / maxRadius, false);
        }}
        onPointerLeave={() => setSprint(false)}
        className={`${compact ? 'h-9 px-2.5 text-[11px]' : 'h-11 px-3.5 text-xs'} rounded-lg border font-bold uppercase tracking-wider transition-colors ${
          sprint
            ? 'bg-amber-400 text-slate-950 border-amber-300'
            : 'bg-[#090d16]/85 text-slate-200 border-slate-600/80'
        }`}
      >
        Sprint
      </button>
    </div>
  );
};
