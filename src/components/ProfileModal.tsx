import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Car,
  CheckCircle2,
  Lock,
  LogOut,
  Mail,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import { useVerticalDragScroll } from './useSmoothScroll.ts';
import { getCachedCarThumbnail } from '../game/carThumbnails.ts';
import { CAR_CATALOG, TIER_METADATA } from '../shared/carCatalog.ts';
import { ACHIEVEMENT_CATALOG, getPlayerLevelFromXp } from '../shared/showroomLogic.ts';
import { formatMoney, type ShowroomSnapshot } from '../shared/types.ts';

interface ProfileModalProps {
  self: ShowroomSnapshot;
  userEmail: string | null;
  isSandbox?: boolean;
  getCarThumbnail: (carId: string) => string;
  onResetProgress: () => void;
  onSignOut: () => void;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  self,
  userEmail,
  isSandbox = false,
  getCarThumbnail,
  onResetProgress,
  onSignOut,
  onClose,
}) => {
  const [tab, setTab] = useState<'collection' | 'achievements'>('collection');
  const [confirmReset, setConfirmReset] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const verticalDrag = useVerticalDragScroll(scrollRef);

  const unlockedSet = useMemo(() => new Set(self.unlockedCars || []), [self.unlockedCars]);
  const achievementSet = useMemo(() => new Set(self.achievements || []), [self.achievements]);
  const levelInfo = useMemo(() => getPlayerLevelFromXp(self.playerXp || 0), [self.playerXp]);
  const effectiveLevel = Math.max(self.playerLevel || 1, levelInfo.level);
  const xpPct = Math.max(
    4,
    Math.min(100, Math.round((levelInfo.currentLevelXp / Math.max(1, levelInfo.nextLevelXp)) * 100)),
  );
  const xpWidthClass =
    xpPct >= 95
      ? 'w-full'
      : xpPct >= 80
        ? 'w-4/5'
        : xpPct >= 66
          ? 'w-2/3'
          : xpPct >= 50
            ? 'w-1/2'
            : xpPct >= 33
              ? 'w-1/3'
              : xpPct >= 20
                ? 'w-1/5'
                : 'w-1/12';

  const ownedCarCount =
    self.placedCars.length +
    self.garage.length +
    (self.carriedCar ? 1 : 0) +
    (self.marketListings?.length || 0) +
    (self.ownedPlots || []).reduce((acc, p) => acc + (p.placedCars?.length || 0), 0);

  return (
    <div
      className="fixed inset-0 z-40 bg-black/65 flex items-stretch justify-end p-0 lg:items-center lg:justify-center lg:p-4 pointer-events-auto"
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        data-testid="profile-modal"
        className="w-[90vw] max-w-[460px] sm:w-[82vw] sm:max-w-[580px] lg:w-full lg:max-w-4xl h-full lg:h-[88vh] max-h-full bg-[#0b101b] border-l lg:border border-slate-700/90 rounded-l-2xl lg:rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-3.5 sm:px-5 py-3 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center shrink-0">
              <UserIcon className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                  {self.ownerName}
                </h2>
                <span className="px-2 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-amber-300 text-[10px] font-black uppercase tracking-wider shrink-0">
                  LV {effectiveLevel}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-300 truncate">
                <Mail className="w-3 h-3 text-cyan-400 shrink-0" />
                <span data-testid="profile-email" className="truncate">
                  {userEmail || (isSandbox ? 'Local Sandbox Session' : 'Google Account')}
                </span>
              </div>
            </div>
          </div>

          <ModalCloseButton onClose={onClose} label="Close Driver Profile" />
        </div>

        {/* Scrollable Content */}
        <div
          ref={scrollRef}
          onPointerDown={verticalDrag.onPointerDown}
          onClickCapture={verticalDrag.onClickCapture}
          className="flex-1 min-h-0 smooth-scroll-y p-3.5 sm:p-5 space-y-4"
        >
          {/* Account & Progression Summary */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Cloud Account & Showroom
                </span>
                <span className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
                  Plot #{self.plotIndex + 1}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">Cash</div>
                  <div className="text-xs font-black text-amber-300 tabular-nums">
                    {formatMoney(self.money, false)}
                  </div>
                </div>
                <div className="bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">Income</div>
                  <div className="text-xs font-black text-emerald-400 tabular-nums">
                    +{formatMoney(self.incomePerSec)}/s
                  </div>
                </div>
                <div className="bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">Owned Fleet</div>
                  <div className="text-xs font-black text-white tabular-nums">{ownedCarCount} Cars</div>
                </div>
                <div className="bg-[#090d16] border border-slate-800 rounded-lg px-2.5 py-2">
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">Showroom</div>
                  <div className="text-xs font-black text-cyan-300 tabular-nums">
                    Floor {self.level}
                  </div>
                </div>
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Account UID: <span className="text-slate-300 font-mono">{self.ownerUid}</span>
              </div>
            </div>

            <div className="bg-[#111827] border border-slate-800 rounded-xl p-3.5 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  Driver Level & Experience
                </span>
                <span className="text-xs font-black text-amber-300 tabular-nums">
                  {levelInfo.totalXp} XP
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-semibold text-slate-300 tabular-nums">
                  <span>Level {effectiveLevel}</span>
                  <span>
                    {levelInfo.currentLevelXp} / {levelInfo.nextLevelXp} XP to LV {effectiveLevel + 1}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-[#090d16] border border-slate-800 overflow-hidden">
                  <div className={`h-full bg-amber-400 rounded-full ${xpWidthClass}`} />
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-300 pt-1">
                <span>
                  Unlocked Cars:{' '}
                  <strong className="text-emerald-400">
                    {unlockedSet.size} / {CAR_CATALOG.length}
                  </strong>
                </span>
                <span>
                  Achievements:{' '}
                  <strong className="text-cyan-300">
                    {achievementSet.size} / {ACHIEVEMENT_CATALOG.length}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Collection / Achievements Switcher */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="profile-tab-collection"
              onClick={() => setTab('collection')}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'collection'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-[#111827] border border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Car className="w-4 h-4" />
              Car Collection ({unlockedSet.size}/{CAR_CATALOG.length})
            </button>
            <button
              type="button"
              data-testid="profile-tab-achievements"
              onClick={() => setTab('achievements')}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'achievements'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-[#111827] border border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Award className="w-4 h-4" />
              Achievements ({achievementSet.size}/{ACHIEVEMENT_CATALOG.length})
            </button>
          </div>

          {tab === 'collection' ? (
            <div
              data-testid="profile-collection-grid"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5"
            >
              {CAR_CATALOG.map((car) => {
                const isUnlocked = unlockedSet.has(car.id);
                const thumb = getCachedCarThumbnail(car.id) || getCarThumbnail(car.id);
                const tierMeta = TIER_METADATA[car.tier];
                return (
                  <div
                    key={car.id}
                    data-testid={`collection-car-${car.id}`}
                    className={`rounded-xl border overflow-hidden flex flex-col ${
                      isUnlocked
                        ? 'bg-[#111827] border-emerald-500/45'
                        : 'bg-[#0c111d] border-slate-800/80 opacity-65'
                    }`}
                  >
                    <div className="relative h-20 bg-[#16243a] flex items-center justify-center border-b border-slate-800/80">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={`${car.brand} ${car.name}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Car className="w-7 h-7 text-slate-500" />
                      )}
                      <span
                        className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase flex items-center gap-1 ${
                          isUnlocked
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-[#090d16]/90 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {isUnlocked ? (
                          <>
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Unlocked
                          </>
                        ) : (
                          <>
                            <Lock className="w-2.5 h-2.5" />
                            Locked
                          </>
                        )}
                      </span>
                    </div>
                    <div className="p-2 min-w-0">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 truncate">
                        {car.brand} · {tierMeta.name}
                      </div>
                      <div className="text-xs font-extrabold text-white truncate">{car.name}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div data-testid="profile-achievements-list" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ACHIEVEMENT_CATALOG.map((ach) => {
                const earned = achievementSet.has(ach.id);
                return (
                  <div
                    key={ach.id}
                    data-testid={`achievement-${ach.id}`}
                    className={`rounded-xl border p-3 flex items-start justify-between gap-2.5 ${
                      earned
                        ? 'bg-[#111827] border-amber-400/50'
                        : 'bg-[#0c111d] border-slate-800 opacity-75'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Award
                          className={`w-4 h-4 shrink-0 ${
                            earned ? 'text-amber-300' : 'text-slate-500'
                          }`}
                        />
                        <span className="text-xs font-extrabold text-white truncate">
                          {ach.title}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">{ach.description}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 tabular-nums ${
                        earned
                          ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      +{ach.xpReward} XP
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Account & Confirmed Progress Reset Controls */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!isSandbox ? (
                <button
                  type="button"
                  data-testid="profile-signout-btn"
                  onClick={() => {
                    onClose();
                    onSignOut();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out / Switch Account
                </button>
              ) : (
                <span className="text-[11px] text-slate-400">Local Sandbox Mode</span>
              )}

              {!confirmReset ? (
                <button
                  type="button"
                  data-testid="reset-progress-btn"
                  onClick={() => setConfirmReset(true)}
                  className="px-3.5 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-900/80 border border-rose-700/70 text-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Progress
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-rose-300 font-bold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Reset cars, cash, XP & showroom?
                  </span>
                  <button
                    type="button"
                    data-testid="confirm-reset-progress-btn"
                    onClick={() => {
                      setConfirmReset(false);
                      onResetProgress();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
