import { CAR_BY_ID } from './carCatalog.ts';
import {
  formatMoney,
  getCarLevel,
  getCarLevelUpgradeCost,
  getCarUpgradeCost,
  getEffectiveCarIncome,
  getExpansionUpgradeCost,
  getLightsUpgradeCost,
  getSellValue,
  getSlotsPerFloorForLevel,
  getUpgradeCost,
  LIFT_UPGRADE_COST,
  MARKETPLACE_MIN_CAR_LEVEL,
  MARKETPLACE_SLOTS,
  MAX_CAR_LEVEL,
  MAX_SHOWROOM_EXPANSION_LEVEL,
  MAX_SHOWROOM_LEVEL,
  MAX_SHOWROOM_LIGHTS_LEVEL,
  STARTING_MONEY,
  type AvatarAnimState,
  type CarCustomization,
  type CarModel,
  type MarketplaceListing,
  type PlacedCar,
  type PlayerPresence,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
  type ShowroomUpgradeKind,
  type StockItem,
} from './types.ts';
import { LAND_PLOT_BY_INDEX, PROPERTY_BY_ID } from './properties.ts';

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  xpReward: number;
}

export const ACHIEVEMENT_CATALOG: AchievementDef[] = [
  {
    id: 'first_ride',
    title: 'First Ride',
    description: 'Unlock your first car at Apex Dealership.',
    xpReward: 50,
  },
  {
    id: 'collector_5',
    title: 'Garage Starter',
    description: 'Permanently unlock 5 distinct car models.',
    xpReward: 120,
  },
  {
    id: 'collector_15',
    title: 'Showroom Collector',
    description: 'Permanently unlock 15 distinct car models.',
    xpReward: 350,
  },
  {
    id: 'collector_30',
    title: 'Apex Curator',
    description: 'Permanently unlock 30 distinct car models.',
    xpReward: 800,
  },
  {
    id: 'multi_floor',
    title: 'Skyline Builder',
    description: 'Expand your primary showroom to Floor 2 or higher.',
    xpReward: 150,
  },
  {
    id: 'master_tuner',
    title: 'Apex Customs Pro',
    description: 'Upgrade a car to Lv 10+ or install performance tuning.',
    xpReward: 150,
  },
  {
    id: 'land_baron',
    title: 'Real Estate Mogul',
    description: 'Acquire a city property or new city land plot.',
    xpReward: 250,
  },
  {
    id: 'level_5',
    title: 'Elite Tycoon',
    description: 'Reach Driver Level 5.',
    xpReward: 300,
  },
];

export const ACHIEVEMENT_BY_ID: Record<string, AchievementDef> = Object.fromEntries(
  ACHIEVEMENT_CATALOG.map((a) => [a.id, a]),
);

export function getXpRequiredForLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  return 100 + (safeLv - 1) * 75;
}

export function getPlayerLevelFromXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  totalXp: number;
} {
  let remaining = Math.max(0, Math.floor(Number(totalXp) || 0));
  let level = 1;
  while (level < 500) {
    const need = getXpRequiredForLevel(level);
    if (remaining < need) {
      return {
        level,
        currentLevelXp: remaining,
        nextLevelXp: need,
        totalXp: Math.max(0, Math.floor(Number(totalXp) || 0)),
      };
    }
    remaining -= need;
    level += 1;
  }
  return {
    level: 500,
    currentLevelXp: remaining,
    nextLevelXp: getXpRequiredForLevel(500),
    totalXp: Math.max(0, Math.floor(Number(totalXp) || 0)),
  };
}

export function backfillUnlockedCars(sr: ShowroomSnapshot): string[] {
  const set = new Set<string>();
  for (const id of sr.unlockedCars || []) {
    if (typeof id === 'string' && CAR_BY_ID[id]) set.add(id);
  }
  for (const c of sr.placedCars || []) {
    if (c?.carId && CAR_BY_ID[c.carId]) set.add(c.carId);
  }
  for (const g of sr.garage || []) {
    if (g?.carId && CAR_BY_ID[g.carId]) set.add(g.carId);
  }
  if (sr.carriedCar?.carId && CAR_BY_ID[sr.carriedCar.carId]) {
    set.add(sr.carriedCar.carId);
  }
  for (const m of sr.marketListings || []) {
    if (m?.carId && CAR_BY_ID[m.carId]) set.add(m.carId);
  }
  for (const bp of sr.ownedPlots || []) {
    for (const c of bp.placedCars || []) {
      if (c?.carId && CAR_BY_ID[c.carId]) set.add(c.carId);
    }
  }
  return Array.from(set).slice(0, 100);
}

export function normalizeShowroomProgression(sr: ShowroomSnapshot): ShowroomSnapshot {
  sr.unlockedCars = backfillUnlockedCars(sr);
  sr.achievements = Array.from(
    new Set(
      (Array.isArray(sr.achievements) ? sr.achievements : []).filter(
        (id) => typeof id === 'string' && Boolean(ACHIEVEMENT_BY_ID[id]),
      ),
    ),
  ).slice(0, 50);
  const safeXp = Math.max(0, Math.floor(Number(sr.playerXp) || 0));
  const derived = getPlayerLevelFromXp(safeXp);
  sr.playerXp = safeXp;
  sr.playerLevel = Math.max(1, Math.min(500, Math.max(derived.level, Math.floor(Number(sr.playerLevel) || 1))));
  return sr;
}

export function unlockCarModel(sr: ShowroomSnapshot, carId: string): boolean {
  if (!CAR_BY_ID[carId]) return false;
  sr.unlockedCars = backfillUnlockedCars(sr);
  if (sr.unlockedCars.includes(carId)) return false;
  sr.unlockedCars.push(carId);
  return true;
}

export function awardPlayerXp(
  sr: ShowroomSnapshot,
  xpAmount: number,
): { leveledUp: boolean; newLevel: number } {
  const prevLevel = Math.max(1, Math.floor(Number(sr.playerLevel) || 1));
  const nextXp = Math.max(0, Math.floor(Number(sr.playerXp) || 0) + Math.max(0, Math.floor(xpAmount)));
  const info = getPlayerLevelFromXp(nextXp);
  sr.playerXp = nextXp;
  sr.playerLevel = Math.max(prevLevel, info.level);
  return {
    leveledUp: sr.playerLevel > prevLevel,
    newLevel: sr.playerLevel,
  };
}

export function evaluateAchievements(sr: ShowroomSnapshot): AchievementDef[] {
  normalizeShowroomProgression(sr);
  const owned = new Set(sr.achievements || []);
  const unlockedNow: AchievementDef[] = [];
  const unlockedCarsCount = (sr.unlockedCars || []).length;
  const allCars = [
    ...(sr.placedCars || []),
    ...(sr.garage || []),
    ...(sr.carriedCar ? [sr.carriedCar] : []),
    ...(sr.marketListings || []),
    ...(sr.ownedPlots || []).flatMap((p) => p.placedCars || []),
  ];
  const hasTunedOrLv10 = allCars.some(
    (c) =>
      getCarLevel(c.custom) >= 10 ||
      (c.custom?.engineLevel || 0) + (c.custom?.turboLevel || 0) + (c.custom?.handlingLevel || 0) >= 3,
  );
  const hasLandOrProp = (sr.ownedProperties?.length || 0) > 0 || (sr.ownedPlots?.length || 0) > 0;

  // Evaluate in up to 2 passes so XP reward from unlocking an achievement can trigger level_5 cleanly
  for (let pass = 0; pass < 2; pass++) {
    const checks: Record<string, boolean> = {
      first_ride: unlockedCarsCount >= 1,
      collector_5: unlockedCarsCount >= 5,
      collector_15: unlockedCarsCount >= 15,
      collector_30: unlockedCarsCount >= 30,
      multi_floor: sr.level >= 2,
      master_tuner: hasTunedOrLv10,
      land_baron: hasLandOrProp,
      level_5: (sr.playerLevel || 1) >= 5,
    };

    for (const def of ACHIEVEMENT_CATALOG) {
      if (!owned.has(def.id) && checks[def.id]) {
        owned.add(def.id);
        sr.achievements!.push(def.id);
        awardPlayerXp(sr, def.xpReward);
        unlockedNow.push(def);
      }
    }
  }

  return unlockedNow;
}

