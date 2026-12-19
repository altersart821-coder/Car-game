import * as THREE from 'three';
import type { CarBodyStyle, CarCustomization, CarModel } from '../shared/types.ts';
import { createContactShadowTexture } from './textures.ts';

let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedBeamTex: THREE.CanvasTexture | null = null;

function markShared<T extends { userData: Record<string, unknown> }>(res: T): T {
  res.userData.sharedResource = true;
  return res;
}

const sharedTireMat = markShared(new THREE.MeshStandardMaterial({ color: 0x1e242e, roughness: 0.85, metalness: 0.08 }));
const sharedWheelWellMat = markShared(new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.94, metalness: 0.05 }));
const sharedGlassMat = markShared(new THREE.MeshPhysicalMaterial({
  color: 0x93c5fd,
  roughness: 0.03,
  metalness: 0.16,
  clearcoat: 1.0,
  clearcoatRoughness: 0.02,
  envMapIntensity: 1.65,
  transparent: true,
  opacity: 0.42,
}));
const sharedHeadlightMat = markShared(new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xe0f2fe,
  emissiveIntensity: 2.5,
  roughness: 0.1,
}));
const sharedDarkTrimMat = markShared(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.46, metalness: 0.38 }));
const sharedChromeMat = markShared(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.95, roughness: 0.1 }));
const sharedRotorMat = markShared(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.28 }));
const sharedSeatMat = markShared(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.12 }));
const sharedPlateMat = markShared(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.1 }));
const sharedStaticBrakeLightMat = markShared(new THREE.MeshStandardMaterial({
  color: 0xef4444,
  emissive: 0xdc2626,
  emissiveIntensity: 1.6,
  roughness: 0.18,
}));
const sharedFlameMat = markShared(new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.88,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
}));

const chassisGeoCache = new Map<CarBodyStyle, THREE.ExtrudeGeometry>();
const cabinGeoCache = new Map<CarBodyStyle, THREE.ExtrudeGeometry>();
const sharedGeoCache = new Map<string, THREE.BufferGeometry>();
const paintMatCache = new Map<string, THREE.MeshPhysicalMaterial>();
const stdMatCache = new Map<string, THREE.MeshStandardMaterial>();
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedBeamMat: THREE.MeshBasicMaterial | null = null;

function getCachedGeo(key: string, create: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = sharedGeoCache.get(key);
  if (!g) {
    g = markShared(create());
    sharedGeoCache.set(key, g);
  }
  return g;
}

function getCachedStdMat(key: string, create: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let m = stdMatCache.get(key);
  if (!m) {
    m = markShared(create());
    stdMatCache.set(key, m);
  }
  return m;
}

function getCachedPaintMat(paintHex: string, highTier: boolean): THREE.MeshPhysicalMaterial {
  const key = `${paintHex.toLowerCase()}|${highTier ? 1 : 0}`;
  let m = paintMatCache.get(key);
  if (!m) {
    m = markShared(new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintHex),
      metalness: highTier ? 0.88 : 0.68,
      roughness: highTier ? 0.15 : 0.21,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 0.95,
      envMapIntensity: 1.5,
    }));
    paintMatCache.set(key, m);
  }
  return m;
}

function getHeadlightPoolTexture(): THREE.CanvasTexture {
  if (sharedBeamTex) return sharedBeamTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 118, 4, 64, 62, 62);
  grad.addColorStop(0, 'rgba(224, 242, 254, 0.55)');
  grad.addColorStop(0.5, 'rgba(186, 230, 253, 0.2)');
  grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  sharedBeamTex = new THREE.CanvasTexture(canvas);
  sharedBeamTex.colorSpace = THREE.SRGBColorSpace;
  sharedBeamTex.userData.sharedResource = true;
  return sharedBeamTex;
}

interface StyleDimensions {
  length: number;
  width: number;
  bodyHeight: number;
  cabinHeight: number;
  clearance: number;
  wheelRadius: number;
  wheelWidth: number;
  cabinShiftZ: number;
  cabinLengthRatio: number;
  noseSlope: number;
  hasWing: boolean;
  hasScoop: boolean;
  hasSplitters: boolean;
  hasUnderglow: boolean;
  isTruck?: boolean;
}

