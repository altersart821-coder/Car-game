import * as THREE from 'three';
import { CAR_BY_ID } from '../shared/carCatalog.ts';
import type { AvatarAnimState } from '../shared/types.ts';
import { buildCarMesh } from './carBuilder.ts';
import {
  createAvatarFaceTexture,
  createChatBubbleTexture,
  createContactShadowTexture,
  createNameTagTexture,
} from './textures.ts';

export interface AvatarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  carriedCarSlot: THREE.Group;
  carriedKey: string;
  isCarrying: boolean;
  nameSprite: THREE.Sprite;
  chatSprite: THREE.Sprite;
  groundRing: THREE.Mesh;
  chatExpiresAt: number;
  walkPhase: number;
  wasAirborne: boolean;
  landTimer: number;
}

function markShared<T extends { userData: Record<string, unknown> }>(res: T): T {
  res.userData.sharedResource = true;
  return res;
}

let sharedAvatarShadow: THREE.CanvasTexture | null = null;
let sharedFaceTex: THREE.CanvasTexture | null = null;
let sharedHeadMat: THREE.MeshStandardMaterial | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;
const sharedSkinMat = markShared(new THREE.MeshStandardMaterial({ color: 0xedb993, roughness: 0.54, metalness: 0.02 }));
const sharedHairMat = markShared(new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.68, metalness: 0.08 }));
const sharedPantsMat = markShared(new THREE.MeshStandardMaterial({ color: 0x293548, roughness: 0.72, metalness: 0.06 }));
const sharedSoleMat = markShared(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.06 }));
const sharedBeltMat = markShared(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.42 }));
const sharedBuckleMat = markShared(new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.2, metalness: 0.88 }));
const sharedTrimMat = markShared(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.36, metalness: 0.18 }));
const jacketMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getCachedJacketMat(outfitHex: string): THREE.MeshStandardMaterial {
  const key = outfitHex.toLowerCase();
  let m = jacketMatCache.get(key);
  if (!m) {
    m = markShared(new THREE.MeshStandardMaterial({
      color: new THREE.Color(outfitHex),
      roughness: 0.44,
      metalness: 0.14,
    }));
    jacketMatCache.set(key, m);
  }
  return m;
}

const avatarShadowGeo = markShared((() => {
  const g = new THREE.PlaneGeometry(1.18, 1.18);
  g.rotateX(-Math.PI / 2);
  return g;
})());
const avatarRingGeo = markShared((() => {
  const g = new THREE.TorusGeometry(0.56, 0.026, 8, 28);
  g.rotateX(Math.PI / 2);
  return g;
})());
const avatarPelvisGeo = markShared(new THREE.CylinderGeometry(0.21, 0.22, 0.18, 14));
const avatarBeltGeo = markShared(new THREE.CylinderGeometry(0.224, 0.224, 0.06, 14));
const avatarBuckleGeo = markShared(new THREE.BoxGeometry(0.085, 0.06, 0.035));
const avatarTorsoGeo = markShared(new THREE.CylinderGeometry(0.27, 0.215, 0.58, 16));
const avatarStripeGeo = markShared(new THREE.CylinderGeometry(0.268, 0.25, 0.09, 16));
const avatarZipperGeo = markShared(new THREE.BoxGeometry(0.028, 0.54, 0.03));
const avatarCollarGeo = markShared(new THREE.CylinderGeometry(0.13, 0.155, 0.09, 14, 1, true));
const avatarNeckGeo = markShared(new THREE.CylinderGeometry(0.074, 0.092, 0.12, 12));
const avatarHeadGeo = markShared(new THREE.SphereGeometry(0.186, 20, 16));
const avatarNoseGeo = markShared(new THREE.ConeGeometry(0.026, 0.072, 8));
const avatarEarGeo = markShared((() => {
  const g = new THREE.SphereGeometry(0.036, 8, 8);
  g.scale(0.45, 1.25, 0.85);
  return g;
})());
const avatarHairCrownGeo = markShared(new THREE.SphereGeometry(0.196, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56));
const avatarHairFrontGeo = markShared(new THREE.BoxGeometry(0.24, 0.06, 0.12));
const avatarHairBackGeo = markShared(new THREE.BoxGeometry(0.27, 0.16, 0.14));
const avatarShoulderGeo = markShared(new THREE.SphereGeometry(0.095, 12, 10));
const avatarUpperArmGeo = markShared(new THREE.CylinderGeometry(0.082, 0.07, 0.26, 12));
const avatarForearmGeo = markShared(new THREE.CylinderGeometry(0.068, 0.056, 0.22, 12));
const avatarCuffGeo = markShared(new THREE.CylinderGeometry(0.06, 0.058, 0.036, 12));
const avatarHandGeo = markShared(new THREE.SphereGeometry(0.062, 12, 10));
const avatarWatchGeo = markShared(new THREE.CylinderGeometry(0.062, 0.062, 0.036, 12));
const avatarThighGeo = markShared(new THREE.CylinderGeometry(0.11, 0.092, 0.34, 12));
const avatarCalfGeo = markShared(new THREE.CylinderGeometry(0.09, 0.075, 0.32, 12));
const avatarShoeUpperGeo = markShared(new THREE.BoxGeometry(0.16, 0.09, 0.27));
const avatarShoeSoleGeo = markShared(new THREE.BoxGeometry(0.17, 0.045, 0.29));

