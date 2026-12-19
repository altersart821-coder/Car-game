import * as THREE from 'three';
import type { CarModel } from '../shared/types.ts';
import { buildCarMesh } from './carBuilder.ts';

const THUMB_W = 280;
const THUMB_H = 160;

const cache = new Map<string, string>();
let thumbScene: THREE.Scene | null = null;
let thumbCamera: THREE.PerspectiveCamera | null = null;
let thumbTarget: THREE.WebGLRenderTarget | null = null;
let pixelBuf: Uint8Array | null = null;
let scratchCanvas: HTMLCanvasElement | null = null;
let scratchCtx: CanvasRenderingContext2D | null = null;

const GAMMA_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  GAMMA_LUT[i] = Math.min(255, Math.round(Math.pow(i / 255, 1 / 2.15) * 255));
}

function ensureStudio(envMap: THREE.Texture | null): void {
  if (thumbScene) {
    thumbScene.environment = envMap;
    return;
  }
  thumbScene = new THREE.Scene();
  thumbScene.background = new THREE.Color(0x0f1d32);
  thumbScene.environment = envMap;

  const hemi = new THREE.HemisphereLight(0xf0f9ff, 0x64748b, 2.3);
  thumbScene.add(hemi);

  const key = new THREE.DirectionalLight(0xfffbeb, 3.4);
  key.position.set(5, 7, 6);
  thumbScene.add(key);

  const rim = new THREE.DirectionalLight(0x38bdf8, 2.1);
  rim.position.set(-5, 4, -4);
  thumbScene.add(rim);

  const frontFill = new THREE.DirectionalLight(0xffffff, 1.5);
  frontFill.position.set(-2, 2.5, 6);
  thumbScene.add(frontFill);

  // Subtle sunlit showroom studio plinth with illuminated cyan rim
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(2.9, 3.1, 0.14, 36),
    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.45, roughness: 0.24 }),
  );
  plinth.position.y = -0.07;
  thumbScene.add(plinth);

  const plinthRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.92, 0.045, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x22d3ee, emissiveIntensity: 1.5 }),
  );
  plinthRing.rotation.x = Math.PI / 2;
  plinthRing.position.y = 0.005;
  thumbScene.add(plinthRing);

  thumbCamera = new THREE.PerspectiveCamera(34, THUMB_W / THUMB_H, 0.1, 50);
  thumbCamera.position.set(4.1, 2.05, 4.6);
  thumbCamera.lookAt(0, 0.52, 0);

  thumbTarget = new THREE.WebGLRenderTarget(THUMB_W, THUMB_H, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });

  pixelBuf = new Uint8Array(THUMB_W * THUMB_H * 4);
  scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = THUMB_W;
  scratchCanvas.height = THUMB_H;
  scratchCtx = scratchCanvas.getContext('2d');
}

export function getCachedCarThumbnail(carId: string): string | undefined {
  return cache.get(carId);
}

export function renderCarThumbnail(
  renderer: THREE.WebGLRenderer,
  envMap: THREE.Texture | null,
  car: CarModel,
): string {
  const existing = cache.get(car.id);
  if (existing) return existing;

  ensureStudio(envMap);
  if (!thumbScene || !thumbCamera || !thumbTarget || !pixelBuf || !scratchCanvas || !scratchCtx) {
    return '';
  }

  const carGroup = buildCarMesh(car);
  carGroup.rotation.y = 0.38;
  thumbScene.add(carGroup);

  const prevTarget = renderer.getRenderTarget();
  const prevShadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(thumbTarget);
  renderer.clear();
  renderer.render(thumbScene, thumbCamera);
  renderer.readRenderTargetPixels(thumbTarget, 0, 0, THUMB_W, THUMB_H, pixelBuf);
  renderer.setRenderTarget(prevTarget);
  renderer.shadowMap.enabled = prevShadows;

  thumbScene.remove(carGroup);
  carGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry.dispose();
    }
  });

  const imgData = scratchCtx.createImageData(THUMB_W, THUMB_H);
  // Flip Y from WebGL bottom-left origin to canvas top-left origin and convert linear->sRGB
  for (let y = 0; y < THUMB_H; y++) {
    const srcRow = (THUMB_H - 1 - y) * THUMB_W * 4;
    const dstRow = y * THUMB_W * 4;
    for (let x = 0; x < THUMB_W * 4; x += 4) {
      imgData.data[dstRow + x] = GAMMA_LUT[pixelBuf[srcRow + x]];
      imgData.data[dstRow + x + 1] = GAMMA_LUT[pixelBuf[srcRow + x + 1]];
      imgData.data[dstRow + x + 2] = GAMMA_LUT[pixelBuf[srcRow + x + 2]];
      imgData.data[dstRow + x + 3] = pixelBuf[srcRow + x + 3];
    }
  }
  scratchCtx.putImageData(imgData, 0, 0);

  const url = scratchCanvas.toDataURL('image/png');
  cache.set(car.id, url);
  return url;
}
