import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Package, Search, ShoppingBag, Timer } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useHorizontalDragScroll, useVerticalDragScroll } from './useSmoothScroll.ts';
import { getCachedCarThumbnail } from '../game/carThumbnails.ts';
import { CAR_BY_ID, CAR_CATALOG, TIER_METADATA } from '../shared/carCatalog.ts';
import {
  formatMoney,
  formatRestockTimer,
  type CarModel,
  type CarriedCar,
  type RarityTierId,
  type StockItem,
} from '../shared/types.ts';

interface DealershipModalProps {
  money: number;
  carriedCar: CarriedCar | null;
  unlockedCars?: string[];
  stockByCarId: Record<string, StockItem>;
  nextGlobalRestockAt: number;
  serverClockOffset: number;
  errorMessage?: string | null;
  getCarThumbnail: (carId: string) => string;
  onBuyCar: (carId: string) => void;
  onGoToShowroom: () => void;
  onClose: () => void;
}

const TIER_LIST = [1, 2, 3, 4, 5, 6, 7, 8] as const satisfies readonly RarityTierId[];

const RestockCountdownBadge: React.FC<{
  nextGlobalRestockAt: number;
  serverClockOffset: number;
}> = memo(({ nextGlobalRestockAt, serverClockOffset }) => {
  const [now, setNow] = useState(() => Date.now() + serverClockOffset);

  useEffect(() => {
    setNow(Date.now() + serverClockOffset);
    const id = window.setInterval(() => setNow(Date.now() + serverClockOffset), 1000);
    return () => window.clearInterval(id);
  }, [serverClockOffset]);

  return (
    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] sm:text-[11px] font-extrabold tabular-nums flex items-center gap-1 shrink-0 whitespace-nowrap">
      <Timer className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
      {formatRestockTimer(nextGlobalRestockAt, now)}
    </span>
  );
});

interface DealershipCarCardProps {
  car: CarModel;
  stockLeft: number;
  canAfford: boolean;
  blockedByCarry: boolean;
  unlocked?: boolean;
  thumbUrl?: string;
  onBuyCar: (carId: string) => void;
}

const DealershipCarCard: React.FC<DealershipCarCardProps> = memo(
  ({ car, stockLeft, canAfford, blockedByCarry, unlocked = false, thumbUrl, onBuyCar }) => {
    const tierMeta = TIER_METADATA[car.tier];
    const outOfStock = stockLeft <= 0;

    return (
      <div
        data-testid={`car-card-${car.id}`}
        style={{ borderColor: outOfStock ? 'rgba(127, 29, 29, 0.75)' : `${tierMeta.color}55` }}
        className="bg-[#111827] border rounded-xl overflow-hidden flex flex-col justify-between shadow-md min-w-0"
      >
        <div className="min-w-0">
          <div className="relative h-20 sm:h-28 bg-[#16243a] flex items-center justify-center overflow-hidden border-b border-slate-800/80">
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt={`${car.brand} ${car.name} ${tierMeta.name} 3D car in Apex Motors Tycoon`}
                title={`${car.brand} ${car.name} – ${tierMeta.name} Tier`}
                loading="lazy"
                decoding="async"
                draggable={false}
                className="w-full h-full object-cover pointer-events-none select-none"
              />
            ) : (
              <div
                className="w-20 h-8 rounded-lg opacity-75"
                style={{ backgroundColor: car.primaryColor }}
              />
            )}
            <span
              style={{
                color: tierMeta.color,
                backgroundColor: 'rgba(9, 13, 22, 0.92)',
                borderColor: `${tierMeta.color}66`,
              }}
              className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-bold border uppercase tracking-wider leading-none"
            >
              {tierMeta.name}
            </span>
            <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#090d16]/90 border border-slate-700 text-[9px] sm:text-[10px] font-semibold text-slate-200 tabular-nums leading-none">
              {outOfStock ? '0 Left' : `${stockLeft}x`}
            </span>
            {unlocked && (
              <span
                data-testid={`unlocked-badge-${car.id}`}
                className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-emerald-500/90 text-slate-950 text-[9px] font-black uppercase tracking-wider leading-none"
              >
                Unlocked
              </span>
            )}
          </div>

          <div className="p-2 sm:p-2.5 pb-1.5 space-y-1.5 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <span className="truncate">{car.brand}</span>
                <span className="text-cyan-300/90 tabular-nums shrink-0">{car.topSpeedKmh} km/h</span>
              </div>
              <div className="text-xs sm:text-sm font-extrabold text-white leading-tight truncate">
                {car.name}
              </div>
            </div>

            <div className="flex items-center justify-between gap-1 bg-[#090d16] rounded-lg px-2 py-1.5 border border-slate-800 min-w-0">
              <div className="min-w-0">
                <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">Price</div>
                <div className="text-[11px] sm:text-xs font-black text-amber-300 tabular-nums truncate">
                  {formatMoney(car.price, false)}
                </div>
              </div>
              <div className="text-right min-w-0">
                <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">Earns</div>
                <div className="text-[10px] sm:text-xs font-extrabold text-emerald-400 tabular-nums truncate">
                  +{formatMoney(car.incomePerSec)}/s
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-2 sm:px-2.5 pb-2 sm:pb-2.5">
          <button
            type="button"
            disabled={outOfStock}
            data-testid={`buy-car-${car.id}`}
            onClick={() => onBuyCar(car.id)}
            className={`w-full py-2 px-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wide leading-tight transition-colors shadow-md truncate ${
              outOfStock
                ? 'bg-rose-950/80 text-rose-300 border border-rose-800/70 cursor-not-allowed'
                : !canAfford || blockedByCarry
                  ? 'bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
            }`}
          >
            {outOfStock
              ? 'SOLD OUT'
              : blockedByCarry
                ? `PLACE CAR FIRST`
                : `BUY · ${formatMoney(car.price, false)}`}
          </button>
        </div>
      </div>
    );
  },
);

