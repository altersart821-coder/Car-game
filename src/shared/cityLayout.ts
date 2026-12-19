import { getSlotsPerFloorForLevel, MAX_SHOWROOM_LEVEL } from './types.ts';
import { LAND_PLOT_BY_INDEX } from './properties.ts';

export interface ShowroomPlot {
  index: number;
  x: number;
  z: number;
  rotY: number;
  label: string;
}

export interface CityLandmark {
  id: string;
  name: string;
  district: string;
  x: number;
  z: number;
  color: string;
}

export interface ShowroomLightingProfile {
  lightsLevel: number;
  ambientFillIntensity: number;
  upperFillIntensity: number;
  envIntensity: number;
  exteriorSunScale: number;
  exteriorHemiScale: number;
  ceilingLedEmissive: number;
  warmLedEmissive: number;
  accentEmissive: number;
  floorColor: string;
  floorEmissive: number;
  floorEnvIntensity: number;
  pedestalColor: string;
  pedestalEmissive: number;
  marbleColor: string;
  marbleEmissive: number;
  colColor: string;
  glassColor: string;
  glassOpacity: number;
  opaqueDarkRoof: boolean;
}

export const CITY_HALF_EXTENT = 2400;
export const DEALERSHIP_POS = { x: 0, z: -58, radius: 15.5 };
export const TUNING_SHOP_POS = { x: -38, z: -58, radius: 11.5 };
export const PLAZA_CENTER = { x: 0, z: 12 };

export const SHOWROOM_WIDTH = 19;
export const SHOWROOM_DEPTH = 17;
export const FLOOR_HEIGHT = 6.2;
export const STAIR_WING_WIDTH = 4.2;
export const LIFT_WING_WIDTH = 4.2;
export const FRONT_DOOR_HALF_WIDTH = 3.2;
export const REAR_DOOR_HALF_WIDTH = 2.0;

export interface ElevatorFloorOption {
  floor: number;
  label: string;
  title: string;
}

export function formatShowroomFloorLabel(floor: number): string {
  const f = Math.max(1, Math.floor(Number.isFinite(floor) ? floor : 1));
  return f === 1 ? 'G' : String(f - 1);
}

export function getElevatorFloorOptions(unlockedFloors: number): ElevatorFloorOption[] {
  const count = Math.max(1, Math.min(MAX_SHOWROOM_LEVEL, Math.floor(Number.isFinite(unlockedFloors) ? unlockedFloors : 1)));
  return Array.from({ length: count }, (_, idx) => {
    const floor = idx + 1;
    return {
      floor,
      label: floor === 1 ? 'G' : String(floor - 1),
      title: floor === 1 ? 'Ground Floor' : `Floor ${floor - 1}`,
    };
  });
}

export function getShowroomFloorY(floor: number): number {
  const f = Math.max(1, Math.floor(Number.isFinite(floor) ? floor : 1));
  return f <= 1 ? 0.16 : (f - 1) * FLOOR_HEIGHT + 0.25;
}

export function getShowroomDimensions(level: number, expansionLevel = 0): { width: number; depth: number } {
  const lv = Math.max(1, level);
  const exp = Math.max(0, Math.min(4, Math.floor(expansionLevel)));
  return {
    width: 19 + exp * 2.5 + Math.min(2, lv - 1) * 0.6,
    depth: 17 + exp * 1.8 + Math.min(2, lv - 1) * 0.4,
  };
}

