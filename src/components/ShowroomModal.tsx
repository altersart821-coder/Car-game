import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  ArrowUpCircle,
  Building2,
  Car,
  DollarSign,
  Lock,
  Package,
  Store,
  Warehouse,
} from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useHorizontalDragScroll, useVerticalDragScroll } from './useSmoothScroll.ts';
import { CAR_BY_ID, TIER_METADATA } from '../shared/carCatalog.ts';
import { formatShowroomFloorLabel } from '../shared/cityLayout.ts';
import { getFloorCarsAndEarnings } from '../shared/showroomLogic.ts';
import {
  formatMoney,
  getCarLevel,
  getEffectiveCarIncome,
  getSellValue,
  getSlotsPerFloorForLevel,
  MAX_SHOWROOM_LEVEL,
  type PlacedCar,
  type ShowroomSnapshot,
} from '../shared/types.ts';

interface ShowroomModalProps {
  self: ShowroomSnapshot;
  activePlotIndex?: number;
  initialFloor: number;
  initialPickingSlot?: { floor: number; slot: number } | null;
  getCarThumbnail: (carId: string) => string;
  onOpenShowroomUpgrades: () => void;
  onPlaceCarriedCar: (floor: number, slot: number) => void;
  onStoreCarriedCar: () => void;
  onPlaceCar: (instanceId: string, floor: number, slot: number) => void;
  onMoveSlot: (instanceId: string, toFloor: number, toSlot: number) => void;
  onUnplaceCar: (instanceId: string) => void;
  onSellCar: (instanceId: string) => void;
  onDriveCar: (instanceId: string) => void;
  onOpenCarUpgrades: () => void;
  onOpenMarketplace: () => void;
  onGoToFloor: (floor: number) => void;
  onClose: () => void;
}