/**
 * Builds an ultra-realistic athletic full-body 3D avatar with detailed facial texture,
 * sculpted nose/ears/hair, tailored jacket & trousers, and right-hand miniature car carry slot.
 */
export function buildAvatarRig(name: string, outfitHex: string): AvatarRig {
  const root = new THREE.Group();
  root.scale.setScalar(1.06);

  if (!sharedAvatarShadow) {
    sharedAvatarShadow = createContactShadowTexture();
    sharedAvatarShadow.userData.sharedResource = true;
  }
  if (!sharedFaceTex) {
    sharedFaceTex = createAvatarFaceTexture('#edb993');
    sharedFaceTex.userData.sharedResource = true;
  }
  if (!sharedHeadMat) {
    sharedHeadMat = markShared(new THREE.MeshStandardMaterial({
      map: sharedFaceTex,
      roughness: 0.54,
      metalness: 0.02,
    }));
  }
  if (!sharedShadowMat) {
    sharedShadowMat = markShared(new THREE.MeshBasicMaterial({
      map: sharedAvatarShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.46,
    }));
  }

  // Ground contact shadow
  const shadow = new THREE.Mesh(avatarShadowGeo, sharedShadowMat);
  shadow.position.y = 0.02;
  root.add(shadow);

  // Crisp player presence halo ring on ground for immediate visual readability
  const groundRing = new THREE.Mesh(
    avatarRingGeo,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(outfitHex),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );
  groundRing.position.y = 0.025;
  root.add(groundRing);

  const jacketMat = getCachedJacketMat(outfitHex);
  const trimMat = sharedTrimMat;

  // Body container (pivoted around hips)
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Pelvis & Belt
  const pelvis = new THREE.Mesh(avatarPelvisGeo, sharedPantsMat);
  pelvis.scale.set(1.18, 1, 0.78);
  pelvis.position.y = 0.84;
  pelvis.castShadow = true;
  bodyGroup.add(pelvis);

  const belt = new THREE.Mesh(avatarBeltGeo, sharedBeltMat);
  belt.scale.set(1.18, 1, 0.8);
  belt.position.y = 0.92;
  bodyGroup.add(belt);

  const buckle = new THREE.Mesh(avatarBuckleGeo, sharedBuckleMat);
  buckle.position.set(0, 0.92, 0.18);
  bodyGroup.add(buckle);

  // Tailored Athletic Torso Jacket
  const torso = new THREE.Mesh(avatarTorsoGeo, jacketMat);
  torso.scale.set(1.15, 1, 0.76);
  torso.position.y = 1.21;
  torso.castShadow = true;
  bodyGroup.add(torso);

  const stripe = new THREE.Mesh(avatarStripeGeo, trimMat);
  stripe.scale.set(1.16, 1, 0.77);
  stripe.position.y = 1.29;
  bodyGroup.add(stripe);

  const zipper = new THREE.Mesh(avatarZipperGeo, sharedBeltMat);
  zipper.position.set(0, 1.21, 0.19);
  bodyGroup.add(zipper);

  // Jacket Collar + Shirt Neckline
  const collar = new THREE.Mesh(avatarCollarGeo, jacketMat);
  collar.position.set(0, 1.51, 0);
  bodyGroup.add(collar);

  // Sculpted Realistic Head & Face
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.54, 0);
  bodyGroup.add(headGroup);

  const neck = new THREE.Mesh(avatarNeckGeo, sharedSkinMat);
  neck.position.y = 0.05;
  headGroup.add(neck);

  const head = new THREE.Mesh(avatarHeadGeo, sharedHeadMat);
  head.scale.set(0.95, 1.09, 1.02);
  head.rotation.y = -Math.PI / 2; // Align UV center (U=0.5) cleanly along +Z forward
  head.position.y = 0.255;
  head.castShadow = true;
  headGroup.add(head);

  // Sculpted 3D Nose Bridge & Ears
  const nose = new THREE.Mesh(avatarNoseGeo, sharedSkinMat);
  nose.rotation.x = Math.PI * 0.42;
  nose.position.set(0, 0.245, 0.19);
  headGroup.add(nose);

  const earL = new THREE.Mesh(avatarEarGeo, sharedSkinMat);
  earL.position.set(-0.178, 0.25, -0.01);
  const earR = new THREE.Mesh(avatarEarGeo, sharedSkinMat);
  earR.position.set(0.178, 0.25, -0.01);
  headGroup.add(earL, earR);

  // Layered Modern Styled Hair
  const hairCrown = new THREE.Mesh(avatarHairCrownGeo, sharedHairMat);
  hairCrown.scale.set(0.98, 1.05, 1.06);
  hairCrown.position.set(0, 0.278, -0.018);
  hairCrown.castShadow = true;
  headGroup.add(hairCrown);

  const hairFrontWave = new THREE.Mesh(avatarHairFrontGeo, sharedHairMat);
  hairFrontWave.position.set(0, 0.39, 0.085);
  hairFrontWave.rotation.x = 0.18;
  headGroup.add(hairFrontWave);

  const hairBack = new THREE.Mesh(avatarHairBackGeo, sharedHairMat);
  hairBack.position.set(0, 0.23, -0.115);
  headGroup.add(hairBack);

  // Arms
  function createArm(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.34, 1.44, 0);

    const shoulder = new THREE.Mesh(avatarShoulderGeo, jacketMat);
    shoulder.castShadow = true;
    pivot.add(shoulder);

    const upperArm = new THREE.Mesh(avatarUpperArmGeo, jacketMat);
    upperArm.position.y = -0.14;
    upperArm.castShadow = true;
    pivot.add(upperArm);

    const forearm = new THREE.Mesh(avatarForearmGeo, jacketMat);
    forearm.position.set(0, -0.35, 0.015);
    forearm.rotation.x = -0.1;
    forearm.castShadow = true;
    pivot.add(forearm);

    const cuff = new THREE.Mesh(avatarCuffGeo, trimMat);
    cuff.position.set(0, -0.445, 0.02);
    cuff.rotation.x = -0.1;
    pivot.add(cuff);

    const hand = new THREE.Mesh(avatarHandGeo, sharedSkinMat);
    hand.scale.set(0.85, 1.15, 0.95);
    hand.position.set(0, -0.49, 0.025);
    hand.castShadow = true;
    pivot.add(hand);

    if (side === -1) {
      const watch = new THREE.Mesh(avatarWatchGeo, sharedBuckleMat);
      watch.position.set(0, -0.42, 0.02);
      pivot.add(watch);
    }

    return pivot;
  }

  const leftArmPivot = createArm(-1);
  const rightArmPivot = createArm(1);
  bodyGroup.add(leftArmPivot);
  bodyGroup.add(rightArmPivot);

  // Miniature car carry attachment at right hand
  const carriedCarSlot = new THREE.Group();
  carriedCarSlot.position.set(-0.02, -0.52, 0.2);
  carriedCarSlot.rotation.set(0.15, Math.PI * 0.38, 0);
  rightArmPivot.add(carriedCarSlot);

  // Legs & Sneakers
  function createLeg(side: -1 | 1): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.135, 0.78, 0);

    const thigh = new THREE.Mesh(avatarThighGeo, sharedPantsMat);
    thigh.position.y = -0.17;
    thigh.castShadow = true;
    pivot.add(thigh);

    const calf = new THREE.Mesh(avatarCalfGeo, sharedPantsMat);
    calf.position.y = -0.49;
    calf.castShadow = true;
    pivot.add(calf);

    const shoeUpper = new THREE.Mesh(avatarShoeUpperGeo, jacketMat);
    shoeUpper.position.set(0, -0.69, 0.04);
    shoeUpper.castShadow = true;
    pivot.add(shoeUpper);

    const shoeSole = new THREE.Mesh(avatarShoeSoleGeo, sharedSoleMat);
    shoeSole.position.set(0, -0.75, 0.04);
    pivot.add(shoeSole);

    return pivot;
  }

  const leftLegPivot = createLeg(-1);
  const rightLegPivot = createLeg(1);
  bodyGroup.add(leftLegPivot);
  bodyGroup.add(rightLegPivot);

  // Floating Name Tag above head
  const nameTex = createNameTagTexture(name, outfitHex);
  const nameMat = new THREE.SpriteMaterial({
    map: nameTex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const nameSprite = new THREE.Sprite(nameMat);
  nameSprite.position.set(0, 2.38, 0);
  nameSprite.scale.set(1.48, 0.33, 1);
  nameSprite.renderOrder = 22;
  root.add(nameSprite);

  // Overhead Chat Speech Bubble directly above username (visible for 5 seconds)
  const chatMat = new THREE.SpriteMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const chatSprite = new THREE.Sprite(chatMat);
  chatSprite.position.set(0, 2.94, 0);
  chatSprite.scale.set(2.45, 0.76, 1);
  chatSprite.renderOrder = 30;
  chatSprite.visible = false;
  root.add(chatSprite);

  return {
    root,
    bodyGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
    carriedCarSlot,
    carriedKey: '',
    isCarrying: false,
    nameSprite,
    chatSprite,
    groundRing,
    chatExpiresAt: 0,
    walkPhase: 0,
    wasAirborne: false,
    landTimer: 0,
  };
}

export function updateAvatarNameTag(rig: AvatarRig, name: string, outfitHex: string): void {
  const mat = rig.nameSprite.material as THREE.SpriteMaterial;
  mat.map?.dispose();
  mat.map = createNameTagTexture(name, outfitHex);
  mat.needsUpdate = true;
  (rig.groundRing.material as THREE.MeshBasicMaterial).color.set(outfitHex);
}

export function setAvatarChatBubble(rig: AvatarRig, text: string | null, durationMs = 5000): void {
  const mat = rig.chatSprite.material as THREE.SpriteMaterial;
  if (mat.map) {
    mat.map.dispose();
    mat.map = null;
  }
  const clean = text?.trim();
  if (!clean) {
    rig.chatSprite.visible = false;
    rig.chatExpiresAt = 0;
    return;
  }
  mat.map = createChatBubbleTexture(clean);
  mat.needsUpdate = true;
  rig.chatSprite.visible = true;
  rig.chatExpiresAt = performance.now() + durationMs;
}

export function setAvatarCarriedCar(
  rig: AvatarRig,
  carId: string | null | undefined,
  color?: string,
): void {
  const nextKey = carId ? `${carId}|${color || ''}` : '';
  if (rig.carriedKey === nextKey) return;
  rig.carriedKey = nextKey;

  while (rig.carriedCarSlot.children.length > 0) {
    rig.carriedCarSlot.remove(rig.carriedCarSlot.children[0]);
  }

  if (!carId) {
    rig.isCarrying = false;
    return;
  }

  const carModel = CAR_BY_ID[carId];
  if (!carModel) {
    rig.isCarrying = false;
    return;
  }

  const miniCar = buildCarMesh(carModel, color, undefined, { castShadow: false });
  miniCar.scale.setScalar(0.175);
  rig.carriedCarSlot.add(miniCar);
  rig.isCarrying = true;
}

export function updateAvatarAnimation(
  rig: AvatarRig,
  anim: AvatarAnimState,
  elapsed: number,
  dt: number,
  airborne = false,
  moveSpeed?: number,
): void {
  if (rig.wasAirborne && !airborne) {
    rig.landTimer = 0.24;
  }
  rig.wasAirborne = airborne;

  if (airborne) {
    const k = 1 - Math.exp(-16 * dt);
    rig.leftLegPivot.rotation.x = THREE.MathUtils.lerp(rig.leftLegPivot.rotation.x, 0.45, k);
    rig.rightLegPivot.rotation.x = THREE.MathUtils.lerp(rig.rightLegPivot.rotation.x, -0.38, k);
    rig.leftArmPivot.rotation.x = THREE.MathUtils.lerp(rig.leftArmPivot.rotation.x, -0.78, k);
    rig.rightArmPivot.rotation.x = THREE.MathUtils.lerp(rig.rightArmPivot.rotation.x, rig.isCarrying ? -1.05 : -0.62, k);
    rig.bodyGroup.position.y = THREE.MathUtils.lerp(rig.bodyGroup.position.y, 0.05, k);
    rig.bodyGroup.rotation.x = THREE.MathUtils.lerp(rig.bodyGroup.rotation.x, 0.07, k);
    return;
  }

  let landSquash = 0;
  if (rig.landTimer > 0) {
    rig.landTimer = Math.max(0, rig.landTimer - dt);
    landSquash = Math.sin((rig.landTimer / 0.24) * Math.PI);
  }

  const speedNorm =
    moveSpeed !== undefined
      ? THREE.MathUtils.clamp(moveSpeed / 16, 0, 1)
      : anim === 'run'
        ? 1
        : anim === 'walk'
          ? 0.53
          : 0;

  if (anim === 'idle' && speedNorm < 0.03) {
    const k = 1 - Math.exp(-12 * dt);
    rig.leftLegPivot.rotation.x = THREE.MathUtils.lerp(rig.leftLegPivot.rotation.x, -0.32 * landSquash, k);
    rig.rightLegPivot.rotation.x = THREE.MathUtils.lerp(rig.rightLegPivot.rotation.x, 0.24 * landSquash, k);
    rig.leftArmPivot.rotation.x = THREE.MathUtils.lerp(
      rig.leftArmPivot.rotation.x,
      Math.sin(elapsed * 2) * 0.04 + 0.28 * landSquash,
      k,
    );
    const targetRightX = rig.isCarrying
      ? -0.95 + Math.sin(elapsed * 2.5) * 0.03
      : -Math.sin(elapsed * 2) * 0.04 + 0.28 * landSquash;
    rig.rightArmPivot.rotation.x = THREE.MathUtils.lerp(rig.rightArmPivot.rotation.x, targetRightX, k);
    rig.bodyGroup.position.y = THREE.MathUtils.lerp(
      rig.bodyGroup.position.y,
      Math.sin(elapsed * 2.2) * 0.02 - 0.14 * landSquash,
      k,
    );
    rig.bodyGroup.rotation.x = THREE.MathUtils.lerp(rig.bodyGroup.rotation.x, 0.14 * landSquash, k);
    return;
  }

  const cadence = THREE.MathUtils.lerp(6.4, 13.8, speedNorm);
  const amp = THREE.MathUtils.lerp(0.18, 0.78, Math.pow(speedNorm, 0.8));
  const lean = THREE.MathUtils.lerp(0.01, 0.14, Math.max(0, (speedNorm - 0.45) / 0.55));
  rig.walkPhase += dt * cadence;

  const swing = Math.sin(rig.walkPhase) * amp;
  const bob = Math.abs(Math.cos(rig.walkPhase)) * THREE.MathUtils.lerp(0.02, 0.1, speedNorm) - 0.12 * landSquash;
  const limbK = 1 - Math.exp(-18 * dt);

  rig.leftLegPivot.rotation.x = THREE.MathUtils.lerp(rig.leftLegPivot.rotation.x, swing, limbK);
  rig.rightLegPivot.rotation.x = THREE.MathUtils.lerp(rig.rightLegPivot.rotation.x, -swing, limbK);
  rig.leftArmPivot.rotation.x = THREE.MathUtils.lerp(rig.leftArmPivot.rotation.x, -swing * 0.85, limbK);
  rig.rightArmPivot.rotation.x = THREE.MathUtils.lerp(
    rig.rightArmPivot.rotation.x,
    rig.isCarrying ? -0.95 + swing * 0.16 : swing * 0.85,
    limbK,
  );
  rig.bodyGroup.position.y = THREE.MathUtils.lerp(rig.bodyGroup.position.y, bob, limbK);
  rig.bodyGroup.rotation.x = THREE.MathUtils.lerp(
    rig.bodyGroup.rotation.x,
    lean + 0.12 * landSquash,
    1 - Math.exp(-12 * dt),
  );
}