export function getShowroomLightingProfile(lightsLevel: number): ShowroomLightingProfile {
  const lv = Math.max(0, Math.min(3, Math.floor(Number(lightsLevel) || 0)));
  if (lv === 0) {
    return {
      lightsLevel: 0,
      ambientFillIntensity: 4.4,
      upperFillIntensity: 2.8,
      envIntensity: 0.24,
      exteriorSunScale: 0.30,
      exteriorHemiScale: 0.34,
      ceilingLedEmissive: 0.08,
      warmLedEmissive: 0.1,
      accentEmissive: 0.48,
      floorColor: '#334155',
      floorEmissive: 0.02,
      floorEnvIntensity: 0.24,
      pedestalColor: '#475569',
      pedestalEmissive: 0.04,
      marbleColor: '#3b4a62',
      marbleEmissive: 0.01,
      colColor: '#475569',
      glassColor: '#1e293b',
      glassOpacity: 0.38,
      opaqueDarkRoof: true,
    };
  }
  if (lv === 1) {
    return {
      lightsLevel: 1,
      ambientFillIntensity: 12.5,
      upperFillIntensity: 8.5,
      envIntensity: 0.58,
      exteriorSunScale: 0.68,
      exteriorHemiScale: 0.72,
      ceilingLedEmissive: 1.3,
      warmLedEmissive: 1.15,
      accentEmissive: 1.15,
      floorColor: '#94a3b8',
      floorEmissive: 0.07,
      floorEnvIntensity: 0.75,
      pedestalColor: '#cbd5e1',
      pedestalEmissive: 0.08,
      marbleColor: '#cbd5e1',
      marbleEmissive: 0.05,
      colColor: '#cbd5e1',
      glassColor: '#bfdbfe',
      glassOpacity: 0.22,
      opaqueDarkRoof: false,
    };
  }
  if (lv === 2) {
    return {
      lightsLevel: 2,
      ambientFillIntensity: 26,
      upperFillIntensity: 17,
      envIntensity: 0.94,
      exteriorSunScale: 0.92,
      exteriorHemiScale: 0.94,
      ceilingLedEmissive: 2.25,
      warmLedEmissive: 1.95,
      accentEmissive: 1.65,
      floorColor: '#e2e8f0',
      floorEmissive: 0.15,
      floorEnvIntensity: 1.25,
      pedestalColor: '#f1f5f9',
      pedestalEmissive: 0.12,
      marbleColor: '#f1f5f9',
      marbleEmissive: 0.1,
      colColor: '#e2e8f0',
      glassColor: '#dbeafe',
      glassOpacity: 0.17,
      opaqueDarkRoof: false,
    };
  }
  return {
    lightsLevel: 3,
    ambientFillIntensity: 44,
    upperFillIntensity: 28,
    envIntensity: 1.2,
    exteriorSunScale: 1.0,
    exteriorHemiScale: 1.0,
    ceilingLedEmissive: 3.15,
    warmLedEmissive: 2.7,
    accentEmissive: 2.2,
    floorColor: '#ffffff',
    floorEmissive: 0.24,
    floorEnvIntensity: 1.6,
    pedestalColor: '#ffffff',
    pedestalEmissive: 0.18,
    marbleColor: '#ffffff',
    marbleEmissive: 0.16,
    colColor: '#f8fafc',
    glassColor: '#e0f2fe',
    glassOpacity: 0.14,
    opaqueDarkRoof: false,
  };
}

export const BRIDGE_BOUNDS = {
  xMin: -11,
  xMax: 11,
  zStart: 252,
  zEnd: 412,
  peakHeight: 11.5,
};

export const WATER_Z_START = 305;
export const WATER_Z_END = 385; // Harbor channel between coast and island
export const OCEAN_SOUTH_Z = 510;

export const TUNNEL_BOUNDS = {
  xMin: -10,
  xMax: 10,
  zStart: -410,
  zEnd: -310,
};

export function getPedestalOffsets(level: number, expansionLevel = 0): { x: number; z: number; rotY: number }[] {
  const { width, depth } = getShowroomDimensions(level, expansionLevel);
  const slotsCount = getSlotsPerFloorForLevel(level, expansionLevel);
  if (slotsCount <= 4) {
    const ox = width * 0.28;
    const oz = depth * 0.22;
    return [
      { x: -ox, z: -oz, rotY: 0.35 },
      { x: ox, z: -oz, rotY: -0.35 },
      { x: -ox, z: oz, rotY: 0.22 },
      { x: ox, z: oz, rotY: -0.22 },
    ];
  }
  if (slotsCount <= 6) {
    const ox = width * 0.31;
    const oz = depth * 0.23;
    return [
      { x: -ox, z: -oz, rotY: 0.36 },
      { x: 0, z: -oz, rotY: 0.0 },
      { x: ox, z: -oz, rotY: -0.36 },
      { x: -ox, z: oz, rotY: 0.24 },
      { x: 0, z: oz, rotY: 0.0 },
      { x: ox, z: oz, rotY: -0.24 },
    ];
  }
  const oxOuter = width * 0.36;
  const oxInner = width * 0.13;
  const oz = depth * 0.24;
  return [
    { x: -oxOuter, z: -oz, rotY: 0.42 },
    { x: -oxInner, z: -oz, rotY: 0.15 },
    { x: oxInner, z: -oz, rotY: -0.15 },
    { x: oxOuter, z: -oz, rotY: -0.42 },
    { x: -oxOuter, z: oz, rotY: 0.32 },
    { x: -oxInner, z: oz, rotY: 0.1 },
    { x: oxInner, z: oz, rotY: -0.1 },
    { x: oxOuter, z: oz, rotY: -0.32 },
  ];
}