export const ShowroomModal: React.FC<ShowroomModalProps> = ({
  self,
  activePlotIndex,
  initialFloor,
  initialPickingSlot = null,
  getCarThumbnail,
  onOpenShowroomUpgrades,
  onPlaceCarriedCar,
  onStoreCarriedCar,
  onPlaceCar,
  onMoveSlot,
  onUnplaceCar,
  onSellCar,
  onDriveCar,
  onOpenCarUpgrades,
  onOpenMarketplace,
  onGoToFloor,
  onClose,
}) => {
  const activeBranch =
    activePlotIndex !== undefined && activePlotIndex !== self.plotIndex
      ? (self.ownedPlots || []).find((p) => p.plotIndex === activePlotIndex && p.built)
      : undefined;
  const targetLevel = activeBranch ? activeBranch.level : self.level;
  const targetExp = activeBranch ? activeBranch.expansionLevel || 0 : self.expansionLevel || 0;
  const targetPlacedCars = activeBranch ? activeBranch.placedCars : self.placedCars;

  const [selectedFloor, setSelectedFloor] = useState(
    Math.min(targetLevel, Math.max(1, initialPickingSlot?.floor ?? initialFloor)),
  );
  const [movingInstanceId, setMovingInstanceId] = useState<string | null>(null);
  const [pickingSlot, setPickingSlot] = useState<{ floor: number; slot: number } | null>(initialPickingSlot);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const floorTabsRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const floorDrag = useHorizontalDragScroll(floorTabsRef);
  const mainDrag = useVerticalDragScroll(mainScrollRef);

  useEffect(() => {
    const ids = new Set<string>();
    targetPlacedCars.forEach((c) => ids.add(c.carId));
    self.garage.forEach((g) => ids.add(g.carId));
    if (self.carriedCar) ids.add(self.carriedCar.carId);
    const missing = Array.from(ids).filter((id) => !thumbs[id]);
    if (missing.length === 0) return;
    const next: Record<string, string> = {};
    for (const id of missing) {
      const url = getCarThumbnail(id);
      if (url) next[id] = url;
    }
    if (Object.keys(next).length > 0) {
      setThumbs((prev) => ({ ...prev, ...next }));
    }
  }, [targetPlacedCars, self.garage, self.carriedCar, thumbs, getCarThumbnail]);

  const carriedModel = self.carriedCar ? CAR_BY_ID[self.carriedCar.carId] : null;
  const maxSlots = getSlotsPerFloorForLevel(targetLevel, targetExp);
  const slotIndices = Array.from({ length: maxSlots }, (_, i) => i);
  const slotCars: (PlacedCar | undefined)[] = slotIndices.map((slotIdx) =>
    targetPlacedCars.find((c) => c.floor === selectedFloor && c.slot === slotIdx),
  );
  const selectedFloorStats = getFloorCarsAndEarnings(targetPlacedCars, selectedFloor);

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="showroom-modal"
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[560px] lg:w-full lg:max-w-5xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Header — Single non-wrapping row with pinned Close button */}
        <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-5 h-5 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                {activeBranch ? 'Branch Showroom' : 'Showroom'} · {targetLevel} Floor{targetLevel > 1 ? 's' : ''}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {targetPlacedCars.length}/{targetLevel * maxSlots} Podiums ·{' '}
                <span className="text-emerald-400 font-semibold">Total +{formatMoney(self.incomePerSec)}/s</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCarUpgrades}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold cursor-pointer"
            >
              Car Upgrades
            </button>
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold items-center gap-1 cursor-pointer"
            >
              <Store className="w-3.5 h-3.5 text-emerald-400" />
              Market
            </button>
            <button
              type="button"
              onClick={onOpenShowroomUpgrades}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs font-extrabold items-center gap-1 bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer transition-colors"
            >
              <ArrowUpCircle className="w-3.5 h-3.5" />
              Upgrade
            </button>
            <ModalCloseButton onClose={onClose} label="Close Showroom Manager" />
          </div>
        </div>

        {/* Floor Tabs & Quick Actions */}
        <div
          ref={floorTabsRef}
          onPointerDown={floorDrag.onPointerDown}
          onClickCapture={floorDrag.onClickCapture}
          style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }}
          className="shrink-0 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#0d1320] flex items-center gap-1.5 smooth-scroll-x no-scrollbar"
        >
          {Array.from({ length: Math.min(MAX_SHOWROOM_LEVEL, targetLevel + 1) }, (_, idx) => idx + 1).map((f) => {
            const locked = f > targetLevel;
            const active = selectedFloor === f;
            const label = formatShowroomFloorLabel(f);
            const floorStats = getFloorCarsAndEarnings(targetPlacedCars, f);
            return (
              <button
                key={f}
                type="button"
                data-testid={`showroom-floor-tab-${label}`}
                disabled={locked}
                onClick={() => {
                  setSelectedFloor(f);
                  setPickingSlot(null);
                  onGoToFloor(f);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border whitespace-nowrap shrink-0 transition-colors ${
                  locked
                    ? 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed'
                    : active
                      ? 'bg-cyan-500 text-slate-950 border-cyan-400 cursor-pointer'
                      : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-700 cursor-pointer'
                }`}
              >
                {locked ? <Lock className="w-3.5 h-3.5" /> : null}
                <span>Floor {label}</span>
                {!locked && (
                  <span className="opacity-85">
                    ({floorStats.count}/{maxSlots} · +{formatMoney(floorStats.incomePerSec)}/s)
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenCarUpgrades}
            className="sm:hidden px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Car Upgrades
          </button>
          <button
            type="button"
            onClick={onOpenShowroomUpgrades}
            className="sm:hidden px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Upgrade Building
          </button>
        </div>

        {/* Main Content */}
        <div
          ref={mainScrollRef}
          onPointerDown={mainDrag.onPointerDown}
          onClickCapture={mainDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain', overflowAnchor: 'none' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4 space-y-4"
        >
          {/* Carried Miniature Car Placement Banner */}
          {self.carriedCar && carriedModel && (
            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/60 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-14 h-10 rounded-lg bg-[#090d16] overflow-hidden flex items-center justify-center border border-emerald-500/40">
                  {thumbs[carriedModel.id] ? (
                    <img src={thumbs[carriedModel.id]} alt={`${carriedModel.brand} ${carriedModel.name} carried showroom car`} title={`${carriedModel.brand} ${carriedModel.name}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                  ) : (
                    <Package className="w-5 h-5 text-emerald-400" />
                  )}
                </div>
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                    Carrying Miniature Car in Hand
                  </div>
                  <div className="text-sm font-bold text-white">
                    {carriedModel.brand} {carriedModel.name} · +{formatMoney(carriedModel.incomePerSec)}/s
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onStoreCarriedCar}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Store in Garage Instead
              </button>
            </div>
          )}

          {movingInstanceId && (
            <div className="px-4 py-2 rounded-lg bg-cyan-500/15 border border-cyan-400/50 text-cyan-200 text-xs font-semibold flex items-center justify-between">
              <span>Select any podium on any unlocked floor to move or swap this car.</span>
              <button
                type="button"
                onClick={() => setMovingInstanceId(null)}
                className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                Cancel Move
              </button>
            </div>
          )}

          {/* Podiums Grid */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Floor {formatShowroomFloorLabel(selectedFloor)} Podiums ({selectedFloorStats.count}/{maxSlots} Cars)
              </div>
              <div
                data-testid="showroom-floor-earnings"
                className="text-xs font-extrabold text-emerald-400 tabular-nums"
              >
                Floor {formatShowroomFloorLabel(selectedFloor)} Earnings: +{formatMoney(selectedFloorStats.incomePerSec)}/s
              </div>
            </div>
            <div
              className={`grid grid-cols-2 ${
                maxSlots >= 8 ? 'lg:grid-cols-4' : maxSlots >= 6 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
              } gap-3`}
            >
              {slotCars.map((placed, slotIdx) => {
                const car = placed ? CAR_BY_ID[placed.carId] : null;
                const tier = car ? TIER_METADATA[car.tier] : null;
                const isMovingSource = placed && movingInstanceId === placed.instanceId;

                return (
                  <div
                    key={slotIdx}
                    className={`rounded-xl border p-3 flex flex-col justify-between min-h-[205px] ${
                      isMovingSource
                        ? 'bg-cyan-950/40 border-cyan-400'
                        : placed
                          ? 'bg-[#111827] border-slate-700'
                          : 'bg-[#0d1320] border-dashed border-slate-700'
                    }`}
                  >
                    {placed && car && tier ? (
                      <>
                        <div>
                          <div className="flex items-center justify-between text-[11px] mb-1.5">
                            <span className="font-bold text-slate-400">
                              Podium {slotIdx + 1} · Lv {getCarLevel(placed.custom)}
                            </span>
                            <span style={{ color: tier.color }} className="font-bold uppercase">
                              {tier.name}
                            </span>
                          </div>
                          <div className="h-20 rounded-lg bg-[#090d16] overflow-hidden mb-2 flex items-center justify-center">
                            {thumbs[car.id] ? (
                              <img src={thumbs[car.id]} alt={`${car.brand} ${car.name} displayed on showroom podium`} title={`${car.brand} ${car.name}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                            ) : (
                              <Car className="w-8 h-8 text-slate-600" />
                            )}
                          </div>
                          <div className="text-xs sm:text-sm font-bold text-white truncate">
                            {car.brand} {car.name}
                          </div>
                          <div className="text-xs font-semibold text-emerald-400 tabular-nums mt-0.5">
                            +{formatMoney(getEffectiveCarIncome(car.incomePerSec, placed.custom))}/s
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-col gap-1.5">
                          {movingInstanceId && movingInstanceId !== placed.instanceId ? (
                            <button
                              type="button"
                              onClick={() => {
                                onMoveSlot(movingInstanceId, selectedFloor, slotIdx);
                                setMovingInstanceId(null);
                              }}
                              className="w-full py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                            >
                              Swap Into Podium {slotIdx + 1}
                            </button>
                          ) : (
                            <div className="grid grid-cols-3 gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDriveCar(placed.instanceId);
                                  onClose();
                                }}
                                className="py-1.5 px-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-extrabold cursor-pointer"
                              >
                                Drive
                              </button>
                              <button
                                type="button"
                                onClick={() => setMovingInstanceId(isMovingSource ? null : placed.instanceId)}
                                className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold flex items-center justify-center gap-0.5 cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3 h-3" />
                                Move
                              </button>
                              <button
                                type="button"
                                onClick={() => onUnplaceCar(placed.instanceId)}
                                className="py-1.5 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold flex items-center justify-center gap-0.5 cursor-pointer"
                              >
                                <Warehouse className="w-3 h-3" />
                                Store
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => onSellCar(placed.instanceId)}
                            className="w-full py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-rose-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <DollarSign className="w-3 h-3" />
                            Sell 70% ({formatMoney(getSellValue(car.price))})
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center text-center gap-2.5">
                        <div className="text-xs font-semibold text-slate-400">Empty Podium {slotIdx + 1}</div>
                        {self.carriedCar ? (
                          <button
                            type="button"
                            onClick={() => onPlaceCarriedCar(selectedFloor, slotIdx)}
                            className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer shadow-md"
                          >
                            Place Carried Car Here
                          </button>
                        ) : movingInstanceId ? (
                          <button
                            type="button"
                            onClick={() => {
                              onMoveSlot(movingInstanceId, selectedFloor, slotIdx);
                              setMovingInstanceId(null);
                            }}
                            className="px-3 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold cursor-pointer"
                          >
                            Place Moving Car Here
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={self.garage.length === 0}
                            onClick={() => setPickingSlot({ floor: selectedFloor, slot: slotIdx })}
                            className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors ${
                              self.garage.length > 0
                                ? 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/40 cursor-pointer'
                                : 'bg-slate-900 text-slate-600 border border-slate-800 cursor-not-allowed'
                            }`}
                          >
                            {self.garage.length > 0 ? 'Place From Garage' : 'Empty'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Garage Storage */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Garage Storage ({self.garage.length})
                {pickingSlot && (
                  <span className="ml-2 text-cyan-300 normal-case">
                    — Select a car to place on Floor {formatShowroomFloorLabel(pickingSlot.floor)}, Podium {pickingSlot.slot + 1}
                  </span>
                )}
              </div>
              {pickingSlot && (
                <button
                  type="button"
                  onClick={() => setPickingSlot(null)}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel Selection
                </button>
              )}
            </div>

            {self.garage.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#0d1320] border border-slate-800 text-center text-xs text-slate-400">
                No stored cars in garage. Place new cars from your hand directly onto a podium above!
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {self.garage.map((g) => {
                  const car = CAR_BY_ID[g.carId];
                  if (!car) return null;
                  const firstFreeSlot = slotIndices.find(
                    (s) => !targetPlacedCars.some((p) => p.floor === selectedFloor && p.slot === s),
                  );
                  return (
                    <div
                      key={g.instanceId}
                      className="p-3 rounded-xl bg-[#111827] border border-slate-800 flex items-center gap-3"
                    >
                      <div className="w-20 h-14 rounded-lg bg-[#090d16] overflow-hidden shrink-0 flex items-center justify-center">
                        {thumbs[car.id] ? (
                          <img src={thumbs[car.id]} alt={`${car.brand} ${car.name} stored in player garage`} title={`${car.brand} ${car.name}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <Car className="w-6 h-6 text-slate-600" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold text-white truncate">
                          {car.brand} {car.name} <span className="text-emerald-300 text-xs">Lv {getCarLevel(g.custom)}</span>
                        </div>
                        <div className="text-xs text-emerald-400 font-semibold tabular-nums">
                          +{formatMoney(getEffectiveCarIncome(car.incomePerSec, g.custom))}/s
                        </div>
                        <div className="mt-2 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onDriveCar(g.instanceId);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold cursor-pointer"
                          >
                            Drive
                          </button>
                          <button
                            type="button"
                            disabled={!pickingSlot && firstFreeSlot === undefined}
                            onClick={() => {
                              const target = pickingSlot ?? { floor: selectedFloor, slot: firstFreeSlot! };
                              onPlaceCar(g.instanceId, target.floor, target.slot);
                              setPickingSlot(null);
                            }}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                              pickingSlot || firstFreeSlot !== undefined
                                ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            Place
                          </button>
                          <button
                            type="button"
                            onClick={() => onSellCar(g.instanceId)}
                            className="px-2.5 py-1 rounded bg-rose-950/70 hover:bg-rose-900/70 text-rose-200 text-[11px] font-bold cursor-pointer"
                          >
                            Sell {formatMoney(getSellValue(car.price))}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
