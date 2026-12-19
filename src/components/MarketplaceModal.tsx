import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Car, Check, Hand, Pencil, Store, Tag } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import { CAR_BY_ID, TIER_METADATA } from '../shared/carCatalog.ts';
import {
  formatMoney,
  getCarLevel,
  getEffectiveCarIncome,
  MARKETPLACE_MIN_CAR_LEVEL,
  MARKETPLACE_SLOTS,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
} from '../shared/types.ts';

interface MarketplaceModalProps {
  self: ShowroomSnapshot;
  targetShowroom: PublicShowroomSummary;
  getCarThumbnail: (carId: string) => string;
  onListCar: (instanceId: string, slot: number, price: number) => void;
  onPickupCar: (instanceId: string) => void;
  onUpdatePrice: (instanceId: string, price: number) => void;
  onUnlistCar: (instanceId: string) => void;
  onBuyListedCar: (sellerUid: string, instanceId: string) => void;
  onClose: () => void;
}

export const MarketplaceModal: React.FC<MarketplaceModalProps> = ({
  self,
  targetShowroom,
  getCarThumbnail,
  onListCar,
  onPickupCar,
  onUpdatePrice,
  onUnlistCar,
  onBuyListedCar,
  onClose,
}) => {
  const isOwner = self.ownerUid === targetShowroom.ownerUid;
  const listings = useMemo(
    () => (isOwner ? self.marketListings : targetShowroom.marketListings) || [],
    [isOwner, self.marketListings, targetShowroom.marketListings],
  );
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [selectedCarId, setSelectedCarId] = useState<string>('');
  const [editingPriceInstanceId, setEditingPriceInstanceId] = useState<string | null>(null);
  const [editingPriceValue, setEditingPriceValue] = useState<string>('1000');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const eligibleCars = useMemo(() => {
    const list: { instanceId: string; carId: string; custom: ShowroomSnapshot['placedCars'][number]['custom']; loc: string }[] = [];
    if (self.carriedCar) {
      list.push({
        instanceId: self.carriedCar.instanceId,
        carId: self.carriedCar.carId,
        custom: self.carriedCar.custom,
        loc: 'In Hand',
      });
    }
    for (const c of self.placedCars) {
      list.push({
        instanceId: c.instanceId,
        carId: c.carId,
        custom: c.custom,
        loc: `Floor ${c.floor}`,
      });
    }
    for (const g of self.garage) {
      list.push({
        instanceId: g.instanceId,
        carId: g.carId,
        custom: g.custom,
        loc: 'Garage',
      });
    }
    for (const bp of self.ownedPlots || []) {
      for (const c of bp.placedCars || []) {
        list.push({
          instanceId: c.instanceId,
          carId: c.carId,
          custom: c.custom,
          loc: `Branch F${c.floor}`,
        });
      }
    }
    return list.filter((c) => getCarLevel(c.custom) >= MARKETPLACE_MIN_CAR_LEVEL);
  }, [self.carriedCar, self.placedCars, self.garage, self.ownedPlots]);

  useEffect(() => {
    const ids = new Set<string>();
    listings.forEach((l) => ids.add(l.carId));
    eligibleCars.forEach((c) => ids.add(c.carId));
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
  }, [listings, eligibleCars, thumbs, getCarThumbnail]);

  useEffect(() => {
    if (!isOwner) return;
    const currentOccupied = listings.some((l) => l.slot === selectedSlot);
    if (currentOccupied) {
      const freeIdx = [0, 1, 2, 3].find((s) => !listings.some((l) => l.slot === s));
      if (freeIdx !== undefined) setSelectedSlot(freeIdx);
    }
    if ((!selectedCarId || !eligibleCars.some((c) => c.instanceId === selectedCarId)) && eligibleCars.length > 0) {
      const first = eligibleCars[0];
      setSelectedCarId(first.instanceId);
    }
  }, [isOwner, listings, eligibleCars, selectedCarId, selectedSlot]);

  const editingListing = editingPriceInstanceId
    ? listings.find((l) => l.instanceId === editingPriceInstanceId) || null
    : null;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[560px] lg:w-full lg:max-w-5xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-3 sm:px-5 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                {isOwner ? 'My 4-Podium Marketplace' : `${targetShowroom.ownerName}'s Market`}
              </h2>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                {isOwner
                  ? `Place Level ${MARKETPLACE_MIN_CAR_LEVEL}+ cars on your 4 outdoor podiums, set selling prices, or pick them up to reposition anytime.`
                  : 'Buy Level 70+ podium cars directly from another player — levels & earnings transfer instantly!'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 rounded-lg bg-[#090d16] border border-slate-700 text-right">
              <div className="text-[9px] uppercase text-slate-400">Cash</div>
              <div className="text-xs sm:text-sm font-black text-emerald-400 tabular-nums whitespace-nowrap">{formatMoney(self.money)}</div>
            </div>
            <ModalCloseButton onClose={onClose} label="Close Marketplace" />
          </div>
        </div>

        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4 space-y-4"
        >
          {/* Auto-Opened / Active Price-Setting Panel */}
          {isOwner && editingListing && (() => {
            const editModel = CAR_BY_ID[editingListing.carId];
            const editIncome = editModel ? getEffectiveCarIncome(editModel.incomePerSec, editingListing.custom) : 0;
            return (
              <div
                data-testid="modal-podium-price-panel"
                className="p-4 rounded-xl bg-emerald-950/35 border border-emerald-400/70 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <Tag className="w-4 h-4" />
                    Set Selling Price · Podium #{editingListing.slot + 1} · {editModel ? `${editModel.brand} ${editModel.name}` : editingListing.carId} (Lv {getCarLevel(editingListing.custom)})
                  </div>
                  <span className="text-[11px] font-bold text-emerald-400 tabular-nums">
                    +{formatMoney(editIncome)}/s
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    data-testid="modal-podium-price-input"
                    type="number"
                    min={1}
                    step="any"
                    value={editingPriceValue}
                    onChange={(e) => setEditingPriceValue(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="flex-1 min-w-[160px] px-3 py-2 rounded-lg bg-[#090d16] border border-emerald-500/60 text-sm text-amber-300 font-black focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    data-testid="modal-podium-price-save"
                    disabled={!(Number(editingPriceValue) >= 1)}
                    onClick={() => {
                      const val = Number(editingPriceValue);
                      if (!Number.isFinite(val) || val < 1) return;
                      onUpdatePrice(editingListing.instanceId, val);
                      setEditingPriceInstanceId(null);
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Save Price
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPriceInstanceId(null)}
                    className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            );
          })()}

          {/* 4 Outdoor Selling Podiums */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
              Outdoor Selling Podiums (1 – {MARKETPLACE_SLOTS}) · Left &amp; Right of Doorway
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((slotIdx) => {
                const listing = listings.find((l) => l.slot === slotIdx);
                const car = listing ? CAR_BY_ID[listing.carId] : null;
                const tier = car ? TIER_METADATA[car.tier] : null;
                const canAfford = listing ? Number(self.money) + 1e-6 >= Number(listing.price) : false;
                const ownerLabel = listing?.sellerName || targetShowroom.ownerName;

                return (
                  <div
                    key={slotIdx}
                    className={`rounded-xl border p-3 flex flex-col justify-between min-h-[220px] ${
                      listing
                        ? 'bg-[#111827] border-emerald-500/50'
                        : 'bg-[#0d1320] border-dashed border-slate-700'
                    }`}
                  >
                    {listing && car && tier ? (
                      <>
                        <div>
                          <div className="flex items-center justify-between text-[10px] mb-1.5">
                            <span className="font-bold text-slate-400">Podium #{slotIdx + 1}</span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black">
                              Lv {getCarLevel(listing.custom)}
                            </span>
                          </div>
                          <div className="h-20 rounded-lg bg-[#090d16] overflow-hidden mb-2 flex items-center justify-center">
                            {thumbs[car.id] ? (
                              <img src={thumbs[car.id]} alt={`${car.brand} ${car.name} for sale in Apex Motors Tycoon marketplace`} title={`${car.brand} ${car.name}`} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                            ) : (
                              <Car className="w-7 h-7 text-slate-600" />
                            )}
                          </div>
                          <div className="text-xs font-extrabold text-white truncate">
                            {car.brand} {car.name}
                          </div>
                          <div className="text-[10px] font-semibold text-cyan-300 truncate mt-0.5">
                            Owner: {ownerLabel}
                          </div>
                          <div className="text-[11px] font-bold text-emerald-400 tabular-nums mt-0.5">
                            +{formatMoney(getEffectiveCarIncome(car.incomePerSec, listing.custom))}/s
                          </div>
                          <div className="text-xs font-black text-amber-300 tabular-nums mt-0.5">
                            {formatMoney(listing.price, false)}
                          </div>
                        </div>

                        {isOwner ? (
                          <div className="mt-2.5 space-y-1.5">
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPriceInstanceId(listing.instanceId);
                                  setEditingPriceValue(String(listing.price));
                                }}
                                className="py-1.5 px-2 rounded-lg bg-amber-400/90 hover:bg-amber-300 text-slate-950 text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Price
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(self.carriedCar)}
                                title={self.carriedCar ? 'Place your carried car first' : 'Pick up car into hand to reposition'}
                                onClick={() => onPickupCar(listing.instanceId)}
                                className="py-1.5 px-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Hand className="w-3 h-3" />
                                Pick Up
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => onUnlistCar(listing.instanceId)}
                              className="w-full py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/70 border border-rose-700/70 text-rose-200 text-[11px] font-bold cursor-pointer"
                            >
                              Remove to Showroom
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onBuyListedCar(targetShowroom.ownerUid, listing.instanceId)}
                            className={`mt-2.5 w-full py-2 rounded-lg text-xs font-black uppercase cursor-pointer ${
                              canAfford
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-md'
                                : 'bg-rose-950/80 hover:bg-rose-900/80 text-rose-200 border border-rose-500/50'
                            }`}
                          >
                            BUY · {formatMoney(listing.price)}
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center text-center gap-2">
                        <div className="text-xs font-bold text-slate-400">Podium #{slotIdx + 1}</div>
                        <div className="text-[11px] text-slate-500">Available</div>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => setSelectedSlot(slotIdx)}
                            className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                              selectedSlot === slotIdx
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {selectedSlot === slotIdx ? 'Selected' : 'Select Slot'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Owner Placement Controls (Place Lv 70+ car -> auto-opens price panel above) */}
          {isOwner && (
            <div className="p-4 rounded-xl bg-[#0f1625] border border-slate-700/80 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                <Tag className="w-4 h-4" />
                Place a Level {MARKETPLACE_MIN_CAR_LEVEL}+ Car on Podium #{selectedSlot + 1}
              </div>

              {eligibleCars.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No cars have reached <span className="text-white font-bold">Level {MARKETPLACE_MIN_CAR_LEVEL}</span> yet. Open <span className="text-emerald-300 font-bold">Upgrades</span> to level a car to Lv {MARKETPLACE_MIN_CAR_LEVEL}+ first!
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div className="md:col-span-2">
                    <label className="block text-[10px] uppercase text-slate-400 mb-1">
                      Select Lv {MARKETPLACE_MIN_CAR_LEVEL}+ Vehicle
                    </label>
                    <select
                      value={selectedCarId}
                      onChange={(e) => setSelectedCarId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#090d16] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-400"
                    >
                      {eligibleCars.map((c) => {
                        const model = CAR_BY_ID[c.carId];
                        return (
                          <option key={c.instanceId} value={c.instanceId}>
                            {model ? `${model.brand} ${model.name}` : c.carId} · Lv {getCarLevel(c.custom)} ({c.loc})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={listings.some((l) => l.slot === selectedSlot) || !selectedCarId}
                    onClick={() => {
                      const chosen = eligibleCars.find((c) => c.instanceId === selectedCarId);
                      const model = chosen ? CAR_BY_ID[chosen.carId] : null;
                      const initialPrice = model ? Math.max(50, Math.round(model.price * 2)) : 1000;
                      onListCar(selectedCarId, selectedSlot, initialPrice);
                      setEditingPriceInstanceId(selectedCarId);
                      setEditingPriceValue(String(initialPrice));
                    }}
                    className="py-2.5 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-black uppercase cursor-pointer"
                  >
                    Place &amp; Set Price (Podium #{selectedSlot + 1})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

