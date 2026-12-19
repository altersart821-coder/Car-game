import type { CarBodyStyle, CarModel, RarityTierId, TierMetadata } from './types.ts';

export const TIER_METADATA: Record<RarityTierId, TierMetadata> = {
  1: { id: 1, name: 'Starter', color: '#94a3b8', badgeBg: 'rgba(148, 163, 184, 0.16)', incomeRate: 0.02, maxStock: 500, restockIntervalSec: 300 },
  2: { id: 2, name: 'Common', color: '#34d399', badgeBg: 'rgba(52, 211, 153, 0.16)', incomeRate: 0.015, maxStock: 250, restockIntervalSec: 300 },
  3: { id: 3, name: 'Uncommon', color: '#38bdf8', badgeBg: 'rgba(56, 189, 248, 0.16)', incomeRate: 0.01, maxStock: 100, restockIntervalSec: 300 },
  4: { id: 4, name: 'Rare', color: '#818cf8', badgeBg: 'rgba(129, 140, 248, 0.18)', incomeRate: 0.007, maxStock: 40, restockIntervalSec: 300 },
  5: { id: 5, name: 'Epic', color: '#c084fc', badgeBg: 'rgba(192, 132, 252, 0.18)', incomeRate: 0.004, maxStock: 15, restockIntervalSec: 300 },
  6: { id: 6, name: 'Legendary', color: '#fbbf24', badgeBg: 'rgba(251, 191, 36, 0.18)', incomeRate: 0.002, maxStock: 6, restockIntervalSec: 300 },
  7: { id: 7, name: 'Mythic', color: '#fb7185', badgeBg: 'rgba(251, 113, 133, 0.18)', incomeRate: 0.001, maxStock: 3, restockIntervalSec: 300 },
  8: { id: 8, name: 'Ultimate', color: '#22d3ee', badgeBg: 'rgba(34, 211, 238, 0.2)', incomeRate: 0.0006, maxStock: 1, restockIntervalSec: 300 },
};

interface RawCarSeed {
  id: string;
  brand: string;
  name: string;
  tier: RarityTierId;
  price: number;
  bodyStyle: CarBodyStyle;
  primaryColor: string;
  accentColor: string;
  rimColor: string;
  glowColor?: string;
}

const STYLE_DRIVING_STATS: Record<CarBodyStyle, { baseSpeed: number; accel: number; handling: number }> = {
  hatchback: { baseSpeed: 125, accel: 16, handling: 2.8 },
  sedan: { baseSpeed: 165, accel: 19, handling: 2.55 },
  suv: { baseSpeed: 175, accel: 18, handling: 2.3 },
  truck: { baseSpeed: 160, accel: 17, handling: 2.15 },
  sports: { baseSpeed: 245, accel: 25, handling: 3.1 },
  supercar: { baseSpeed: 325, accel: 32, handling: 3.35 },
  hypercar: { baseSpeed: 410, accel: 39, handling: 3.55 },
  concept: { baseSpeed: 470, accel: 45, handling: 3.7 },
  legendary: { baseSpeed: 540, accel: 52, handling: 3.9 },
};