const STYLE_DIMENSIONS: Record<CarBodyStyle, StyleDimensions> = {
  hatchback: { length: 3.3, width: 1.65, bodyHeight: 0.52, cabinHeight: 0.52, clearance: 0.22, wheelRadius: 0.31, wheelWidth: 0.22, cabinShiftZ: -0.22, cabinLengthRatio: 0.62, noseSlope: 0.18, hasWing: false, hasScoop: false, hasSplitters: false, hasUnderglow: false },
  sedan: { length: 4.1, width: 1.78, bodyHeight: 0.5, cabinHeight: 0.46, clearance: 0.2, wheelRadius: 0.34, wheelWidth: 0.24, cabinShiftZ: -0.15, cabinLengthRatio: 0.54, noseSlope: 0.26, hasWing: false, hasScoop: false, hasSplitters: false, hasUnderglow: false },
  suv: { length: 4.25, width: 1.94, bodyHeight: 0.66, cabinHeight: 0.56, clearance: 0.32, wheelRadius: 0.42, wheelWidth: 0.3, cabinShiftZ: -0.28, cabinLengthRatio: 0.64, noseSlope: 0.2, hasWing: false, hasScoop: false, hasSplitters: false, hasUnderglow: false },
  truck: { length: 4.75, width: 2.06, bodyHeight: 0.68, cabinHeight: 0.62, clearance: 0.38, wheelRadius: 0.46, wheelWidth: 0.34, cabinShiftZ: 0.48, cabinLengthRatio: 0.42, noseSlope: 0.16, hasWing: false, hasScoop: false, hasSplitters: false, hasUnderglow: false, isTruck: true },
  sports: { length: 4.2, width: 1.88, bodyHeight: 0.44, cabinHeight: 0.38, clearance: 0.16, wheelRadius: 0.35, wheelWidth: 0.28, cabinShiftZ: -0.22, cabinLengthRatio: 0.48, noseSlope: 0.34, hasWing: true, hasScoop: false, hasSplitters: true, hasUnderglow: false },
  supercar: { length: 4.35, width: 1.98, bodyHeight: 0.4, cabinHeight: 0.34, clearance: 0.13, wheelRadius: 0.36, wheelWidth: 0.32, cabinShiftZ: 0.08, cabinLengthRatio: 0.46, noseSlope: 0.42, hasWing: true, hasScoop: true, hasSplitters: true, hasUnderglow: false },
  hypercar: { length: 4.5, width: 2.04, bodyHeight: 0.36, cabinHeight: 0.32, clearance: 0.12, wheelRadius: 0.37, wheelWidth: 0.34, cabinShiftZ: 0.12, cabinLengthRatio: 0.45, noseSlope: 0.48, hasWing: true, hasScoop: true, hasSplitters: true, hasUnderglow: true },
  concept: { length: 4.65, width: 2.08, bodyHeight: 0.34, cabinHeight: 0.31, clearance: 0.11, wheelRadius: 0.38, wheelWidth: 0.34, cabinShiftZ: 0.16, cabinLengthRatio: 0.48, noseSlope: 0.54, hasWing: true, hasScoop: true, hasSplitters: true, hasUnderglow: true },
  legendary: { length: 4.8, width: 2.14, bodyHeight: 0.34, cabinHeight: 0.32, clearance: 0.14, wheelRadius: 0.4, wheelWidth: 0.36, cabinShiftZ: 0.14, cabinLengthRatio: 0.5, noseSlope: 0.58, hasWing: true, hasScoop: true, hasSplitters: true, hasUnderglow: true },
};

export interface CarMeshRig {
  group: THREE.Group;
  bodyTiltGroup: THREE.Group;
  wheels: THREE.Group[];
  frontWheelSteerPivots: THREE.Group[];
  wheelRadius: number;
  brakeLightMat: THREE.MeshStandardMaterial;
  nightBeamsGroup: THREE.Group;
  nitroFlamesGroup: THREE.Group;
}

export interface BuildCarOptions {
  castShadow?: boolean;
}

function getExtrudedChassis(style: CarBodyStyle, dim: StyleDimensions): THREE.ExtrudeGeometry {
  const existing = chassisGeoCache.get(style);
  if (existing) return existing;

  const halfL = dim.length / 2;
  const h = dim.bodyHeight;
  const shape = new THREE.Shape();

  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL - 0.15, 0);
  shape.lineTo(halfL, h * 0.42);
  shape.lineTo(halfL - dim.noseSlope, h * 0.88);
  shape.lineTo(0.1, h);
  shape.lineTo(-halfL + 0.18, h * 0.96);
  shape.lineTo(-halfL, h * 0.62);
  shape.closePath();

  const width = dim.width - 0.12;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  markShared(geo);
  chassisGeoCache.set(style, geo);
  return geo;
}