export function getShowroomProgressScore(sr: ShowroomSnapshot | null | undefined): number {
  if (!sr) return 0;
  const branchCars = (sr.ownedPlots || []).reduce((acc, p) => acc + (p.placedCars?.length || 0), 0);
  const cars =
    (sr.placedCars?.length || 0) +
    (sr.garage?.length || 0) +
    (sr.carriedCar ? 1 : 0) +
    (sr.marketListings?.length || 0) +
    branchCars;
  return (
    cars * 100 +
    (sr.unlockedCars?.length || 0) * 50 +
    (sr.ownedProperties?.length || 0) * 150 +
    (sr.ownedPlots?.length || 0) * 200 +
    Math.max(0, (sr.level || 1) - 1) * 120 +
    (sr.lightsLevel || 0) * 30 +
    (sr.expansionLevel || 0) * 50 +
    (sr.hasLift ? 40 : 0) +
    Math.floor((sr.playerXp || 0) / 10) +
    (sr.money > STARTING_MONEY ? 10 : 0)
  );
}

export function applyResetProgress(sr: ShowroomSnapshot, ownerName?: string): ShowroomSnapshot {
  if (ownerName) sr.ownerName = ownerName;
  sr.money = STARTING_MONEY;
  sr.incomePerSec = 0;
  sr.level = 1;
  sr.lightsLevel = 0;
  sr.expansionLevel = 0;
  sr.hasLift = false;
  sr.placedCars = [];
  sr.garage = [];
  sr.carriedCar = null;
  sr.marketListings = [];
  sr.ownedProperties = [];
  sr.ownedPlots = [];
  sr.activeCarInstanceId = null;
  sr.unlockedCars = [];
  sr.playerLevel = 1;
  sr.playerXp = 0;
  sr.achievements = [];
  return sr;
}

export function deduplicateShowroomVehicles(sr: ShowroomSnapshot): ShowroomSnapshot {
  const seenIds = new Set<string>();

  const nextMarket: MarketplaceListing[] = [];
  const usedMarketSlots = new Set<number>();
  for (const m of sr.marketListings || []) {
    if (!m?.instanceId || !m.carId) continue;
    const slot = Math.floor(Number(m.slot));
    if (!Number.isFinite(slot) || slot < 0 || slot >= MARKETPLACE_SLOTS) continue;
    if (seenIds.has(m.instanceId) || usedMarketSlots.has(slot)) continue;
    seenIds.add(m.instanceId);
    usedMarketSlots.add(slot);
    nextMarket.push({ ...m, slot });
  }
  sr.marketListings = nextMarket;

  if (sr.carriedCar?.instanceId && sr.carriedCar.carId) {
    if (seenIds.has(sr.carriedCar.instanceId)) {
      sr.carriedCar = null;
    } else {
      seenIds.add(sr.carriedCar.instanceId);
    }
  } else if (sr.carriedCar !== undefined) {
    sr.carriedCar = null;
  }

  const nextPlaced: PlacedCar[] = [];
  const usedMainSlots = new Set<string>();
  for (const c of sr.placedCars || []) {
    if (!c?.instanceId || !c.carId) continue;
    const slotKey = `${c.floor}:${c.slot}`;
    if (seenIds.has(c.instanceId) || usedMainSlots.has(slotKey)) continue;
    seenIds.add(c.instanceId);
    usedMainSlots.add(slotKey);
    nextPlaced.push(c);
  }
  sr.placedCars = nextPlaced;

  for (const branch of sr.ownedPlots || []) {
    const usedBranchSlots = new Set<string>();
    const nextBranchCars: PlacedCar[] = [];
    for (const c of branch.placedCars || []) {
      if (!c?.instanceId || !c.carId) continue;
      const slotKey = `${c.floor}:${c.slot}`;
      if (seenIds.has(c.instanceId) || usedBranchSlots.has(slotKey)) continue;
      seenIds.add(c.instanceId);
      usedBranchSlots.add(slotKey);
      nextBranchCars.push(c);
    }
    branch.placedCars = nextBranchCars;
  }

  sr.garage = (sr.garage || []).filter((g) => {
    if (!g?.instanceId || !g.carId || seenIds.has(g.instanceId)) return false;
    seenIds.add(g.instanceId);
    return true;
  });

  sr.incomePerSec = calcTotalIncomePerSec(sr);
  return sr;
}

export function deduplicatePublicShowroomSummary(s: PublicShowroomSummary): PublicShowroomSummary {
  const seenIds = new Set<string>();
  const usedMarketSlots = new Set<number>();
  const nextMarket: MarketplaceListing[] = [];
  for (const m of s.marketListings || []) {
    if (!m?.instanceId || !m.carId) continue;
    const slot = Math.floor(Number(m.slot));
    if (!Number.isFinite(slot) || slot < 0 || slot >= MARKETPLACE_SLOTS) continue;
    if (seenIds.has(m.instanceId) || usedMarketSlots.has(slot)) continue;
    seenIds.add(m.instanceId);
    usedMarketSlots.add(slot);
    nextMarket.push({ ...m, slot });
  }

  const usedMainSlots = new Set<string>();
  const nextPlaced: PlacedCar[] = [];
  for (const c of s.placedCars || []) {
    if (!c?.instanceId || !c.carId) continue;
    const slotKey = `${c.floor}:${c.slot}`;
    if (seenIds.has(c.instanceId) || usedMainSlots.has(slotKey)) continue;
    seenIds.add(c.instanceId);
    usedMainSlots.add(slotKey);
    nextPlaced.push(c);
  }

  const nextOwnedPlots = (s.ownedPlots || []).map((branch) => {
    const usedBranchSlots = new Set<string>();
    const nextBranchCars: PlacedCar[] = [];
    for (const c of branch.placedCars || []) {
      if (!c?.instanceId || !c.carId) continue;
      const slotKey = `${c.floor}:${c.slot}`;
      if (seenIds.has(c.instanceId) || usedBranchSlots.has(slotKey)) continue;
      seenIds.add(c.instanceId);
      usedBranchSlots.add(slotKey);
      nextBranchCars.push(c);
    }
    return { ...branch, placedCars: nextBranchCars };
  });

  return {
    ...s,
    placedCars: nextPlaced,
    marketListings: nextMarket,
    ownedPlots: nextOwnedPlots,
  };
}

export function calcTotalIncomePerSec(sr: ShowroomSnapshot): number {
  let total = 0;
  for (const item of sr.placedCars) {
    const car = CAR_BY_ID[item.carId];
    if (car) {
      total += getEffectiveCarIncome(car.incomePerSec, item.custom);
    }
  }
  for (const branch of sr.ownedPlots || []) {
    if (!branch.built) continue;
    for (const item of branch.placedCars || []) {
      const car = CAR_BY_ID[item.carId];
      if (car) {
        total += getEffectiveCarIncome(car.incomePerSec, item.custom);
      }
    }
  }
  for (const propId of sr.ownedProperties || []) {
    const prop = PROPERTY_BY_ID[propId];
    if (prop) total += prop.incomePerSec;
  }
  return Math.round(total * 100) / 100;
}

export interface ActionResult {
  ok: boolean;
  notice?: string;
  error?: string;
  code?: string;
  amount?: number;
  itemId?: string;
  itemName?: string;
}