const RAW_CAR_SEEDS: RawCarSeed[] = [
  // Tier 1: Starter ($1 - $980) | 2% income/sec | Stock 500
  { id: 't1-kei-micro', brand: 'Tata', name: 'Tiago EV', tier: 1, price: 1, bodyStyle: 'hatchback', primaryColor: '#2563eb', accentColor: '#1e293b', rimColor: '#cbd5e1' },
  { id: 't1-pinto-box', brand: 'Maruti Suzuki', name: 'Swift VXi', tier: 1, price: 8, bodyStyle: 'hatchback', primaryColor: '#dc2626', accentColor: '#111827', rimColor: '#e2e8f0' },
  { id: 't1-spark-eco', brand: 'Hyundai', name: 'Grand i10 Nios', tier: 1, price: 25, bodyStyle: 'hatchback', primaryColor: '#64748b', accentColor: '#0f172a', rimColor: '#cbd5e1' },
  { id: 't1-metro-cub', brand: 'Tata', name: 'Punch Accomplished', tier: 1, price: 65, bodyStyle: 'suv', primaryColor: '#0284c7', accentColor: '#1f2937', rimColor: '#e2e8f0' },
  { id: 't1-civic-94', brand: 'Renault', name: 'Kwid Climber', tier: 1, price: 140, bodyStyle: 'hatchback', primaryColor: '#78716c', accentColor: '#111827', rimColor: '#d1d5db' },
  { id: 't1-swift-gt', brand: 'Honda', name: 'City i-VTEC', tier: 1, price: 320, bodyStyle: 'sedan', primaryColor: '#f1f5f9', accentColor: '#334155', rimColor: '#94a3b8' },
  { id: 't1-tempo-lx', brand: 'Mahindra', name: 'Scorpio-N Pickup', tier: 1, price: 620, bodyStyle: 'truck', primaryColor: '#1e293b', accentColor: '#0f172a', rimColor: '#e2e8f0' },
  { id: 't1-corsa-rs', brand: 'Volkswagen', name: 'Polo GTI', tier: 1, price: 980, bodyStyle: 'hatchback', primaryColor: '#f97316', accentColor: '#18181b', rimColor: '#cbd5e1' },

  // Tier 2: Common ($1.5K - $49K) | 1.5% income/sec | Stock 250
  { id: 't2-astra-tour', brand: 'Honda', name: 'Civic Type-R', tier: 2, price: 1500, bodyStyle: 'sedan', primaryColor: '#2563eb', accentColor: '#0f172a', rimColor: '#e2e8f0' },
  { id: 't2-ridge-4x4', brand: 'Mahindra', name: 'Thar Roxx 4x4', tier: 2, price: 3200, bodyStyle: 'truck', primaryColor: '#dc2626', accentColor: '#1c1917', rimColor: '#d6d3d1' },
  { id: 't2-berlin-s', brand: 'BMW', name: '330i M Sport', tier: 2, price: 6500, bodyStyle: 'sedan', primaryColor: '#f8fafc', accentColor: '#1e293b', rimColor: '#94a3b8' },
  { id: 't2-nomad-awd', brand: 'Toyota', name: 'Fortuner Legender', tier: 2, price: 12000, bodyStyle: 'suv', primaryColor: '#f1f5f9', accentColor: '#18181b', rimColor: '#cbd5e1' },
  { id: 't2-solaris-gt', brand: 'Ford', name: 'Mustang GT 5.0', tier: 2, price: 19500, bodyStyle: 'sports', primaryColor: '#eab308', accentColor: '#0f172a', rimColor: '#334155' },
  { id: 't2-monarch-v6', brand: 'Mercedes-Benz', name: 'C43 AMG Sedan', tier: 2, price: 28000, bodyStyle: 'sedan', primaryColor: '#334155', accentColor: '#090d14', rimColor: '#e2e8f0' },
  { id: 't2-kodiak-pro', brand: 'Ford', name: 'F-150 Raptor R', tier: 2, price: 39000, bodyStyle: 'truck', primaryColor: '#0284c7', accentColor: '#0f172a', rimColor: '#cbd5e1' },
  { id: 't2-apex-brz', brand: 'Toyota', name: 'GR Supra 3.0', tier: 2, price: 49000, bodyStyle: 'sports', primaryColor: '#f43f5e', accentColor: '#18181b', rimColor: '#f1f5f9' },

  // Tier 3: Uncommon ($75K - $4.8M) | 1% income/sec | Stock 100
  { id: 't3-stinger-r', brand: 'BMW', name: 'M4 Competition', tier: 3, price: 75000, bodyStyle: 'sports', primaryColor: '#1d4ed8', accentColor: '#090d14', rimColor: '#e2e8f0' },
  { id: 't3-atlas-lux', brand: 'Land Rover', name: 'Range Rover SV', tier: 3, price: 160000, bodyStyle: 'suv', primaryColor: '#18181b', accentColor: '#ca8a04', rimColor: '#d4af37' },
  { id: 't3-canyon-x', brand: 'Mercedes-AMG', name: 'G63 6x6', tier: 3, price: 340000, bodyStyle: 'truck', primaryColor: '#ea580c', accentColor: '#0f172a', rimColor: '#1e293b' },
  { id: 't3-carrera-s', brand: 'Porsche', name: '911 Carrera GTS', tier: 3, price: 680000, bodyStyle: 'sports', primaryColor: '#e2e8f0', accentColor: '#b91c1c', rimColor: '#334155' },
  { id: 't3-vantage-v8', brand: 'Aston Martin', name: 'Vantage V8', tier: 3, price: 1200000, bodyStyle: 'sports', primaryColor: '#059669', accentColor: '#0f172a', rimColor: '#e2e8f0' },
  { id: 't3-urus-evo', brand: 'Lamborghini', name: 'Urus Performante', tier: 3, price: 2100000, bodyStyle: 'suv', primaryColor: '#facc15', accentColor: '#18181b', rimColor: '#1e293b' },
  { id: 't3-r8-v10', brand: 'Audi', name: 'R8 V10 Performance', tier: 3, price: 3400000, bodyStyle: 'supercar', primaryColor: '#0284c7', accentColor: '#111827', rimColor: '#f8fafc' },
  { id: 't3-gt3-rs', brand: 'Porsche', name: '911 GT3 RS', tier: 3, price: 4800000, bodyStyle: 'sports', primaryColor: '#84cc16', accentColor: '#090d14', rimColor: '#0f172a' },

  // Tier 4: Rare ($8M - $490M) | 0.7% income/sec | Stock 40
  { id: 't4-huracan-t', brand: 'Lamborghini', name: 'Huracan Tecnica', tier: 4, price: 8000000, bodyStyle: 'supercar', primaryColor: '#f97316', accentColor: '#0f172a', rimColor: '#18181b', glowColor: '#fb923c' },
  { id: 't4-488-pista', brand: 'Ferrari', name: '488 Pista', tier: 4, price: 18000000, bodyStyle: 'supercar', primaryColor: '#dc2626', accentColor: '#f8fafc', rimColor: '#cbd5e1', glowColor: '#f87171' },
  { id: 't4-720s-aero', brand: 'McLaren', name: '720S Spider', tier: 4, price: 40000000, bodyStyle: 'supercar', primaryColor: '#7c3aed', accentColor: '#090d14', rimColor: '#e2e8f0', glowColor: '#a78bfa' },
  { id: 't4-ghost-bb', brand: 'Rolls-Royce', name: 'Ghost Black Badge', tier: 4, price: 85000000, bodyStyle: 'sedan', primaryColor: '#0f172a', accentColor: '#f59e0b', rimColor: '#fbbf24' },
  { id: 't4-ford-gt', brand: 'Ford', name: 'GT Mk IV', tier: 4, price: 140000000, bodyStyle: 'supercar', primaryColor: '#2563eb', accentColor: '#f8fafc', rimColor: '#e2e8f0', glowColor: '#60a5fa' },
  { id: 't4-sf90-str', brand: 'Ferrari', name: 'SF90 Stradale', tier: 4, price: 230000000, bodyStyle: 'supercar', primaryColor: '#b91c1c', accentColor: '#090d14', rimColor: '#facc15', glowColor: '#ef4444' },
  { id: 't4-svj-road', brand: 'Lamborghini', name: 'Aventador SVJ', tier: 4, price: 360000000, bodyStyle: 'supercar', primaryColor: '#10b981', accentColor: '#18181b', rimColor: '#d4af37', glowColor: '#34d399' },
  { id: 't4-senna-gtr', brand: 'McLaren', name: 'Senna GTR', tier: 4, price: 490000000, bodyStyle: 'hypercar', primaryColor: '#06b6d4', accentColor: '#0f172a', rimColor: '#f8fafc', glowColor: '#22d3ee' },

  // Tier 5: Epic ($750M - $49B) | 0.4% income/sec | Stock 15
  { id: 't5-chiron-ss', brand: 'Bugatti', name: 'Chiron Super Sport', tier: 5, price: 750000000, bodyStyle: 'hypercar', primaryColor: '#1e3a8a', accentColor: '#38bdf8', rimColor: '#e2e8f0', glowColor: '#38bdf8' },
  { id: 't5-huayra-r', brand: 'Pagani', name: 'Huayra R', tier: 5, price: 1600000000, bodyStyle: 'hypercar', primaryColor: '#9333ea', accentColor: '#f8fafc', rimColor: '#fbbf24', glowColor: '#c084fc' },
  { id: 't5-regera-rs', brand: 'Koenigsegg', name: 'Regera', tier: 5, price: 3500000000, bodyStyle: 'hypercar', primaryColor: '#e2e8f0', accentColor: '#0ea5e9', rimColor: '#0f172a', glowColor: '#38bdf8' },
  { id: 't5-valkyrie', brand: 'Aston Martin', name: 'Valkyrie AMR Pro', tier: 5, price: 7800000000, bodyStyle: 'hypercar', primaryColor: '#059669', accentColor: '#a3e635', rimColor: '#18181b', glowColor: '#4ade80' },
  { id: 't5-jesko-abs', brand: 'Koenigsegg', name: 'Jesko Absolut', tier: 5, price: 14000000000, bodyStyle: 'hypercar', primaryColor: '#f8fafc', accentColor: '#f97316', rimColor: '#0f172a', glowColor: '#fb923c' },
  { id: 't5-bolide-x', brand: 'Bugatti', name: 'Bolide', tier: 5, price: 24000000000, bodyStyle: 'hypercar', primaryColor: '#0f172a', accentColor: '#2563eb', rimColor: '#38bdf8', glowColor: '#3b82f6' },
  { id: 't5-solus-gt', brand: 'McLaren', name: 'Solus GT', tier: 5, price: 36000000000, bodyStyle: 'concept', primaryColor: '#f43f5e', accentColor: '#090d14', rimColor: '#e2e8f0', glowColor: '#fb7185' },
  { id: 't5-gemera-e', brand: 'Koenigsegg', name: 'Gemera V8', tier: 5, price: 49000000000, bodyStyle: 'hypercar', primaryColor: '#6366f1', accentColor: '#e2e8f0', rimColor: '#c084fc', glowColor: '#818cf8' },

  // Tier 6: Legendary ($80B - $1.95T) | 0.2% income/sec | Stock 6
  { id: 't6-zonda-hp', brand: 'Pagani', name: 'Zonda HP Barchetta', tier: 6, price: 80000000000, bodyStyle: 'hypercar', primaryColor: '#fbbf24', accentColor: '#18181b', rimColor: '#f8fafc', glowColor: '#fcd34d' },
  { id: 't6-divo-noir', brand: 'Bugatti', name: 'Divo', tier: 6, price: 160000000000, bodyStyle: 'hypercar', primaryColor: '#111827', accentColor: '#06b6d4', rimColor: '#22d3ee', glowColor: '#22d3ee' },
  { id: 't6-terzo-m', brand: 'Lamborghini', name: 'Terzo Millennio', tier: 6, price: 300000000000, bodyStyle: 'concept', primaryColor: '#334155', accentColor: '#f97316', rimColor: '#fb923c', glowColor: '#f97316' },
  { id: 't6-daytona-sp3', brand: 'Ferrari', name: 'Daytona SP3', tier: 6, price: 520000000000, bodyStyle: 'hypercar', primaryColor: '#991b1b', accentColor: '#fbbf24', rimColor: '#fde047', glowColor: '#f59e0b' },
  { id: 't6-codalunga', brand: 'Pagani', name: 'Huayra Codalunga', tier: 6, price: 850000000000, bodyStyle: 'concept', primaryColor: '#0284c7', accentColor: '#f8fafc', rimColor: '#bae6fd', glowColor: '#38bdf8' },
  { id: 't6-centodieci', brand: 'Bugatti', name: 'Centodieci', tier: 6, price: 1200000000000, bodyStyle: 'hypercar', primaryColor: '#f8fafc', accentColor: '#60a5fa', rimColor: '#93c5fd', glowColor: '#60a5fa' },
  { id: 't6-devol-16', brand: 'Devel', name: 'Sixteen V16', tier: 6, price: 1600000000000, bodyStyle: 'concept', primaryColor: '#7e22ce', accentColor: '#f0abfc', rimColor: '#e879f9', glowColor: '#d946ef' },
  { id: 't6-voiture-n', brand: 'Bugatti', name: 'La Voiture Noire', tier: 6, price: 1950000000000, bodyStyle: 'hypercar', primaryColor: '#090d14', accentColor: '#facc15', rimColor: '#fbbf24', glowColor: '#facc15' },

  // Tier 7: Mythic ($2.4T - $14.8T) | 0.1% income/sec | Stock 3
  { id: 't7-kronos-r', brand: 'Rimac', name: 'Nevera R', tier: 7, price: 2400000000000, bodyStyle: 'concept', primaryColor: '#0f172a', accentColor: '#fb7185', rimColor: '#fda4af', glowColor: '#f43f5e' },
  { id: 't7-valhalla-q', brand: 'Hennessey', name: 'Venom F5 Revolution', tier: 7, price: 3600000000000, bodyStyle: 'concept', primaryColor: '#064e3b', accentColor: '#34d399', rimColor: '#6ee7b7', glowColor: '#10b981' },
  { id: 't7-hyperion-x', brand: 'Pininfarina', name: 'Battista Anniversario', tier: 7, price: 5000000000000, bodyStyle: 'concept', primaryColor: '#d97706', accentColor: '#fef08a', rimColor: '#fde047', glowColor: '#f59e0b' },
  { id: 't7-eclipse-v', brand: 'Lotus', name: 'Evija X', tier: 7, price: 6800000000000, bodyStyle: 'concept', primaryColor: '#312e81', accentColor: '#22d3ee', rimColor: '#67e8f9', glowColor: '#06b6d4' },
  { id: 't7-fenrir-gt', brand: 'Koenigsegg', name: 'CC850 Gold', tier: 7, price: 8900000000000, bodyStyle: 'legendary', primaryColor: '#e0f2fe', accentColor: '#0284c7', rimColor: '#38bdf8', glowColor: '#38bdf8' },
  { id: 't7-seraph-ix', brand: 'SSC', name: 'Tuatara Striker', tier: 7, price: 11200000000000, bodyStyle: 'legendary', primaryColor: '#881337', accentColor: '#fda4af', rimColor: '#fecdd3', glowColor: '#fb7185' },
  { id: 't7-nebula-g', brand: 'Zenvo', name: 'Aurora Tur', tier: 7, price: 13400000000000, bodyStyle: 'legendary', primaryColor: '#4c1d95', accentColor: '#f472b6', rimColor: '#f9a8d4', glowColor: '#e879f9' },
  { id: 't7-zenith-1', brand: 'Gordon Murray', name: 'T.50s Niki Lauda', tier: 7, price: 14800000000000, bodyStyle: 'legendary', primaryColor: '#18181b', accentColor: '#f59e0b', rimColor: '#fbbf24', glowColor: '#fbbf24' },

  // Tier 8: Ultimate ($16T - $40T) | 0.06% income/sec | Stock 1
  { id: 't8-omega-pulse', brand: 'Mercedes-AMG', name: 'ONE Black Series', tier: 8, price: 16000000000000, bodyStyle: 'legendary', primaryColor: '#083344', accentColor: '#22d3ee', rimColor: '#67e8f9', glowColor: '#22d3ee' },
  { id: 't8-celestial-s', brand: 'Rolls-Royce', name: 'Boat Tail', tier: 8, price: 19000000000000, bodyStyle: 'legendary', primaryColor: '#f8fafc', accentColor: '#fbbf24', rimColor: '#fde047', glowColor: '#fbbf24' },
  { id: 't8-tachyon-v12', brand: 'Pagani', name: 'Utopia Roadster', tier: 8, price: 22500000000000, bodyStyle: 'legendary', primaryColor: '#1e1b4b', accentColor: '#a855f7', rimColor: '#d8b4fe', glowColor: '#c084fc' },
  { id: 't8-supernova-r', brand: 'Ferrari', name: 'F80 V6 Hybrid', tier: 8, price: 26000000000000, bodyStyle: 'legendary', primaryColor: '#7f1d1d', accentColor: '#fb923c', rimColor: '#fdba74', glowColor: '#f97316' },
  { id: 't8-starlight-z', brand: 'McLaren', name: 'W1 Ultimate', tier: 8, price: 29500000000000, bodyStyle: 'legendary', primaryColor: '#022c22', accentColor: '#34d399', rimColor: '#6ee7b7', glowColor: '#10b981' },
  { id: 't8-infinity-gt', brand: 'Bugatti', name: 'Tourbillon V16', tier: 8, price: 33000000000000, bodyStyle: 'legendary', primaryColor: '#090d14', accentColor: '#38bdf8', rimColor: '#facc15', glowColor: '#38bdf8' },
  { id: 't8-emperor-ex', brand: 'Koenigsegg', name: 'Jesko GG Edition', tier: 8, price: 36500000000000, bodyStyle: 'legendary', primaryColor: '#451a03', accentColor: '#fde047', rimColor: '#fef08a', glowColor: '#facc15' },
  { id: 't8-singularity-x', brand: 'Bugatti', name: 'LVN 40T Apex', tier: 8, price: 40000000000000, bodyStyle: 'legendary', primaryColor: '#020617', accentColor: '#22d3ee', rimColor: '#f472b6', glowColor: '#22d3ee' },
];