export const PEDESTAL_OFFSETS: readonly { x: number; z: number; rotY: number }[] = getPedestalOffsets(1);

// 4 outdoor marketplace selling podiums: 2 on the left of the entrance and 2 on the right,
// leaving the entire middle entrance corridor (|x| <= FRONT_DOOR_HALF_WIDTH) completely empty.
export const MARKETPLACE_PODIUM_LOCAL_OFFSETS: readonly { x: number; z: number }[] = [
  { x: -8.6, z: 14.2 },
  { x: -5.2, z: 14.2 },
  { x: 5.2, z: 14.2 },
  { x: 8.6, z: 14.2 },
];

export function getMarketplacePodiumOffsets(level: number, expansionLevel = 0): { x: number; z: number }[] {
  const { width, depth } = getShowroomDimensions(level, expansionLevel);
  const frontZ = Math.max(14.2, depth / 2 + 4.4);
  const innerX = Math.max(5.2, width * 0.27);
  const outerX = innerX + 3.4;
  return [
    { x: -outerX, z: frontZ },
    { x: -innerX, z: frontZ },
    { x: innerX, z: frontZ },
    { x: outerX, z: frontZ },
  ];
}

export const SHOWROOM_PLOTS: ShowroomPlot[] = [
  { index: 0, x: -38, z: -12, rotY: Math.PI / 2, label: 'West 01' },
  { index: 1, x: -38, z: 22, rotY: Math.PI / 2, label: 'West 02' },
  { index: 2, x: -38, z: 56, rotY: Math.PI / 2, label: 'West 03' },
  { index: 3, x: -38, z: 90, rotY: Math.PI / 2, label: 'West 04' },

  { index: 4, x: 38, z: -12, rotY: -Math.PI / 2, label: 'East 01' },
  { index: 5, x: 38, z: 22, rotY: -Math.PI / 2, label: 'East 02' },
  { index: 6, x: 38, z: 56, rotY: -Math.PI / 2, label: 'East 03' },
  { index: 7, x: 38, z: 90, rotY: -Math.PI / 2, label: 'East 04' },

  { index: 8, x: -86, z: -12, rotY: Math.PI / 2, label: 'Metro W1' },
  { index: 9, x: -86, z: 22, rotY: Math.PI / 2, label: 'Metro W2' },
  { index: 10, x: -86, z: 56, rotY: Math.PI / 2, label: 'Metro W3' },
  { index: 11, x: -86, z: 90, rotY: Math.PI / 2, label: 'Metro W4' },

  { index: 12, x: 86, z: -12, rotY: -Math.PI / 2, label: 'Metro E1' },
  { index: 13, x: 86, z: 22, rotY: -Math.PI / 2, label: 'Metro E2' },
  { index: 14, x: 86, z: 56, rotY: -Math.PI / 2, label: 'Metro E3' },
  { index: 15, x: 86, z: 90, rotY: -Math.PI / 2, label: 'Metro E4' },

  // Expanded Motor Mile South Promenade Lots
  { index: 16, x: -86, z: 156, rotY: Math.PI / 2, label: 'Harbor W1' },
  { index: 17, x: 86, z: 156, rotY: -Math.PI / 2, label: 'Harbor E1' },
  { index: 18, x: -86, z: 192, rotY: Math.PI / 2, label: 'Harbor W2' },
  { index: 19, x: 86, z: 192, rotY: -Math.PI / 2, label: 'Harbor E2' },
];

export const NORTH_ESTATE_COLS_PER_SIDE = 24;
export const NORTH_ESTATE_BASE_X = 66;
export const NORTH_ESTATE_COL_STEP = 64;
export const NORTH_ESTATE_BASE_Z = -490;
export const NORTH_ESTATE_ROW_STEP = 58;