export function getCarPerformanceStats(
  car: CarModel,
  custom?: CarCustomization,
): {
  topSpeedKmh: number;
  accelMs2: number;
  handlingScore: number;
  effectiveIncomePerSec: number;
  engineLevel: number;
  turboLevel: number;
  handlingLevel: number;
  carLevel: number;
} {
  const engineLevel = Math.max(0, Math.min(5, Math.floor(custom?.engineLevel || 0)));
  const turboLevel = Math.max(0, Math.min(5, Math.floor(custom?.turboLevel || 0)));
  const handlingLevel = Math.max(0, Math.min(5, Math.floor(custom?.handlingLevel || 0)));
  const carLevel = getCarLevel(custom);
  const engBonus = 1 + engineLevel * 0.1;
  const turboBonus = 1 + turboLevel * 0.12;
  const handBonus = 1 + handlingLevel * 0.08;
  return {
    topSpeedKmh: Math.round(car.topSpeedKmh * engBonus),
    accelMs2: Math.round(car.accel * engBonus * turboBonus * 10) / 10,
    handlingScore: Math.round(car.handling * handBonus * 100) / 100,
    effectiveIncomePerSec: getEffectiveCarIncome(car.incomePerSec, custom),
    engineLevel,
    turboLevel,
    handlingLevel,
    carLevel,
  };
}

export function applyBuyCar(
  sr: ShowroomSnapshot,
  stockItem: StockItem | undefined,
  carId: string,
  instanceId: string,
): ActionResult {
  const car = CAR_BY_ID[carId];
  if (!car) {
    return { ok: false, error: 'Unknown car model.' };
  }
  if (sr.carriedCar) {
    return {
      ok: false,
      error: 'You are already carrying a miniature car! Place it on a showroom podium first.',
    };
  }
  if (!stockItem || stockItem.stock <= 0) {
    return {
      ok: false,
      error: `SOLD OUT: ${car.brand} ${car.name} is out of stock until global restock!`,
    };
  }
  if (sr.money < car.price) {
    return {
      ok: false,
      error: `Not enough money! Need ${formatMoney(car.price, false)} (you have ${formatMoney(sr.money, false)}).`,
    };
  }
  if (sr.placedCars.length + sr.garage.length + (sr.marketListings?.length || 0) >= 150) {
    return {
      ok: false,
      error: 'Fleet limit reached (150 cars max). Sell an older car first!',
    };
  }

  stockItem.stock -= 1;
  sr.money = Math.round((sr.money - car.price) * 100) / 100;
  sr.carriedCar = {
    instanceId,
    carId: car.id,
    color: car.primaryColor,
    custom: {
      carLevel: 1,
      engineLevel: 0,
      turboLevel: 0,
      handlingLevel: 0,
    },
  };
  sr.activeCarInstanceId = sr.activeCarInstanceId || instanceId;
  const newlyUnlockedCar = unlockCarModel(sr, car.id);
  awardPlayerXp(sr, newlyUnlockedCar ? 65 : 25);
  evaluateAchievements(sr);
  sr.incomePerSec = calcTotalIncomePerSec(sr);

  return {
    ok: true,
    amount: car.price,
    itemId: car.id,
    itemName: `${car.brand} ${car.name}`,
    notice: `Bought ${car.brand} ${car.name}! Walk to your showroom to place it on a podium.`,
  };
}

export function applySellCar(sr: ShowroomSnapshot, instanceId: string): ActionResult {
  let carId: string | null = null;
  const placedIdx = sr.placedCars.findIndex((c) => c.instanceId === instanceId);
  if (placedIdx !== -1) {
    carId = sr.placedCars[placedIdx].carId;
    sr.placedCars.splice(placedIdx, 1);
  } else {
    const garageIdx = sr.garage.findIndex((g) => g.instanceId === instanceId);
    if (garageIdx !== -1) {
      carId = sr.garage[garageIdx].carId;
      sr.garage.splice(garageIdx, 1);
    } else {
      for (const branch of sr.ownedPlots || []) {
        const bIdx = (branch.placedCars || []).findIndex((c) => c.instanceId === instanceId);
        if (bIdx !== -1) {
          carId = branch.placedCars[bIdx].carId;
          branch.placedCars.splice(bIdx, 1);
          break;
        }
      }
    }
  }
  if (!carId) {
    return { ok: false, error: 'Car not found.' };
  }
  if (sr.activeCarInstanceId === instanceId) {
    const branchFirst = (sr.ownedPlots || []).find((p) => (p.placedCars || []).length > 0)?.placedCars[0];
    sr.activeCarInstanceId = sr.placedCars[0]?.instanceId ?? branchFirst?.instanceId ?? sr.garage[0]?.instanceId ?? null;
  }
  const car = CAR_BY_ID[carId];
  const refund = car ? getSellValue(car.price) : 0;
  sr.money = Math.round((sr.money + refund) * 100) / 100;
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  return {
    ok: true,
    amount: refund,
    itemId: carId,
    itemName: car ? `${car.brand} ${car.name}` : 'Car',
    notice: `Sold ${car ? `${car.brand} ${car.name}` : 'car'} for ${formatMoney(refund, false)} (70% value).`,
  };
}

export function applyCarCustomize(
  sr: ShowroomSnapshot,
  instanceId: string,
  custom: CarCustomization,
): ActionResult {
  let branchTarget: { custom?: CarCustomization; color?: string; carId: string; instanceId: string } | undefined;
  for (const branch of sr.ownedPlots || []) {
    const found = (branch.placedCars || []).find((c) => c.instanceId === instanceId);
    if (found) {
      branchTarget = found;
      break;
    }
  }
  const target =
    sr.placedCars.find((c) => c.instanceId === instanceId) ||
    branchTarget ||
    sr.garage.find((g) => g.instanceId === instanceId);
  if (!target) {
    return { ok: false, error: 'Vehicle not found.' };
  }
  const car = CAR_BY_ID[target.carId];
  if (!car) {
    return { ok: false, error: 'Unknown car model.' };
  }

  const prevCustom: CarCustomization = target.custom || {};
  const nextEngine = Math.max(
    prevCustom.engineLevel || 0,
    Math.min(5, Math.floor(custom.engineLevel ?? (prevCustom.engineLevel || 0))),
  );
  const nextTurbo = Math.max(
    prevCustom.turboLevel || 0,
    Math.min(5, Math.floor(custom.turboLevel ?? (prevCustom.turboLevel || 0))),
  );
  const nextHandling = Math.max(
    prevCustom.handlingLevel || 0,
    Math.min(5, Math.floor(custom.handlingLevel ?? (prevCustom.handlingLevel || 0))),
  );

  let upgradeCost = 0;
  for (let lv = (prevCustom.engineLevel || 0) + 1; lv <= nextEngine; lv++) {
    upgradeCost += getCarUpgradeCost(car.price, lv);
  }
  for (let lv = (prevCustom.turboLevel || 0) + 1; lv <= nextTurbo; lv++) {
    upgradeCost += getCarUpgradeCost(car.price, lv);
  }
  for (let lv = (prevCustom.handlingLevel || 0) + 1; lv <= nextHandling; lv++) {
    upgradeCost += getCarUpgradeCost(car.price, lv);
  }

  if (sr.money < upgradeCost) {
    return {
      ok: false,
      error: `Need ${formatMoney(upgradeCost, false)} for those performance upgrades.`,
    };
  }

  const nextCustom: CarCustomization = {
    paintColor: custom.paintColor ?? prevCustom.paintColor ?? target.color ?? car.primaryColor,
    rimColor: custom.rimColor ?? prevCustom.rimColor ?? car.rimColor,
    neonColor: custom.neonColor !== undefined ? custom.neonColor : prevCustom.neonColor,
    engineLevel: nextEngine,
    turboLevel: nextTurbo,
    handlingLevel: nextHandling,
    carLevel: getCarLevel(prevCustom),
  };

  sr.money = Math.round((sr.money - upgradeCost) * 100) / 100;
  target.color = nextCustom.paintColor;
  target.custom = nextCustom;
  if (upgradeCost > 0) {
    awardPlayerXp(sr, 25);
    evaluateAchievements(sr);
  }
  sr.incomePerSec = calcTotalIncomePerSec(sr);

  return {
    ok: true,
    amount: upgradeCost,
    itemId: car.id,
    itemName: `${car.brand} ${car.name}`,
    notice:
      upgradeCost > 0
        ? `Tuned ${car.brand} ${car.name} for ${formatMoney(upgradeCost, false)}!`
        : `Updated ${car.brand} ${car.name} styling!`,
  };
}

