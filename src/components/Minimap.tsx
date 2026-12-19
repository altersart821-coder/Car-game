import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Car,
  Compass,
  Globe,
  LogOut,
  MapPin,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  RotateCcw,
  Sliders,
  Trophy,
  Users,
  Wrench,
} from 'lucide-react';
import { ModalCloseButton } from './ModalCloseButton.tsx';
import {
  CITY_HALF_EXTENT,
  CITY_LANDMARKS,
  getPlot,
  zoomMapViewportAtPoint,
  type MapViewportState,
} from '../shared/cityLayout.ts';
import { PURCHASABLE_LAND_PLOTS } from '../shared/properties.ts';
import type { PublicShowroomSummary, ShowroomSnapshot } from '../shared/types.ts';

interface MinimapProps {
  compact?: boolean;
  playerX: number;
  playerZ: number;
  radarPlayers: { uid: string; name: string; color: string; x: number; z: number }[];
  showrooms?: PublicShowroomSummary[];
  selfSnapshot?: ShowroomSnapshot | null;
  externalPlotOwners?: Record<number, { ownerUid: string; ownerName: string }>;
  onFastTravel: (x: number, z: number, label: string) => void;
  onOpenSettings?: () => void;
  onOpenSocial?: (tab: 'lobbies' | 'friends' | 'leaderboard' | 'chat') => void;
  onOpenTuning?: () => void;
  onOpenLandPlots?: () => void;
  onEnterDriving?: () => void;
  onSignOut?: () => void;
}

interface CityBlockDef {
  x: number;
  z: number;
  w: number;
  h: number;
  color: string;
}

const COLORFUL_CITY_BLOCKS: CityBlockDef[] = [
  // Downtown BKC colorful skyscraper towers (west of central avenue)
  { x: -168, z: -180, w: 34, h: 32, color: '#6366f1' },
  { x: -128, z: -184, w: 30, h: 28, color: '#3b82f6' },
  { x: -172, z: -136, w: 32, h: 32, color: '#8b5cf6' },
  { x: -130, z: -134, w: 28, h: 28, color: '#0ea5e9' },
  // Midtown commercial blocks (east of central avenue)
  { x: 122, z: -180, w: 34, h: 30, color: '#f59e0b' },
  { x: 168, z: -176, w: 32, h: 34, color: '#ec4899' },
  { x: 126, z: -132, w: 30, h: 28, color: '#14b8a6' },
  { x: 170, z: -130, w: 30, h: 28, color: '#f97316' },
  // Coastal hotels & Marina towers
  { x: -160, z: 132, w: 30, h: 24, color: '#38bdf8' },
  { x: -120, z: 132, w: 26, h: 24, color: '#fb7185' },
  { x: 120, z: 132, w: 26, h: 24, color: '#34d399' },
  { x: 160, z: 132, w: 30, h: 24, color: '#fbbf24' },
  // Resort Island villas
  { x: -75, z: 432, w: 30, h: 24, color: '#f59e0b' },
  { x: 75, z: 432, w: 30, h: 24, color: '#fb923c' },
  // Airport Terminal complex
  { x: 328, z: -85, w: 36, h: 72, color: '#f43f5e' },
];

const PARK_ZONES: { x: number; z: number; w: number; h: number; color: string; label?: string }[] = [
  { x: 0, z: 12, w: 54, h: 42, color: '#22c55e' }, // Central Plaza Lawn
  { x: -305, z: 25, w: 125, h: 190, color: '#16a34a', label: 'West Park' },
  { x: 305, z: 25, w: 110, h: 175, color: '#22c55e', label: 'East Gardens' },
  { x: -165, z: -325, w: 170, h: 110, color: '#15803d', label: 'North Arboretum' },
  { x: 165, z: -325, w: 170, h: 110, color: '#16a34a', label: 'Estate Commons' },
  { x: 0, z: 432, w: 320, h: 78, color: '#16a34a' }, // Resort Island Lush Greens
];

const COMPACT_BASE_HALF_SPAN = 420;
const EXPANDED_BASE_HALF_SPAN = 640;

function drawCityCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  vp: MapViewportState,
  baseHalfSpan: number,
  playerX: number,
  playerZ: number,
  radarPlayers: { uid: string; name: string; color: string; x: number; z: number }[],
  showrooms: PublicShowroomSummary[],
  selfSnapshot: ShowroomSnapshot | null | undefined,
  isExpanded: boolean,
  externalPlotOwners?: Record<number, { ownerUid: string; ownerName: string }>,
) {
  const minDim = Math.min(width, height);
  const worldSpan = baseHalfSpan * 2;
  const scale = (minDim * vp.zoom) / worldSpan;

  const toX = (wx: number) => width / 2 + (wx - vp.centerX) * scale;
  const toY = (wz: number) => height / 2 + (wz - vp.centerZ) * scale;
  const toLen = (wl: number) => wl * scale;

  // 1. Base Vibrant Emerald Countryside & City Grass
  ctx.fillStyle = '#1e5b3a';
  ctx.fillRect(0, 0, width, height);

  // Inner developed urban turf plateau
  const cityW = toLen(720);
  const cityH = toLen(820);
  ctx.fillStyle = '#246b45';
  ctx.fillRect(toX(-360), toY(-560), cityW, cityH);

  // Subtle decorative neighborhood green blocks / meadows
  ctx.fillStyle = '#2d8252';
  for (let gx = -900; gx <= 900; gx += 220) {
    for (let gz = -1100; gz <= 200; gz += 220) {
      if (Math.abs(gx) < 120 && gz > -160 && gz < 180) continue;
      ctx.fillRect(toX(gx - 78), toY(gz - 78), toLen(156), toLen(156));
    }
  }

  // Northern Showroom Estates plateau
  ctx.fillStyle = '#2b7a4f';
  ctx.fillRect(toX(-700), toY(-1850), toLen(1400), toLen(1320));

  // Mountain ranges (Sahyadri North & Coastal Ridges)
  ctx.fillStyle = '#2d4a43';
  ctx.fillRect(toX(-CITY_HALF_EXTENT), toY(-CITY_HALF_EXTENT), toLen(CITY_HALF_EXTENT * 2), toLen(CITY_HALF_EXTENT - 1850));
  ctx.fillRect(toX(-CITY_HALF_EXTENT), toY(-1850), toLen(CITY_HALF_EXTENT - 1880), toLen(2110));
  ctx.fillRect(toX(1880), toY(-1850), toLen(CITY_HALF_EXTENT - 1880), toLen(2110));

  // Mountain snow/emerald ridge accents
  ctx.fillStyle = '#3f6e5b';
  for (let mx = -1600; mx <= 1600; mx += 260) {
    ctx.beginPath();
    ctx.arc(toX(mx), toY(-1980), Math.max(3, toLen(95)), 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Named Green Parks & Botanical Gardens
  for (const pk of PARK_ZONES) {
    ctx.fillStyle = pk.color;
    ctx.fillRect(toX(pk.x - pk.w / 2), toY(pk.z - pk.h / 2), toLen(pk.w), toLen(pk.h));
    if (isExpanded && pk.label && vp.zoom >= 1.6) {
      ctx.fillStyle = 'rgba(220, 252, 231, 0.72)';
      ctx.font = `700 ${Math.max(9, Math.min(11, 9 * vp.zoom * 0.65))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(pk.label, toX(pk.x), toY(pk.z) + 18);
    }
  }

  // 3. Golden Sandy Beaches & Coastal Boardwalk
  ctx.fillStyle = '#eab308';
  ctx.fillRect(toX(-1200), toY(258), toLen(2400), toLen(50));

  // 4. Sparkling Turquoise Harbor Channel & Deep Ocean
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(toX(-CITY_HALF_EXTENT), toY(305), toLen(CITY_HALF_EXTENT * 2), toLen(82));
  ctx.fillRect(toX(-CITY_HALF_EXTENT), toY(385), toLen(CITY_HALF_EXTENT - 190), toLen(130));
  ctx.fillRect(toX(190), toY(385), toLen(CITY_HALF_EXTENT - 190), toLen(130));
  ctx.fillStyle = '#0369a1';
  ctx.fillRect(toX(-CITY_HALF_EXTENT), toY(510), toLen(CITY_HALF_EXTENT * 2), toLen(CITY_HALF_EXTENT - 510));

  // Harbor Resort Island Base & Beach Ring
  ctx.fillStyle = '#facc15';
  ctx.fillRect(toX(-192), toY(384), toLen(384), toLen(126));
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(toX(-176), toY(394), toLen(352), toLen(104));

  // 5. Realistic Multi-Lane Roads, Highways & Airport Runway
  const drawRoad = (x1: number, z1: number, x2: number, z2: number, roadWidthMeters: number, centerStripe = true) => {
    const pxW = Math.max(2, toLen(roadWidthMeters));
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = pxW;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(toX(x1), toY(z1));
    ctx.lineTo(toX(x2), toY(z2));
    ctx.stroke();

    // Sidewalk/shoulder edge highlight
    if (pxW >= 5) {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = pxW + 1.5;
      ctx.globalCompositeOperation = 'destination-over';
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }

    if (centerStripe && pxW >= 3) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(0.8, pxW * 0.12);
      ctx.setLineDash([Math.max(4, pxW * 0.8), Math.max(4, pxW * 0.8)]);
      ctx.beginPath();
      ctx.moveTo(toX(x1), toY(z1));
      ctx.lineTo(toX(x2), toY(z2));
      ctx.stroke();
      ctx.restore();
    }
  };

  // Main N-S Central Spine + Motor Mile + North Estate Expressway
  drawRoad(0, -1820, 0, 255, 22, true);
  // Sea Link Cable-Stayed Bridge
  drawRoad(0, 252, 0, 418, 22, false);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = Math.max(1.5, toLen(2.5));
  ctx.strokeRect(toX(-12), toY(252), toLen(24), toLen(162));

  // Parallel Ring Boulevards & Showrooms Access Streets
  drawRoad(-220, -600, -220, 265, 16, true);
  drawRoad(220, -600, 220, 265, 16, true);
  drawRoad(-62, -120, -62, 225, 12, false);
  drawRoad(62, -120, 62, 225, 12, false);

  // Cross-City East-West Highways
  drawRoad(-700, -518, 700, -518, 16, true);
  drawRoad(-450, -260, 450, -260, 16, true);
  drawRoad(-420, -92, 420, -92, 14, true);
  drawRoad(-340, 225, 340, 225, 16, true);
  drawRoad(-160, 432, 160, 432, 12, false);

  // Chhatrapati Intl Runway strip (East)
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(toX(360), toY(-240), toLen(38), toLen(320));
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, toLen(1.5));
  ctx.setLineDash([Math.max(4, toLen(12)), Math.max(3, toLen(8))]);
  ctx.beginPath();
  ctx.moveTo(toX(379), toY(-230));
  ctx.lineTo(toX(379), toY(70));
  ctx.stroke();
  ctx.restore();

  // 6. Colorful Downtown Buildings & Commercial Zones
  for (const b of COLORFUL_CITY_BLOCKS) {
    ctx.fillStyle = b.color;
    ctx.fillRect(toX(b.x - b.w / 2), toY(b.z - b.h / 2), toLen(b.w), toLen(b.h));
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(toX(b.x - b.w / 2), toY(b.z - b.h / 2), toLen(b.w), toLen(b.h));
  }

  // Dealership & Apex Customs Icons
  ctx.fillStyle = '#06b6d4';
  ctx.fillRect(toX(-16), toY(-72), toLen(32), toLen(26));
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(toX(-16), toY(-72), toLen(32), toLen(26));

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(toX(-50), toY(-68), toLen(24), toLen(20));

  // 7. Purchasable Land Plots
  const ownedSet = new Set<number>();
  const builtSet = new Set<number>();
  for (const b of selfSnapshot?.ownedPlots || []) {
    ownedSet.add(b.plotIndex);
    if (b.built) builtSet.add(b.plotIndex);
  }
  const takenSet = new Set<number>();
  if (externalPlotOwners) {
    for (const [rawIdx, info] of Object.entries(externalPlotOwners)) {
      const idx = Number(rawIdx);
      if (Number.isInteger(idx) && info?.ownerUid && info.ownerUid !== selfSnapshot?.ownerUid) {
        takenSet.add(idx);
      }
    }
  }
  for (const sr of showrooms) {
    if (sr.ownerUid === selfSnapshot?.ownerUid) continue;
    takenSet.add(sr.plotIndex);
    for (const bp of sr.ownedPlots || []) takenSet.add(bp.plotIndex);
  }

  for (const lp of PURCHASABLE_LAND_PLOTS) {
    const px = toX(lp.x);
    const py = toY(lp.z);
    const pw = Math.max(isExpanded ? 8 : 3, toLen(26));
    const ph = Math.max(isExpanded ? 7 : 3, toLen(22));
    const isMine = ownedSet.has(lp.plotIndex);
    const isTaken = takenSet.has(lp.plotIndex);

    ctx.fillStyle = isMine ? '#22d3ee' : isTaken ? '#f59e0b' : '#4ade80';
    ctx.fillRect(px - pw / 2, py - ph / 2, pw, ph);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = isExpanded ? 1.5 : 0.8;
    ctx.strokeRect(px - pw / 2, py - ph / 2, pw, ph);

    if (isExpanded && vp.zoom >= 1.35) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lp.name, px, py - ph / 2 - 4);
    }
  }

  // 8. All Player Showrooms (Primary + Built Branch Showrooms)
  const drawShowroomBox = (plotIdx: number, color: string, label: string, isSelf: boolean) => {
    const plot = getPlot(plotIdx);
    const sx = toX(plot.x);
    const sz = toY(plot.z);
    const sw = Math.max(isExpanded ? 8 : 4, toLen(20));
    const sh = Math.max(isExpanded ? 7 : 4, toLen(18));

    ctx.fillStyle = color;
    ctx.fillRect(sx - sw / 2, sz - sh / 2, sw, sh);
    ctx.strokeStyle = isSelf ? '#fde047' : '#ffffff';
    ctx.lineWidth = isSelf ? 2 : 1.2;
    ctx.strokeRect(sx - sw / 2, sz - sh / 2, sw, sh);

    if (isExpanded && vp.zoom >= 1.55) {
      ctx.fillStyle = 'rgba(9, 13, 22, 0.85)';
      ctx.font = '800 10px system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 8;
      ctx.fillRect(sx - tw / 2, sz + sh / 2 + 2, tw, 14);
      ctx.fillStyle = isSelf ? '#fde047' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(label, sx, sz + sh / 2 + 12);
    }
  };

  for (const sr of showrooms) {
    const isSelf = sr.ownerUid === selfSnapshot?.ownerUid;
    drawShowroomBox(sr.plotIndex, sr.avatarColor || '#38bdf8', `${sr.ownerName} (Lv ${sr.level})`, isSelf);
    for (const bp of sr.ownedPlots || []) {
      if (!bp.built) continue;
      drawShowroomBox(bp.plotIndex, sr.avatarColor || '#38bdf8', `${sr.ownerName} Branch`, isSelf);
    }
  }
  if (selfSnapshot && !showrooms.some((s) => s.ownerUid === selfSnapshot.ownerUid)) {
    drawShowroomBox(
      selfSnapshot.plotIndex,
      selfSnapshot.avatarColor,
      `${selfSnapshot.ownerName} (You)`,
      true,
    );
    for (const bp of selfSnapshot.ownedPlots || []) {
      if (!bp.built) continue;
      drawShowroomBox(bp.plotIndex, selfSnapshot.avatarColor, `${selfSnapshot.ownerName} Branch`, true);
    }
  }

  // 9. City Landmark Badges (when expanded)
  if (isExpanded) {
    for (const lm of CITY_LANDMARKS) {
      const lx = toX(lm.x);
      const ly = toY(lm.z);
      ctx.beginPath();
      ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = lm.color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#090d16';
      ctx.stroke();

      const placeBelow = lm.id === 'airport';
      const boxY = placeBelow ? ly + 8 : ly - 21;
      const boxXOffset = lm.id === 'tuning' ? -44 : lm.id === 'dealership' ? 28 : 0;
      ctx.font = '800 9.5px system-ui, sans-serif';
      const tw = ctx.measureText(lm.name).width + 10;
      const bx = lx - tw / 2 + boxXOffset;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
      ctx.fillRect(bx, boxY, tw, 14);
      ctx.strokeStyle = lm.color;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, boxY, tw, 14);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(lm.name, lx + boxXOffset, boxY + 10.5);
    }
  }

  // 10. Online Multiplayer Players
  for (const rp of radarPlayers) {
    const rx = toX(rp.x);
    const ry = toY(rp.z);
    ctx.beginPath();
    ctx.arc(rx, ry, isExpanded ? 5.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = rp.color || '#22d3ee';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    if (isExpanded) {
      ctx.font = '800 10px system-ui, sans-serif';
      const tw = ctx.measureText(rp.name).width + 8;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.9)';
      ctx.fillRect(rx - tw / 2, ry - 20, tw, 14);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(rp.name, rx, ry - 9.5);
    }
  }

  // 11. Local Player Marker
  const sx = toX(playerX);
  const sy = toY(playerZ);
  ctx.beginPath();
  ctx.arc(sx, sy, isExpanded ? 9 : 5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(34, 211, 238, 0.32)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(sx, sy, isExpanded ? 5.5 : 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#06b6d4';
  ctx.stroke();
}

export const Minimap: React.FC<MinimapProps> = ({
  compact = false,
  playerX,
  playerZ,
  radarPlayers,
  showrooms = [],
  selfSnapshot,
  externalPlotOwners,
  onFastTravel,
  onOpenSettings,
  onOpenSocial,
  onOpenTuning,
  onOpenLandPlots,
  onEnterDriving,
  onSignOut,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [vp, setVp] = useState<MapViewportState>({ zoom: 1.05, centerX: 0, centerZ: 30 });

  const compactCanvasRef = useRef<HTMLCanvasElement>(null);
  const mapCanvasRef = useRef<HTMLCanvasElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = useState({ w: 480, h: 380 });

  const touchStateRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    pinchStartDist: number;
    pinchStartZoom: number;
    pinchMidNormX: number;
    pinchMidNormY: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
    pinchStartDist: 1,
    pinchStartZoom: 1,
    pinchMidNormX: 0,
    pinchMidNormY: 0,
  });
  const mouseDragRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  // Render compact top-left radar canvas
  useEffect(() => {
    const canvas = compactCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(48, Math.round(rect.width || 80));
    const h = Math.max(48, Math.round(rect.height || 80));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCityCanvas(
      ctx,
      w,
      h,
      { zoom: 1.5, centerX: playerX, centerZ: playerZ },
      COMPACT_BASE_HALF_SPAN,
      playerX,
      playerZ,
      radarPlayers,
      showrooms,
      selfSnapshot,
      false,
      externalPlotOwners,
    );
  }, [playerX, playerZ, radarPlayers, showrooms, selfSnapshot, compact, externalPlotOwners]);

  // Measure expanded map viewport container
  useEffect(() => {
    if (!expanded) return;
    const el = mapContainerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) {
        setMapSize({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded]);

  // Render expanded interactive colorful city map
  useEffect(() => {
    if (!expanded) return;
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = mapSize.w;
    const h = mapSize.h;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawCityCanvas(
      ctx,
      w,
      h,
      vp,
      EXPANDED_BASE_HALF_SPAN,
      playerX,
      playerZ,
      radarPlayers,
      showrooms,
      selfSnapshot,
      true,
      externalPlotOwners,
    );
  }, [expanded, vp, mapSize, playerX, playerZ, radarPlayers, showrooms, selfSnapshot, externalPlotOwners]);

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = mapContainerRef.current?.getBoundingClientRect();
      if (!rect) return null;
      const minDim = Math.min(rect.width, rect.height);
      const scale = (minDim * vp.zoom) / (EXPANDED_BASE_HALF_SPAN * 2);
      const wx = vp.centerX + (clientX - rect.left - rect.width / 2) / scale;
      const wz = vp.centerZ + (clientY - rect.top - rect.height / 2) / scale;
      return { wx, wz, rect };
    },
    [vp],
  );

  const handleMapTap = useCallback(
    (clientX: number, clientY: number) => {
      const hit = screenToWorld(clientX, clientY);
      if (!hit) return;
      const { wx, wz } = hit;

      // Snap to nearest landmark or land plot if tapped nearby
      for (const lm of CITY_LANDMARKS) {
        if (Math.hypot(wx - lm.x, wz - lm.z) < 42 / vp.zoom) {
          onFastTravel(lm.x, lm.z, lm.name);
          setExpanded(false);
          return;
        }
      }
      for (const lp of PURCHASABLE_LAND_PLOTS) {
        if (Math.hypot(wx - lp.x, wz - lp.z) < 34 / vp.zoom) {
          onFastTravel(lp.x, lp.z, lp.name);
          setExpanded(false);
          return;
        }
      }
      onFastTravel(wx, wz, `Coordinates (${Math.round(wx)}, ${Math.round(wz)})`);
      setExpanded(false);
    },
    [screenToWorld, vp.zoom, onFastTravel],
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = mapContainerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const minDim = Math.min(rect.width, rect.height);
      const normX = (e.clientX - rect.left - rect.width / 2) / minDim;
      const normY = (e.clientY - rect.top - rect.height / 2) / minDim;
      const factor = e.deltaY < 0 ? 1.2 : 0.84;
      setVp((prev) => zoomMapViewportAtPoint(prev, prev.zoom * factor, normX, normY, EXPANDED_BASE_HALF_SPAN));
    },
    [],
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const rect = mapContainerRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (e.touches.length >= 2) {
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        const minDim = Math.min(rect.width, rect.height);
        touchStateRef.current = {
          mode: 'pinch',
          startX: midX,
          startY: midY,
          lastX: midX,
          lastY: midY,
          moved: true,
          pinchStartDist: Math.max(8, dist),
          pinchStartZoom: vp.zoom,
          pinchMidNormX: (midX - rect.left - rect.width / 2) / minDim,
          pinchMidNormY: (midY - rect.top - rect.height / 2) / minDim,
        };
      } else if (e.touches.length === 1) {
        const t = e.touches[0];
        touchStateRef.current = {
          mode: 'pan',
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          lastY: t.clientY,
          moved: false,
          pinchStartDist: 1,
          pinchStartZoom: vp.zoom,
          pinchMidNormX: 0,
          pinchMidNormY: 0,
        };
      }
    },
    [vp.zoom],
  );

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const rect = mapContainerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const minDim = Math.min(rect.width, rect.height);
    const st = touchStateRef.current;

    if (e.touches.length >= 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;
      if (st.mode !== 'pinch') {
        st.mode = 'pinch';
        st.pinchStartDist = Math.max(8, dist);
        st.lastX = midX;
        st.lastY = midY;
      }
      const nextZoom = st.pinchStartZoom * (dist / st.pinchStartDist);
      const normX = (midX - rect.left - rect.width / 2) / minDim;
      const normY = (midY - rect.top - rect.height / 2) / minDim;
      const dx = midX - st.lastX;
      const dy = midY - st.lastY;
      st.lastX = midX;
      st.lastY = midY;
      st.moved = true;
      setVp((prev) => {
        const zoomed = zoomMapViewportAtPoint(prev, nextZoom, normX, normY, EXPANDED_BASE_HALF_SPAN);
        const pxScale = (minDim * zoomed.zoom) / (EXPANDED_BASE_HALF_SPAN * 2);
        return {
          ...zoomed,
          centerX: zoomed.centerX - dx / pxScale,
          centerZ: zoomed.centerZ - dy / pxScale,
        };
      });
    } else if (e.touches.length === 1 && st.mode === 'pan') {
      const t = e.touches[0];
      const dx = t.clientX - st.lastX;
      const dy = t.clientY - st.lastY;
      if (Math.hypot(t.clientX - st.startX, t.clientY - st.startY) > 7) {
        st.moved = true;
      }
      st.lastX = t.clientX;
      st.lastY = t.clientY;
      setVp((prev) => {
        const pxScale = (minDim * prev.zoom) / (EXPANDED_BASE_HALF_SPAN * 2);
        return {
          ...prev,
          centerX: prev.centerX - dx / pxScale,
          centerZ: prev.centerZ - dy / pxScale,
        };
      });
    }
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const st = touchStateRef.current;
      if (e.touches.length === 0) {
        if (st.mode === 'pan' && !st.moved && e.changedTouches[0]) {
          handleMapTap(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        }
        st.mode = 'none';
      } else if (e.touches.length === 1 && st.mode === 'pinch') {
        st.mode = 'pan';
        st.lastX = e.touches[0].clientX;
        st.lastY = e.touches[0].clientY;
        st.moved = true;
      }
    },
    [handleMapTap],
  );

  const builtLandPlotsCount = useMemo(
    () => (selfSnapshot?.ownedPlots || []).filter((p) => p.built).length,
    [selfSnapshot?.ownedPlots],
  );

  return (
    <>
      {/* Compact Colorful Top GPS Radar */}
      <button
        type="button"
        data-testid="hud-minimap"
        onClick={() => setExpanded(true)}
        className={`pointer-events-auto relative ${
          compact ? 'w-14 h-14' : 'w-20 h-20 sm:w-24 sm:h-24'
        } rounded-xl bg-[#164e32] border-2 border-emerald-400/80 overflow-hidden shadow-lg cursor-pointer group shrink-0`}
        title="Open Colorful City Map"
      >
        <canvas ref={compactCanvasRef} className="w-full h-full block" />
        <div className="absolute bottom-1 right-1 bg-black/75 rounded px-1 py-0.5 text-[9px] font-bold text-cyan-300 flex items-center gap-0.5">
          <Maximize2 className="w-2.5 h-2.5" />
          MAP
        </div>
      </button>

      {/* Expanded Colorful Interactive City Map */}
      {expanded && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-2 sm:p-4 pointer-events-auto"
          onClick={() => setExpanded(false)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            data-testid="city-map-modal"
            className="w-full max-w-5xl max-h-full bg-[#0b101b] border border-slate-700 rounded-2xl flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 px-3 sm:px-4 py-2 border-b border-slate-800 bg-[#0f1625] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Compass className="w-5 h-5 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                    Apex City Interactive Map
                  </h2>
                  <p className="text-[10px] text-slate-400 hidden sm:block">
                    Pinch or scroll to zoom ({vp.zoom.toFixed(1)}x) · Drag to explore · Tap anywhere to travel
                  </p>
                </div>
              </div>
              <ModalCloseButton onClose={() => setExpanded(false)} label="Close City Map" />
            </div>

            <div className="shrink-0 px-3 py-1.5 border-b border-slate-800/80 bg-[#0d1320] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {onOpenLandPlots && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onOpenLandPlots();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Land Plots ({builtLandPlotsCount} Built)
                </button>
              )}
              {onEnterDriving && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onEnterDriving();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Car className="w-3.5 h-3.5" />
                  Drive Car
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onOpenSettings();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  Settings
                </button>
              )}
              {onOpenSocial && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      onOpenSocial('lobbies');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Globe className="w-3.5 h-3.5 text-cyan-400" />
                    Servers
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      onOpenSocial('friends');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    Friends
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      onOpenSocial('leaderboard');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-300" />
                    Rank
                  </button>
                </>
              )}
              {onOpenTuning && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onOpenTuning();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Wrench className="w-3.5 h-3.5 text-amber-400" />
                  Tune
                </button>
              )}
              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onSignOut();
                  }}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/70 text-slate-300 hover:text-rose-200 cursor-pointer shrink-0 ml-auto"
                  title="Sign Out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div
                ref={mapContainerRef}
                onWheel={handleWheel}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onMouseDown={(e) => {
                  mouseDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
                }}
                onMouseMove={(e) => {
                  const md = mouseDragRef.current;
                  if (!md.active) return;
                  const dx = e.clientX - md.lastX;
                  const dy = e.clientY - md.lastY;
                  if (Math.abs(dx) + Math.abs(dy) > 2) md.moved = true;
                  md.lastX = e.clientX;
                  md.lastY = e.clientY;
                  const minDim = Math.min(mapSize.w, mapSize.h);
                  const pxScale = (minDim * vp.zoom) / (EXPANDED_BASE_HALF_SPAN * 2);
                  setVp((prev) => ({
                    ...prev,
                    centerX: prev.centerX - dx / pxScale,
                    centerZ: prev.centerZ - dy / pxScale,
                  }));
                }}
                onMouseUp={(e) => {
                  const md = mouseDragRef.current;
                  const wasMoved = md.moved;
                  md.active = false;
                  if (!wasMoved) handleMapTap(e.clientX, e.clientY);
                }}
                onMouseLeave={() => {
                  mouseDragRef.current.active = false;
                }}
                style={{ touchAction: 'none' }}
                className="md:col-span-8 relative bg-[#1e5b3a] border-b md:border-b-0 md:border-r border-slate-800 min-h-[260px] sm:min-h-[340px] md:min-h-[420px] overflow-hidden cursor-grab active:cursor-grabbing select-none"
              >
                <canvas ref={mapCanvasRef} className="w-full h-full block" />

                {/* Floating Zoom & Center Controls */}
                <div
                  className="absolute bottom-3 right-3 flex flex-col items-center gap-1.5"
                  onMouseDown={(e) => e.stopPropagation()}
                  onMouseUp={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onTouchEnd={(e) => e.stopPropagation()}
                >
                  <div
                    data-testid="map-zoom-level"
                    className="px-2 py-0.5 rounded-md bg-[#090d16]/90 border border-slate-700 text-[10px] font-extrabold text-cyan-300 tabular-nums shadow"
                  >
                    {vp.zoom.toFixed(1)}x
                  </div>
                  <button
                    type="button"
                    data-testid="map-zoom-in"
                    aria-label="Zoom In"
                    onClick={() =>
                      setVp((prev) => zoomMapViewportAtPoint(prev, prev.zoom * 1.35, 0, 0, EXPANDED_BASE_HALF_SPAN))
                    }
                    className="w-9 h-9 rounded-lg bg-[#090d16]/90 hover:bg-slate-800 border border-slate-600 text-white flex items-center justify-center shadow-lg cursor-pointer"
                    title="Zoom In"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="map-zoom-out"
                    aria-label="Zoom Out"
                    onClick={() =>
                      setVp((prev) => zoomMapViewportAtPoint(prev, prev.zoom / 1.35, 0, 0, EXPANDED_BASE_HALF_SPAN))
                    }
                    className="w-9 h-9 rounded-lg bg-[#090d16]/90 hover:bg-slate-800 border border-slate-600 text-white flex items-center justify-center shadow-lg cursor-pointer"
                    title="Zoom Out"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="map-zoom-reset"
                    aria-label="Center Map on Player"
                    onClick={() => setVp({ zoom: 1.35, centerX: playerX, centerZ: playerZ })}
                    className="w-9 h-9 rounded-lg bg-[#090d16]/90 hover:bg-slate-800 border border-cyan-500/60 text-cyan-300 flex items-center justify-center shadow-lg cursor-pointer"
                    title="Center on Player"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                {/* Color Legend */}
                <div className="absolute top-2.5 left-2.5 px-2.5 py-1.5 rounded-lg bg-[#090d16]/85 border border-slate-700/80 text-[10px] text-slate-200 flex flex-wrap items-center gap-x-2.5 gap-y-1 pointer-events-none">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#22c55e] inline-block" /> Parks
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#4ade80] border border-white inline-block" /> Free Land
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#22d3ee] border border-white inline-block" /> Your Plots
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-white border-2 border-cyan-400 inline-block" /> You
                  </span>
                </div>
              </div>

              <div className="md:col-span-4 overflow-y-auto p-3 space-y-2 bg-[#0b101b]">
                {showrooms.length > 0 && (
                  <>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 px-1">
                      Player Showrooms ({showrooms.length})
                    </div>
                    {showrooms.map((sr) => {
                      const p = getPlot(sr.plotIndex);
                      const isSelf = sr.ownerUid === selfSnapshot?.ownerUid;
                      return (
                        <button
                          key={sr.ownerUid}
                          type="button"
                          onClick={() => {
                            onFastTravel(p.x + Math.sin(p.rotY) * 16, p.z + Math.cos(p.rotY) * 16, `${sr.ownerName}'s Showroom`);
                            setExpanded(false);
                          }}
                          className="w-full p-2.5 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-800 flex items-center justify-between text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: sr.avatarColor || '#38bdf8' }}
                              />
                              <span className="truncate">
                                {sr.ownerName} {isSelf ? '(You)' : ''}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Plot {p.label} · Lv {sr.level}
                              {(sr.ownedPlots?.length || 0) > 0 ? ` · ${1 + sr.ownedPlots!.length} Plots` : ''} · {sr.marketListings?.length || 0} For Sale
                            </div>
                          </div>
                          <Navigation className="w-4 h-4 text-emerald-400 shrink-0" />
                        </button>
                      );
                    })}
                  </>
                )}
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 pt-1">
                  Tap District or Landmark to Travel
                </div>
                {CITY_LANDMARKS.map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => {
                      onFastTravel(lm.x, lm.z, lm.name);
                      setExpanded(false);
                    }}
                    className="w-full p-2.5 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-800 flex items-center justify-between text-left cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" style={{ color: lm.color }} />
                        {lm.name}
                      </div>
                      <div className="text-[10px] text-slate-400">{lm.district}</div>
                    </div>
                    <Navigation className="w-4 h-4 text-cyan-400" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