function getExtrudedCabin(style: CarBodyStyle, dim: StyleDimensions): THREE.ExtrudeGeometry {
  const existing = cabinGeoCache.get(style);
  if (existing) return existing;

  const cabL = dim.length * dim.cabinLengthRatio;
  const halfC = cabL / 2;
  const h = dim.cabinHeight;
  const shape = new THREE.Shape();

  shape.moveTo(-halfC, 0);
  shape.lineTo(halfC, 0);
  shape.lineTo(halfC * 0.42, h);
  shape.lineTo(-halfC * 0.55, h * 0.96);
  shape.closePath();

  const cabW = dim.width * 0.78;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: cabW,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -cabW / 2);
  geo.rotateY(-Math.PI / 2);
  markShared(geo);
  cabinGeoCache.set(style, geo);
  return geo;
}

function createWheel(
  radius: number,
  width: number,
  rimColor: string,
  caliperColor: number,
  sideSign: -1 | 1,
  castShadow: boolean,
): THREE.Group {
  const wheel = new THREE.Group();
  const rKey = `${radius.toFixed(3)}:${width.toFixed(3)}`;

  // Tire tread & rounded shoulder
  const tireGeo = getCachedGeo(`tire:${rKey}`, () => {
    const g = new THREE.CylinderGeometry(radius, radius, width, 24);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const tire = new THREE.Mesh(tireGeo, sharedTireMat);
  tire.castShadow = castShadow;
  wheel.add(tire);

  // Outer alloy barrel lip
  const rimMat = getCachedStdMat(`rim:${rimColor.toLowerCase()}`, () =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(rimColor),
      metalness: 0.92,
      roughness: 0.16,
    }),
  );
  const barrelGeo = getCachedGeo(`barrel:${rKey}`, () => {
    const g = new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, width + 0.012, 20);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const barrel = new THREE.Mesh(barrelGeo, sharedDarkTrimMat);
  wheel.add(barrel);

  // Brake rotor disc inside barrel
  const rotorGeo = getCachedGeo(`rotor:${rKey}`, () => {
    const g = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width * 0.42, 16);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const rotor = new THREE.Mesh(rotorGeo, sharedRotorMat);
  wheel.add(rotor);

  // 5-Spoke Star Alloy Rim
  const spokeGeo = getCachedGeo(`spoke:${rKey}`, () => new THREE.BoxGeometry(width + 0.02, radius * 0.64, radius * 0.12));
  for (let s = 0; s < 5; s++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    const angle = (s / 5) * Math.PI * 2;
    spoke.position.set(sideSign * 0.004, Math.cos(angle) * radius * 0.32, Math.sin(angle) * radius * 0.32);
    spoke.rotation.x = angle;
    wheel.add(spoke);
  }

  // Center lug hub cap
  const hubGeo = getCachedGeo(`hub:${rKey}`, () => {
    const g = new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.028, 12);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const hub = new THREE.Mesh(hubGeo, rimMat);
  wheel.add(hub);

  // Painted Brake Caliper tucked behind spokes
  const caliperMat = getCachedStdMat(`caliper:${caliperColor}`, () =>
    new THREE.MeshStandardMaterial({
      color: caliperColor,
      metalness: 0.55,
      roughness: 0.3,
    }),
  );
  const caliperGeo = getCachedGeo(`caliper:${rKey}`, () => new THREE.BoxGeometry(width * 0.5, radius * 0.28, radius * 0.22));
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(sideSign * 0.02, radius * 0.18, -radius * 0.3);
  wheel.add(caliper);

  return wheel;
}

export function buildCarRig(
  car: CarModel,
  customColor?: string,
  custom?: CarCustomization,
  options?: BuildCarOptions,
): CarMeshRig {
  const castShadow = options?.castShadow !== false;
  const group = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  group.add(bodyTiltGroup);

  const dim = STYLE_DIMENSIONS[car.bodyStyle];
  const styleKey = car.bodyStyle;
  const paintHex = custom?.paintColor || customColor || car.primaryColor;
  const rimHex = custom?.rimColor || car.rimColor;
  const neonHex = custom?.neonColor !== undefined ? custom.neonColor : car.glowColor;

  if (!sharedShadowTex) {
    sharedShadowTex = createContactShadowTexture();
    sharedShadowTex.userData.sharedResource = true;
  }
  if (!sharedShadowMat) {
    sharedShadowMat = markShared(
      new THREE.MeshBasicMaterial({
        map: sharedShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.56,
      }),
    );
  }

  const shadowGeo = getCachedGeo(`shadow:${styleKey}`, () => {
    const g = new THREE.PlaneGeometry(dim.width * 1.4, dim.length * 1.18);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const shadow = new THREE.Mesh(shadowGeo, sharedShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);

  const paintMat = getCachedPaintMat(paintHex, car.tier >= 5);
  const accentMat = getCachedStdMat(`accent:${car.accentColor.toLowerCase()}`, () =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(car.accentColor),
      metalness: 0.58,
      roughness: 0.32,
    }),
  );

  // Only active driving rigs mutate brakeLightMat.emissiveIntensity; static showroom/carried cars share one material
  const brakeLightMat = castShadow
    ? new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 1.6,
        roughness: 0.18,
      })
    : sharedStaticBrakeLightMat;

  // Main extruded body
  const chassisMesh = new THREE.Mesh(getExtrudedChassis(car.bodyStyle, dim), paintMat);
  chassisMesh.position.y = dim.clearance;
  chassisMesh.castShadow = castShadow;
  chassisMesh.receiveShadow = true;
  bodyTiltGroup.add(chassisMesh);

  // Side rocker skirts & subtle body trim crease
  const skirtGeo = getCachedGeo(`skirt:${styleKey}`, () => new THREE.BoxGeometry(0.08, 0.09, dim.length * 0.52));
  const skirtL = new THREE.Mesh(skirtGeo, sharedDarkTrimMat);
  skirtL.position.set(-dim.width * 0.49, dim.clearance + 0.04, 0);
  const skirtR = new THREE.Mesh(skirtGeo, sharedDarkTrimMat);
  skirtR.position.set(dim.width * 0.49, dim.clearance + 0.04, 0);
  bodyTiltGroup.add(skirtL, skirtR);

  // Interior Cabin Details (visible through tinted clearcoat glass)
  const cabBaseY = dim.clearance + dim.bodyHeight * 0.88;
  const seatGeo = getCachedGeo(`seat:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.26, dim.cabinHeight * 0.62, 0.42));
  const seatL = new THREE.Mesh(seatGeo, sharedSeatMat);
  seatL.position.set(-dim.width * 0.18, cabBaseY + dim.cabinHeight * 0.28, dim.cabinShiftZ - 0.12);
  seatL.rotation.x = -0.14;
  const seatR = new THREE.Mesh(seatGeo, sharedSeatMat);
  seatR.position.set(dim.width * 0.18, cabBaseY + dim.cabinHeight * 0.28, dim.cabinShiftZ - 0.12);
  seatR.rotation.x = -0.14;
  bodyTiltGroup.add(seatL, seatR);

  const dashGeo = getCachedGeo(`dash:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.68, 0.14, 0.28));
  const dash = new THREE.Mesh(dashGeo, sharedDarkTrimMat);
  dash.position.set(0, cabBaseY + 0.08, dim.cabinShiftZ + dim.length * dim.cabinLengthRatio * 0.28);
  bodyTiltGroup.add(dash);

  const steerGeo = getCachedGeo('steeringWheel', () => new THREE.TorusGeometry(0.11, 0.02, 6, 14));
  const steeringWheel = new THREE.Mesh(steerGeo, sharedDarkTrimMat);
  steeringWheel.position.set(-dim.width * 0.18, cabBaseY + 0.18, dim.cabinShiftZ + dim.length * dim.cabinLengthRatio * 0.16);
  steeringWheel.rotation.x = 0.35;
  bodyTiltGroup.add(steeringWheel);

  // Tinted Glass Cabin Canopy
  const cabinMesh = new THREE.Mesh(getExtrudedCabin(car.bodyStyle, dim), sharedGlassMat);
  cabinMesh.position.set(0, cabBaseY, dim.cabinShiftZ);
  cabinMesh.castShadow = castShadow;
  bodyTiltGroup.add(cabinMesh);

  // Structural A-pillars & B-pillars framing the glasshouse
  const pillarLen = Math.hypot(dim.cabinHeight, dim.length * dim.cabinLengthRatio * 0.28);
  const aPillarGeo = getCachedGeo(`aPillar:${styleKey}`, () => new THREE.BoxGeometry(0.055, pillarLen, 0.065));
  const bPillarGeo = getCachedGeo(`bPillar:${styleKey}`, () => new THREE.BoxGeometry(0.05, dim.cabinHeight * 0.9, 0.08));
  const cabFrontEdge = dim.cabinShiftZ + dim.length * dim.cabinLengthRatio * 0.34;
  for (const sx of [-1, 1]) {
    const aPillar = new THREE.Mesh(aPillarGeo, sharedDarkTrimMat);
    aPillar.position.set(sx * dim.width * 0.36, cabBaseY + dim.cabinHeight * 0.48, cabFrontEdge);
    aPillar.rotation.x = -0.58;
    aPillar.rotation.z = sx * 0.14;
    bodyTiltGroup.add(aPillar);

    const bPillar = new THREE.Mesh(bPillarGeo, sharedDarkTrimMat);
    bPillar.position.set(sx * dim.width * 0.38, cabBaseY + dim.cabinHeight * 0.45, dim.cabinShiftZ - 0.04);
    bPillar.rotation.z = sx * 0.12;
    bodyTiltGroup.add(bPillar);
  }

  // Windshield Wipers & Flush Door Handles
  const wiperGeo = getCachedGeo(`wiper:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.32, 0.025, 0.035));
  const wiperL = new THREE.Mesh(wiperGeo, sharedDarkTrimMat);
  wiperL.position.set(-dim.width * 0.16, cabBaseY + 0.04, cabFrontEdge + 0.14);
  wiperL.rotation.z = 0.06;
  const wiperR = new THREE.Mesh(wiperGeo, sharedDarkTrimMat);
  wiperR.position.set(dim.width * 0.16, cabBaseY + 0.04, cabFrontEdge + 0.14);
  wiperR.rotation.z = 0.06;
  bodyTiltGroup.add(wiperL, wiperR);

  const handleGeo = getCachedGeo('doorHandle', () => new THREE.BoxGeometry(0.045, 0.04, 0.22));
  for (const sx of [-1, 1]) {
    const handle = new THREE.Mesh(handleGeo, car.tier >= 5 ? sharedDarkTrimMat : sharedChromeMat);
    handle.position.set(sx * (dim.width * 0.475), dim.clearance + dim.bodyHeight * 0.72, dim.cabinShiftZ - 0.1);
    bodyTiltGroup.add(handle);
  }

  // Roof + Panoramic Sunroof + Shark-fin Antenna
  const roofY = cabBaseY + dim.cabinHeight - 0.01;
  const roofGeo = getCachedGeo(`roof:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.66, 0.055, dim.length * dim.cabinLengthRatio * 0.45));
  const roofMesh = new THREE.Mesh(roofGeo, paintMat);
  roofMesh.position.set(0, roofY, dim.cabinShiftZ - 0.05);
  bodyTiltGroup.add(roofMesh);

  if (car.tier >= 3 && !dim.isTruck) {
    const sunroofGeo = getCachedGeo(`sunroof:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.46, 0.062, dim.length * dim.cabinLengthRatio * 0.26));
    const sunroof = new THREE.Mesh(sunroofGeo, sharedGlassMat);
    sunroof.position.set(0, roofY + 0.004, dim.cabinShiftZ - 0.02);
    bodyTiltGroup.add(sunroof);
  }

  const finGeo = getCachedGeo('roofFin', () => new THREE.BoxGeometry(0.035, 0.08, 0.16));
  const fin = new THREE.Mesh(finGeo, accentMat);
  fin.position.set(0, roofY + 0.05, dim.cabinShiftZ - dim.length * dim.cabinLengthRatio * 0.2);
  bodyTiltGroup.add(fin);

  // Truck cargo bed liner + roll bar
  if (dim.isTruck) {
    const bedGeo = getCachedGeo(`truckBed:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.78, 0.18, dim.length * 0.38));
    const bed = new THREE.Mesh(bedGeo, sharedDarkTrimMat);
    bed.position.set(0, cabBaseY, -dim.length * 0.25);
    bodyTiltGroup.add(bed);

    const rollGeo = getCachedGeo(`truckRoll:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.78, 0.42, 0.14));
    const rollBar = new THREE.Mesh(rollGeo, accentMat);
    rollBar.position.set(0, dim.clearance + dim.bodyHeight + 0.2, -dim.length * 0.08);
    bodyTiltGroup.add(rollBar);
  }

  const frontZ = dim.length / 2;
  const rearZ = -dim.length / 2;

  // Front Grille + Bumper Intake + License Plate
  const grilleGeo = getCachedGeo(`grille:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.62, dim.bodyHeight * 0.32, 0.08));
  const grille = new THREE.Mesh(grilleGeo, sharedDarkTrimMat);
  grille.position.set(0, dim.clearance + dim.bodyHeight * 0.32, frontZ + 0.02);
  bodyTiltGroup.add(grille);

  const plateGeo = getCachedGeo('plate', () => new THREE.BoxGeometry(0.36, 0.1, 0.03));
  const frontPlate = new THREE.Mesh(plateGeo, sharedPlateMat);
  frontPlate.position.set(0, dim.clearance + dim.bodyHeight * 0.22, frontZ + 0.06);
  bodyTiltGroup.add(frontPlate);

  // Headlights + LED DRL Brow + Recessed Projector Housing
  const hlHousingGeo = getCachedGeo(`hlH:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.24, 0.115, 0.06));
  const hlGeo = getCachedGeo(`hl:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.2, 0.065, 0.075));
  const drlGeo = getCachedGeo(`drl:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.23, 0.025, 0.08));
  for (const sx of [-1, 1]) {
    const housing = new THREE.Mesh(hlHousingGeo, sharedDarkTrimMat);
    housing.position.set(sx * dim.width * 0.32, dim.clearance + dim.bodyHeight * 0.56, frontZ - 0.005);
    const hl = new THREE.Mesh(hlGeo, sharedHeadlightMat);
    hl.position.set(sx * dim.width * 0.32, dim.clearance + dim.bodyHeight * 0.55, frontZ + 0.012);
    const drl = new THREE.Mesh(drlGeo, sharedHeadlightMat);
    drl.position.set(sx * dim.width * 0.32, dim.clearance + dim.bodyHeight * 0.62, frontZ + 0.015);
    bodyTiltGroup.add(housing, hl, drl);
  }

  if (car.tier >= 4) {
    const hoodVentGeo = getCachedGeo(`hoodVent:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.18, 0.035, 0.36));
    const ventL = new THREE.Mesh(hoodVentGeo, sharedDarkTrimMat);
    ventL.position.set(-dim.width * 0.2, dim.clearance + dim.bodyHeight * 0.92, frontZ - dim.length * 0.22);
    const ventR = new THREE.Mesh(hoodVentGeo, sharedDarkTrimMat);
    ventR.position.set(dim.width * 0.2, dim.clearance + dim.bodyHeight * 0.92, frontZ - dim.length * 0.22);
    bodyTiltGroup.add(ventL, ventR);
  }

  // Night Headlight Floor Glow / Light Cones (toggled on at dusk/night)
  const nightBeamsGroup = new THREE.Group();
  if (!sharedBeamMat) {
    sharedBeamMat = markShared(
      new THREE.MeshBasicMaterial({
        map: getHeadlightPoolTexture(),
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
  }
  const beamPlaneGeo = getCachedGeo(`beam:${styleKey}`, () => {
    const g = new THREE.PlaneGeometry(dim.width * 1.4, 9.5);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const beamFloor = new THREE.Mesh(beamPlaneGeo, sharedBeamMat);
  beamFloor.position.set(0, 0.05, frontZ + 4.8);
  nightBeamsGroup.add(beamFloor);
  nightBeamsGroup.visible = false;
  group.add(nightBeamsGroup);

  // Rear Taillights + Rear Diffuser Strakes + Chrome Exhaust Pipes + Rear Plate
  if (car.tier >= 5) {
    const tlBarGeo = getCachedGeo(`tlBar:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.84, 0.075, 0.06));
    const tlBar = new THREE.Mesh(tlBarGeo, brakeLightMat);
    tlBar.position.set(0, dim.clearance + dim.bodyHeight * 0.62, rearZ - 0.02);
    bodyTiltGroup.add(tlBar);
  } else {
    const tlGeo = getCachedGeo(`tl:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.24, 0.1, 0.06));
    const tlL = new THREE.Mesh(tlGeo, brakeLightMat);
    tlL.position.set(-dim.width * 0.32, dim.clearance + dim.bodyHeight * 0.6, rearZ - 0.02);
    const tlR = new THREE.Mesh(tlGeo, brakeLightMat);
    tlR.position.set(dim.width * 0.32, dim.clearance + dim.bodyHeight * 0.6, rearZ - 0.02);
    bodyTiltGroup.add(tlL, tlR);
  }

  const diffuserGeo = getCachedGeo(`diff:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.72, 0.12, 0.12));
  const diffuser = new THREE.Mesh(diffuserGeo, sharedDarkTrimMat);
  diffuser.position.set(0, dim.clearance + 0.05, rearZ - 0.02);
  bodyTiltGroup.add(diffuser);

  const strakeGeo = getCachedGeo('strake', () => new THREE.BoxGeometry(0.03, 0.14, 0.16));
  for (const fx of [-dim.width * 0.24, -dim.width * 0.08, dim.width * 0.08, dim.width * 0.24]) {
    const strake = new THREE.Mesh(strakeGeo, sharedDarkTrimMat);
    strake.position.set(fx, dim.clearance + 0.04, rearZ - 0.06);
    bodyTiltGroup.add(strake);
  }

  const rearPlate = new THREE.Mesh(plateGeo, sharedPlateMat);
  rearPlate.position.set(0, dim.clearance + dim.bodyHeight * 0.4, rearZ - 0.04);
  bodyTiltGroup.add(rearPlate);

  // Metallic Exhaust Pipes + Nitro Flame Group
  const nitroFlamesGroup = new THREE.Group();
  const pipeGeo = getCachedGeo('pipe', () => {
    const g = new THREE.CylinderGeometry(0.055, 0.06, 0.16, 10);
    g.rotateX(Math.PI / 2);
    return g;
  });
  const flameGeo = getCachedGeo('flame', () => {
    const g = new THREE.ConeGeometry(0.085, 0.72, 10);
    g.rotateX(-Math.PI / 2);
    return g;
  });

  const exhaustXs =
    car.tier >= 5
      ? [-dim.width * 0.26, -dim.width * 0.16, dim.width * 0.16, dim.width * 0.26]
      : [-dim.width * 0.24, dim.width * 0.24];

  for (const ex of exhaustXs) {
    const pipe = new THREE.Mesh(pipeGeo, sharedChromeMat);
    pipe.position.set(ex, dim.clearance + 0.07, rearZ - 0.08);
    bodyTiltGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, sharedFlameMat);
    flame.position.set(ex, dim.clearance + 0.07, rearZ - 0.48);
    nitroFlamesGroup.add(flame);
  }
  nitroFlamesGroup.visible = false;
  bodyTiltGroup.add(nitroFlamesGroup);

  // Side Mirrors
  const mirrorGeo = getCachedGeo('mirror', () => new THREE.BoxGeometry(0.18, 0.085, 0.12));
  const mirrorL = new THREE.Mesh(mirrorGeo, accentMat);
  mirrorL.position.set(-dim.width * 0.5 - 0.04, dim.clearance + dim.bodyHeight + 0.06, dim.cabinShiftZ + dim.length * 0.15);
  const mirrorR = new THREE.Mesh(mirrorGeo, accentMat);
  mirrorR.position.set(dim.width * 0.5 + 0.04, dim.clearance + dim.bodyHeight + 0.06, dim.cabinShiftZ + dim.length * 0.15);
  bodyTiltGroup.add(mirrorL, mirrorR);

  if (dim.hasSplitters) {
    const splitterGeo = getCachedGeo(`splitter:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 1.04, 0.05, 0.28));
    const splitter = new THREE.Mesh(splitterGeo, accentMat);
    splitter.position.set(0, dim.clearance + 0.01, frontZ - 0.04);
    bodyTiltGroup.add(splitter);
  }

  if (dim.hasWing) {
    const wingY = dim.clearance + dim.bodyHeight + (car.bodyStyle === 'hypercar' || car.bodyStyle === 'legendary' ? 0.34 : 0.22);
    const wingGeo = getCachedGeo(`wing:${styleKey}`, () => new THREE.BoxGeometry(dim.width * 0.96, 0.045, 0.28));
    const wingBlade = new THREE.Mesh(wingGeo, accentMat);
    wingBlade.position.set(0, wingY, rearZ + 0.18);
    wingBlade.rotation.x = 0.08;
    wingBlade.castShadow = castShadow;
    bodyTiltGroup.add(wingBlade);

    // Wing endplates
    const endPlateGeo = getCachedGeo('wingEnd', () => new THREE.BoxGeometry(0.04, 0.18, 0.32));
    const endL = new THREE.Mesh(endPlateGeo, sharedDarkTrimMat);
    endL.position.set(-dim.width * 0.48, wingY - 0.02, rearZ + 0.18);
    const endR = new THREE.Mesh(endPlateGeo, sharedDarkTrimMat);
    endR.position.set(dim.width * 0.48, wingY - 0.02, rearZ + 0.18);
    bodyTiltGroup.add(endL, endR);

    const strutH = wingY - (dim.clearance + dim.bodyHeight * 0.9);
    const strutGeo = getCachedGeo(`wingStrut:${styleKey}`, () => new THREE.BoxGeometry(0.05, strutH, 0.16));
    const strutL = new THREE.Mesh(strutGeo, sharedDarkTrimMat);
    strutL.position.set(-dim.width * 0.28, (wingY + dim.clearance + dim.bodyHeight * 0.9) / 2, rearZ + 0.18);
    const strutR = new THREE.Mesh(strutGeo, sharedDarkTrimMat);
    strutR.position.set(dim.width * 0.28, (wingY + dim.clearance + dim.bodyHeight * 0.9) / 2, rearZ + 0.18);
    bodyTiltGroup.add(strutL, strutR);
  }

  if (dim.hasScoop) {
    const scoopGeo = getCachedGeo('scoop', () => new THREE.BoxGeometry(0.28, 0.11, 0.55));
    const scoop = new THREE.Mesh(scoopGeo, accentMat);
    scoop.position.set(0, roofY + 0.04, dim.cabinShiftZ - 0.15);
    bodyTiltGroup.add(scoop);
  }

  if (neonHex) {
    const glowMat = getCachedStdMat(`neon:${neonHex.toLowerCase()}`, () =>
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(neonHex),
        emissive: new THREE.Color(neonHex),
        emissiveIntensity: 2.3,
        roughness: 0.2,
      }),
    );
    const stripGeo = getCachedGeo(`neonStrip:${styleKey}`, () => new THREE.BoxGeometry(0.05, 0.035, dim.length * 0.62));
    const stripL = new THREE.Mesh(stripGeo, glowMat);
    stripL.position.set(-dim.width * 0.48, dim.clearance + 0.015, 0);
    const stripR = new THREE.Mesh(stripGeo, glowMat);
    stripR.position.set(dim.width * 0.48, dim.clearance + 0.015, 0);
    bodyTiltGroup.add(stripL, stripR);
  }

  // Wheel Wells, Fender Flares & 5-Spoke Alloy Wheels with Brake Calipers
  const axleFrontZ = dim.length * 0.31;
  const axleRearZ = -dim.length * 0.31;
  const wheelOffsetX = dim.width * 0.47;
  const caliperColor = car.tier >= 6 ? 0xf59e0b : 0xdc2626;

  const wheels: THREE.Group[] = [];
  const frontWheelSteerPivots: THREE.Group[] = [];

  const wheelDefs: { x: number; y: number; z: number; front: boolean; side: -1 | 1 }[] = [
    { x: -wheelOffsetX, y: dim.wheelRadius, z: axleFrontZ, front: true, side: -1 },
    { x: wheelOffsetX, y: dim.wheelRadius, z: axleFrontZ, front: true, side: 1 },
    { x: -wheelOffsetX, y: dim.wheelRadius, z: axleRearZ, front: false, side: -1 },
    { x: wheelOffsetX, y: dim.wheelRadius, z: axleRearZ, front: false, side: 1 },
  ];

  const wellBackingGeo = getCachedGeo(`well:${styleKey}`, () => {
    const g = new THREE.CylinderGeometry(dim.wheelRadius * 1.12, dim.wheelRadius * 1.12, dim.wheelWidth * 1.05, 14, 1, false, 0, Math.PI);
    g.rotateZ(Math.PI / 2);
    g.rotateX(Math.PI / 2);
    return g;
  });

  for (const wd of wheelDefs) {
    // Dark inner fender well attached to body
    const well = new THREE.Mesh(wellBackingGeo, sharedWheelWellMat);
    well.position.set(wd.x * 0.88, wd.y + 0.04, wd.z);
    bodyTiltGroup.add(well);

    const wheel = createWheel(dim.wheelRadius, dim.wheelWidth, rimHex, caliperColor, wd.side, castShadow);
    wheels.push(wheel);
    if (wd.front) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wd.x, wd.y, wd.z);
      steerPivot.add(wheel);
      group.add(steerPivot);
      frontWheelSteerPivots.push(steerPivot);
    } else {
      wheel.position.set(wd.x, wd.y, wd.z);
      group.add(wheel);
    }
  }

  return {
    group,
    bodyTiltGroup,
    wheels,
    frontWheelSteerPivots,
    wheelRadius: dim.wheelRadius,
    brakeLightMat,
    nightBeamsGroup,
    nitroFlamesGroup,
  };
}

export function buildCarMesh(
  car: CarModel,
  customColor?: string,
  custom?: CarCustomization,
  options?: BuildCarOptions,
): THREE.Group {
  return buildCarRig(car, customColor, custom, options).group;
}