export function applyCarLevelUpgrade(
  sr: ShowroomSnapshot,
  instanceId: string,
  levels = 1,
): ActionResult {
  let branchTarget: PlacedCar | undefined;
  for (const branch of sr.ownedPlots || []) {
    const found = (branch.placedCars || []).find((c) => c.instanceId === instanceId);
    if (found) {
      branchTarget = found;
      break;
    }
  }
  const target =
    sr.placedCars.find((c) => c.instanceId === instanceId) ||
    branchTarget ||
    sr.garage.find((g) => g.instanceId === instanceId);
  if (!target) {
    return { ok: false, error: 'Car not found in your showroom or garage.' };
  }
  const car = CAR_BY_ID[target.carId];
  if (!car) {
    return { ok: false, error: 'Unknown car model.' };
  }

  const curLv = getCarLevel(target.custom);
  if (curLv >= MAX_CAR_LEVEL) {
    return { ok: false, error: `${car.brand} ${car.name} is already Max Level ${MAX_CAR_LEVEL}!` };
  }

  const requested = Math.max(1, Math.min(20, Math.floor(Number(levels) || 1)));
  const steps = Math.min(requested, MAX_CAR_LEVEL - curLv);
  let totalCost = 0;
  for (let i = 0; i < steps; i++) {
    totalCost += getCarLevelUpgradeCost(car.price, curLv + i);
  }

  if (sr.money < totalCost) {
    return {
      ok: false,
      error: `Need ${formatMoney(totalCost, false)} to upgrade ${car.brand} ${car.name} to Lv ${curLv + steps}.`,
    };
  }

  const nextLv = curLv + steps;
  sr.money = Math.round((sr.money - totalCost) * 100) / 100;
  target.custom = { ...(target.custom || {}), carLevel: nextLv };
  awardPlayerXp(sr, steps * 12);
  evaluateAchievements(sr);
  sr.incomePerSec = calcTotalIncomePerSec(sr);

  const unlockedMarketNotice =
    curLv < MARKETPLACE_MIN_CAR_LEVEL && nextLv >= MARKETPLACE_MIN_CAR_LEVEL
      ? ' Marketplace selling unlocked!'
      : '';

  return {
    ok: true,
    amount: totalCost,
    itemId: car.id,
    itemName: `${car.brand} ${car.name} (Lv ${nextLv})`,
    notice: `Upgraded ${car.brand} ${car.name} to Lv ${nextLv}/${MAX_CAR_LEVEL}!${unlockedMarketNotice}`,
  };
}

export function applyPlaceCarriedCar(
  sr: ShowroomSnapshot,
  floor: number,
  slot: number,
  plotIndex?: number,
): ActionResult {
  const carried = sr.carriedCar;
  if (!carried) {
    return { ok: false, error: 'You are not carrying a car right now.' };
  }
  const f = Math.floor(Number(floor));
  const s = Math.floor(Number(slot));

  if (plotIndex !== undefined && plotIndex !== sr.plotIndex) {
    const branch = (sr.ownedPlots || []).find((p) => p.plotIndex === plotIndex && p.built);
    if (!branch) {
      return { ok: false, error: 'You do not own a built showroom on that plot.' };
    }
    const maxSlots = getSlotsPerFloorForLevel(branch.level, branch.expansionLevel || 0);
    if (f < 1 || f > branch.level || s < 0 || s >= maxSlots) {
      return { ok: false, error: 'Invalid or locked floor slot.' };
    }
    if (branch.placedCars.some((c) => c.floor === f && c.slot === s)) {
      return { ok: false, error: 'That showroom pedestal is already occupied.' };
    }
    branch.placedCars.push({
      instanceId: carried.instanceId,
      carId: carried.carId,
      floor: f,
      slot: s,
      color: carried.color,
      custom: carried.custom || { carLevel: 1 },
    });
    sr.carriedCar = null;
    deduplicateShowroomVehicles(sr);
    sr.activeCarInstanceId = sr.activeCarInstanceId || carried.instanceId;
    unlockCarModel(sr, carried.carId);
    awardPlayerXp(sr, 15);
    evaluateAchievements(sr);
    sr.incomePerSec = calcTotalIncomePerSec(sr);
    const car = CAR_BY_ID[carried.carId];
    return {
      ok: true,
      notice: `Placed ${car ? `${car.brand} ${car.name}` : 'car'} on branch Floor ${f}, Slot ${s + 1}!`,
    };
  }

  const maxSlots = getSlotsPerFloorForLevel(sr.level, sr.expansionLevel || 0);
  if (f < 1 || f > sr.level || s < 0 || s >= maxSlots) {
    return { ok: false, error: 'Invalid or locked floor slot.' };
  }
  if (sr.placedCars.some((c) => c.floor === f && c.slot === s)) {
    return { ok: false, error: 'That showroom pedestal is already occupied.' };
  }
  sr.placedCars.push({
    instanceId: carried.instanceId,
    carId: carried.carId,
    floor: f,
    slot: s,
    color: carried.color,
    custom: carried.custom || { carLevel: 1 },
  });
  sr.carriedCar = null;
  deduplicateShowroomVehicles(sr);
  sr.activeCarInstanceId = sr.activeCarInstanceId || carried.instanceId;
  unlockCarModel(sr, carried.carId);
  awardPlayerXp(sr, 15);
  evaluateAchievements(sr);
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  const car = CAR_BY_ID[carried.carId];
  return {
    ok: true,
    notice: `Placed ${car ? `${car.brand} ${car.name}` : 'car'} on Floor ${f}, Slot ${s + 1}!`,
  };
}