export const DealershipModal: React.FC<DealershipModalProps> = ({
  money,
  carriedCar,
  unlockedCars = [],
  stockByCarId,
  nextGlobalRestockAt,
  serverClockOffset,
  errorMessage,
  getCarThumbnail,
  onBuyCar,
  onGoToShowroom,
  onClose,
}) => {
  const unlockedSet = useMemo(() => new Set(unlockedCars), [unlockedCars]);
  const [selectedTier, setSelectedTier] = useState<RarityTierId | 'all'>('all');
  const [search, setSearch] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const c of CAR_CATALOG) {
      const cached = getCachedCarThumbnail(c.id);
      if (cached) initial[c.id] = cached;
    }
    return initial;
  });

  const tierSliderRef = useRef<HTMLDivElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const isScrollingRef = useRef(false);
  const scrollIdleTimerRef = useRef<number | null>(null);
  const lastBuyClickAtRef = useRef(0);

  const tierDragHandlers = useHorizontalDragScroll(tierSliderRef);
  const gridDragHandlers = useVerticalDragScroll(gridScrollRef);

  useEffect(() => {
    return () => {
      if (scrollIdleTimerRef.current !== null) {
        window.clearTimeout(scrollIdleTimerRef.current);
      }
    };
  }, []);

  const handleGridScroll = () => {
    isScrollingRef.current = true;
    if (scrollIdleTimerRef.current !== null) {
      window.clearTimeout(scrollIdleTimerRef.current);
    }
    scrollIdleTimerRef.current = window.setTimeout(() => {
      isScrollingRef.current = false;
    }, 180);
  };

  const filteredCars = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CAR_CATALOG.filter((car) => {
      if (selectedTier !== 'all' && car.tier !== selectedTier) return false;
      if (!q) return true;
      return (
        car.name.toLowerCase().includes(q) ||
        car.brand.toLowerCase().includes(q) ||
        car.tierName.toLowerCase().includes(q)
      );
    });
  }, [selectedTier, search]);

  useEffect(() => {
    const missing = filteredCars.filter((c) => !thumbs[c.id]).slice(0, 6);
    if (missing.length === 0) return;

    let cancelled = false;
    const schedule = () => {
      if (cancelled) return;
      if (isScrollingRef.current) {
        timerId = window.setTimeout(schedule, 140);
        return;
      }
      const next: Record<string, string> = {};
      for (const car of missing) {
        const url = getCarThumbnail(car.id);
        if (url) next[car.id] = url;
      }
      if (!cancelled && Object.keys(next).length > 0) {
        setThumbs((prev) => ({ ...prev, ...next }));
      }
    };
    let timerId = window.setTimeout(schedule, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [filteredCars, thumbs, getCarThumbnail]);

  const slideTiers = (delta: number) => {
    const el = tierSliderRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleSafeBuy = (carId: string) => {
    const now = performance.now();
    if (now - lastBuyClickAtRef.current < 260) return;
    lastBuyClickAtRef.current = now;
    onBuyCar(carId);
  };

  const carriedModel = carriedCar ? CAR_BY_ID[carriedCar.carId] : null;
  const blockedByCarry = Boolean(carriedCar);

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="dealership-modal"
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[580px] lg:w-full lg:max-w-6xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Header with Pinned Close Button */}
        <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#0f1625]">
          <div className="flex items-center gap-2 min-w-0">
            <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-sm sm:text-lg font-extrabold tracking-tight text-white truncate">
                  Apex Dealership
                </h2>
                <RestockCountdownBadge
                  nextGlobalRestockAt={nextGlobalRestockAt}
                  serverClockOffset={serverClockOffset}
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 hidden lg:block">
                Slide through tiers or scroll smoothly up & down, then press BUY to carry any car to your showroom.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="px-2 py-1 rounded-lg bg-[#090d16] border border-slate-700 text-right">
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">Cash</div>
              <div className="text-xs sm:text-sm font-black text-emerald-400 tabular-nums whitespace-nowrap">
                {formatMoney(money, false)}
              </div>
            </div>
            <ModalCloseButton onClose={onClose} label="Close Dealership" />
          </div>
        </div>

        {/* Purchase Error Banner */}
        {errorMessage && (
          <div className="shrink-0 px-3 sm:px-4 py-1.5 bg-rose-950/90 border-b border-rose-500/60 flex items-center gap-2 text-xs font-bold text-rose-100">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="min-w-0 break-words">{errorMessage}</span>
          </div>
        )}

        {/* One-at-a-Time Carrying Banner */}
        {carriedCar && carriedModel && (
          <div className="shrink-0 px-3 sm:px-4 py-1.5 bg-amber-500/15 border-b border-amber-500/40 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] sm:text-xs font-bold text-amber-200 min-w-0">
              <Package className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">
                Carrying <span className="text-white">{carriedModel.brand} {carriedModel.name}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onGoToShowroom();
                onClose();
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black cursor-pointer shrink-0"
            >
              Place in Showroom
            </button>
          </div>
        )}

        {/* Horizontal Tier Slider + Search (Stacked cleanly in mobile side-panel, inline on wide desktop) */}
        <div className="shrink-0 px-2.5 sm:px-4 py-2 border-b border-slate-800/80 bg-[#0d1320] flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0 w-full lg:flex-1">
            <button
              type="button"
              data-testid="tier-slide-left"
              aria-label="Slide Tiers Left"
              onClick={() => slideTiers(-170)}
              className="shrink-0 p-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div
              ref={tierSliderRef}
              data-testid="dealership-tier-slider"
              onPointerDown={tierDragHandlers.onPointerDown}
              onClickCapture={tierDragHandlers.onClickCapture}
              style={{ touchAction: 'pan-x', WebkitOverflowScrolling: 'touch', overscrollBehaviorX: 'contain' }}
              className="flex-1 min-w-0 flex items-center gap-1.5 smooth-scroll-x no-scrollbar py-0.5 select-none"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedTier('all');
                  gridScrollRef.current?.scrollTo({ top: 0 });
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedTier === 'all'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                }`}
              >
                All ({CAR_CATALOG.length})
              </button>
              {TIER_LIST.map((tId) => {
                const meta = TIER_METADATA[tId];
                const active = selectedTier === tId;
                return (
                  <button
                    key={tId}
                    type="button"
                    data-testid={`tier-tab-${tId}`}
                    onClick={() => {
                      setSelectedTier(tId);
                      gridScrollRef.current?.scrollTo({ top: 0 });
                    }}
                    style={{
                      borderColor: active ? meta.color : 'rgba(51, 65, 85, 0.8)',
                      backgroundColor: active ? meta.badgeBg : 'rgba(15, 23, 42, 0.7)',
                      color: active ? meta.color : '#cbd5e1',
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {meta.name}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="tier-slide-right"
              aria-label="Slide Tiers Right"
              onClick={() => slideTiers(170)}
              className="shrink-0 p-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="relative w-full lg:w-56 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Search brand, model, or tier..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#090d16] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
            />
          </div>
        </div>

        {/* Fluid Two-Way Scrollable Cars Grid */}
        <div
          ref={gridScrollRef}
          data-testid="dealership-car-grid"
          onScroll={handleGridScroll}
          onPointerDown={gridDragHandlers.onPointerDown}
          onClickCapture={gridDragHandlers.onClickCapture}
          style={{
            touchAction: 'pan-y',
            WebkitOverflowScrolling: 'touch',
            overscrollBehaviorY: 'contain',
            overflowAnchor: 'none',
          }}
          className="flex-1 min-h-0 smooth-scroll-y p-2.5 sm:p-3.5"
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 items-start pb-6">
            {filteredCars.map((car) => {
              const stockItem = stockByCarId[car.id];
              const stockLeft = stockItem ? stockItem.stock : car.maxStock;
              return (
                <DealershipCarCard
                  key={car.id}
                  car={car}
                  stockLeft={stockLeft}
                  canAfford={money >= car.price}
                  blockedByCarry={blockedByCarry}
                  unlocked={unlockedSet.has(car.id)}
                  thumbUrl={thumbs[car.id]}
                  onBuyCar={handleSafeBuy}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
