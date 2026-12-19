import React, { useMemo, useRef, useState } from 'react';
import { Car, Check, Gauge, Palette, Sparkles, TrendingUp, Wrench } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import { CAR_BY_ID } from '../shared/carCatalog.ts';
import { getCarPerformanceStats } from '../shared/showroomLogic.ts';
import {
  formatMoney,
  getCarUpgradeCost,
  type CarCustomization,
  type ShowroomSnapshot,
} from '../shared/types.ts';

interface TuningModalProps {
  self: ShowroomSnapshot;
  focusInstanceId?: string | null;
  getCarThumbnail: (carId: string) => string;
  onCustomize: (instanceId: string, custom: CarCustomization) => void;
  onSelectActiveAndDrive: (instanceId: string) => void;
  onOpenCarUpgrades?: (instanceId: string) => void;
  onClose: () => void;
}

const PAINT_SWATCHES = [
  '#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#ec4899', '#f8fafc', '#111827',
];

const NEON_SWATCHES = [
  { label: 'Off', value: '' },
  { label: 'Cyan', value: '#22d3ee' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Magenta', value: '#ec4899' },
  { label: 'Violet', value: '#a855f7' },
];

export const TuningModal: React.FC<TuningModalProps> = ({
  self,
  focusInstanceId,
  getCarThumbnail,
  onCustomize,
  onSelectActiveAndDrive,
  onOpenCarUpgrades,
  onClose,
}) => {
  const allVehicles = useMemo(
    () => [
      ...self.placedCars.map((c) => ({ ...c, location: `Floor ${c.floor}` })),
      ...(self.ownedPlots || []).flatMap((bp, idx) =>
        (bp.placedCars || []).map((c) => ({ ...c, location: `Plot #${idx + 2} F${c.floor}` })),
      ),
      ...self.garage.map((g) => ({ ...g, location: 'Garage' })),
    ],
    [self.placedCars, self.ownedPlots, self.garage],
  );

  const [selectedId, setSelectedId] = useState<string>(
    focusInstanceId || self.activeCarInstanceId || allVehicles[0]?.instanceId || '',
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const selected = allVehicles.find((v) => v.instanceId === selectedId) || allVehicles[0];
  const carModel = selected ? CAR_BY_ID[selected.carId] : null;
  const custom: CarCustomization = selected?.custom || {};

  const stats = carModel ? getCarPerformanceStats(carModel, custom) : null;
  const engineLv = stats?.engineLevel || 0;
  const turboLv = stats?.turboLevel || 0;
  const handlingLv = stats?.handlingLevel || 0;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="tuning-modal"
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[560px] lg:w-full lg:max-w-5xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-3 sm:px-4 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Wrench className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                Apex Customs Garage
              </h2>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                Customize paint & neon underglow, upgrade Speed, Acceleration & Handling (+8% income/lv).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right">
              <div className="text-[10px] text-slate-400 uppercase">Cash</div>
              <div className="text-xs sm:text-sm font-extrabold text-emerald-400 tabular-nums whitespace-nowrap">{formatMoney(self.money)}</div>
            </div>
            <ModalCloseButton onClose={onClose} label="Close Customs Garage" />
          </div>
        </div>

        {allVehicles.length === 0 || !selected || !carModel || !stats ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Buy any car from the Dealership first to customize and tune it!
          </div>
        ) : (
          <div
            ref={scrollRef}
            onPointerDown={verticalDrag.onPointerDown}
            onClickCapture={verticalDrag.onClickCapture}
            style={{ touchAction: 'pan-y', overscrollBehaviorY: 'contain', overflowAnchor: 'none' }}
            className="flex-1 min-h-0 smooth-scroll-y lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12"
          >
            {/* Vehicle Selector Sidebar */}
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-800 smooth-scroll-y p-3 space-y-2 max-h-40 lg:max-h-none bg-[#0d1320]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Your Fleet ({allVehicles.length})
              </div>
              {allVehicles.map((v) => {
                const m = CAR_BY_ID[v.carId];
                if (!m) return null;
                const active = v.instanceId === selected.instanceId;
                const isStreetCar = self.activeCarInstanceId === v.instanceId;
                const thumb = getCarThumbnail(m.id);
                return (
                  <button
                    key={v.instanceId}
                    type="button"
                    onClick={() => setSelectedId(v.instanceId)}
                    className={`w-full p-2 rounded-xl border flex items-center gap-2.5 text-left cursor-pointer ${
                      active
                        ? 'bg-cyan-950/50 border-cyan-400'
                        : 'bg-[#111827] border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <div className="w-14 h-10 rounded bg-[#090d16] overflow-hidden shrink-0 flex items-center justify-center">
                      {thumb ? <img src={thumb} alt={`${m.brand} ${m.name} tuning preview`} title={`${m.brand} ${m.name}`} loading="lazy" decoding="async" className="w-full h-full object-cover" /> : <Car className="w-5 h-5 text-slate-600" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">{m.brand} {m.name}</div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                        <span>{v.location}</span>
                        {isStreetCar && <span className="text-amber-300 font-bold">· Active Ride</span>}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Customization & Performance Panel */}
            <div className="md:col-span-8 md:overflow-y-auto p-3 sm:p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111827] border border-slate-800 rounded-xl p-3">
                <div>
                  <div className="text-xs text-slate-400 uppercase font-bold">{carModel.brand}</div>
                  <div className="text-lg font-black text-white">{carModel.name}</div>
                  <div className="text-xs text-emerald-400 font-bold tabular-nums">
                    Income: +{formatMoney(stats.effectiveIncomePerSec)}/s ·
                    Speed: {stats.topSpeedKmh} km/h ·
                    Accel: {stats.accelMs2} ·
                    Handling: {stats.handlingScore}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenCarUpgrades && (
                    <button
                      type="button"
                      onClick={() => onOpenCarUpgrades(selected.instanceId)}
                      className="px-3 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <TrendingUp className="w-4 h-4" />
                      Income Lv {stats.carLevel}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectActiveAndDrive(selected.instanceId);
                      onClose();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Car className="w-4 h-4" />
                    Drive This Car Now
                  </button>
                </div>
              </div>

              {/* Paint & Rims */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-2">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Palette className="w-4 h-4 text-cyan-400" />
                    Body Paint (Free Respray)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PAINT_SWATCHES.map((hex) => {
                      const active = (custom.paintColor || selected.color || carModel.primaryColor).toLowerCase() === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => onCustomize(selected.instanceId, { ...custom, paintColor: hex })}
                          style={{ backgroundColor: hex }}
                          className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center cursor-pointer ${
                            active ? 'border-white scale-110' : 'border-slate-700'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5 text-white drop-shadow" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-2">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-pink-400" />
                    Neon Underglow
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NEON_SWATCHES.map((n) => {
                      const active = (custom.neonColor ?? carModel.glowColor ?? '') === n.value;
                      return (
                        <button
                          key={n.label}
                          type="button"
                          onClick={() => onCustomize(selected.instanceId, { ...custom, neonColor: n.value })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            active
                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                              : 'bg-slate-800 border-slate-700 text-slate-300'
                          }`}
                        >
                          {n.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Performance Upgrades */}
              <div className="bg-[#111827] border border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-amber-400" />
                  Performance Upgrades (Speed, Acceleration, Handling & +8% Income/Lv)
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      { key: 'engineLevel', label: 'Engine (Top Speed)', effect: '+10% Top Speed/lv', lv: engineLv },
                      { key: 'turboLevel', label: 'Twin Turbo (Accel)', effect: '+12% Accel/lv', lv: turboLv },
                      { key: 'handlingLevel', label: 'Suspension (Handling)', effect: '+8% Handling/lv', lv: handlingLv },
                    ] as const
                  ).map((stat) => {
                    const maxed = stat.lv >= 5;
                    const cost = maxed ? 0 : getCarUpgradeCost(carModel.price, stat.lv + 1);
                    const afford = self.money >= cost;
                    return (
                      <div key={stat.key} className="bg-[#090d16] border border-slate-800 rounded-xl p-3 flex flex-col justify-between gap-2">
                        <div>
                          <div className="flex items-center justify-between text-xs font-bold text-white">
                            <span>{stat.label}</span>
                            <span className="text-amber-300 shrink-0">Lv {stat.lv}/5</span>
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">{stat.effect}</div>
                          <div className="flex gap-1 mt-1.5">
                            {[1, 2, 3, 4, 5].map((i) => (
                              <div
                                key={i}
                                className={`h-1.5 flex-1 rounded-full ${i <= stat.lv ? 'bg-amber-400' : 'bg-slate-800'}`}
                              />
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`tune-upgrade-${stat.key}`}
                          disabled={maxed || !afford}
                          onClick={() =>
                            onCustomize(selected.instanceId, {
                              ...custom,
                              [stat.key]: stat.lv + 1,
                            })
                          }
                          className={`w-full py-1.5 rounded-lg text-[11px] font-extrabold ${
                            maxed
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/50'
                              : afford
                                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          {maxed ? 'MAXED' : `Upgrade · ${formatMoney(cost)}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