export const CAR_INCOME_MULTIPLIER = 0.85;

export const CAR_CATALOG: CarModel[] = RAW_CAR_SEEDS
  .slice()
  .sort((a, b) => a.price - b.price)
  .map((seed) => {
    const tierMeta = TIER_METADATA[seed.tier];
    const rawIncome = seed.price * tierMeta.incomeRate * CAR_INCOME_MULTIPLIER;
    const incomePerSec = Math.max(0.01, Math.round(rawIncome * 100) / 100);
    const driveStats = STYLE_DRIVING_STATS[seed.bodyStyle];
    return {
      id: seed.id,
      brand: seed.brand,
      name: seed.name,
      tier: seed.tier,
      tierName: tierMeta.name,
      price: seed.price,
      incomePerSec,
      maxStock: tierMeta.maxStock,
      restockIntervalSec: tierMeta.restockIntervalSec,
      bodyStyle: seed.bodyStyle,
      primaryColor: seed.primaryColor,
      accentColor: seed.accentColor,
      rimColor: seed.rimColor,
      glowColor: seed.glowColor,
      topSpeedKmh: driveStats.baseSpeed + seed.tier * 12,
      accel: driveStats.accel + seed.tier * 1.6,
      handling: driveStats.handling,
    };
  });

export const CAR_BY_ID: Record<string, CarModel> = Object.fromEntries(
  CAR_CATALOG.map((car) => [car.id, car]),
);