export function applyListCarOnOutdoorPodium(
  sr: ShowroomSnapshot,
  instanceId: string,
  slot: number,
  rawPrice: number,
  now = Date.now(),
): ActionResult {
  const safeSlot = Math.floor(Number(slot));
  if (!Number.isFinite(safeSlot) || safeSlot < 0 || safeSlot >= MARKETPLACE_SLOTS) {
    return { ok: false, error: `Invalid outdoor podium (choose 1–${MARKETPLACE_SLOTS}).` };
  }
  const price = Math.round(Number(rawPrice) * 100) / 100;
  if (!Number.isFinite(price) || price < 1 || price > 1e12) {
    return { ok: false, error: 'Enter a valid selling price ($1 or higher).' };
  }
  sr.marketListings = sr.marketListings || [];
  if (sr.marketListings.some((m) => m.slot === safeSlot)) {
    return { ok: false, error: `Outdoor podium #${safeSlot + 1} is already occupied.` };
  }

  let sourceKind: 'carried' | 'garage' | 'placed' | 'branch' | null = null;
  let sourceIndex = -1;
  let sourceBranchIdx = -1;
  let carId: string | null = null;
  let color: string | undefined;
  let custom: CarCustomization | undefined;

  if (sr.carriedCar && sr.carriedCar.instanceId === instanceId) {
    sourceKind = 'carried';
    carId = sr.carriedCar.carId;
    color = sr.carriedCar.color;
    custom = sr.carriedCar.custom;
  } else {
    const gIdx = sr.garage.findIndex((g) => g.instanceId === instanceId);
    if (gIdx !== -1) {
      sourceKind = 'garage';
      sourceIndex = gIdx;
      carId = sr.garage[gIdx].carId;
      color = sr.garage[gIdx].color;
      custom = sr.garage[gIdx].custom;
    } else {
      const pIdx = sr.placedCars.findIndex((c) => c.instanceId === instanceId);
      if (pIdx !== -1) {
        sourceKind = 'placed';
        sourceIndex = pIdx;
        carId = sr.placedCars[pIdx].carId;
        color = sr.placedCars[pIdx].color;
        custom = sr.placedCars[pIdx].custom;
      } else {
        const plots = sr.ownedPlots || [];
        for (let b = 0; b < plots.length; b++) {
          const bIdx = plots[b].placedCars.findIndex((c) => c.instanceId === instanceId);
          if (bIdx !== -1) {
            sourceKind = 'branch';
            sourceBranchIdx = b;
            sourceIndex = bIdx;
            carId = plots[b].placedCars[bIdx].carId;
            color = plots[b].placedCars[bIdx].color;
            custom = plots[b].placedCars[bIdx].custom;
            break;
          }
        }
      }
    }
  }

  if (!carId || !sourceKind) {
    return { ok: false, error: 'Car not found in your carried hand, showroom, or garage.' };
  }
  if (getCarLevel(custom) < MARKETPLACE_MIN_CAR_LEVEL) {
    return {
      ok: false,
      error: `Car must be at least Level ${MARKETPLACE_MIN_CAR_LEVEL} to list on outdoor podiums.`,
    };
  }

  if (sourceKind === 'carried') sr.carriedCar = null;
  else if (sourceKind === 'garage') sr.garage.splice(sourceIndex, 1);
  else if (sourceKind === 'placed') sr.placedCars.splice(sourceIndex, 1);
  else if (sourceKind === 'branch') sr.ownedPlots![sourceBranchIdx].placedCars.splice(sourceIndex, 1);

  const listing: MarketplaceListing = {
    instanceId,
    carId,
    sellerUid: sr.ownerUid,
    sellerName: sr.ownerName,
    slot: safeSlot,
    price,
    listedAt: now,
    color,
    custom,
  };
  sr.marketListings.push(listing);
  deduplicateShowroomVehicles(sr);
  if (sr.activeCarInstanceId === instanceId) {
    sr.activeCarInstanceId = sr.placedCars[0]?.instanceId ?? sr.garage[0]?.instanceId ?? null;
  }
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  const car = CAR_BY_ID[carId];
  return {
    ok: true,
    itemId: carId,
    itemName: car ? `${car.brand} ${car.name}` : 'Car',
    amount: price,
    notice: `Published ${car ? `${car.brand} ${car.name}` : 'car'} on Podium #${safeSlot + 1} for ${formatMoney(price, false)}!`,
  };
}

export function applyPickupOutdoorPodiumCar(
  sr: ShowroomSnapshot,
  instanceId: string,
): ActionResult {
  if (sr.carriedCar) {
    return {
      ok: false,
      error: 'Your hands are full! Place or store the car you are carrying first.',
    };
  }
  const listings = sr.marketListings || [];
  const idx = listings.findIndex((m) => m.instanceId === instanceId);
  if (idx === -1) {
    return { ok: false, error: 'Podium car listing not found.' };
  }
  const [removed] = listings.splice(idx, 1);
  sr.carriedCar = {
    instanceId: removed.instanceId,
    carId: removed.carId,
    color: removed.color,
    custom: removed.custom || { carLevel: MARKETPLACE_MIN_CAR_LEVEL },
  };
  deduplicateShowroomVehicles(sr);
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  const car = CAR_BY_ID[removed.carId];
  return {
    ok: true,
    itemId: removed.carId,
    itemName: car ? `${car.brand} ${car.name}` : 'Car',
    notice: `Picked up ${car ? `${car.brand} ${car.name}` : 'car'} from Podium #${removed.slot + 1}! Place it in any showroom or back on a podium.`,
  };
}

export function applyUpdateOutdoorPodiumPrice(
  sr: ShowroomSnapshot,
  instanceId: string,
  rawPrice: number,
): ActionResult {
  const price = Math.round(Number(rawPrice) * 100) / 100;
  if (!Number.isFinite(price) || price < 1 || price > 1e12) {
    return { ok: false, error: 'Enter a valid selling price ($1 or higher).' };
  }
  const listing = (sr.marketListings || []).find((m) => m.instanceId === instanceId);
  if (!listing) {
    return { ok: false, error: 'Podium car listing not found.' };
  }
  listing.price = price;
  const car = CAR_BY_ID[listing.carId];
  return {
    ok: true,
    amount: price,
    itemId: listing.carId,
    itemName: car ? `${car.brand} ${car.name}` : 'Car',
    notice: `Updated ${car ? `${car.brand} ${car.name}` : 'car'} price on Podium #${listing.slot + 1} to ${formatMoney(price, false)}!`,
  };
}

export function applyUnlistOutdoorPodiumCar(
  sr: ShowroomSnapshot,
  instanceId: string,
  freeSlot: { floor: number; slot: number } | null,
): ActionResult {
  const listings = sr.marketListings || [];
  const idx = listings.findIndex((m) => m.instanceId === instanceId);
  if (idx === -1) {
    return { ok: false, error: 'Listing not found.' };
  }
  const [removed] = listings.splice(idx, 1);
  if (freeSlot) {
    sr.placedCars.push({
      instanceId: removed.instanceId,
      carId: removed.carId,
      floor: freeSlot.floor,
      slot: freeSlot.slot,
      color: removed.color,
      custom: removed.custom,
    });
  } else {
    sr.garage.push({
      instanceId: removed.instanceId,
      carId: removed.carId,
      color: removed.color,
      custom: removed.custom,
    });
  }
  deduplicateShowroomVehicles(sr);
  sr.activeCarInstanceId = sr.activeCarInstanceId || removed.instanceId;
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  return {
    ok: true,
    itemId: removed.carId,
    notice: freeSlot
      ? `Removed podium car and placed on Floor ${freeSlot.floor}.`
      : 'Removed podium car and stored in Garage.',
  };
}

export function applyMarketBuy(
  buyer: ShowroomSnapshot,
  seller: ShowroomSnapshot,
  instanceId: string,
): ActionResult {
  if (buyer.ownerUid === seller.ownerUid) {
    return { ok: false, error: 'Cannot buy your own listing.' };
  }
  const listings = seller.marketListings || [];
  const idx = listings.findIndex((m) => m.instanceId === instanceId);
  if (idx === -1) {
    return { ok: false, error: 'That car has already been sold or removed.' };
  }
  const listing = listings[idx];
  const buyerMoney = Number(buyer.money);
  const listingPrice = Math.round(Number(listing.price) * 100) / 100;
  if (!Number.isFinite(buyerMoney) || !Number.isFinite(listingPrice) || listingPrice <= 0) {
    return { ok: false, error: 'Invalid marketplace listing price.' };
  }
  if (buyerMoney + 1e-6 < listingPrice) {
    return { ok: false, code: 'NOT_ENOUGH_MONEY', error: 'NOT ENOUGH MONEY' };
  }
  if (buyer.placedCars.length + buyer.garage.length + (buyer.marketListings?.length || 0) >= 150) {
    return { ok: false, error: 'Your fleet is full (150 cars max).' };
  }

  listings.splice(idx, 1);
  buyer.money = Math.max(0, Math.round((buyerMoney - listingPrice) * 100) / 100);
  seller.money = Math.max(0, Math.round(((Number(seller.money) || 0) + listingPrice) * 100) / 100);

  buyer.garage.push({
    instanceId: listing.instanceId,
    carId: listing.carId,
    color: listing.color,
    custom: listing.custom || { carLevel: 1 },
  });
  deduplicateShowroomVehicles(buyer);
  deduplicateShowroomVehicles(seller);
  buyer.activeCarInstanceId = buyer.activeCarInstanceId || listing.instanceId;
  unlockCarModel(buyer, listing.carId);
  awardPlayerXp(buyer, 40);
  evaluateAchievements(buyer);
  awardPlayerXp(seller, 30);
  evaluateAchievements(seller);
  buyer.incomePerSec = calcTotalIncomePerSec(buyer);
  seller.incomePerSec = calcTotalIncomePerSec(seller);

  const car = CAR_BY_ID[listing.carId];
  const label = car ? `${car.brand} ${car.name}` : 'Vehicle';
  return {
    ok: true,
    amount: listing.price,
    itemId: listing.carId,
    itemName: label,
    notice: `Bought ${label} from ${seller.ownerName} for ${formatMoney(listing.price, false)}! Added to your Garage.`,
  };
}

