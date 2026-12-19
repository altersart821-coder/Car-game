import * as THREE from 'three';
import {
  BRIDGE_BOUNDS,
  DEALERSHIP_POS,
  groundHeightAt,
  OCEAN_SOUTH_Z,
  TUNING_SHOP_POS,
  TUNNEL_BOUNDS,
  WATER_Z_END,
} from '../shared/cityLayout.ts';
import {
  createAsphaltBumpTexture,
  createAsphaltTexture,
  createGrassTexture,
  createPlazaTileTexture,
  createSandTexture,
  createSignboardTexture,
  createSkyscraperFacadeTexture,
  createWaterNormalTexture,
} from './textures.ts';

export interface WorldBoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface PropertyVisualEntry {
  propertyId: string;
  ringMat: THREE.MeshBasicMaterial;
  signMesh: THREE.Mesh;
  signTex: THREE.CanvasTexture;
}

export interface CityWorldRefs {
  towerMat: THREE.MeshStandardMaterial;
  lampBulbMat: THREE.MeshStandardMaterial;
  oceanMat: THREE.MeshPhysicalMaterial;
  waterNormalTex: THREE.CanvasTexture;
  roadMats: THREE.MeshStandardMaterial[];
  beaconMat: THREE.MeshStandardMaterial;
  plazaSculpture: THREE.Group;
  airportRadar: THREE.Group;
  colliders: WorldBoxCollider[];
  propertyVisuals: Map<string, PropertyVisualEntry>;
  updatePropertiesOwnership: (selfOwned: string[], publicOwners: Map<string, string>) => void;
}

