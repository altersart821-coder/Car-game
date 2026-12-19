import React, { useRef } from 'react';
import { ArrowUpCircle, Building2, CheckCircle2, Expand, Lightbulb, Sparkles } from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import {
  formatMoney,
  getExpansionUpgradeCost,
  getLightsUpgradeCost,
  getSlotsPerFloorForLevel,
  getUpgradeCost,
  LIFT_UPGRADE_COST,
  MAX_SHOWROOM_EXPANSION_LEVEL,
  MAX_SHOWROOM_LEVEL,
  MAX_SHOWROOM_LIGHTS_LEVEL,
  type ShowroomSnapshot,
  type ShowroomUpgradeKind,
} from '../shared/types.ts';

interface ShowroomUpgradeModalProps {
  self: ShowroomSnapshot;
  activePlotIndex?: number;
  onUpgrade: (kind: ShowroomUpgradeKind) => void;
  onOpenFloorManager: () => void;
  onClose: () => void;
}

export const ShowroomUpgradeModal: React.FC<ShowroomUpgradeModalProps> = ({
  self,
  activePlotIndex,
  onUpgrade,
  onOpenFloorManager,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const activeBranch =
    activePlotIndex !== undefined && activePlotIndex !== self.plotIndex
      ? (self.ownedPlots || []).find((p) => p.plotIndex === activePlotIndex && p.built)
      : undefined;

  const lightsLv = Math.max(0, Math.floor((activeBranch ? activeBranch.lightsLevel : self.lightsLevel) || 0));
  const expansionLv = Math.max(0, Math.floor((activeBranch ? activeBranch.expansionLevel : self.expansionLevel) || 0));
  const hasLift = Boolean(activeBranch ? activeBranch.hasLift : self.hasLift);
  const floorLv = Math.max(1, Math.floor(activeBranch ? activeBranch.level : self.level));

  const lightsMax = lightsLv >= MAX_SHOWROOM_LIGHTS_LEVEL;
  const lightsCost = getLightsUpgradeCost(lightsLv);
  const canAffordLights = !lightsMax && self.money >= lightsCost;

  const expansionMax = expansionLv >= MAX_SHOWROOM_EXPANSION_LEVEL;
  const expansionCost = getExpansionUpgradeCost(expansionLv);
  const canAffordExpansion = !expansionMax && self.money >= expansionCost;
  const currentSlots = getSlotsPerFloorForLevel(floorLv, expansionLv);
  const nextSlots = expansionMax ? currentSlots : getSlotsPerFloorForLevel(floorLv, expansionLv + 1);

  const canAffordLift = !hasLift && self.money >= LIFT_UPGRADE_COST;

  const floorMax = floorLv >= MAX_SHOWROOM_LEVEL;
  const floorCost = getUpgradeCost(floorLv);
  const canAffordFloor = !floorMax && self.money >= floorCost;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="showroom-upgrade-modal"
        className="w-[90vw] max-w-[440px] sm:w-[80vw] sm:max-w-[520px] lg:w-full lg:max-w-4xl h-full lg:h-auto lg:max-h-[90vh] bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-3 sm:px-4 py-2.5 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-lg font-extrabold text-white tracking-tight truncate">
                {activeBranch ? 'Branch Showroom Upgrades' : 'Showroom Upgrades'}
              </h2>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                Upgrade lighting, showroom floor space, elevator lift access, and build multi-story floors.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="px-2 py-1 rounded-lg bg-[#090d16] border border-slate-700 text-right">
              <div className="text-[8px] sm:text-[9px] uppercase tracking-wider text-slate-400">Cash</div>
              <div className="text-xs sm:text-sm font-black text-amber-300 tabular-nums whitespace-nowrap">
                {formatMoney(self.money, false)}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenFloorManager}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer whitespace-nowrap"
            >
              Podiums
            </button>
            <ModalCloseButton onClose={onClose} label="Close Showroom Upgrade Menu" />
          </div>
        </div>

        {/* Scrollable Upgrade Cards */}
        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
          className="flex-1 min-h-0 smooth-scroll-y p-3 sm:p-4"
        >
          <div className="mb-3 sm:hidden">
            <button
              type="button"
              onClick={onOpenFloorManager}
              className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 cursor-pointer"
            >
              Manage Showroom Podiums & Cars
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch pb-4">
            {/* A. ADD LIGHTS */}
            <div className="bg-[#111827] border border-amber-400/35 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                      <Lightbulb className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Option A</div>
                      <h3 className="text-sm sm:text-base font-extrabold text-white truncate">ADD LIGHTS</h3>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 tabular-nums shrink-0 whitespace-nowrap">
                    Lv {lightsLv}/{MAX_SHOWROOM_LIGHTS_LEVEL}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Install bright white ceiling LED panels, perimeter cove strips, illuminated pillar accents, and a crystal atrium chandelier so every car gleams.
                </p>
              </div>

              <button
                type="button"
                disabled={lightsMax}
                data-testid="upgrade-lights-btn"
                onClick={() => onUpgrade('lights')}
                className={`w-full py-2.5 px-3 rounded-lg text-xs font-black uppercase tracking-wide transition-colors ${
                  lightsMax
                    ? 'bg-slate-800 text-cyan-300 border border-cyan-500/40 cursor-default'
                    : canAffordLights
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-md'
                      : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 cursor-pointer'
                }`}
              >
                {lightsMax
                  ? 'MAX LIGHTING INSTALLED'
                  : `ADD LIGHTS (LV ${lightsLv + 1}) – ${formatMoney(lightsCost, false)}`}
              </button>
            </div>

            {/* B. EXPAND SHOWROOM */}
            <div className="bg-[#111827] border border-cyan-400/35 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                      <Expand className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Option B</div>
                      <h3 className="text-sm sm:text-base font-extrabold text-white truncate">EXPAND SHOWROOM</h3>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 tabular-nums shrink-0 whitespace-nowrap">
                    Size {expansionLv}/{MAX_SHOWROOM_EXPANSION_LEVEL}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Enlarge the physical footprint, widen the glass facade and Carrara marble hall, and expand display podiums per floor ({currentSlots}
                  {!expansionMax && nextSlots > currentSlots ? ` → ${nextSlots}` : ''} slots/floor).
                </p>
              </div>

              <button
                type="button"
                disabled={expansionMax}
                data-testid="upgrade-expand-btn"
                onClick={() => onUpgrade('expand')}
                className={`w-full py-2.5 px-3 rounded-lg text-xs font-black uppercase tracking-wide transition-colors ${
                  expansionMax
                    ? 'bg-slate-800 text-cyan-300 border border-cyan-500/40 cursor-default'
                    : canAffordExpansion
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-md'
                      : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 cursor-pointer'
                }`}
              >
                {expansionMax
                  ? 'MAX SHOWROOM SIZE'
                  : `EXPAND (LV ${expansionLv + 1}) – ${formatMoney(expansionCost, false)}`}
              </button>
            </div>

            {/* C. ADD LIFT */}
            <div className="bg-[#111827] border border-emerald-400/35 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                      <ArrowUpCircle className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Option C</div>
                      <h3 className="text-sm sm:text-base font-extrabold text-white truncate">ADD LIFT</h3>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 shrink-0 whitespace-nowrap">
                    {hasLift ? 'Installed' : 'Locked'}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Build an illuminated glass and brushed-gold vehicle elevator lift shaft on the left showroom wing to ride smoothly between all showroom floors.
                </p>
              </div>

              <button
                type="button"
                disabled={hasLift}
                data-testid="upgrade-lift-btn"
                onClick={() => onUpgrade('lift')}
                className={`w-full py-2.5 px-3 rounded-lg text-xs font-black uppercase tracking-wide transition-colors flex items-center justify-center gap-1.5 ${
                  hasLift
                    ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/50 cursor-default'
                    : canAffordLift
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-md'
                      : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 cursor-pointer'
                }`}
              >
                {hasLift ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ELEVATOR LIFT ACTIVE
                  </>
                ) : (
                  `ADD LIFT – ${formatMoney(LIFT_UPGRADE_COST, false)}`
                )}
              </button>
            </div>

            {/* D. ADD NEW FLOOR */}
            <div className="bg-[#111827] border border-indigo-400/35 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-500/15 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
                      <Building2 className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">Option D</div>
                      <h3 className="text-sm sm:text-base font-extrabold text-white truncate">ADD NEW FLOOR</h3>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-200 tabular-nums shrink-0 whitespace-nowrap">
                    Floor {floorLv}/{MAX_SHOWROOM_LEVEL}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Construct Floor {Math.min(MAX_SHOWROOM_LEVEL, floorLv + 1)} above your showroom with a walkable glass-balustrade staircase, lift extension, and new car podiums.
                </p>
              </div>

              <button
                type="button"
                disabled={floorMax}
                data-testid="upgrade-floor-btn"
                onClick={() => onUpgrade('floor')}
                className={`w-full py-2.5 px-3 rounded-lg text-xs font-black uppercase tracking-wide transition-colors ${
                  floorMax
                    ? 'bg-slate-800 text-cyan-300 border border-cyan-500/40 cursor-default'
                    : canAffordFloor
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-md'
                      : 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 cursor-pointer'
                }`}
              >
                {floorMax
                  ? `MAX FLOORS (${MAX_SHOWROOM_LEVEL})`
                  : `ADD FLOOR (F${floorLv + 1}) – ${formatMoney(floorCost, false)}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
