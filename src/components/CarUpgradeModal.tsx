import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Car, Gauge, Store, TrendingUp, Wrench } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import { CAR_BY_ID } from '../shared/carCatalog.ts';
import { getCarPerformanceStats } from '../shared/showroomLogic.ts';
import {
  formatMoney,
  getCarLevel,
  getCarLevelUpgradeCost,
  getEffectiveCarIncome,
  MARKETPLACE_MIN_CAR_LEVEL,
  MAX_CAR_LEVEL,
  type ShowroomSnapshot,
} from '../shared/types.ts';

interface CarUpgradeModalProps {
  self: ShowroomSnapshot;
  focusInstanceId?: string | null;
  getCarThumbnail: (carId: string) => string;
  onUpgradeCar: (instanceId: string, levels: number) => void;
  onDriveCar?: (instanceId: string) => void;
  onOpenTuning?: (instanceId: string) => void;
  onOpenMarketplace: () => void;
  onClose: () => void;
}

export const CarUpgradeModal: React.FC<CarUpgradeModalProps> = ({
  self,
  focusInstanceId,
  getCarThumbnail,
  onUpgradeCar,
  onDriveCar,
  onOpenTuning,
  onOpenMarketplace,
  onClose,
}) => {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const cars = useMemo(() => {
    const branchCars = (self.ownedPlots || []).flatMap((bp, idx) =>
      (bp.placedCars || []).map((c) => ({
        location: `Plot #${idx + 2} F${c.floor} · P${c.slot + 1}`,
        instanceId: c.instanceId,
        carId: c.carId,
        custom: c.custom,
      })),
    );
    const list = [
      ...self.placedCars.map((c) => ({
        location: `Showroom F${c.floor} · Podium ${c.slot + 1}`,
        instanceId: c.instanceId,
        carId: c.carId,
        custom: c.custom,
      })),
      ...branchCars,
      ...self.garage.map((g) => ({
        location: 'Garage',
        instanceId: g.instanceId,
        carId: g.carId,
        custom: g.custom,
      })),
    ];
    if (focusInstanceId) {
      list.sort((a, b) => (a.instanceId === focusInstanceId ? -1 : b.instanceId === focusInstanceId ? 1 : 0));
    }
    return list;
  }, [self.placedCars, self.ownedPlots, self.garage, focusInstanceId]);

  useEffect(() => {
    const missing = Array.from(new Set(cars.map((c) => c.carId))).filter((id) => !thumbs[id]);
    if (missing.length === 0) return;
    const next: Record<string, string> = {};
    for (const id of missing) {
      const url = getCarThumbnail(id);
      if (url) next[id] = url;
    }
    if (Object.keys(next).length > 0) {
      setThumbs((prev) => ({ ...prev, ...next }));
    }
  }, [cars, thumbs, getCarThumbnail]);

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="car-upgrade-modal"
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[560px] lg:w-full lg:max-w-5xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-3 sm:px-5 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                Car Upgrades
              </h2>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                Level up passive income (Lv 1–{MAX_CAR_LEVEL}) and tune Speed, Acceleration & Handling.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 rounded-lg bg-[#090d16] border border-slate-700 text-right">
              <div className="text-[9px] uppercase text-slate-400">Cash</div>
              <div className="text-xs sm:text-sm font-black text-emerald-400 tabular-nums whitespace-nowrap">{formatMoney(self.money)}</div>
            </div>
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="hidden sm:flex px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-emerald-300 text-xs font-bold items-center gap-1.5 cursor-pointer"
            >
              <Store className="w-4 h-4" />
              Market
            </button>
            <ModalCloseButton onClose={onClose} label="Close Car Upgrades" />
          </div>
        </div>

        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehaviorY: 'contain', overflowAnchor: 'none' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4"
        >
          {cars.length === 0 ? (
            <div className="p-8 rounded-xl bg-[#0d1320] border border-slate-800 text-center text-sm text-slate-400">
              Buy a car at the Dealership and place it in your Showroom to upgrade its level up to {MAX_CAR_LEVEL}.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pb-4">
              {cars.map((item) => {
                const car = CAR_BY_ID[item.carId];
                if (!car) return null;
                const isFocused = item.instanceId === focusInstanceId;
                const curLv = getCarLevel(item.custom);
                const isMax = curLv >= MAX_CAR_LEVEL;
                const stats = getCarPerformanceStats(car, item.custom);
                const curIncome = stats.effectiveIncomePerSec;
                const nextIncome = isMax
                  ? curIncome
                  : getEffectiveCarIncome(car.incomePerSec, { ...(item.custom || {}), carLevel: curLv + 1 });

                const cost1 = isMax ? 0 : getCarLevelUpgradeCost(car.price, curLv);
                let cost5 = 0;
                const steps5 = Math.min(5, MAX_CAR_LEVEL - curLv);
                for (let i = 0; i < steps5; i++) cost5 += getCarLevelUpgradeCost(car.price, curLv + i);

                const marketReady = curLv >= MARKETPLACE_MIN_CAR_LEVEL;

                return (
                  <div
                    key={item.instanceId}
                    className={`p-3.5 rounded-xl bg-[#111827] border flex flex-col justify-between gap-3 ${
                      isFocused ? 'border-emerald-400 ring-2 ring-emerald-400/40' : 'border-slate-700/90'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-24 h-16 rounded-lg bg-[#1e3a5f] overflow-hidden shrink-0 border border-slate-800 flex items-center justify-center">
                        {thumbs[car.id] ? (
                          <img src={thumbs[car.id]} alt={`${car.brand} ${car.name} vehicle upgrade preview`} title={`${car.brand} ${car.name}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <Car className="w-7 h-7 text-slate-300" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-extrabold text-white truncate">
                            {car.brand} {car.name}
                          </div>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-black tabular-nums shrink-0">
                            Lv {curLv}/{MAX_CAR_LEVEL}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex items-center justify-between">
                          <span>{isFocused ? 'Selected Car · ' : ''}{item.location}</span>
                          <span className={marketReady ? 'text-emerald-400 font-bold' : 'text-amber-300'}>
                            {marketReady
                              ? 'Market Ready'
                              : `Market at Lv ${MARKETPLACE_MIN_CAR_LEVEL}`}
                          </span>
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-2 text-xs bg-[#090d16] rounded-lg p-2 border border-slate-800">
                          <div>
                            <div className="text-[10px] uppercase text-slate-400">Current Income</div>
                            <div className="font-bold text-emerald-400 tabular-nums">
                              +{formatMoney(curIncome)}/s
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] uppercase text-slate-400">
                              {isMax ? 'Max Level Reached' : `Next (Lv ${curLv + 1})`}
                            </div>
                            <div className="font-bold text-cyan-300 tabular-nums">
                              +{formatMoney(nextIncome)}/s
                            </div>
                          </div>
                        </div>

                        <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-300 font-semibold tabular-nums">
                          <span className="flex items-center gap-1 text-cyan-300">
                            <Gauge className="w-3 h-3" />
                            {stats.topSpeedKmh} km/h
                          </span>
                          <span className="text-slate-600">·</span>
                          <span>Accel {stats.accelMs2}</span>
                          <span className="text-slate-600">·</span>
                          <span>Handling {stats.handlingScore}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isMax ? (
                        <>
                          <button
                            type="button"
                            disabled={self.money < cost1}
                            onClick={() => onUpgradeCar(item.instanceId, 1)}
                            className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1 transition-colors ${
                              self.money >= cost1
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                            }`}
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            +1 Lv · {formatMoney(cost1)}
                          </button>
                          <button
                            type="button"
                            disabled={steps5 <= 1 || self.money < cost5}
                            onClick={() => onUpgradeCar(item.instanceId, steps5)}
                            className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1 transition-colors ${
                              steps5 > 1 && self.money >= cost5
                                ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
                            }`}
                          >
                            +{steps5} Lv · {formatMoney(cost5)}
                          </button>
                        </>
                      ) : (
                        <div className="flex-1 py-2 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-center text-xs font-black text-emerald-300">
                          MAX LEVEL {MAX_CAR_LEVEL}
                        </div>
                      )}
                      {onOpenTuning && (
                        <button
                          type="button"
                          onClick={() => onOpenTuning(item.instanceId)}
                          className="py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-400/50 text-amber-300 text-xs font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          Tune
                        </button>
                      )}
                      {onDriveCar && (
                        <button
                          type="button"
                          onClick={() => {
                            onDriveCar(item.instanceId);
                            onClose();
                          }}
                          className="py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                        >
                          Drive
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