export function applyBuyLandPlot(
  sr: ShowroomSnapshot,
  plotIndex: number,
  reservedByOthers: Iterable<number>,
): ActionResult {
  const def = LAND_PLOT_BY_INDEX[plotIndex];
  if (!def) {
    return { ok: false, error: 'Unknown city land plot.' };
  }
  sr.ownedPlots = sr.ownedPlots || [];
  if (sr.plotIndex === plotIndex || sr.ownedPlots.some((p) => p.plotIndex === plotIndex)) {
    return { ok: false, error: `You already own ${def.name}!` };
  }
  const taken = new Set<number>();
  for (const idx of reservedByOthers) taken.add(idx);
  if (taken.has(plotIndex)) {
    return { ok: false, error: `${def.name} is already owned by another player.` };
  }
  if (sr.money < def.price) {
    return { ok: false, code: 'NOT_ENOUGH_MONEY', error: 'NOT ENOUGH MONEY' };
  }
  sr.money = Math.round((sr.money - def.price) * 100) / 100;
  sr.ownedPlots.push({
    plotIndex: def.plotIndex,
    built: false,
    level: 1,
    lightsLevel: 1,
    expansionLevel: 0,
    hasLift: false,
    placedCars: [],
  });
  awardPlayerXp(sr, 60);
  evaluateAchievements(sr);
  return {
    ok: true,
    amount: def.price,
    itemId: def.id,
    itemName: def.name,
    notice: `Purchased land parcel ${def.name} (${def.district})! Build a showroom there anytime.`,
  };
}

export function applyBuildLandShowroom(sr: ShowroomSnapshot, plotIndex: number): ActionResult {
  const def = LAND_PLOT_BY_INDEX[plotIndex];
  if (!def) {
    return { ok: false, error: 'Unknown city land plot.' };
  }
  sr.ownedPlots = sr.ownedPlots || [];
  const branch = sr.ownedPlots.find((p) => p.plotIndex === plotIndex);
  if (!branch) {
    return { ok: false, error: `Purchase ${def.name} first before building a showroom.` };
  }
  if (branch.built) {
    return { ok: false, error: `A showroom is already built on ${def.name}!` };
  }
  if (sr.money < def.buildCost) {
    return { ok: false, code: 'NOT_ENOUGH_MONEY', error: 'NOT ENOUGH MONEY' };
  }
  sr.money = Math.round((sr.money - def.buildCost) * 100) / 100;
  branch.built = true;
  awardPlayerXp(sr, 90);
  evaluateAchievements(sr);
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  return {
    ok: true,
    amount: def.buildCost,
    itemId: `build-${def.id}`,
    itemName: `${def.name} Showroom`,
    notice: `Built your new showroom at ${def.name} (${def.district})!`,
  };
}

export function applyShowroomUpgrade(
  sr: ShowroomSnapshot,
  kind: ShowroomUpgradeKind = 'floor',
  plotIndex?: number,
): ActionResult {
  const target: {
    level: number;
    lightsLevel?: number;
    expansionLevel?: number;
    hasLift?: boolean;
  } =
    plotIndex !== undefined && plotIndex !== sr.plotIndex
      ? (sr.ownedPlots || []).find((p) => p.plotIndex === plotIndex && p.built) || sr
      : sr;

  if (plotIndex !== undefined && plotIndex !== sr.plotIndex && target === sr) {
    return { ok: false, error: 'You do not own a built showroom on that plot.' };
  }

  const curLights = Math.max(0, Math.floor(target.lightsLevel || 0));
  const curExp = Math.max(0, Math.floor(target.expansionLevel || 0));
  const hasLift = Boolean(target.hasLift);

  if (kind === 'lights') {
    if (curLights >= MAX_SHOWROOM_LIGHTS_LEVEL) {
      return { ok: false, error: `Showroom lighting is already at Max Level ${MAX_SHOWROOM_LIGHTS_LEVEL}!` };
    }
    const cost = getLightsUpgradeCost(curLights);
    if (sr.money < cost) {
      return { ok: false, error: `Need ${formatMoney(cost, false)} to install Showroom Lights Lv ${curLights + 1}.` };
    }
    sr.money = Math.round((sr.money - cost) * 100) / 100;
    target.lightsLevel = curLights + 1;
    awardPlayerXp(sr, 40);
    evaluateAchievements(sr);
    return {
      ok: true,
      amount: cost,
      itemId: `lights-lv-${target.lightsLevel}`,
      itemName: `Showroom Lights Lv ${target.lightsLevel}`,
      notice: `Installed Showroom Lighting Lv ${target.lightsLevel}! Bright ceiling LEDs & spotlights active.`,
    };
  }

  if (kind === 'expand') {
    if (curExp >= MAX_SHOWROOM_EXPANSION_LEVEL) {
      return { ok: false, error: `Showroom size is already at Max Expansion Lv ${MAX_SHOWROOM_EXPANSION_LEVEL}!` };
    }
    const cost = getExpansionUpgradeCost(curExp);
    if (sr.money < cost) {
      return { ok: false, error: `Need ${formatMoney(cost, false)} to expand Showroom to Size Lv ${curExp + 1}.` };
    }
    sr.money = Math.round((sr.money - cost) * 100) / 100;
    target.expansionLevel = curExp + 1;
    awardPlayerXp(sr, 55);
    evaluateAchievements(sr);
    const slotsPerFloor = getSlotsPerFloorForLevel(target.level, target.expansionLevel);
    return {
      ok: true,
      amount: cost,
      itemId: `expand-lv-${target.expansionLevel}`,
      itemName: `Showroom Expansion Lv ${target.expansionLevel}`,
      notice: `Expanded Showroom to Size Lv ${target.expansionLevel}! (${slotsPerFloor} podiums per floor)`,
    };
  }

  if (kind === 'lift') {
    if (hasLift) {
      return { ok: false, error: 'Vehicle Elevator Lift is already installed!' };
    }
    if (sr.money < LIFT_UPGRADE_COST) {
      return { ok: false, error: `Need ${formatMoney(LIFT_UPGRADE_COST, false)} to install the Vehicle Elevator Lift.` };
    }
    sr.money = Math.round((sr.money - LIFT_UPGRADE_COST) * 100) / 100;
    target.hasLift = true;
    awardPlayerXp(sr, 50);
    evaluateAchievements(sr);
    return {
      ok: true,
      amount: LIFT_UPGRADE_COST,
      itemId: 'elevator-lift',
      itemName: 'Vehicle Elevator Lift',
      notice: 'Installed Luxury Glass Elevator Lift! Step inside the left lift bay to ride between floors.',
    };
  }

  // kind === 'floor'
  if (target.level >= MAX_SHOWROOM_LEVEL) {
    return { ok: false, error: `Showroom is already at max Level ${MAX_SHOWROOM_LEVEL}!` };
  }
  const cost = getUpgradeCost(target.level);
  if (sr.money < cost) {
    return {
      ok: false,
      error: `Need ${formatMoney(cost, false)} to build Floor ${target.level + 1}.`,
    };
  }
  sr.money = Math.round((sr.money - cost) * 100) / 100;
  target.level += 1;
  awardPlayerXp(sr, 75);
  evaluateAchievements(sr);
  const newCap = target.level * getSlotsPerFloorForLevel(target.level, target.expansionLevel || 0);
  return {
    ok: true,
    amount: cost,
    itemId: `floor-${target.level}`,
    itemName: `Showroom Floor ${target.level}`,
    notice: `Built Floor ${target.level} & staircase! (${newCap} total podium slots)`,
  };
}