function createSculptedMountainMesh(
  width: number,
  depth: number,
  peakHeight: number,
  seedOffset: number,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth, 26, 16);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cRock = new THREE.Color(0x788496);
  const cAlpine = new THREE.Color(0x3a8c44);
  const cPeak = new THREE.Color(0xcbd5e1);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const nx = (x / (width * 0.5));
    const nz = (z / (depth * 0.5));
    const edgeFalloff = Math.max(0, 1 - nx * nx * 0.88) * Math.max(0, 1 - nz * nz * 0.92);

    const ridge =
      Math.sin((x + seedOffset) * 0.055) * 0.45 +
      Math.cos((z - seedOffset) * 0.085) * 0.35 +
      Math.sin((x + z) * 0.12) * 0.2;
    const h = Math.max(0, (0.55 + ridge * 0.45) * peakHeight * edgeFalloff);
    pos.setY(i, h);

    if (h > peakHeight * 0.65) {
      tmp.copy(cRock).lerp(cPeak, (h - peakHeight * 0.65) / (peakHeight * 0.35));
    } else if (h > 4) {
      tmp.copy(cAlpine).lerp(cRock, h / (peakHeight * 0.65));
    } else {
      tmp.copy(cAlpine);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildMassiveCityWorld(scene: THREE.Scene, maxAniso: number): CityWorldRefs {
  const colliders: WorldBoxCollider[] = [];
  const propertyVisuals = new Map<string, PropertyVisualEntry>();
  const roadMats: THREE.MeshStandardMaterial[] = [];

  const pushBoxCollider = (cx: number, cz: number, w: number, d: number, pad = 0.4) => {
    colliders.push({
      minX: cx - w / 2 - pad,
      maxX: cx + w / 2 + pad,
      minZ: cz - d / 2 - pad,
      maxZ: cz + d / 2 + pad,
    });
  };

  // Procedural Surface Textures
  const grassTex = createGrassTexture(maxAniso);
  grassTex.repeat.set(96, 60);
  const parkGrassTex = grassTex.clone();
  parkGrassTex.repeat.set(8, 7);
  parkGrassTex.needsUpdate = true;
  const suburbGrassTex = grassTex.clone();
  suburbGrassTex.repeat.set(14, 24);
  suburbGrassTex.needsUpdate = true;

  const sandTex = createSandTexture(maxAniso);
  sandTex.repeat.set(130, 3);
  const islandSandTex = sandTex.clone();
  islandSandTex.repeat.set(16, 6);
  islandSandTex.needsUpdate = true;

  const asphaltBumpTex = createAsphaltBumpTexture(maxAniso);
  const waterNormalTex = createWaterNormalTexture(maxAniso);
  waterNormalTex.repeat.set(96, 40);

  // 1. Vast Expanded Climbable Heightmapped Terrain, Coastal Sand & Ripple-Mapped Ocean
  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
  });

  // Mainland terrain (-2100 to +300 Z, -2050 to +2050 X) matching groundHeightAt(x, z) seamlessly
  const mainlandGeo = new THREE.PlaneGeometry(4100, 2400, 128, 92);
  mainlandGeo.rotateX(-Math.PI / 2);
  const mlPos = mainlandGeo.attributes.position as THREE.BufferAttribute;
  const mlColors = new Float32Array(mlPos.count * 3);
  const cGrass = new THREE.Color(0x4cb656);
  const cSlope = new THREE.Color(0x68c44e);
  const cRock = new THREE.Color(0x94a3b8);
  const cPeak = new THREE.Color(0xe2e8f0);
  const cTmp = new THREE.Color();

  for (let i = 0; i < mlPos.count; i++) {
    const wx = mlPos.getX(i);
    const wz = mlPos.getZ(i) - 900;
    const h = groundHeightAt(wx, wz);
    mlPos.setY(i, h);
    if (h <= 0.1) {
      cTmp.copy(cGrass);
    } else if (h < 14) {
      cTmp.copy(cGrass).lerp(cSlope, h / 14);
    } else if (h < 28) {
      cTmp.copy(cSlope).lerp(cRock, (h - 14) / 14);
    } else {
      cTmp.copy(cRock).lerp(cPeak, Math.min(1, (h - 28) / 18));
    }
    mlColors[i * 3] = cTmp.r;
    mlColors[i * 3 + 1] = cTmp.g;
    mlColors[i * 3 + 2] = cTmp.b;
  }
  mainlandGeo.setAttribute('color', new THREE.BufferAttribute(mlColors, 3));
  mainlandGeo.computeVertexNormals();

  const mainland = new THREE.Mesh(mainlandGeo, terrainMat);
  mainland.position.set(0, 0, -900);
  mainland.receiveShadow = true;
  scene.add(mainland);

  // Coastal Golden Beach Strip
  const beach = new THREE.Mesh(
    new THREE.PlaneGeometry(3900, 48),
    new THREE.MeshStandardMaterial({ map: sandTex, roughness: 0.88, metalness: 0.02 }),
  );
  beach.rotation.x = -Math.PI / 2;
  beach.position.set(0, 0.015, 282);
  beach.receiveShadow = true;
  scene.add(beach);

  // Harbor Resort Island (z = 385..510, x = -190..190)
  const island = new THREE.Mesh(
    new THREE.BoxGeometry(380, 0.4, 128),
    new THREE.MeshStandardMaterial({ map: parkGrassTex, color: 0x52b758, roughness: 0.84 }),
  );
  island.position.set(0, -0.1, (WATER_Z_END + OCEAN_SOUTH_Z) / 2);
  island.receiveShadow = true;
  scene.add(island);

  // Island Beach Perimeter
  const islandBeach = new THREE.Mesh(
    new THREE.BoxGeometry(394, 0.2, 140),
    new THREE.MeshStandardMaterial({ map: islandSandTex, roughness: 0.9 }),
  );
  islandBeach.position.set(0, -0.14, (WATER_Z_END + OCEAN_SOUTH_Z) / 2);
  islandBeach.receiveShadow = true;
  scene.add(islandBeach);

  // Vibrant Tropical Turquoise Ocean Surface with animated normal ripples
  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.26,
    normalMap: waterNormalTex,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.1,
    metalness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(4600, 1900), oceanMat);
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(0, -0.45, 1200);
  scene.add(ocean);

  // West Residential Grass District & Park Turf
  const suburbTurf = new THREE.Mesh(
    new THREE.PlaneGeometry(250, 420),
    new THREE.MeshStandardMaterial({ map: suburbGrassTex, color: 0x4fb356, roughness: 0.88 }),
  );
  suburbTurf.rotation.x = -Math.PI / 2;
  suburbTurf.position.set(-345, 0.012, 10);
  suburbTurf.receiveShadow = true;
  scene.add(suburbTurf);

  const centralPark = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 86),
    new THREE.MeshStandardMaterial({ map: parkGrassTex, color: 0x52bd59, roughness: 0.86 }),
  );
  centralPark.rotation.x = -Math.PI / 2;
  centralPark.position.set(0, 0.02, 168);
  centralPark.receiveShadow = true;
  scene.add(centralPark);

  // Central Sunlit Travertine Plaza Deck (around Dealership, Tuning Shop & Showrooms)
  const plazaTex = createPlazaTileTexture(maxAniso);
  plazaTex.repeat.set(24, 26);
  const plaza = new THREE.Mesh(
    new THREE.PlaneGeometry(230, 235),
    new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.62, metalness: 0.1 }),
  );
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.set(0, 0.025, 20);
  plaza.receiveShadow = true;
  scene.add(plaza);

  // 2. Massive Open-World Road Network (with asphalt bump texture & dynamic rain wetness)
  const addRoad = (x: number, z: number, width: number, length: number, horizontal = false, y = 0.045) => {
    const tex = createAsphaltTexture(maxAniso);
    const rx = Math.max(1, Math.round(width / 12));
    const ry = Math.max(1, Math.round(length / 16));
    tex.repeat.set(rx, ry);

    const bump = asphaltBumpTex.clone();
    bump.repeat.set(rx * 2, ry * 2);
    bump.needsUpdate = true;

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      bumpMap: bump,
      bumpScale: 0.03,
      roughness: 0.78,
      metalness: 0.05,
    });
    roadMats.push(mat);

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), mat);
    mesh.rotation.x = -Math.PI / 2;
    if (horizontal) mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };

  // North-South Avenues & Highways (widened spacing for expandable showrooms & huge player field)
  for (const rx of [-16, 16]) {
    addRoad(rx, 24, 11, 260, false, 0.04);
  }
  for (const rx of [-60, 60]) {
    addRoad(rx, 64, 11, 340, false, 0.042); // Extends cleanly past Harbor W1/W2 & E1/E2 to Coastal Highway
  }
  addRoad(0, -135, 14, 420, false, 0.048); // Grand North Spine through Tunnel (-345)
  addRoad(0, -1100, 16, 1440, false, 0.048); // Expanded Grand North Highway across North Showroom Estates
  // North Showroom Estate Paved N-S Avenues connecting rows & parking bays
  for (const col of [0, 1, 2, 3, 4]) {
    const ax = 34 + col * 64;
    addRoad(-ax, -700, 11, 480, false, 0.043);
    addRoad(ax, -700, 11, 480, false, 0.043);
  }
  addRoad(0, 175, 14, 175, false, 0.048); // Harbor Bridge approach
  addRoad(0, 455, 14, 95, false, 0.11); // Resort Island spine
  addRoad(-220, -320, 16, 1160, false, 0.048); // West Ring Highway extended north
  addRoad(220, -320, 16, 1160, false, 0.048); // East Ring Highway extended north
  addRoad(-680, -450, 16, 1400, false, 0.048); // Outer West Grand Parkway
  addRoad(680, -450, 16, 1400, false, 0.048); // Outer East Grand Parkway
  addRoad(-355, 10, 12, 420, false, 0.042); // Suburb Main Street
  addRoad(335, -30, 14, 420, false, 0.046); // Airport Access Boulevard

  // East-West Highways & Streets
  addRoad(0, -260, 16, 2600, true, 0.052); // North Cross-City Freeway across expanded field
  for (const estateZ of [-461, -519, -577, -635, -693, -751, -809, -920]) {
    addRoad(0, estateZ, 12, 2900, true, 0.046); // North Showroom Estate boulevards
  }
  addRoad(0, -108, 14, 520, true, 0.05); // Downtown Boulevard
  addRoad(0, -34, 12, 460, true, 0.05); // Dealership / Motor Mile Ave
  addRoad(0, 116, 12, 1100, true, 0.05); // South Commercial Blvd
  addRoad(0, 225, 15, 2400, true, 0.052); // Coastal Oceanfront Highway
  addRoad(0, 445, 12, 310, true, 0.115); // Resort Island Boulevard

  // Pre-laid Sidewalk Curbs & Visitor Parking Aprons for Motor Mile + North Showroom Estates
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72, metalness: 0.08 });
  const bayLineMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const bayCoords: [number, number][] = [];
  for (const bx of [-24, 24, -72, 72]) {
    for (const bz of [-12, 22, 56, 90, 156, 192]) {
      if ((bx === -24 || bx === 24) && bz > 100) continue;
      bayCoords.push([bx, bz]);
    }
  }
  for (let row = 0; row < 5; row++) {
    const rz = -490 - row * 58;
    for (let col = 0; col < 4; col++) {
      const rx = 66 + col * 64;
      bayCoords.push([-rx + 21, rz], [rx - 21, rz]);
    }
  }
  const apronGeo = new THREE.BoxGeometry(5.5, 0.055, 22);
  const apronInst = new THREE.InstancedMesh(apronGeo, curbMat, bayCoords.length);
  const bayStripeGeo = new THREE.PlaneGeometry(3.2, 0.18);
  bayStripeGeo.rotateX(-Math.PI / 2);
  const bayStripes = new THREE.InstancedMesh(bayStripeGeo, bayLineMat, bayCoords.length * 4);
  const bayDummy = new THREE.Object3D();
  bayCoords.forEach(([bx, bz], i) => {
    bayDummy.position.set(bx, 0.028, bz);
    bayDummy.rotation.set(0, 0, 0);
    bayDummy.scale.setScalar(1);
    bayDummy.updateMatrix();
    apronInst.setMatrixAt(i, bayDummy.matrix);
    for (let k = 0; k < 4; k++) {
      bayDummy.position.set(bx, 0.06, bz - 7.5 + k * 5);
      bayDummy.updateMatrix();
      bayStripes.setMatrixAt(i * 4 + k, bayDummy.matrix);
    }
  });
  apronInst.computeBoundingSphere();
  bayStripes.computeBoundingSphere();
  scene.add(apronInst, bayStripes);

  // Zebra Crosswalks at key intersections (InstancedMesh)
  const crosswalkCenters: { x: number; z: number; horiz: boolean }[] = [
    { x: 0, z: -116, horiz: false },
    { x: 0, z: -100, horiz: false },
    { x: -10, z: -108, horiz: true },
    { x: 10, z: -108, horiz: true },
    { x: 0, z: -42, horiz: false },
    { x: 0, z: -26, horiz: false },
    { x: -10, z: -34, horiz: true },
    { x: 10, z: -34, horiz: true },
    { x: 0, z: 108, horiz: false },
    { x: 0, z: 124, horiz: false },
    { x: -16, z: -26, horiz: false },
    { x: 16, z: -26, horiz: false },
  ];
  const cwBarGeo = new THREE.PlaneGeometry(0.75, 3.2);
  cwBarGeo.rotateX(-Math.PI / 2);
  const cwBarMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });
  const cwBars = new THREE.InstancedMesh(cwBarGeo, cwBarMat, crosswalkCenters.length * 6);
  const dummy = new THREE.Object3D();
  let cwIdx = 0;
  for (const cw of crosswalkCenters) {
    for (let s = 0; s < 6; s++) {
      const offset = (s - 2.5) * 1.55;
      if (cw.horiz) {
        dummy.position.set(cw.x, 0.058, cw.z + offset);
        dummy.rotation.set(0, Math.PI / 2, 0);
      } else {
        dummy.position.set(cw.x + offset, 0.058, cw.z);
        dummy.rotation.set(0, 0, 0);
      }
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      cwBars.setMatrixAt(cwIdx++, dummy.matrix);
    }
  }
  cwBars.computeBoundingSphere();
  scene.add(cwBars);

  // Traffic Light Gantries at downtown & commercial intersections
  const signalCoords: { x: number; z: number; rotY: number }[] = [
    { x: -9.5, z: -116, rotY: 0 },
    { x: 9.5, z: -100, rotY: Math.PI },
    { x: -9.5, z: -42, rotY: 0 },
    { x: 9.5, z: -26, rotY: Math.PI },
    { x: -9.5, z: 108, rotY: 0 },
    { x: 9.5, z: 124, rotY: Math.PI },
    { x: -210, z: -116, rotY: 0 },
    { x: 210, z: -100, rotY: Math.PI },
  ];
  const sigPoleGeo = new THREE.CylinderGeometry(0.14, 0.18, 6.2, 8);
  sigPoleGeo.translate(0, 3.1, 0);
  const sigMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.72, roughness: 0.3 });
  const sigPoles = new THREE.InstancedMesh(sigPoleGeo, sigMat, signalCoords.length);

  const sigArmGeo = new THREE.BoxGeometry(4.2, 0.22, 0.22);
  sigArmGeo.translate(2.0, 5.9, 0);
  const sigArms = new THREE.InstancedMesh(sigArmGeo, sigMat, signalCoords.length);

  const sigGreenMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 2.0 });
  const sigBulbGeo = new THREE.BoxGeometry(1.1, 0.42, 0.34);
  sigBulbGeo.translate(3.0, 5.75, 0);
  const sigBulbs = new THREE.InstancedMesh(sigBulbGeo, sigGreenMat, signalCoords.length);

  signalCoords.forEach((sc, i) => {
    dummy.position.set(sc.x, 0, sc.z);
    dummy.rotation.set(0, sc.rotY, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    sigPoles.setMatrixAt(i, dummy.matrix);
    sigArms.setMatrixAt(i, dummy.matrix);
    sigBulbs.setMatrixAt(i, dummy.matrix);
  });
  sigPoles.computeBoundingSphere();
  sigArms.computeBoundingSphere();
  sigBulbs.computeBoundingSphere();
  scene.add(sigPoles, sigArms, sigBulbs);

  // 3. Grand Harbor Suspension Bridge (x = -11..11, z = 252..412)
  const bridgeGroup = new THREE.Group();
  const bridgeSegs = 28;
  const segLen = (BRIDGE_BOUNDS.zEnd - BRIDGE_BOUNDS.zStart) / bridgeSegs;
  const bridgeDeckMat = new THREE.MeshStandardMaterial({
    color: 0x222936,
    bumpMap: asphaltBumpTex,
    bumpScale: 0.03,
    roughness: 0.76,
    metalness: 0.16,
  });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.78, roughness: 0.28 });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.85,
    metalness: 0.8,
    roughness: 0.2,
  });

  for (let i = 0; i < bridgeSegs; i++) {
    const z0 = BRIDGE_BOUNDS.zStart + i * segLen;
    const z1 = z0 + segLen;
    const zMid = (z0 + z1) / 2;
    const y0 = groundHeightAt(0, z0);
    const y1 = groundHeightAt(0, z1);
    const yMid = (y0 + y1) / 2;
    const slopeAngle = Math.atan2(y1 - y0, segLen);
    const actualLen = Math.hypot(segLen, y1 - y0) + 0.15;

    const seg = new THREE.Mesh(new THREE.BoxGeometry(20, 0.65, actualLen), bridgeDeckMat);
    seg.position.set(0, yMid - 0.3, zMid);
    seg.rotation.x = -slopeAngle;
    seg.receiveShadow = true;
    bridgeGroup.add(seg);

    for (const side of [-9.6, 9.6]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, actualLen), railMat);
      rail.position.set(side, yMid + 0.55, zMid);
      rail.rotation.x = -slopeAngle;
      bridgeGroup.add(rail);
    }
  }

  // Twin Suspension Bridge Pylons + Stay Cables + Pier Foundations
  for (const tz of [302, 362]) {
    for (const tx of [-9.8, 9.8]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.6, 36, 1.8), railMat);
      pylon.position.set(tx, 17, tz);
      pylon.castShadow = true;
      bridgeGroup.add(pylon);
    }
    const pierBase = new THREE.Mesh(
      new THREE.BoxGeometry(23, 3.2, 5.2),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 }),
    );
    pierBase.position.set(0, 0.4, tz);
    bridgeGroup.add(pierBase);

    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(21.5, 1.6, 1.6), railMat);
    crossBeam.position.set(0, 31, tz);
    bridgeGroup.add(crossBeam);

    for (const dz of [-34, -22, -10, 10, 22, 34]) {
      const targetZ = tz + dz;
      const targetY = groundHeightAt(0, targetZ) + 0.4;
      const topY = 33;
      for (const tx of [-9.6, 9.6]) {
        const len = Math.hypot(dz, topY - targetY);
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, len, 6), cableMat);
        cable.position.set(tx, (topY + targetY) / 2, (tz + targetZ) / 2);
        cable.rotation.x = Math.atan2(dz, topY - targetY);
        bridgeGroup.add(cable);
      }
    }
  }
  scene.add(bridgeGroup);

  // 4. Climbable North Sahyadri Mountain Tunnel & Mumbai Landmarks
  const tunnelCenterZ = (TUNNEL_BOUNDS.zStart + TUNNEL_BOUNDS.zEnd) / 2;

  // Keep mountain slopes 100% climbable; only guard the highway tunnel side walls
  pushBoxCollider(-12.2, tunnelCenterZ, 2.8, 102, 0.2);
  pushBoxCollider(12.2, tunnelCenterZ, 2.8, 102, 0.2);

  // Sculpted Ridge Cap bridging cleanly over the tunnel vault
  const mountainCap = createSculptedMountainMesh(34, 106, 22, 3.1);
  mountainCap.position.set(0, 11.8, tunnelCenterZ);
  scene.add(mountainCap);

  // Concrete Arched Tunnel Barrel & Retaining Portals
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85, metalness: 0.08 });
  const tunnelVaultGeo = new THREE.CylinderGeometry(11.4, 11.4, 102, 20, 1, true, 0, Math.PI);
  tunnelVaultGeo.rotateZ(Math.PI / 2);
  tunnelVaultGeo.rotateY(Math.PI / 2);
  const tunnelVault = new THREE.Mesh(
    tunnelVaultGeo,
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, side: THREE.DoubleSide }),
  );
  tunnelVault.position.set(0, 1.8, tunnelCenterZ);
  scene.add(tunnelVault);

  for (const portalZ of [TUNNEL_BOUNDS.zStart, TUNNEL_BOUNDS.zEnd]) {
    const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(24, 13.5, 2.2), concreteMat);
    portalFrame.scale.set(0.14, 1, 1);
    portalFrame.position.set(-10.5, 6.75, portalZ);
    scene.add(portalFrame);

    const portalR = portalFrame.clone();
    portalR.position.set(10.5, 6.75, portalZ);
    scene.add(portalR);

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(24, 3.8, 2.5), concreteMat);
    lintel.position.set(0, 11.4, portalZ);
    scene.add(lintel);
  }

  // Interstate Overhead Highway Gantry Sign before South Tunnel Mouth
  const gantrySignTex = createSignboardTexture('SAHYADRI EXPRESS TUNNEL', 'BKC DOWNTOWN · HIGHLAND PEAKS', '#10b981');
  const gantryBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(13.5, 2.9),
    new THREE.MeshBasicMaterial({ map: gantrySignTex }),
  );
  gantryBoard.position.set(0, 11.4, TUNNEL_BOUNDS.zEnd + 1.35);
  scene.add(gantryBoard);

  // Bandra-Worli Sea Link Overhead Pylon Sign at z=262
  const seaLinkTex = createSignboardTexture('BANDRA-WORLI SEA LINK', 'HARBOR ISLAND EXPRESSWAY', '#38bdf8');
  const seaLinkBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(14.5, 2.8),
    new THREE.MeshBasicMaterial({ map: seaLinkTex }),
  );
  seaLinkBoard.position.set(0, 13.5, 299);
  scene.add(seaLinkBoard);

  // Mumbai Marine Drive Coastal Promenade + Queen's Necklace Balustrade
  const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xd6b98c, roughness: 0.82, metalness: 0.05 });
  const promenadeDeckL = new THREE.Mesh(new THREE.BoxGeometry(245, 0.35, 11), sandstoneMat);
  promenadeDeckL.position.set(-138, 0.18, 252);
  promenadeDeckL.receiveShadow = true;
  const promenadeDeckR = promenadeDeckL.clone();
  promenadeDeckR.position.set(138, 0.18, 252);
  scene.add(promenadeDeckL, promenadeDeckR);

  // Gateway of India Monumental Basalt Arch on Harbor Promenade (x = -34, z = 256)
  const gatewayGroup = new THREE.Group();
  gatewayGroup.position.set(-34, 0, 256);
  const basaltMat = new THREE.MeshStandardMaterial({ color: 0xc29b61, roughness: 0.78, metalness: 0.06 });
  const gwLeft = new THREE.Mesh(new THREE.BoxGeometry(4.4, 15.5, 4.8), basaltMat);
  gwLeft.position.set(-5.8, 7.75, 0);
  gwLeft.castShadow = true;
  const gwRight = gwLeft.clone();
  gwRight.position.set(5.8, 7.75, 0);
  const gwArchTop = new THREE.Mesh(new THREE.BoxGeometry(17.2, 4.6, 5.2), basaltMat);
  gwArchTop.position.set(0, 16.8, 0);
  gwArchTop.castShadow = true;
  const gwDome = new THREE.Mesh(new THREE.SphereGeometry(3.8, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), basaltMat);
  gwDome.position.set(0, 19.1, 0);
  gatewayGroup.add(gwLeft, gwRight, gwArchTop, gwDome);
  scene.add(gatewayGroup);
  pushBoxCollider(-39.8, 256, 4.4, 4.8);
  pushBoxCollider(-28.2, 256, 4.4, 4.8);

  // Heritage Rajabai Clock Tower at BKC Square (x = -82, z = -98)
  const clockTower = new THREE.Group();
  clockTower.position.set(-82, 0, -98);
  const ctBase = new THREE.Mesh(new THREE.BoxGeometry(8, 34, 8), basaltMat);
  ctBase.position.y = 17;
  ctBase.castShadow = true;
  const ctSpire = new THREE.Mesh(new THREE.ConeGeometry(4.8, 13, 8), sandstoneMat);
  ctSpire.position.y = 40.5;
  const clockFaceMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 8.3, 16), clockFaceMat);
  clockFace.rotation.x = Math.PI / 2;
  clockFace.position.y = 28;
  clockTower.add(ctBase, ctSpire, clockFace);
  scene.add(clockTower);
  pushBoxCollider(-82, -98, 8, 8);

  const tunnelStripMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.8,
  });
  for (let tz = TUNNEL_BOUNDS.zStart + 10; tz <= TUNNEL_BOUNDS.zEnd - 10; tz += 16) {
    const tLight = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.25, 1.4), tunnelStripMat);
    tLight.position.set(0, 9.6, tz);
    scene.add(tLight);
  }

  // 5. Central Plaza Monument Fountain
  const monument = new THREE.Group();
  monument.position.set(0, 0, 12);
  const basin = new THREE.Mesh(
    new THREE.CylinderGeometry(6.2, 6.8, 0.7, 32),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.5 }),
  );
  basin.position.y = 0.35;
  basin.receiveShadow = true;
  monument.add(basin);

  const fWater = new THREE.Mesh(
    new THREE.CylinderGeometry(5.5, 5.5, 0.15, 32),
    new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      emissive: 0x0369a1,
      emissiveIntensity: 0.35,
      normalMap: waterNormalTex,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
    }),
  );
  fWater.position.y = 0.68;
  monument.add(fWater);

  const spire = new THREE.Mesh(
    new THREE.ConeGeometry(1.1, 4.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.9, roughness: 0.18 }),
  );
  spire.position.y = 2.8;
  spire.castShadow = true;
  monument.add(spire);

  const plazaSculpture = new THREE.Group();
  plazaSculpture.position.y = 5.4;
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.5, 0.12, 12, 32),
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.4,
      metalness: 0.9,
      roughness: 0.2,
    }),
  );
  plazaSculpture.add(halo);
  monument.add(plazaSculpture);
  scene.add(monument);

  // 6. Apex Customs & Tuning Garage Pavilion (at TUNING_SHOP_POS: x=-32, z=-52)
  const tuningGroup = new THREE.Group();
  tuningGroup.position.set(TUNING_SHOP_POS.x, 0, TUNING_SHOP_POS.z);

  const tPad = new THREE.Mesh(
    new THREE.BoxGeometry(20, 0.3, 15),
    new THREE.MeshStandardMaterial({ color: 0x182130, roughness: 0.45, metalness: 0.3 }),
  );
  tPad.position.y = 0.15;
  tPad.receiveShadow = true;
  tuningGroup.add(tPad);

  const tRoof = new THREE.Mesh(
    new THREE.BoxGeometry(20.5, 0.6, 15.5),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.25 }),
  );
  tRoof.position.y = 6.2;
  tRoof.castShadow = true;
  tuningGroup.add(tRoof);

  const tTrim = new THREE.Mesh(
    new THREE.BoxGeometry(20.7, 0.22, 15.7),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.8 }),
  );
  tTrim.position.y = 6.25;
  tuningGroup.add(tTrim);

  for (const cx of [-9.4, 9.4]) {
    for (const cz of [-6.8, 6.8]) {
      const p = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 6, 0.65),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8 }),
      );
      p.position.set(cx, 3.1, cz);
      p.castShadow = true;
      tuningGroup.add(p);
    }
  }

  const tSignTex = createSignboardTexture('APEX CUSTOMS', 'PAINT · NEON · ENGINE TUNING', '#f59e0b');
  const tSign = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 2.5),
    new THREE.MeshBasicMaterial({ map: tSignTex }),
  );
  tSign.position.set(0, 7.8, 7.6);
  tuningGroup.add(tSign);

  const tRing = new THREE.Mesh(
    new THREE.RingGeometry(2.9, 3.3, 36),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
  );
  tRing.rotation.x = -Math.PI / 2;
  tRing.position.set(0, 0.08, 9.2);
  tuningGroup.add(tRing);
  scene.add(tuningGroup);

  // Dealership collider behind open front
  pushBoxCollider(DEALERSHIP_POS.x, DEALERSHIP_POS.z - 6, 25, 4);

  // 7. Instanced Street Lamps along City Boulevards & Highways (clear of showroom lots)
  const lampCoords: [number, number][] = [];
  for (const lx of [-10, 10, -22, 22, -54, 54]) {
    for (const lz of [-24, 6, 40, 74, 104]) {
      lampCoords.push([lx, lz]);
    }
  }
  for (let z = -240; z <= 240; z += 48) {
    lampCoords.push([-10, z], [10, z], [-210, z], [210, z]);
  }
  for (const lx of [-53, 53]) {
    for (const lz of [-490, -548, -606, -664, -722]) {
      lampCoords.push([lx, lz]);
    }
  }
  for (let x = -300; x <= 300; x += 60) {
    lampCoords.push([x, -250], [x, 215], [x, -512], [x, -628]);
  }
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 5.4, 7);
  poleGeo.translate(0, 2.7, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.7, roughness: 0.3 });
  const polesInst = new THREE.InstancedMesh(poleGeo, poleMat, lampCoords.length);

  const bulbGeo = new THREE.BoxGeometry(0.95, 0.2, 0.36);
  bulbGeo.translate(0, 5.45, 0);
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xbae6fd,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });
  const bulbsInst = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampCoords.length);

  lampCoords.forEach(([lx, lz], i) => {
    dummy.position.set(lx, 0, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    polesInst.setMatrixAt(i, dummy.matrix);
    bulbsInst.setMatrixAt(i, dummy.matrix);
  });
  polesInst.computeBoundingSphere();
  bulbsInst.computeBoundingSphere();
  scene.add(polesInst, bulbsInst);

  // 8. Downtown Skyscrapers with Sunlit Reflective Curtain-Wall Facades & Beacons
  const facadeTex = createSkyscraperFacadeTexture(maxAniso);
  facadeTex.repeat.set(2, 4);
  const towerMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    map: facadeTex,
    emissive: 0xffffff,
    emissiveMap: facadeTex,
    emissiveIntensity: 0.22,
    roughness: 0.28,
    metalness: 0.42,
  });

  const towerPlacements: { x: number; z: number; w: number; h: number; d: number; tint: number }[] = [
    // Downtown NW Core
    { x: -115, z: -155, w: 24, h: 68, d: 24, tint: 0.9 },
    { x: -155, z: -205, w: 26, h: 86, d: 26, tint: 1.0 },
    { x: -190, z: -155, w: 22, h: 58, d: 22, tint: 0.85 },
    { x: -115, z: -205, w: 20, h: 74, d: 20, tint: 0.92 },
    { x: -155, z: -125, w: 22, h: 52, d: 20, tint: 0.82 },
    { x: -265, z: -165, w: 26, h: 48, d: 24, tint: 0.88 },
    // Downtown NE Core
    { x: 115, z: -155, w: 24, h: 72, d: 24, tint: 0.95 },
    { x: 115, z: -205, w: 26, h: 92, d: 26, tint: 1.0 },
    { x: 185, z: -155, w: 24, h: 64, d: 22, tint: 0.86 },
    { x: 185, z: -205, w: 22, h: 76, d: 22, tint: 0.9 },
    { x: 115, z: -72, w: 20, h: 36, d: 20, tint: 0.84 },
    // Commerce & Midtown High-Rises
    { x: -120, z: -65, w: 22, h: 40, d: 20, tint: 0.88 },
    { x: -165, z: -65, w: 24, h: 46, d: 22, tint: 0.92 },
    { x: -120, z: 25, w: 22, h: 34, d: 22, tint: 0.85 },
    { x: -165, z: 25, w: 24, h: 42, d: 22, tint: 0.9 },
    { x: -120, z: 120, w: 24, h: 38, d: 22, tint: 0.86 },
    { x: -170, z: 120, w: 26, h: 48, d: 24, tint: 0.92 },
    { x: 120, z: 120, w: 24, h: 36, d: 22, tint: 0.88 },
    { x: 170, z: 120, w: 24, h: 44, d: 24, tint: 0.9 },
    // North Perimeter Skyline
    { x: -115, z: -315, w: 28, h: 58, d: 26, tint: 0.85 },
    { x: -185, z: -325, w: 30, h: 72, d: 28, tint: 0.92 },
    { x: 125, z: -315, w: 28, h: 64, d: 26, tint: 0.88 },
    { x: 195, z: -325, w: 30, h: 80, d: 28, tint: 0.95 },
    // Harbor Resort Hotels on Island
    { x: -75, z: 485, w: 26, h: 34, d: 20, tint: 0.95 },
    { x: 75, z: 485, w: 26, h: 38, d: 20, tint: 1.0 },
  ];

  const towerGeo = new THREE.BoxGeometry(1, 1, 1);
  towerGeo.translate(0, 0.5, 0);
  const towersInst = new THREE.InstancedMesh(towerGeo, towerMat, towerPlacements.length);

  // Upper Setback Crowns + Rooftop Spires + Aviation Warning Beacons
  const crownTowerInst = new THREE.InstancedMesh(towerGeo, towerMat, towerPlacements.length);
  const spireGeo = new THREE.CylinderGeometry(0.18, 0.45, 7, 8);
  spireGeo.translate(0, 3.5, 0);
  const spireInst = new THREE.InstancedMesh(spireGeo, poleMat, towerPlacements.length);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const beaconGeo = new THREE.SphereGeometry(0.55, 8, 8);
  const beaconsInst = new THREE.InstancedMesh(beaconGeo, beaconMat, towerPlacements.length);

  const tintColor = new THREE.Color();
  towerPlacements.forEach((b, i) => {
    dummy.position.set(b.x, 0, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    towersInst.setMatrixAt(i, dummy.matrix);

    const crownH = 5 + (i % 4) * 2.2;
    dummy.position.set(b.x, b.h, b.z);
    dummy.scale.set(b.w * 0.66, crownH, b.d * 0.66);
    dummy.updateMatrix();
    crownTowerInst.setMatrixAt(i, dummy.matrix);

    const spireScale = b.h >= 55 ? 1 : 0.45;
    dummy.position.set(b.x, b.h + crownH, b.z);
    dummy.scale.set(spireScale, spireScale, spireScale);
    dummy.updateMatrix();
    spireInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, b.h + crownH + 7 * spireScale, b.z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    beaconsInst.setMatrixAt(i, dummy.matrix);

    tintColor.setRGB(b.tint, b.tint, Math.min(1, b.tint + 0.08));
    towersInst.setColorAt(i, tintColor);
    crownTowerInst.setColorAt(i, tintColor);
    pushBoxCollider(b.x, b.z, b.w, b.d);
  });
  towersInst.computeBoundingSphere();
  crownTowerInst.computeBoundingSphere();
  spireInst.computeBoundingSphere();
  beaconsInst.computeBoundingSphere();
  if (towersInst.instanceColor) towersInst.instanceColor.needsUpdate = true;
  if (crownTowerInst.instanceColor) crownTowerInst.instanceColor.needsUpdate = true;
  scene.add(towersInst, crownTowerInst, spireInst, beaconsInst);

  // 9. West Residential Suburbs (Instanced Houses with Chimneys & Porches)
  const housePositions: [number, number][] = [];
  for (const hx of [-415, -385, -325, -295]) {
    for (let hz = -165; hz <= 165; hz += 55) {
      if (Math.abs(hx - -290) < 16 && Math.abs(hz - 25) < 20) continue; // Reserved for Villa Property
      housePositions.push([hx, hz]);
    }
  }
  const houseWallGeo = new THREE.BoxGeometry(11, 5.2, 9.5);
  houseWallGeo.translate(0, 2.6, 0);
  const houseWallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.78 });
  const houseWalls = new THREE.InstancedMesh(houseWallGeo, houseWallMat, housePositions.length);

  const roofGeo = new THREE.ConeGeometry(8.2, 3.4, 4);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 6.9, 0);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.8 });
  const houseRoofs = new THREE.InstancedMesh(roofGeo, roofMat, housePositions.length);

  const garageDoorGeo = new THREE.BoxGeometry(3.8, 2.8, 0.25);
  garageDoorGeo.translate(2.5, 1.4, 4.82);
  const garageDoorMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, metalness: 0.25 });
  const houseGarages = new THREE.InstancedMesh(garageDoorGeo, garageDoorMat, housePositions.length);

  housePositions.forEach(([hx, hz], i) => {
    dummy.position.set(hx, 0, hz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    houseWalls.setMatrixAt(i, dummy.matrix);
    houseRoofs.setMatrixAt(i, dummy.matrix);
    houseGarages.setMatrixAt(i, dummy.matrix);
    tintColor.setHSL(0.08 + (i % 4) * 0.14, 0.25, 0.78);
    houseWalls.setColorAt(i, tintColor);
    pushBoxCollider(hx, hz, 11, 9.5);
  });
  houseWalls.computeBoundingSphere();
  houseRoofs.computeBoundingSphere();
  houseGarages.computeBoundingSphere();
  if (houseWalls.instanceColor) houseWalls.instanceColor.needsUpdate = true;
  scene.add(houseWalls, houseRoofs, houseGarages);

  // 10. Skyline International Airport (Runway, Edge Lights, Arched Hangar & ATC Tower)
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 420),
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      bumpMap: asphaltBumpTex,
      bumpScale: 0.03,
      roughness: 0.84,
    }),
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(425, 0.04, -10);
  runway.receiveShadow = true;
  scene.add(runway);

  // Runway Centerline Stripes + Edge Lights
  const stripeGeo = new THREE.PlaneGeometry(1.4, 14);
  stripeGeo.rotateX(-Math.PI / 2);
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const stripes = new THREE.InstancedMesh(stripeGeo, stripeMat, 14);

  const edgeLightGeo = new THREE.BoxGeometry(0.45, 0.25, 0.45);
  const edgeLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.0,
  });
  const runwayLights = new THREE.InstancedMesh(edgeLightGeo, edgeLightMat, 28);

  for (let i = 0; i < 14; i++) {
    const rz = -195 + i * 28;
    dummy.position.set(425, 0.055, rz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    stripes.setMatrixAt(i, dummy.matrix);

    dummy.position.set(408.5, 0.14, rz);
    dummy.updateMatrix();
    runwayLights.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(441.5, 0.14, rz);
    dummy.updateMatrix();
    runwayLights.setMatrixAt(i * 2 + 1, dummy.matrix);
  }
  stripes.computeBoundingSphere();
  runwayLights.computeBoundingSphere();
  scene.add(stripes, runwayLights);

  // Arched Steel Aircraft Hangar next to apron
  const hangarArchGeo = new THREE.CylinderGeometry(16, 16, 36, 18, 1, false, 0, Math.PI);
  hangarArchGeo.rotateZ(Math.PI / 2);
  hangarArchGeo.rotateY(Math.PI / 2);
  const hangar = new THREE.Mesh(
    hangarArchGeo,
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.38, side: THREE.DoubleSide }),
  );
  hangar.position.set(378, 0, -110);
  hangar.castShadow = true;
  scene.add(hangar);
  pushBoxCollider(378, -110, 32, 36);

  // Airport Control Tower + Rotating Radar
  const atcTower = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 4.4, 28, 12),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.25, roughness: 0.5 }),
  );
  atcTower.position.set(362, 14, -40);
  atcTower.castShadow = true;
  scene.add(atcTower);

  const atcCab = new THREE.Mesh(
    new THREE.CylinderGeometry(6.2, 4.2, 4.5, 12),
    new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.3, clearcoat: 1 }),
  );
  atcCab.position.set(362, 29.5, -40);
  scene.add(atcCab);
  pushBoxCollider(362, -40, 9, 9);

  const airportRadar = new THREE.Group();
  airportRadar.position.set(362, 33, -40);
  const radarDish = new THREE.Mesh(
    new THREE.BoxGeometry(5.5, 1.2, 0.5),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.6 }),
  );
  airportRadar.add(radarDish);
  scene.add(airportRadar);

  // Parked Jetliner on Apron
  const buildJetliner = (jx: number, jz: number, rotY: number) => {
    const jet = new THREE.Group();
    jet.position.set(jx, 0, jz);
    jet.rotation.y = rotY;
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.35, roughness: 0.25 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.3 });

    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 26, 16), whiteMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.position.y = 2.6;
    fuselage.castShadow = true;
    jet.add(fuselage);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.9, 4.5, 16), whiteMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 2.6, 15.2);
    jet.add(nose);

    const mainWing = new THREE.Mesh(new THREE.BoxGeometry(24, 0.35, 4.2), wingMat);
    mainWing.position.set(0, 2.1, 1.5);
    mainWing.castShadow = true;
    jet.add(mainWing);

    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.2, 3.6), cableMat);
    tailFin.position.set(0, 5.6, -11);
    jet.add(tailFin);

    scene.add(jet);
    pushBoxCollider(jx, jz, 18, 20);
  };
  buildJetliner(378, 55, 0.35);
  buildJetliner(378, 125, -0.2);

  // 11. Ultra-Realistic Multi-Branch Broadleaf Trees, Flowering Park Shrubs & Curved Coconut Palms
  const broadleafCoords: [number, number][] = [
    [-8, -4], [8, -4], [-8, 22], [8, 22], [-8, 48], [8, 48], [-8, 76], [8, 76],
    [-25, -42], [25, -42], [-66, -42], [66, -42],
    [-42, 146], [-18, 188], [18, 188], [42, 146],
    [-40, 194], [40, 194], [-50, 166], [50, 166],
    [-265, -75], [-265, 95], [-345, -135], [-345, 125],
    [-195, -80], [195, -80], [-195, 85], [195, 85],
  ];
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.42, 3.0, 9);
  trunkGeo.translate(0, 1.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6f4e37, roughness: 0.9 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, broadleafCoords.length);

  // Tapered flared root collar + 2 forked upper branches per tree
  const branchGeo = new THREE.CylinderGeometry(0.08, 0.16, 1.85, 7);
  branchGeo.translate(0, 0.9, 0);
  const branches = new THREE.InstancedMesh(branchGeo, trunkMat, broadleafCoords.length * 2);

  // 6 organic multi-scale foliage canopy clusters per tree
  const leafClusterGeo = new THREE.DodecahedronGeometry(1.22, 1);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x45a846, roughness: 0.78, metalness: 0.02 });
  const puffs = new THREE.InstancedMesh(leafClusterGeo, crownMat, broadleafCoords.length * 6);

  const puffOffsets: [number, number, number, number][] = [
    [0, 4.45, 0, 1.25],
    [-0.92, 3.75, 0.52, 0.95],
    [0.88, 3.85, -0.45, 0.98],
    [0.42, 3.55, 0.85, 0.88],
    [-0.55, 4.15, -0.78, 0.9],
    [0.12, 4.95, 0.1, 0.82],
  ];

  broadleafCoords.forEach(([tx, tz], i) => {
    const s = 0.92 + ((i * 29) % 24) * 0.016;
    const yaw = i * 1.15;
    dummy.position.set(tx, 0, tz);
    dummy.rotation.set(((i % 3) - 1) * 0.03, yaw, (((i + 1) % 3) - 1) * 0.03);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    // Left & right structural limbs reaching into canopy
    for (let b = 0; b < 2; b++) {
      const sign = b === 0 ? -1 : 1;
      dummy.position.set(tx, 2.35 * s, tz);
      dummy.rotation.set(sign * 0.38, yaw + b * 1.8, sign * 0.55);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      branches.setMatrixAt(i * 2 + b, dummy.matrix);
    }

    for (let p = 0; p < 6; p++) {
      const [ox, oy, oz, ps] = puffOffsets[p];
      dummy.position.set(tx + (ox * cos - oz * sin) * s, oy * s, tz + (ox * sin + oz * cos) * s);
      dummy.rotation.set(p * 0.5, yaw + p * 0.9, p * 0.3);
      dummy.scale.set(s * ps * 1.08, s * ps * 0.84, s * ps * 1.04);
      dummy.updateMatrix();
      const idx = i * 6 + p;
      puffs.setMatrixAt(idx, dummy.matrix);
      tintColor.setHSL(0.28 + ((i + p) % 6) * 0.015, 0.58, 0.36 + (p % 4) * 0.045);
      puffs.setColorAt(idx, tintColor);
    }
  });
  trunks.computeBoundingSphere();
  branches.computeBoundingSphere();
  puffs.computeBoundingSphere();
  if (puffs.instanceColor) puffs.instanceColor.needsUpdate = true;
  scene.add(trunks, branches, puffs);

  // Ornamental Park Shrubs & Hedges
  const shrubCoords: [number, number][] = [
    [-6.5, 4], [6.5, 4], [-6.5, 19], [6.5, 19], [-24, 152], [24, 152],
    [-24, 182], [24, 182], [-13, 145], [13, 145], [-32, 168], [32, 168],
  ];
  const shrubGeo = new THREE.DodecahedronGeometry(0.62, 1);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.85 });
  const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCoords.length * 2);
  shrubCoords.forEach(([sx, sz], i) => {
    for (let k = 0; k < 2; k++) {
      dummy.position.set(sx + (k === 0 ? -0.35 : 0.38), 0.38, sz + (k === 0 ? 0.15 : -0.18));
      dummy.rotation.set(0, i + k, 0);
      dummy.scale.set(1.25, 0.78, 1.15);
      dummy.updateMatrix();
      shrubs.setMatrixAt(i * 2 + k, dummy.matrix);
      tintColor.setHSL(0.3 + ((i + k) % 4) * 0.02, 0.65, 0.38 + k * 0.06);
      shrubs.setColorAt(i * 2 + k, tintColor);
    }
  });
  shrubs.computeBoundingSphere();
  if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
  scene.add(shrubs);

  // Segmented Curved Coastal Palm Trees along the beach boardwalk & Harbor Resort Island
  const palmCoords: [number, number][] = [
    [-160, 260], [-120, 262], [-80, 258], [-45, 256], [45, 256], [80, 258], [120, 262], [160, 260],
    [-145, 412], [-95, 414], [-45, 412], [45, 412], [95, 414], [145, 412],
    [-130, 465], [-30, 468], [30, 468], [130, 465],
  ];
  const palmSegGeo = new THREE.CylinderGeometry(0.2, 0.28, 2.35, 8);
  palmSegGeo.translate(0, 1.175, 0);
  const palmTrunks = new THREE.InstancedMesh(palmSegGeo, trunkMat, palmCoords.length * 3);

  const frondGeo = new THREE.BoxGeometry(0.58, 0.07, 3.4);
  frondGeo.translate(0, 0, 1.65);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x34d399, roughness: 0.72 });
  const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmCoords.length * 8);

  palmCoords.forEach(([px, pz], i) => {
    const yaw = i * 0.85;
    const scale = 0.94 + (i % 4) * 0.08;
    const bendDirX = Math.cos(yaw);
    const bendDirZ = Math.sin(yaw);
    let curX = px;
    let curY = 0;
    let curZ = pz;

    for (let seg = 0; seg < 3; seg++) {
      const tilt = 0.08 + seg * 0.07;
      const segScale = (1 - seg * 0.14) * scale;
      dummy.position.set(curX, curY, curZ);
      dummy.rotation.set(bendDirZ * tilt, yaw, -bendDirX * tilt);
      dummy.scale.set(segScale, scale, segScale);
      dummy.updateMatrix();
      palmTrunks.setMatrixAt(i * 3 + seg, dummy.matrix);

      curX += bendDirX * Math.sin(tilt) * 2.25 * scale;
      curZ += bendDirZ * Math.sin(tilt) * 2.25 * scale;
      curY += Math.cos(tilt) * 2.25 * scale;
    }

    for (let f = 0; f < 8; f++) {
      dummy.position.set(curX, curY, curZ);
      dummy.rotation.set(0.28 + (f % 2) * 0.16, (f / 8) * Math.PI * 2 + yaw, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      const idx = i * 8 + f;
      fronds.setMatrixAt(idx, dummy.matrix);
      tintColor.setHSL(0.31 + (f % 3) * 0.02, 0.68, 0.38 + (f % 3) * 0.05);
      fronds.setColorAt(idx, tintColor);
    }
  });
  palmTrunks.computeBoundingSphere();
  fronds.computeBoundingSphere();
  if (fronds.instanceColor) fronds.instanceColor.needsUpdate = true;
  scene.add(palmTrunks, fronds);

  // 12 & 13 Removed: No demo business shops or static empty showrooms.
  // Active player showrooms and their outdoor marketplace podiums spawn dynamically in CityEngine.upsertShowroom.
  const updatePropertiesOwnership = (_selfOwned: string[], _publicOwners: Map<string, string>) => {};

  return {
    towerMat,
    lampBulbMat,
    oceanMat,
    waterNormalTex,
    roadMats,
    beaconMat,
    plazaSculpture,
    airportRadar,
    colliders,
    propertyVisuals,
    updatePropertiesOwnership,
  };
}