export const CITY_LANDMARKS: CityLandmark[] = [
  { id: 'dealership', name: 'Apex Dealership', district: 'Motor Mile', x: 0, z: -42, color: '#22d3ee' },
  { id: 'tuning', name: 'Apex Customs & Garage', district: 'Motor Mile', x: -38, z: -42, color: '#f59e0b' },
  { id: 'downtown', name: 'BKC Financial Core', district: 'Downtown', x: -150, z: -155, color: '#818cf8' },
  { id: 'north-estate', name: 'North Showroom Estates', district: 'Grand Expansion', x: 0, z: -490, color: '#34d399' },
  { id: 'airport', name: 'Chhatrapati Intl Runway', district: 'Airport', x: 380, z: -80, color: '#fb7185' },
  { id: 'beach', name: 'Marine Drive & Sea Link', district: 'Harbor Coast', x: 0, z: 245, color: '#38bdf8' },
  { id: 'island', name: 'Harbor Resort Island', district: 'Harbor Island', x: 0, z: 440, color: '#fbbf24' },
  { id: 'mountains', name: 'Sahyadri Highland Peaks', district: 'Outer Highlands', x: -180, z: -1850, color: '#10b981' },
];

/**
 * Deterministic plot resolver supporting massive city-wide multiplayer capacity:
 * - Indices 0..19 sit on prime Motor Mile / Metro Plaza / Harbor Promenade lots.
 * - Indices >= 20 expand cleanly across paved North-West & North-East Showroom Estates
 *   (z <= -490, |x| >= 66, spaced 64m x 58m along dedicated paved boulevards & parking bays).
 */
export function getPlot(plotIndex: number): ShowroomPlot {
  const safeIdx = Math.max(0, Math.floor(Number.isFinite(plotIndex) ? plotIndex : 0));
  const landPlot = LAND_PLOT_BY_INDEX[safeIdx];
  if (landPlot) {
    return {
      index: landPlot.plotIndex,
      x: landPlot.x,
      z: landPlot.z,
      rotY: landPlot.rotY,
      label: landPlot.name,
    };
  }
  if (safeIdx < SHOWROOM_PLOTS.length) {
    return SHOWROOM_PLOTS[safeIdx];
  }
  const ext = safeIdx - SHOWROOM_PLOTS.length;
  const colsPerSide = NORTH_ESTATE_COLS_PER_SIDE;
  const side: -1 | 1 = ext % 2 === 0 ? -1 : 1;
  const pairIdx = Math.floor(ext / 2);
  const col = pairIdx % colsPerSide;
  const row = Math.floor(pairIdx / colsPerSide);
  const x = side * (NORTH_ESTATE_BASE_X + col * NORTH_ESTATE_COL_STEP);
  const z = NORTH_ESTATE_BASE_Z - row * NORTH_ESTATE_ROW_STEP;
  return {
    index: safeIdx,
    x,
    z,
    rotY: side === -1 ? Math.PI / 2 : -Math.PI / 2,
    label: `Estate ${side === -1 ? 'W' : 'E'}${row + 1}-${col + 1}`,
  };
}

export function allocateNextPlotIndex(usedIndices: Iterable<number>): number {
  const used = new Set<number>();
  for (const idx of usedIndices) {
    if (Number.isFinite(idx) && idx >= 0) used.add(Math.floor(idx));
  }
  let candidate = 0;
  while (used.has(candidate) || Boolean(LAND_PLOT_BY_INDEX[candidate])) {
    candidate += 1;
  }
  return candidate;
}

export function allocatePermanentPlotIndex(
  preferredPlotIndex: number | undefined | null,
  allOccupiedIndices: Iterable<number>,
): number {
  const used = new Set<number>();
  for (const idx of allOccupiedIndices) {
    if (Number.isFinite(idx) && idx >= 0) used.add(Math.floor(idx));
  }
  if (
    preferredPlotIndex !== undefined &&
    preferredPlotIndex !== null &&
    Number.isFinite(preferredPlotIndex) &&
    preferredPlotIndex >= 0
  ) {
    const pref = Math.floor(preferredPlotIndex);
    if (!used.has(pref) && !LAND_PLOT_BY_INDEX[pref]) return pref;
  }
  return allocateNextPlotIndex(used);
}

export function allocateOnlinePlotIndex(
  preferredPlotIndex: number | undefined | null,
  onlineUsedIndices: Iterable<number>,
): number {
  return allocatePermanentPlotIndex(preferredPlotIndex, onlineUsedIndices);
}