/**
 * Pure camera yaw step logic:
 * - Default Free-Fire mode (autoOrbitSpeed <= 0): camera never auto-rotates on joystick movement or idle;
 *   it moves solely from direct finger/mouse drag and stops immediately when the finger is lifted.
 * - Optional positive autoOrbitSpeed: smoothly orbits only when explicitly enabled in settings.
 */
export function stepCameraYaw(params: {
  camYawTarget: number;
  joystickX: number;
  isDriving: boolean;
  draggingCam: boolean;
  autoOrbitSpeed: number;
  lastOrbitDir: 1 | -1;
  dt: number;
}): { camYawTarget: number; lastOrbitDir: 1 | -1 } {
  const { camYawTarget, joystickX, isDriving, draggingCam, autoOrbitSpeed, lastOrbitDir, dt } = params;
  const effectiveOrbit = Math.max(0, autoOrbitSpeed);
  if (isDriving || draggingCam || effectiveOrbit <= 0) {
    return { camYawTarget, lastOrbitDir };
  }

  const absJoy = Math.abs(joystickX);
  if (absJoy > 0.08) {
    const turnSpeed = Math.max(0.85, effectiveOrbit);
    const delta = -joystickX * turnSpeed * dt;
    const nextDir: 1 | -1 = joystickX > 0 ? -1 : 1;
    return {
      camYawTarget: camYawTarget + delta,
      lastOrbitDir: nextDir,
    };
  }

  return {
    camYawTarget: camYawTarget + lastOrbitDir * effectiveOrbit * dt,
    lastOrbitDir,
  };
}

export function isShowroomOwner(showroomOwnerUid: string, actorUid: string): boolean {
  return Boolean(actorUid) && Boolean(showroomOwnerUid) && showroomOwnerUid === actorUid;
}

function getShowroomAssetScore(sr: PublicShowroomSummary): number {
  const branchCars = (sr.ownedPlots || []).reduce((acc, p) => acc + (p.placedCars?.length || 0), 0);
  return (
    sr.placedCars.length +
    (sr.marketListings?.length || 0) +
    branchCars +
    (sr.ownedProperties?.length || 0) +
    (sr.ownedPlots?.length || 0) +
    (sr.level > 1 ? 1 : 0)
  );
}

/**
 * Filters showroom summaries to strictly include only currently online players (plus optional selfUid).
 */
export function filterOnlineShowrooms(
  list: Iterable<PublicShowroomSummary>,
  onlineUids: ReadonlySet<string>,
  selfUid?: string,
): PublicShowroomSummary[] {
  const result: PublicShowroomSummary[] = [];
  for (const sr of list) {
    if (!sr?.ownerUid) continue;
    if (onlineUids.has(sr.ownerUid) || (selfUid && sr.ownerUid === selfUid)) {
      result.push(sr);
    }
  }
  return result;
}

/**
 * Merges Firestore and WebSocket PublicShowroomSummary snapshots by freshness (`updatedAt`),
 * ensuring stale WebSocket or cached snapshots never overwrite newer cars or podium listings,
 * while tolerating slight Node-vs-Firestore clock differences on active sessions.
 * When `onlineUids` is provided, offline players' showrooms are strictly excluded.
 */
export function mergePublicShowrooms(
  fsList: Iterable<PublicShowroomSummary>,
  wsList: Iterable<PublicShowroomSummary>,
  selfSummary?: PublicShowroomSummary | null,
  onlineUids?: ReadonlySet<string>,
  wsSeenAtByUid?: ReadonlyMap<string, number>,
  now = Date.now(),
  liveWsUids?: ReadonlySet<string>,
): PublicShowroomSummary[] {
  const selfUid = selfSummary?.ownerUid;
  const isAllowed = (uid: string) =>
    !onlineUids || onlineUids.has(uid) || Boolean(selfUid && uid === selfUid);

  const merged = new Map<string, PublicShowroomSummary>();
  for (const fsItem of fsList) {
    if (fsItem?.ownerUid && isAllowed(fsItem.ownerUid)) {
      merged.set(fsItem.ownerUid, fsItem);
    }
  }
  for (const wsItem of wsList) {
    if (!wsItem?.ownerUid || !isAllowed(wsItem.ownerUid)) continue;
    const prev = merged.get(wsItem.ownerUid);
    if (!prev) {
      merged.set(wsItem.ownerUid, wsItem);
      continue;
    }
    const prevTs = Number(prev.updatedAt) || 0;
    const wsTs = Number(wsItem.updatedAt) || 0;
    const wsSeenAt = wsSeenAtByUid?.get(wsItem.ownerUid) || 0;
    const isFreshWsUpdate = wsSeenAt > 0 && now - wsSeenAt <= 25_000;
    const isLiveWsPeer = Boolean(liveWsUids?.has(wsItem.ownerUid));

    if (prevTs > 0 && wsTs > 0) {
      if (wsTs >= prevTs) {
        merged.set(wsItem.ownerUid, wsItem);
      } else if ((isFreshWsUpdate || isLiveWsPeer) && prevTs - wsTs <= 45_000) {
        // Live WS updates (including car pickups, slot moves, upgrades, and expansions) take priority over Node vs Firestore server clock skew
        merged.set(wsItem.ownerUid, wsItem);
      }
    } else if (prevTs > wsTs && getShowroomAssetScore(prev) > getShowroomAssetScore(wsItem)) {
      // Keep richer Firestore snapshot over an un-timestamped empty WS snapshot
      continue;
    } else if (wsTs === 0 && prevTs === 0 && getShowroomAssetScore(prev) > getShowroomAssetScore(wsItem)) {
      continue;
    } else {
      merged.set(wsItem.ownerUid, wsItem);
    }
  }
  if (selfSummary?.ownerUid) {
    merged.set(selfSummary.ownerUid, selfSummary);
  }
  return Array.from(merged.values()).map((s) => deduplicatePublicShowroomSummary(s));
}

export function isRemoteAvatarAirborne(
  y: number,
  groundY: number,
  airborneFlag?: boolean,
): boolean {
  if (airborneFlag) return true;
  if (!Number.isFinite(y) || !Number.isFinite(groundY)) return false;
  return y - groundY > 0.34;
}

/**
 * Merges real-time WebSocket presences with Firestore fallback presences so players across
 * sessions/devices stay visible and smoothly synced while expired/offline sessions are pruned.
 * Uses a 30s default TTL while explicit WS `player:left` or Firestore `online: false` removes
 * peers immediately and keeps pre-disconnect Firestore docs suppressed for the full TTL window.
 */
export function mergeLobbyPresences(
  selfUid: string,
  fsList: Iterable<PlayerPresence & { updatedAt: number; online?: boolean }>,
  wsList: Iterable<PlayerPresence>,
  lastWsMoveAtByUid: ReadonlyMap<string, number>,
  now = Date.now(),
  fsTtlMs = 30_000,
  recentlyLeftWsAtByUid?: ReadonlyMap<string, number>,
): PlayerPresence[] {
  const merged = new Map<string, PlayerPresence>();
  for (const fp of fsList) {
    if (!fp?.uid || fp.uid === selfUid) continue;
    if (fp.online === false) continue;
    const fpUpdatedAt = Number(fp.updatedAt) || 0;
    if (now - fpUpdatedAt > fsTtlMs) continue;
    const leftAt = recentlyLeftWsAtByUid?.get(fp.uid) || 0;
    if (leftAt > 0 && fpUpdatedAt <= leftAt + 500 && now - leftAt <= fsTtlMs) {
      continue;
    }
    merged.set(fp.uid, fp);
  }
  for (const wp of wsList) {
    if (!wp?.uid || wp.uid === selfUid) continue;
    const lastWs = Math.max(lastWsMoveAtByUid.get(wp.uid) || 0, Number(wp.updatedAt) || 0);
    const existing = merged.get(wp.uid) as (PlayerPresence & { updatedAt?: number }) | undefined;
    const fsUpdatedAt = Number(existing?.updatedAt) || 0;
    // Prefer live WebSocket presence unless a cross-instance Firestore update is strictly fresher (>4.5s newer)
    if (!existing || lastWs === 0 || fsUpdatedAt <= lastWs + 4500) {
      merged.set(wp.uid, wp);
    }
  }
  return Array.from(merged.values());
}

