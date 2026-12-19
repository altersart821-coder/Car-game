import React, { useMemo, useRef } from 'react';
import { Building2, CheckCircle2, Hammer, MapPin, Navigation, ShoppingBag } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import { PURCHASABLE_LAND_PLOTS } from '../shared/properties.ts';
import { formatMoney, type PublicShowroomSummary, type ShowroomSnapshot } from '../shared/types.ts';

interface LandPlotsModalProps {
  self: ShowroomSnapshot;
  allShowrooms: PublicShowroomSummary[];
  externalPlotOwners?: Record<number, { ownerUid: string; ownerName: string }>;
  onBuyLand: (plotIndex: number) => void;
  onBuildShowroom: (plotIndex: number) => void;
  onVisitPlot: (x: number, z: number, label: string, built?: boolean, plotIndex?: number) => void;
  onManageBranch: (plotIndex: number) => void;
  onClose: () => void;
}

export const LandPlotsModal: React.FC<LandPlotsModalProps> = ({
  self,
  allShowrooms,
  externalPlotOwners,
  onBuyLand,
  onBuildShowroom,
  onVisitPlot,
  onManageBranch,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const takenByOther = useMemo(() => {
    const map = new Map<number, { ownerUid: string; ownerName: string }>();
    if (externalPlotOwners) {
      for (const [rawIdx, info] of Object.entries(externalPlotOwners)) {
        const idx = Number(rawIdx);
        if (!Number.isInteger(idx) || !info?.ownerUid || info.ownerUid === self.ownerUid) continue;
        map.set(idx, info);
      }
    }
    for (const sr of allShowrooms) {
      if (sr.ownerUid === self.ownerUid) continue;
      map.set(sr.plotIndex, { ownerUid: sr.ownerUid, ownerName: sr.ownerName });
      for (const bp of sr.ownedPlots || []) {
        map.set(bp.plotIndex, { ownerUid: sr.ownerUid, ownerName: sr.ownerName });
      }
    }
    return map;
  }, [allShowrooms, externalPlotOwners, self.ownerUid]);

  const myBranches = self.ownedPlots || [];

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="land-plots-modal"
        className="w-[92vw] max-w-[480px] sm:w-[84vw] sm:max-w-[580px] lg:w-full lg:max-w-5xl h-full lg:h-[90vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-3 sm:px-5 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                City Land Plots &amp; Branch Showrooms
              </h2>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                Purchase prime city parcels across every district and build additional income-earning showrooms.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="px-2.5 py-1 rounded-lg bg-[#090d16] border border-slate-700 text-right">
              <div className="text-[9px] uppercase text-slate-400">Cash</div>
              <div className="text-xs sm:text-sm font-black text-amber-300 tabular-nums whitespace-nowrap">
                {formatMoney(self.money, false)}
              </div>
            </div>
            <ModalCloseButton onClose={onClose} label="Close Land Plots" />
          </div>
        </div>

        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pb-4">
            {PURCHASABLE_LAND_PLOTS.map((plot) => {
              const owned = myBranches.find((b) => b.plotIndex === plot.plotIndex);
              const otherOwner = takenByOther.get(plot.plotIndex);

              return (
                <div
                  key={plot.id}
                  data-testid={`land-plot-${plot.plotIndex}`}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${
                    owned?.built
                      ? 'bg-[#101c24] border-cyan-400/60'
                      : owned
                        ? 'bg-[#121c18] border-emerald-400/60'
                        : otherOwner
                          ? 'bg-[#12141e] border-slate-700/80'
                          : 'bg-[#111827] border-slate-700'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase tracking-wider text-slate-950"
                        style={{ backgroundColor: plot.accentColor }}
                      >
                        {plot.district}
                      </span>
                      {owned?.built ? (
                        <span className="text-[11px] font-black text-cyan-300 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Lv {owned.level} Showroom
                        </span>
                      ) : owned ? (
                        <span className="text-[11px] font-black text-emerald-300">Owned Parcel</span>
                      ) : otherOwner ? (
                        <span className="text-[11px] font-bold text-amber-300 truncate max-w-[130px]">
                          Owned by {otherOwner.ownerName}
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-emerald-400">Available</span>
                      )}
                    </div>

                    <div className="text-sm font-extrabold text-white">{plot.name}</div>
                    <p className="text-xs text-slate-400 leading-snug">{plot.description}</p>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] bg-[#090d16] rounded-lg p-2 border border-slate-800">
                      <div>
                        <div className="text-[9px] uppercase text-slate-500">Land Price</div>
                        <div className="font-black text-amber-300 tabular-nums">
                          {formatMoney(plot.price, false)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-slate-500">Build Cost</div>
                        <div className="font-black text-cyan-300 tabular-nums">
                          {formatMoney(plot.buildCost, false)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {!owned && !otherOwner && (
                      <button
                        type="button"
                        data-testid={`buy-land-${plot.plotIndex}`}
                        onClick={() => onBuyLand(plot.plotIndex)}
                        className="flex-1 py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        Buy Land · {formatMoney(plot.price)}
                      </button>
                    )}

                    {owned && !owned.built && (
                      <button
                        type="button"
                        data-testid={`build-land-${plot.plotIndex}`}
                        onClick={() => onBuildShowroom(plot.plotIndex)}
                        className="flex-1 py-2 px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Hammer className="w-3.5 h-3.5" />
                        Build · {formatMoney(plot.buildCost)}
                      </button>
                    )}

                    {owned?.built && (
                      <button
                        type="button"
                        onClick={() => {
                          onManageBranch(plot.plotIndex);
                          onClose();
                        }}
                        className="flex-1 py-2 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        Manage ({owned.placedCars.length} Cars)
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onVisitPlot(plot.x, plot.z, plot.name, Boolean(owned?.built), plot.plotIndex);
                        onClose();
                      }}
                      className="py-2 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      title="Visit Location"
                    >
                      <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                      Go
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