export function worldToShowroomLocal(
  wx: number,
  wz: number,
  plot: ShowroomPlot,
): { lx: number; lz: number } {
  const dx = wx - plot.x;
  const dz = wz - plot.z;
  const cos = Math.cos(plot.rotY);
  const sin = Math.sin(plot.rotY);
  return {
    lx: dx * cos - dz * sin,
    lz: dx * sin + dz * cos,
  };
}

export function showroomLocalToWorld(
  lx: number,
  lz: number,
  plot: ShowroomPlot,
): { x: number; z: number } {
  const cos = Math.cos(plot.rotY);
  const sin = Math.sin(plot.rotY);
  return {
    x: plot.x + lx * cos + lz * sin,
    z: plot.z - lx * sin + lz * cos,
  };
}

export function getDealershipSpawn(): { x: number; z: number; rotY: number } {
  return {
    x: DEALERSHIP_POS.x,
    z: DEALERSHIP_POS.z + 13.5,
    rotY: Math.PI,
  };
}

export function getShowroomDoorSpawn(
  plotIndex: number,
  level = 1,
  expansionLevel = 0,
): { x: number; z: number; rotY: number } {
  const plot = getPlot(plotIndex);
  const { depth } = getShowroomDimensions(level, expansionLevel);
  const forwardX = Math.sin(plot.rotY);
  const forwardZ = Math.cos(plot.rotY);
  const dist = depth / 2 + 5.8;
  return {
    x: plot.x + forwardX * dist,
    z: plot.z + forwardZ * dist,
    rotY: plot.rotY + Math.PI,
  };
}

export function getPedestalWorldPosition(
  plotIndex: number,
  floor: number,
  slot: number,
  showroomLevel = 1,
  expansionLevel = 0,
): { x: number; y: number; z: number; rotY: number } {
  const plot = getPlot(plotIndex);
  const offsets = getPedestalOffsets(showroomLevel, expansionLevel);
  const offset = offsets[slot % offsets.length];
  const world = showroomLocalToWorld(offset.x, offset.z, plot);
  const wy = (floor - 1) * FLOOR_HEIGHT + 0.35;
  return { x: world.x, y: wy, z: world.z, rotY: plot.rotY + offset.rotY };
}

export function getMarketplacePodiumWorldPosition(
  plotIndex: number,
  slot: number,
  showroomLevel = 1,
  expansionLevel = 0,
): { x: number; y: number; z: number; rotY: number } {
  const plot = getPlot(plotIndex);
  const offsets = getMarketplacePodiumOffsets(showroomLevel, expansionLevel);
  const offset = offsets[slot % offsets.length];
  const world = showroomLocalToWorld(offset.x, offset.z, plot);
  return { x: world.x, y: 0.25, z: world.z, rotY: plot.rotY };
}

export function findContainingPlot(
  x: number,
  z: number,
  levelByPlot?: Map<number, number>,
  expansionByPlot?: Map<number, number>,
  liftByPlot?: Map<number, boolean>,
): ShowroomPlot | null {
  const indices = levelByPlot && levelByPlot.size > 0 ? levelByPlot.keys() : SHOWROOM_PLOTS.map((p) => p.index);
  for (const idx of indices) {
    const plot = getPlot(idx);
    const lv = levelByPlot?.get(idx) ?? 1;
    const exp = expansionByPlot?.get(idx) ?? 0;
    const hasLift = (liftByPlot?.get(idx) ?? false) || lv > 1;
    const { width, depth } = getShowroomDimensions(lv, exp);
    const { lx, lz } = worldToShowroomLocal(x, z, plot);
    const halfW = width / 2;
    const halfD = depth / 2;
    const minLx = hasLift ? -halfW - LIFT_WING_WIDTH - 0.3 : -halfW - 0.3;
    const maxLx = lv > 1 ? halfW + STAIR_WING_WIDTH + 0.3 : halfW + 0.3;
    if (lx >= minLx && lx <= maxLx && Math.abs(lz) <= halfD + 0.3) {
      return plot;
    }
  }
  return null;
}