/**
 * Computes bounded predictive dead-reckoning target position for remote players/cars
 * with smooth parabolic jump gravity integration and tapered overshoot protection
 * so movement glides continuously between packets without freezing or teleporting.
 */
export function computeRemoteTargetWithPrediction(params: {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  elapsedSinceUpdateSec: number;
  maxLeadSec?: number;
  expectedIntervalSec?: number;
  airborne?: boolean;
  groundY?: number;
  gravity?: number;
  isStopped?: boolean;
}): { x: number; y: number; z: number } {
  if (params.isStopped) {
    return { x: params.x, y: params.y, z: params.z };
  }
  const maxLead = params.maxLeadSec ?? 0.11;
  const rawElapsed = Math.max(0, Math.min(maxLead, params.elapsedSinceUpdateSec));
  let horizLead = rawElapsed;
  if (typeof params.expectedIntervalSec === 'number' && params.expectedIntervalSec > 0) {
    const baseWindow = Math.max(0.04, params.expectedIntervalSec);
    if (rawElapsed > baseWindow) {
      horizLead = baseWindow + (rawElapsed - baseWindow) * 0.65;
    }
  }
  let predY = params.y + params.vy * rawElapsed;
  if (params.airborne) {
    const g = params.gravity ?? 26;
    const minGround = typeof params.groundY === 'number' && Number.isFinite(params.groundY)
      ? params.groundY
      : Number.NEGATIVE_INFINITY;
    predY = Math.max(minGround, params.y + params.vy * rawElapsed - 0.5 * g * rawElapsed * rawElapsed);
  }
  return {
    x: params.x + params.vx * horizLead,
    y: predY,
    z: params.z + params.vz * horizLead,
  };
}

/**
 * Smooths packet-to-packet velocity estimation with EMA filtering and jitter-resistant dt clamping,
 * supporting both high-frequency WebSocket packets and slower cross-container updates without spikes.
 */
export function smoothVelocityEstimate(params: {
  dx: number;
  dy: number;
  dz: number;
  dtSec: number;
  prevVx: number;
  prevVy: number;
  prevVz: number;
  isGroundedIdle: boolean;
  minDtSec?: number;
  baseAlpha?: number;
}): { vx: number; vy: number; vz: number } {
  const dist = Math.hypot(params.dx, params.dy, params.dz);
  if (dist > 35 || (params.isGroundedIdle && dist < 0.06)) {
    return { vx: 0, vy: 0, vz: 0 };
  }
  const minDt = params.minDtSec ?? 0.028;
  const baseAlpha = params.baseAlpha ?? 0.52;
  const safeDt = Math.max(minDt, Math.min(2.0, params.dtSec));
  const rawVx = Math.max(-65, Math.min(65, params.dx / safeDt));
  const rawVy = Math.max(-45, Math.min(45, params.dy / safeDt));
  const rawVz = Math.max(-65, Math.min(65, params.dz / safeDt));

  // Blend more rapidly if player sharply reversed direction or crossed jump apex, otherwise smooth packet arrival jitter
  const prevHoriz = Math.hypot(params.prevVx, params.prevVz);
  const rawHoriz = Math.hypot(rawVx, rawVz);
  const dotHoriz = params.prevVx * rawVx + params.prevVz * rawVz;
  const sharpTurn = prevHoriz > 0.5 && rawHoriz > 0.5 && dotHoriz < 0;
  const alpha = sharpTurn ? Math.max(0.82, baseAlpha) : baseAlpha;
  const vertReversal = params.prevVy > 0.5 && rawVy < -0.5;
  const alphaY = vertReversal ? Math.max(0.84, baseAlpha) : alpha;

  return {
    vx: params.prevVx + (rawVx - params.prevVx) * alpha,
    vy: params.prevVy + (rawVy - params.prevVy) * alphaY,
    vz: params.prevVz + (rawVz - params.prevVz) * alpha,
  };
}

/**
 * Determines whether two players may exchange real-time WebRTC audio on a given voice channel.
 * - 'friends': Requires mutual friendship and both players actively joined to 'friends'.
 * - 'world': Any two players actively joined to 'world' can hear and talk to each other across the city.
 */
export function isPeerEligibleForVoiceChannel(params: {
  channel: 'none' | 'friends' | 'world';
  selfUid: string;
  peerUid: string;
  peerChannel: 'none' | 'friends' | 'world' | undefined;
  selfFriends: readonly string[];
}): boolean {
  if (!params.selfUid || !params.peerUid || params.selfUid === params.peerUid) return false;
  if (params.channel === 'none' || params.peerChannel !== params.channel) return false;
  if (params.channel === 'friends') {
    return params.selfFriends.includes(params.peerUid);
  }
  return params.channel === 'world';
}

/**
 * Pure local foot-movement kinematics with smooth exponential acceleration & deceleration,
 * turning target heading, and speed-matched walk/run/idle animation selection.
 */
export function stepLocalFootKinematics(params: {
  curVx: number;
  curVz: number;
  curRotY: number;
  inputX: number;
  inputY: number;
  sprint: boolean;
  camYaw: number;
  dt: number;
}): {
  vx: number;
  vz: number;
  speed: number;
  targetRotY: number;
  anim: AvatarAnimState;
  moving: boolean;
} {
  const safeDt = Math.max(0.001, Math.min(0.1, params.dt));
  const inputMag = Math.hypot(params.inputX, params.inputY);
  let targetVx = 0;
  let targetVz = 0;

  if (inputMag > 0.05) {
    const scale = Math.min(1, inputMag) / inputMag;
    const nx = params.inputX * scale;
    const ny = params.inputY * scale;

    const fwdX = -Math.sin(params.camYaw);
    const fwdZ = -Math.cos(params.camYaw);
    const rightX = Math.cos(params.camYaw);
    const rightZ = -Math.sin(params.camYaw);

    const dirX = fwdX * -ny + rightX * nx;
    const dirZ = fwdZ * -ny + rightZ * nx;
    const dirLen = Math.hypot(dirX, dirZ);
    if (dirLen > 0.0001) {
      const targetSpeed = params.sprint ? 16 : 8.5;
      targetVx = (dirX / dirLen) * targetSpeed;
      targetVz = (dirZ / dirLen) * targetSpeed;
    }
  }

  const accelerating = Math.hypot(targetVx, targetVz) > 0.01;
  const rate = accelerating ? 18 : 16;
  const k = 1 - Math.exp(-rate * safeDt);
  let vx = params.curVx + (targetVx - params.curVx) * k;
  let vz = params.curVz + (targetVz - params.curVz) * k;
  let speed = Math.hypot(vx, vz);

  if (!accelerating && speed < 0.08) {
    vx = 0;
    vz = 0;
    speed = 0;
  }

  const targetRotY = speed > 0.25 ? Math.atan2(vx, vz) : params.curRotY;
  const anim: AvatarAnimState =
    speed < 0.45 ? 'idle' : params.sprint || speed > 10.5 ? 'run' : 'walk';

  return {
    vx,
    vz,
    speed,
    targetRotY,
    anim,
    moving: speed > 0.08,
  };
}

export function getFloorCarsAndEarnings(
  placedCars: readonly PlacedCar[],
  floor: number,
): { count: number; incomePerSec: number; cars: PlacedCar[] } {
  const f = Math.max(1, Math.floor(floor || 1));
  const cars: PlacedCar[] = [];
  let income = 0;
  for (const item of placedCars) {
    if (item.floor !== f) continue;
    cars.push(item);
    const model = CAR_BY_ID[item.carId];
    if (model) {
      income += getEffectiveCarIncome(model.incomePerSec, item.custom);
    }
  }
  return {
    count: cars.length,
    incomePerSec: Math.round(income * 100) / 100,
    cars,
  };
}

