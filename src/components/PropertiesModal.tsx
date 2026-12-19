import React, { useRef } from 'react';
import { Building, CheckCircle2, MapPin } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import { CITY_PROPERTIES } from '../shared/properties.ts';
import { formatMoney, type ShowroomSnapshot } from '../shared/types.ts';

interface PropertiesModalProps {
  self: ShowroomSnapshot;
  onBuyProperty: (propertyId: string) => void;
  onFastTravel: (x: number, z: number, label: string) => void;
  onClose: () => void;
}

export const PropertiesModal: React.FC<PropertiesModalProps> = ({
  self,
  onBuyProperty,
  onFastTravel,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[560px] lg:w-full lg:max-w-5xl h-full lg:h-[88vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-4 py-3 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Building className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                City Real Estate & Businesses
              </h2>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                Own gas stations, cafes, villas, malls, hotels, and airport hangars for continuous passive city income.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right">
              <div className="text-[10px] text-slate-400 uppercase">Cash</div>
              <div className="text-xs sm:text-sm font-extrabold text-emerald-400 tabular-nums whitespace-nowrap">{formatMoney(self.money)}</div>
            </div>
            <ModalCloseButton onClose={onClose} label="Close Properties" />
          </div>
        </div>

        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start pb-4">
          {CITY_PROPERTIES.map((prop) => {
            const owned = self.ownedProperties.includes(prop.id);
            const canAfford = self.money >= prop.price;
            return (
              <div
                key={prop.id}
                style={{ borderColor: owned ? '#10b981' : `${prop.accentColor}55` }}
                className="bg-[#111827] border rounded-xl p-3.5 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider mb-1">
                    <span style={{ color: prop.accentColor }}>{prop.category}</span>
                    <span className="text-slate-400">{prop.district}</span>
                  </div>
                  <div className="text-sm font-extrabold text-white leading-tight mb-2">{prop.name}</div>
                  <div className="bg-[#090d16] border border-slate-800 rounded-lg p-2 grid grid-cols-2 gap-1 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-400">Price</div>
                      <div className="font-bold text-amber-300 tabular-nums">{formatMoney(prop.price)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">Income</div>
                      <div className="font-bold text-emerald-400 tabular-nums">+{formatMoney(prop.incomePerSec)}/s</div>
                    </div>
                  </div>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onFastTravel(prop.x, prop.z + prop.depth / 2 + 6, prop.name);
                      onClose();
                    }}
                    className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center justify-center cursor-pointer"
                    title="Visit Property"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                  </button>
                  {owned ? (
                    <div className="flex-1 py-2 rounded-lg bg-emerald-950/60 border border-emerald-600/50 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Owned
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => onBuyProperty(prop.id)}
                      className={`flex-1 py-2 rounded-lg text-xs font-extrabold ${
                        canAfford
                          ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 cursor-pointer'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      Buy Property
                    </button>
                  )}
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