export function findNearMarketplacePlot(
  x: number,
  z: number,
  levelByPlot?: Map<number, number>,
  expansionByPlot?: Map<number, number>,
): ShowroomPlot | null {
  const indices = levelByPlot && levelByPlot.size > 0 ? levelByPlot.keys() : SHOWROOM_PLOTS.map((p) => p.index);
  for (const idx of indices) {
    const plot = getPlot(idx);
    const lv = levelByPlot?.get(idx) ?? 1;
    const exp = expansionByPlot?.get(idx) ?? 0;
    const offsets = getMarketplacePodiumOffsets(lv, exp);
    for (const off of offsets) {
      const world = showroomLocalToWorld(off.x, off.z, plot);
      if (Math.hypot(x - world.x, z - world.z) <= 4.2) {
        return plot;
      }
    }
  }
  return null;
}

export function findNearOutdoorPodium(
  x: number,
  z: number,
  levelByPlot?: Map<number, number>,
  expansionByPlot?: Map<number, number>,
  maxRadius = 4.2,
): { plot: ShowroomPlot; slot: number; dist: number } | null {
  const indices = levelByPlot && levelByPlot.size > 0 ? levelByPlot.keys() : SHOWROOM_PLOTS.map((p) => p.index);
  let best: { plot: ShowroomPlot; slot: number; dist: number } | null = null;
  for (const idx of indices) {
    const plot = getPlot(idx);
    const lv = levelByPlot?.get(idx) ?? 1;
    const exp = expansionByPlot?.get(idx) ?? 0;
    const offsets = getMarketplacePodiumOffsets(lv, exp);
    for (let slot = 0; slot < offsets.length; slot++) {
      const world = showroomLocalToWorld(offsets[slot].x, offsets[slot].z, plot);
      const dist = Math.hypot(x - world.x, z - world.z);
      if (dist <= maxRadius && (!best || dist < best.dist)) {
        best = { plot, slot, dist };
      }
    }
  }
  return best;
}

export interface MapViewportState {
  zoom: number;
  centerX: number; // world X at map center
  centerZ: number; // world Z at map center
}

export function clampMapViewport(vp: MapViewportState): MapViewportState {
  const zoom = Math.max(1, Math.min(8, Number.isFinite(vp.zoom) ? vp.zoom : 1));
  const maxOffset = CITY_HALF_EXTENT * 0.9;
  const centerX = Math.max(-maxOffset, Math.min(maxOffset, Number.isFinite(vp.centerX) ? vp.centerX : 0));
  const centerZ = Math.max(-maxOffset, Math.min(maxOffset, Number.isFinite(vp.centerZ) ? vp.centerZ : 0));
  return { zoom, centerX, centerZ };
}

/**
 * Pinch-to-zoom / wheel-zoom helper preserving the world coordinate beneath the focal screen point.
 * normX, normY are in [-0.5, +0.5] relative to the viewport center, baseWorldRadius is the unzoomed half-span.
 */
export function zoomMapViewportAtPoint(
  vp: MapViewportState,
  nextZoomRaw: number,
  normX: number,
  normY: number,
  baseWorldRadius: number,
): MapViewportState {
  const oldZoom = Math.max(1, Math.min(8, vp.zoom));
  const nextZoom = Math.max(1, Math.min(8, nextZoomRaw));
  const oldSpan = (baseWorldRadius * 2) / oldZoom;
  const newSpan = (baseWorldRadius * 2) / nextZoom;
  const worldFocusX = vp.centerX + normX * oldSpan;
  const worldFocusZ = vp.centerZ + normY * oldSpan;
  return clampMapViewport({
    zoom: nextZoom,
    centerX: worldFocusX - normX * newSpan,
    centerZ: worldFocusZ - normY * newSpan,
  });
}

export function resolveShowroomLocalMovement(
  lx: number,
  lz: number,
  currentY: number,
  localFloor: number,
  level: number,
  expansionLevel = 0,
  hasLift = false,
  isLiftMoving = false,
): { lx: number; lz: number; exited: boolean } {
  const { width, depth } = getShowroomDimensions(level, expansionLevel);
  const halfW = width / 2;
  const halfD = depth / 2;
  const runHalfZ = Math.max(4.0, halfD - 2.6);
  const effectiveLift = Boolean(hasLift || level > 1);

  const isGroundFloor = localFloor === 1 && currentY < 1.3;
  const inFrontDoorGap = isGroundFloor && Math.abs(lx) <= FRONT_DOOR_HALF_WIDTH;
  const inRearDoorGap = isGroundFloor && Math.abs(lx) <= REAR_DOOR_HALF_WIDTH;

  if (inFrontDoorGap && lz > halfD + 0.32 && !isLiftMoving) {
    return { lx, lz, exited: true };
  }
  if (inRearDoorGap && lz < -halfD - 0.32 && !isLiftMoving) {
    return { lx, lz, exited: true };
  }

  // While elevator cabin is actively riding between floors, keep player comfortably inside cabin bounds
  if (effectiveLift && isLiftMoving) {
    return {
      lx: Math.max(-halfW - LIFT_WING_WIDTH + 0.45, Math.min(-halfW - 0.35, lx)),
      lz: Math.max(-2.1, Math.min(2.1, lz)),
      exited: false,
    };
  }

  const inLiftCorridor = effectiveLift && Math.abs(lz) <= 2.35;
  const insideShaftX = effectiveLift && lx < -halfW - 0.15;
  let minX = inLiftCorridor || insideShaftX ? -halfW - LIFT_WING_WIDTH + 0.45 : -halfW + 0.6;

  // Stairwell doorway & mid-flight partition protection (odd floors connect at Front +runHalfZ, even floors at Back -runHalfZ)
  let maxX = halfW - 0.55;
  if (level > 1) {
    const floorConnectsFront = localFloor % 2 === 1;
    const nearLandingDoor = floorConnectsFront ? lz >= runHalfZ - 0.35 : lz <= -runHalfZ + 0.35;
    const alreadyInStairWing = lx >= halfW - 0.1;
    const betweenFloorHeights = Math.abs(currentY - getShowroomFloorY(localFloor)) > 0.65;
    if (alreadyInStairWing || nearLandingDoor || betweenFloorHeights) {
      maxX = halfW + STAIR_WING_WIDTH - 0.38;
      // Keep players from stepping sideways through the stairwell glass mid-flight
      if (alreadyInStairWing && (betweenFloorHeights || !nearLandingDoor)) {
        minX = Math.max(minX, halfW + 0.18);
      }
    }
  }

  const clampedLx = Math.max(minX, Math.min(maxX, lx));

  let minZ = inRearDoorGap ? -halfD - 0.5 : -halfD + 0.55;
  let maxZ = inFrontDoorGap ? halfD + 0.5 : halfD - 0.55;
  if (insideShaftX && clampedLx < -halfW - 0.15) {
    minZ = -2.15;
    maxZ = 2.15;
  }
  const clampedLz = Math.max(minZ, Math.min(maxZ, lz));

  return { lx: clampedLx, lz: clampedLz, exited: false };
}

export function getShowroomWalkElevation(
  lx: number,
  lz: number,
  currentY: number,
  level: number,
  expansionLevel = 0,
  hasLift = false,
): { y: number; floor: number; onStairs: boolean; onLift: boolean } {
  const { width, depth } = getShowroomDimensions(level, expansionLevel);
  const halfW = width / 2;
  const halfD = depth / 2;
  const runHalfZ = Math.max(4.0, halfD - 2.6);
  const effectiveLift = Boolean(hasLift || level > 1);

  if (effectiveLift && lx <= -halfW + 0.15 && lx >= -halfW - LIFT_WING_WIDTH - 0.4 && Math.abs(lz) <= 2.45) {
    const nearestFloor = Math.max(1, Math.min(level, Math.round(currentY / FLOOR_HEIGHT) + 1));
    return { y: getShowroomFloorY(nearestFloor), floor: nearestFloor, onStairs: false, onLift: true };
  }

  if (level > 1 && lx >= halfW - 0.25 && lx <= halfW + STAIR_WING_WIDTH + 0.5 && Math.abs(lz) <= halfD + 0.4) {
    // Two-lane switchback staircase:
    // - Inner lane (lx <= halfW + STAIR_WING_WIDTH * 0.5): odd flights (1, 3, 5...) climbing +runHalfZ -> -runHalfZ
    // - Outer lane (lx >  halfW + STAIR_WING_WIDTH * 0.5): even flights (2, 4, 6...) climbing -runHalfZ -> +runHalfZ
    const laneMidX = halfW + STAIR_WING_WIDTH * 0.5;
    const prefersOuterLane = lx >= laneMidX;

    let bestFlight = 1;
    let bestScore = Infinity;
    for (let f = 1; f < level; f++) {
      const isOdd = f % 2 === 1;
      const zStart = isOdd ? runHalfZ : -runHalfZ;
      const zEnd = -zStart;
      const t = Math.max(0, Math.min(1, (lz - zStart) / (zEnd - zStart)));
      const stairY = (f - 1 + t) * FLOOR_HEIGHT + 0.25;
      const heightErr = Math.abs(stairY - currentY);
      // When in the mid-span between landings, strongly prefer the flight matching the lane side
      const inMidSpan = Math.abs(lz) < runHalfZ - 0.25;
      const laneMismatchPenalty = inMidSpan && ((isOdd && prefersOuterLane) || (!isOdd && !prefersOuterLane)) ? 4.5 : 0;
      const score = heightErr + laneMismatchPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestFlight = f;
      }
    }

    const zStart = bestFlight % 2 === 1 ? runHalfZ : -runHalfZ;
    const zEnd = -zStart;
    const t = Math.max(0, Math.min(1, (lz - zStart) / (zEnd - zStart)));
    const stairY = (bestFlight - 1 + t) * FLOOR_HEIGHT + 0.25;
    if (Math.abs(stairY - currentY) <= 3.6) {
      // On the Ground floor landing (t === 0, flight 1), match ground slab Y smoothly (0.16..0.25)
      const clampedY = bestFlight === 1 && t === 0 ? 0.16 : stairY;
      const floor = Math.max(1, Math.min(level, Math.round(clampedY / FLOOR_HEIGHT) + 1));
      return { y: clampedY, floor, onStairs: true, onLift: false };
    }
  }

  const nearestFloor = Math.max(1, Math.min(level, Math.round(currentY / FLOOR_HEIGHT) + 1));
  return { y: getShowroomFloorY(nearestFloor), floor: nearestFloor, onStairs: false, onLift: false };
}

export function groundHeightAt(x: number, z: number): number {
  if (
    x >= BRIDGE_BOUNDS.xMin &&
    x <= BRIDGE_BOUNDS.xMax &&
    z >= BRIDGE_BOUNDS.zStart &&
    z <= BRIDGE_BOUNDS.zEnd
  ) {
    const t = (z - BRIDGE_BOUNDS.zStart) / (BRIDGE_BOUNDS.zEnd - BRIDGE_BOUNDS.zStart);
    return Math.sin(t * Math.PI) * BRIDGE_BOUNDS.peakHeight;
  }

  let elev = 0;

  // North Sahyadri Mountain Range (pushed to z < -1850 for vast flat Showroom Expansion Estates)
  if (z < -1850 && Math.abs(x) > 20) {
    const zBlend = Math.min(1, (-1850 - z) / 220);
    const xBlend = Math.min(1, (Math.abs(x) - 20) / 56);
    const mask = zBlend * xBlend;
    const wave =
      0.52 +
      0.26 * Math.sin(x * 0.015 + z * 0.012) +
      0.16 * Math.cos(x * 0.032 - z * 0.025) +
      0.08 * Math.sin((x - z) * 0.05);
    elev = Math.max(elev, mask * 68 * Math.max(0.15, wave));
  }

  // West Coastal Ridge (pushed to x < -1880)
  if (x < -1880 && z < 260) {
    const xBlend = Math.min(1, (-1880 - x) / 200);
    const zBlend = Math.min(1, (260 - z) / 100);
    const wave = 0.55 + 0.3 * Math.sin(z * 0.018) + 0.15 * Math.cos(x * 0.028);
    elev = Math.max(elev, xBlend * zBlend * 54 * Math.max(0.2, wave));
  }

  // East Highland Overlook (pushed to x > 1880)
  if (x > 1880 && z < 260) {
    const xBlend = Math.min(1, (x - 1880) / 200);
    const zBlend = Math.min(1, (260 - z) / 100);
    const wave = 0.5 + 0.32 * Math.cos(z * 0.018) + 0.18 * Math.sin(x * 0.028);
    elev = Math.max(elev, xBlend * zBlend * 52 * Math.max(0.2, wave));
  }

  return elev;
}

export function isPointInWater(x: number, z: number): boolean {
  const onBridge =
    x >= BRIDGE_BOUNDS.xMin &&
    x <= BRIDGE_BOUNDS.xMax &&
    z >= BRIDGE_BOUNDS.zStart &&
    z <= BRIDGE_BOUNDS.zEnd;
  if (onBridge) return false;
  if (z > WATER_Z_START && z < WATER_Z_END) return true;
  if (z > OCEAN_SOUTH_Z) return true;
  if (z > WATER_Z_END && Math.abs(x) > 190) return true;
  return false;
}
