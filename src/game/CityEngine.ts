import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAR_BY_ID, CAR_CATALOG } from '../shared/carCatalog.ts';
import {
  CITY_HALF_EXTENT,
  DEALERSHIP_POS,
  findContainingPlot,
  findNearMarketplacePlot,
  findNearOutdoorPodium,
  FLOOR_HEIGHT,
  formatShowroomFloorLabel,
  FRONT_DOOR_HALF_WIDTH,
  getDealershipSpawn,
  getMarketplacePodiumOffsets,
  getPedestalOffsets,
  getPedestalWorldPosition,
  getPlot,
  getShowroomDimensions,
  getShowroomDoorSpawn,
  getShowroomFloorY,
  getShowroomLightingProfile,
  getShowroomWalkElevation,
  groundHeightAt,
  isPointInWater,
  LIFT_WING_WIDTH,
  REAR_DOOR_HALF_WIDTH,
  resolveShowroomLocalMovement,
  showroomLocalToWorld,
  STAIR_WING_WIDTH,
  TUNING_SHOP_POS,
  worldToShowroomLocal,
} from '../shared/cityLayout.ts';
import { PURCHASABLE_LAND_PLOTS } from '../shared/properties.ts';
import {
  computeRemoteTargetWithPrediction,
  isRemoteAvatarAirborne,
  smoothVelocityEstimate,
  stepCameraYaw,
  stepLocalFootKinematics,
} from '../shared/showroomLogic.ts';
import {
  formatMoney,
  getCarLevel,
  getCarLevelUpgradeCost,
  getEffectiveCarIncome,
  getSlotsPerFloorForLevel,
  MAX_CAR_LEVEL,
  type AvatarAnimState,
  type CarCustomization,
  type CarModel,
  type CarriedVehicleSync,
  type CityPropertyDef,
  type DrivingVehicleSync,
  type GraphicsQuality,
  type MarketplaceListing,
  type PlacedCar,
  type PlayerPresence,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
  type WeatherMode,
} from '../shared/types.ts';
import {
  buildAvatarRig,
  setAvatarCarriedCar,
  setAvatarChatBubble,
  updateAvatarAnimation,
  updateAvatarNameTag,
  type AvatarRig,
} from './avatarBuilder.ts';
import { buildCarMesh, buildCarRig, type CarMeshRig } from './carBuilder.ts';
import { renderCarThumbnail } from './carThumbnails.ts';
import { sfx } from './sound.ts';
import {
  createCarLabelTexture,
  createChatBubbleTexture,
  createEarningsBoardTexture,
  createLandPlotSignTexture,
  createNameTagTexture,
  createPodiumLabelTexture,
  createPopupTextTexture,
  createShowroomFloorTexture,
  createSignboardTexture,
  createSmokePuffTexture,
} from './textures.ts';
import { buildMassiveCityWorld, type CityWorldRefs, type WorldBoxCollider } from './worldBuilder.ts';

export type TimePreset = 'cycle' | 'dawn' | 'noon' | 'sunset' | 'night';

export interface ActiveZoneInfo {
  kind: 'city' | 'dealership' | 'tuning' | 'showroom' | 'marketplace' | 'property';
  showroom?: PublicShowroomSummary;
  isOwnShowroom?: boolean;
  plotIndex?: number;
  property?: CityPropertyDef;
  localFloor: number;
  onLift?: boolean;
  hasLift?: boolean;
  maxFloor?: number;
}

export interface ProximityInfo {
  nearCar: {
    instanceId: string;
    carId: string;
    name: string;
    carLevel: number;
    incomePerSec: number;
    nextUpgradeCost: number | null;
    plotIndex: number;
  } | null;
  nearEmptySlot: { floor: number; slot: number; plotIndex: number } | null;
  nearOutdoorPodium: {
    ownerUid: string;
    ownerName: string;
    plotIndex: number;
    slot: number;
    isOwn: boolean;
    listing: MarketplaceListing | null;
  } | null;
  nearPlayer: {
    uid: string;
    name: string;
    color: string;
    plotIndex: number | null;
    distance: number;
  } | null;
}

export interface EngineTelemetry {
  speedKmh: number;
  nitro: number;
  isDriving: boolean;
  activeCarName: string;
  fps: number;
  x: number;
  z: number;
  rotY: number;
  hourOfDay: number;
  weather: WeatherMode;
  radarPlayers: { uid: string; name: string; color: string; x: number; z: number }[];
}

interface RemoteAvatarState {
  uid: string;
  name: string;
  color: string;
  rig: AvatarRig;
  carRig: CarMeshRig | null;
  carKey: string;
  carNameSprite: THREE.Sprite | null;
  carChatSprite: THREE.Sprite | null;
  carChatExpiresAt: number;
  targetPos: THREE.Vector3;
  targetRotY: number;
  vel: THREE.Vector3;
  lastPacketAt: number;
  lastSentAt: number;
  lastSourceUpdatedAt: number;
  lastWsPacketAt: number;
  expectedIntervalSec: number;
  prevVisualX: number;
  prevVisualZ: number;
  lastSnapshotSig: string;
  lastCarriedSig: string;
  lastSeq: number;
  anim: AvatarAnimState;
  floor: number;
  airborne: boolean;
  driving: DrivingVehicleSync | null;
  lastPlotX: number;
  lastPlotZ: number;
  cachedPlot: ReturnType<typeof findContainingPlot>;
}

interface FloatingPopup {
  sprite: THREE.Sprite;
  active: boolean;
  age: number;
  maxAge: number;
  startY: number;
}

interface ShowroomDoorsVisual {
  frontLeft: THREE.Mesh;
  frontRight: THREE.Mesh;
  frontClosedX: number;
  frontOpenOffset: number;
  rearLeft: THREE.Mesh;
  rearRight: THREE.Mesh;
  rearClosedX: number;
  rearOpenOffset: number;
  openAmount: number;
  halfD: number;
}

interface ShowroomLiftVisual {
  cabin: THREE.Group;
  currentY: number;
  targetY: number;
}

interface ShowroomCarVisualEntry {
  instanceId: string;
  carId: string;
  name: string;
  floor: number;
  slot: number;
  carLevel: number;
  incomePerSec: number;
  nextUpgradeCost: number | null;
  mesh: THREE.Group;
  labelSprite: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  visualSig: string;
  fullKey: string;
  worldPos: THREE.Vector3;
}

interface ShowroomMarketVisualEntry {
  key: string;
  fullKey: string;
  mesh: THREE.Group;
  labelSprite: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
}

interface ShowroomVisual {
  group: THREE.Group;
  structureKey: string;
  plotIndex: number;
  level: number;
  lightsLevel: number;
  expansionLevel: number;
  hasLift: boolean;
  isPrimary: boolean;
  ownerUid: string;
  doors: ShowroomDoorsVisual;
  lift?: ShowroomLiftVisual;
  carsGroup: THREE.Group;
  carByInstanceId: Map<string, ShowroomCarVisualEntry>;
  carEntries: ShowroomCarVisualEntry[];
  marketGroup: THREE.Group;
  marketByKey: Map<string, ShowroomMarketVisualEntry>;
  signMesh: THREE.Mesh;
  signKey: string;
  signTex: THREE.CanvasTexture | null;
  earnBoardMesh: THREE.Mesh;
  earnKey: string;
  earnTex: THREE.CanvasTexture | null;
  extraTextures: THREE.CanvasTexture[];
}

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _moveDir = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _skyScratch = new THREE.Color();
const _sunColor = new THREE.Color();
const _rainDummy = new THREE.Object3D();

function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function shortestAngleLerp(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

function markSharedRes<T extends { userData: Record<string, unknown> }>(res: T): T {
  res.userData.sharedResource = true;
  return res;
}

function disposeNonSharedResources(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
    if (!(obj as THREE.Sprite).isSprite && mesh.geometry && !mesh.geometry.userData?.sharedResource) {
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      if (!mat || mat.userData?.sharedResource) continue;
      const withMap = mat as THREE.Material & { map?: THREE.Texture | null };
      if (withMap.map && !withMap.map.userData?.sharedResource) {
        withMap.map.dispose();
      }
      mat.dispose();
    }
  });
}

const sharedShowroomFrameMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.25 }));
const sharedShowroomLoungeMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45, metalness: 0.05 }));
const sharedShowroomLotPadMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.52, metalness: 0.1 }));
const sharedShowroomWalkMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 }));
const sharedShowroomMktPadMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.65 }));
const sharedShowroomMktRingMat = markSharedRes(new THREE.MeshStandardMaterial({
  color: 0x10b981,
  emissive: 0x10b981,
  emissiveIntensity: 1.4,
  roughness: 0.25,
}));
const sharedShowroomDarkRoofMat = markSharedRes(new THREE.MeshStandardMaterial({
  color: 0x0f172a,
  roughness: 0.88,
  metalness: 0.18,
  envMapIntensity: 0.15,
}));
const sharedShowroomLiftRingMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 1.8 }));

const sharedLandPadGeo = markSharedRes(new THREE.BoxGeometry(22, 0.1, 20));
const sharedLandBorderGeo = markSharedRes(new THREE.BoxGeometry(22.6, 0.06, 20.6));
const sharedLandPostGeo = markSharedRes(new THREE.BoxGeometry(0.35, 3.6, 0.35));
const sharedLandSignGeo = markSharedRes(new THREE.PlaneGeometry(6.4, 1.85));
const sharedLandPostMat = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.3 }));
const sharedLandPadMatOwned = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x064e3b, roughness: 0.72, metalness: 0.12 }));
const sharedLandPadMatAvail = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.12 }));
const sharedLandBorderMatMine = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x34d399, emissiveIntensity: 0.9, roughness: 0.3 }));
const sharedLandBorderMatOther = markSharedRes(new THREE.MeshStandardMaterial({ color: 0x60a5fa, emissive: 0x60a5fa, emissiveIntensity: 0.9, roughness: 0.3 }));
const sharedLandBorderMatAvail = markSharedRes(new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 0.9, roughness: 0.3 }));

const sharedPedGeo = markSharedRes(new THREE.CylinderGeometry(2.2, 2.45, 0.24, 28));
const sharedPedRingGeo = markSharedRes((() => { const g = new THREE.TorusGeometry(2.32, 0.06, 8, 36); g.rotateX(Math.PI / 2); return g; })());
const sharedCeilRingGeo = markSharedRes((() => { const g = new THREE.TorusGeometry(1.75, 0.045, 8, 28); g.rotateX(Math.PI / 2); return g; })());
const sharedMktPedGeo = markSharedRes(new THREE.CylinderGeometry(1.35, 1.5, 0.22, 20));
const sharedMktRingGeo = markSharedRes((() => { const g = new THREE.TorusGeometry(1.4, 0.04, 8, 28); g.rotateX(Math.PI / 2); return g; })());
const sharedColGeo = markSharedRes(new THREE.BoxGeometry(0.56, FLOOR_HEIGHT, 0.56));
const sharedCapGeo = markSharedRes(new THREE.BoxGeometry(0.78, 0.22, 0.78));
const sharedDoorSignGeo = markSharedRes(new THREE.PlaneGeometry(4.4, 0.68));
const sharedExitSignGeo = markSharedRes(new THREE.PlaneGeometry(2.6, 0.54));
const sharedLiftSignGeo = markSharedRes(new THREE.PlaneGeometry(3.4, 0.72));
const sharedEarnBoardGeo = markSharedRes(new THREE.PlaneGeometry(6.2, 1.94));

export class CityEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private envMap: THREE.Texture;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  // World & Environment visuals
  private worldRefs!: CityWorldRefs;
  private ambientLight!: THREE.AmbientLight;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private showroomLightMain!: THREE.PointLight;
  private showroomLightUpper!: THREE.PointLight;
  private skyDome!: THREE.Mesh;
  private skyUniforms!: {
    uZenithColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uNightMix: { value: number };
  };
  private sunDisc!: THREE.Mesh;
  private moonDisc!: THREE.Mesh;
  private cloudsMesh!: THREE.InstancedMesh;
  private cloudItems: { x: number; y: number; z: number; sx: number; sy: number; sz: number; speed: number }[] = [];
  private rainMesh!: THREE.InstancedMesh;
  private rainDrops: { x: number; y: number; z: number; speed: number }[] = [];
  private smokePool: { sprite: THREE.Sprite; active: boolean; age: number; maxAge: number; vx: number; vz: number }[] = [];
  private smokeSpawnAcc = 0;
  private trafficCars: {
    rig: CarMeshRig;
    loopW: number;
    loopH: number;
    centerX: number;
    centerZ: number;
    progress: number;
    speed: number;
  }[] = [];
  private currentDayFactor = 1;

  // Dynamic Day/Night & Weather & Graphics state (starts in crystal clear sunlit day)
  private timePreset: TimePreset = 'noon';
  private timeOfDayHours = 12.6;
  private weatherSetting: WeatherMode | 'auto' = 'clear';
  private activeWeather: WeatherMode = 'clear';
  private autoWeatherTimer = 0;
  private graphicsSetting: GraphicsQuality = 'auto';
  private appliedQuality: 'low' | 'medium' | 'high' = 'high';
  private fpsSamples: number[] = [];
  private currentFps = 60;
  private lastTelemetryAt = 0;

  // Showrooms & Extra Land Plots
  private showroomVisuals = new Map<number, ShowroomVisual>();
  private dealershipTurntable: THREE.Group | null = null;
  private showroomFloorTex: THREE.CanvasTexture;
  private showroomsByPlot = new Map<number, PublicShowroomSummary>();
  private showroomsByOwnerUid = new Map<string, PublicShowroomSummary>();
  private ownerPlotsMap = new Map<string, number[]>();
  private plotByOwnerUid = new Map<string, number>();
  private primaryLevelByPlot = new Map<number, number>();
  private primaryExpansionByPlot = new Map<number, number>();
  private levelByPlot = new Map<number, number>();
  private expansionByPlot = new Map<number, number>();
  private liftByPlot = new Map<number, boolean>();
  private externalPlotOwners = new Map<number, { ownerUid: string; ownerName: string }>();
  private landPlotMarkersGroup = new THREE.Group();
  private landMarkerTextures: THREE.CanvasTexture[] = [];
  private lastLandMarkersKey = '';
  private interiorSunScale = 1;
  private interiorHemiScale = 1;
  private interiorEnvIntensity = 1;

  // Local Player & Driving State
  private localUid = '';
  private selfSnapshot: ShowroomSnapshot | null = null;
  private localRig: AvatarRig | null = null;
  private localPos = new THREE.Vector3(0, 0, 12);
  private localRotY = Math.PI;
  private localVelX = 0;
  private localVelZ = 0;
  private localSpeed = 0;
  private localAnim: AvatarAnimState = 'idle';
  private localFloor = 1;
  private onLiftNow = false;
  private liftRideTargetFloor: number | null = null;
  private jumpVelY = 0;
  private jumpOffsetY = 0;
  private remoteAvatars = new Map<string, RemoteAvatarState>();
  private pendingChatBubbles = new Map<string, { text: string; expiresAt: number }>();

  private isDriving = false;
  private localCarRig: CarMeshRig | null = null;
  private localCarChatSprite: THREE.Sprite | null = null;
  private activeChatBubbleText: string | null = null;
  private activeChatBubbleExpiresAt = 0;
  private localCarModel: CarModel = CAR_CATALOG[0];
  private localCarCustom: CarCustomization | undefined;
  private driveSpeed = 0; // m/s
  private driveHeading = 0; // radians
  private steerVisual = 0;
  private nitro = 100;
  private nitroCooldownSfxAt = 0;

  // Camera state (balanced sensitivity & continuous smooth orbit whether moving joystick or idle)
  private titleMode = true;
  private camYaw = 0;
  private camYawTarget = 0;
  private lastOrbitDir: 1 | -1 = 1;
  private camPitch = 0.24;
  private camDistance = 4.2;
  private cameraSensitivity = 1.0;
  private autoOrbitSpeed = 0;
  private rotatedLandscape = false;
  private camCurrentPos = new THREE.Vector3(0, 6, 18);
  private camCurrentLook = new THREE.Vector3(0, 1.5, 0);

  // Input state
  private keys = new Set<string>();
  private joystick = { x: 0, y: 0 };
  private touchSprint = false;
  private touchDrive = { throttle: 0, brake: 0, steer: 0, nitro: false, handbrake: false };
  private draggingCam = false;
  private activePointerId: number | null = null;
  private lastPointer = { x: 0, y: 0 };

  // Networking & UI callbacks
  private onMoveEmit?: (pos: {
    x: number;
    y: number;
    z: number;
    rotY: number;
    anim: AvatarAnimState;
    floor: number;
    airborne?: boolean;
    driving?: DrivingVehicleSync | null;
    carriedCar?: CarriedVehicleSync | null;
    seq?: number;
    sentAt?: number;
  }) => void;
  private onZoneChange?: (zone: ActiveZoneInfo) => void;
  private onProximityChange?: (info: ProximityInfo) => void;
  private onTelemetry?: (telemetry: EngineTelemetry) => void;
  private lastMoveEmitAt = 0;
  private moveSeq = 0;
  private lastEmittedAnim: AvatarAnimState = 'idle';
  private lastEmittedDriving = false;
  private lastEmittedAirborne = false;
  private lastEmittedFloor = 1;
  private lastEmittedCarriedCarId: string | null = null;
  private lastEmittedRotY = Math.PI;
  private lastZoneKey = '';
  private lastProximityKey = '';

  // Floating "+$" popup pool
  private popupPool: FloatingPopup[] = [];
  private popupTexCache = new Map<string, THREE.CanvasTexture>();
  private popupTimer = 0;

  constructor(
    container: HTMLElement,
    callbacks: {
      onMoveEmit?: (pos: {
        x: number;
        y: number;
        z: number;
        rotY: number;
        anim: AvatarAnimState;
        floor: number;
        airborne?: boolean;
        driving?: DrivingVehicleSync | null;
        carriedCar?: CarriedVehicleSync | null;
        seq?: number;
        sentAt?: number;
      }) => void;
      onZoneChange?: (zone: ActiveZoneInfo) => void;
      onProximityChange?: (info: ProximityInfo) => void;
      onTelemetry?: (telemetry: EngineTelemetry) => void;
    },
  ) {
    this.container = container;
    this.onMoveEmit = callbacks.onMoveEmit;
    this.onZoneChange = callbacks.onZoneChange;
    this.onProximityChange = callbacks.onProximityChange;
    this.onTelemetry = callbacks.onTelemetry;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = 0x7dd3fc;
    this.scene.background = new THREE.Color(skyColor);
    this.scene.fog = new THREE.FogExp2(skyColor, 0.00042);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    pmremGenerator.dispose();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.25, 920);
    this.camera.position.copy(this.camCurrentPos);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.showroomFloorTex = createShowroomFloorTexture(maxAniso);
    this.showroomFloorTex.repeat.set(3, 3);
    this.showroomFloorTex.userData.sharedResource = true;

    this.setupLighting();
    this.setupSkyDomeAndClouds();
    this.worldRefs = buildMassiveCityWorld(this.scene, maxAniso);
    this.scene.add(this.landPlotMarkersGroup);
    this.buildDealershipPavilion();
    this.refreshLandPlotMarkers();
    this.initAmbientTraffic();
    this.initRainSystem();
    this.initSmokePool();
    this.initPopupPool();
    this.bindInputs();

    if (this.isSoftwareGl) {
      this.applyQualityPreset('low');
      this.camera.far = 460;
      this.camera.updateProjectionMatrix();
    } else {
      this.renderer.compile(this.scene, this.camera);
    }

    this.clock.start();
    this.startLoop();
  }

  private setupLighting(): void {
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.38);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 1.42);
    this.hemiLight.position.set(0, 120, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7ed, 3.25);
    this.sunLight.position.set(90, 140, 80);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.85);
    this.rimLight.position.set(-80, 50, -70);
    this.scene.add(this.rimLight);

    // 2 pooled active showroom interior lights (respecting strict <= 4 PointLight budget)
    this.showroomLightMain = new THREE.PointLight(0xfffdf5, 28, 36, 1.15);
    this.showroomLightMain.position.set(0, 4.8, 0);
    this.showroomLightMain.visible = false;
    this.scene.add(this.showroomLightMain);

    this.showroomLightUpper = new THREE.PointLight(0xe0f2fe, 18, 34, 1.15);
    this.showroomLightUpper.position.set(0, 10.2, 0);
    this.showroomLightUpper.visible = false;
    this.scene.add(this.showroomLightUpper);
  }

  private setupSkyDomeAndClouds(): void {
    this.skyUniforms = {
      uZenithColor: { value: new THREE.Color(0x0284c7) },
      uHorizonColor: { value: new THREE.Color(0xe0f2fe) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.78, 0.3).normalize() },
      uNightMix: { value: 0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uNightMix;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.52));
          float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
          sky += vec3(1.0, 0.85, 0.55) * pow(sunAmt, 12.0) * (1.0 - uNightMix) * 0.48;
          // Crisp procedural starfield in upper sky at night
          if (uNightMix > 0.15 && dir.y > 0.08) {
            vec2 starCell = floor(dir.xz / max(0.15, dir.y) * 95.0);
            float rnd = fract(sin(dot(starCell, vec2(12.9898, 78.233))) * 43758.5453);
            if (rnd > 0.992) {
              sky += vec3(0.85, 0.92, 1.0) * uNightMix * smoothstep(0.08, 0.35, dir.y);
            }
          }
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(680, 24, 16), skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    this.sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb, fog: false, depthWrite: false }),
    );
    this.scene.add(this.sunDisc);

    this.moonDisc = new THREE.Mesh(
      new THREE.CircleGeometry(14, 20),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, fog: false, depthWrite: false }),
    );
    this.scene.add(this.moonDisc);

    // Drifting Bright White Daylight Cloud Layer (InstancedMesh)
    const cloudCount = 30;
    const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.cloudsMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
    this.cloudsMesh.frustumCulled = false;
    for (let i = 0; i < cloudCount; i++) {
      this.cloudItems.push({
        x: (Math.random() - 0.5) * 960,
        y: 120 + Math.random() * 48,
        z: (Math.random() - 0.5) * 960,
        sx: 24 + Math.random() * 28,
        sy: 5.0 + Math.random() * 4.5,
        sz: 14 + Math.random() * 18,
        speed: 2.2 + Math.random() * 2.4,
      });
    }
    this.scene.add(this.cloudsMesh);
  }

  private initAmbientTraffic(): void {
    // Cruiser car pool + Mumbai Kaali-Peeli iconic taxis driving continuously along outer & midtown boulevards
    const sedanModels = CAR_CATALOG.filter(
      (c) => c.tier <= 4 && (c.bodyStyle === 'sedan' || c.bodyStyle === 'suv' || c.bodyStyle === 'sports'),
    );
    const loops = [
      { cx: 0, cz: -17.5, w: 432, h: 477, count: 8, speed: 15.5 }, // Outer Ring Highway
      { cx: 0, cz: -18, w: 432, h: 172, count: 6, speed: 13.5 }, // Downtown - Marine Drive Express
    ];

    let seed = 0;
    for (const loop of loops) {
      for (let i = 0; i < loop.count; i++) {
        const model = sedanModels[(seed * 5 + i * 3) % sedanModels.length] || CAR_CATALOG[0];
        const isKaaliPeeli = seed % 3 === 0 && model.bodyStyle === 'sedan';
        const rig = buildCarRig(
          model,
          isKaaliPeeli ? '#0f172a' : undefined,
          isKaaliPeeli ? { paintColor: '#0f172a', rimColor: '#facc15' } : undefined,
        );
        if (isKaaliPeeli) {
          const taxiRoof = new THREE.Mesh(
            new THREE.BoxGeometry(1.38, 0.08, 1.55),
            new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 }),
          );
          taxiRoof.position.set(0, 1.18, -0.15);
          rig.bodyTiltGroup.add(taxiRoof);
        }
        this.scene.add(rig.group);
        this.trafficCars.push({
          rig,
          loopW: loop.w,
          loopH: loop.h,
          centerX: loop.cx,
          centerZ: loop.cz,
          progress: i / loop.count,
          speed: loop.speed + (seed % 3) * 1.4,
        });
        seed++;
      }
    }
  }

  private initSmokePool(): void {
    const tex = createSmokePuffTexture();
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({ sprite, active: false, age: 0, maxAge: 0.7, vx: 0, vz: 0 });
    }
  }

  private spawnTireSmoke(x: number, y: number, z: number): void {
    const slot = this.smokePool.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.65;
    slot.vx = (Math.random() - 0.5) * 1.6;
    slot.vz = (Math.random() - 0.5) * 1.6;
    slot.sprite.position.set(x, y + 0.25, z);
    slot.sprite.scale.set(0.65, 0.65, 1);
    slot.sprite.material.opacity = 0.52;
    slot.sprite.visible = true;
  }

  private initRainSystem(): void {
    const count = 420;
    const dropGeo = new THREE.BoxGeometry(0.03, 0.75, 0.03);
    const dropMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, count);
    this.rainMesh.visible = false;
    this.rainMesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.rainDrops.push({
        x: (Math.random() - 0.5) * 75,
        y: Math.random() * 28,
        z: (Math.random() - 0.5) * 75,
        speed: 24 + Math.random() * 14,
      });
    }
    this.scene.add(this.rainMesh);
  }

  private buildDealershipPavilion(): void {
    const group = new THREE.Group();
    group.position.set(DEALERSHIP_POS.x, 0, DEALERSHIP_POS.z);

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(26, 0.35, 18),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.25, metalness: 0.15 }),
    );
    base.position.y = 0.175;
    base.receiveShadow = true;
    group.add(base);

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.25 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      metalness: 0.15,
      clearcoat: 1.0,
    });

    const roof = new THREE.Mesh(new THREE.BoxGeometry(26.5, 0.7, 18.5), steelMat);
    roof.position.y = 7.4;
    roof.castShadow = true;
    group.add(roof);

    const neonTrim = new THREE.Mesh(
      new THREE.BoxGeometry(26.7, 0.22, 18.7),
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.8,
      }),
    );
    neonTrim.position.y = 7.45;
    group.add(neonTrim);

    const colGeo = new THREE.BoxGeometry(0.7, 7.1, 0.7);
    for (const cx of [-12.4, -4.5, 4.5, 12.4]) {
      for (const cz of [-8.4, 8.4]) {
        const col = new THREE.Mesh(colGeo, steelMat);
        col.position.set(cx, 3.75, cz);
        col.castShadow = true;
        group.add(col);
      }
    }

    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(24.4, 6.8, 0.16), glassMat);
    backGlass.position.set(0, 3.7, -8.4);
    group.add(backGlass);

    const sideGlassL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 6.8, 16.4), glassMat);
    sideGlassL.position.set(-12.4, 3.7, 0);
    group.add(sideGlassL);

    const sideGlassR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 6.8, 16.4), glassMat);
    sideGlassR.position.set(12.4, 3.7, 0);
    group.add(sideGlassR);

    const signTex = createSignboardTexture('APEX DEALERSHIP', '64 MODELS · $1 TO $40T', '#22d3ee');
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 3.1),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.position.set(0, 9.4, 8.8);
    group.add(sign);

    const turntable = new THREE.Group();
    turntable.position.set(0, 0.36, -1.5);
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.5, 0.28, 32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.25 }),
    );
    disc.position.y = 0.14;
    turntable.add(disc);

    const discRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.35, 0.08, 10, 48),
      new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 2.0 }),
    );
    discRing.rotation.x = Math.PI / 2;
    discRing.position.y = 0.28;
    turntable.add(discRing);

    const heroCar = CAR_BY_ID['t8-singularity-x'];
    if (heroCar) {
      const heroMesh = buildCarMesh(heroCar);
      heroMesh.position.y = 0.28;
      heroMesh.scale.setScalar(1.18);
      turntable.add(heroMesh);
    }
    this.dealershipTurntable = turntable;
    group.add(turntable);

    const interactRing = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 3.6, 36),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    interactRing.rotation.x = -Math.PI / 2;
    interactRing.position.set(0, 0.08, 10.5);
    group.add(interactRing);

    this.scene.add(group);
  }

  private initPopupPool(): void {
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.scale.set(2.5, 0.65, 1);
      this.scene.add(sprite);
      this.popupPool.push({
        sprite,
        active: false,
        age: 0,
        maxAge: 1.5,
        startY: 0,
      });
    }
  }

  private spawnIncomePopup(worldPos: THREE.Vector3, incomePerSec: number): void {
    const slot = this.popupPool.find((p) => !p.active);
    if (!slot) return;

    const label = `+${formatMoney(incomePerSec)}`;
    let tex = this.popupTexCache.get(label);
    if (!tex) {
      tex = createPopupTextTexture(label);
      this.popupTexCache.set(label, tex);
    }
    slot.sprite.material.map = tex;
    slot.sprite.material.opacity = 1;
    slot.sprite.position.set(worldPos.x, worldPos.y + 1.85, worldPos.z);
    slot.startY = worldPos.y + 1.85;
    slot.age = 0;
    slot.maxAge = 1.45;
    slot.active = true;
    slot.sprite.visible = true;
  }

  public updateSelfSnapshot(self: ShowroomSnapshot): void {
    this.selfSnapshot = self;
    this.refreshPropertySigns();
    this.refreshLandPlotMarkers();
    if (this.localRig) {
      setAvatarCarriedCar(
        this.localRig,
        self.carriedCar?.carId,
        self.carriedCar?.color || (self.carriedCar ? CAR_BY_ID[self.carriedCar.carId]?.primaryColor : undefined),
      );
    }
    if (this.isDriving) {
      this.rebuildActiveLocalCarMesh();
    }
  }

  private refreshPropertySigns(): void {
    const publicOwners = new Map<string, string>();
    for (const sr of this.showroomsByOwnerUid.values()) {
      for (const propId of sr.ownedProperties || []) {
        if (!publicOwners.has(propId)) {
          publicOwners.set(propId, sr.ownerName);
        }
      }
    }
    this.worldRefs.updatePropertiesOwnership(this.selfSnapshot?.ownedProperties || [], publicOwners);
  }

  public setExternalPlotOwners(owners: Record<number, { ownerUid: string; ownerName: string }>): void {
    this.externalPlotOwners.clear();
    for (const [rawIdx, info] of Object.entries(owners || {})) {
      const idx = Number(rawIdx);
      if (Number.isInteger(idx) && info?.ownerUid) {
        this.externalPlotOwners.set(idx, {
          ownerUid: info.ownerUid,
          ownerName: info.ownerName || 'Owner',
        });
      }
    }
    this.refreshLandPlotMarkers();
  }

  private refreshLandPlotMarkers(): void {
    const ownersByLandIdx = new Map<number, { ownerUid: string; ownerName: string; built: boolean }>();
    for (const [idx, ext] of this.externalPlotOwners.entries()) {
      ownersByLandIdx.set(idx, {
        ownerUid: ext.ownerUid,
        ownerName: ext.ownerName,
        built: false,
      });
    }
    for (const sr of this.showroomsByOwnerUid.values()) {
      for (const branch of sr.ownedPlots || []) {
        ownersByLandIdx.set(branch.plotIndex, {
          ownerUid: sr.ownerUid,
          ownerName: sr.ownerName,
          built: branch.built,
        });
      }
    }
    if (this.selfSnapshot) {
      for (const branch of this.selfSnapshot.ownedPlots || []) {
        ownersByLandIdx.set(branch.plotIndex, {
          ownerUid: this.selfSnapshot.ownerUid,
          ownerName: this.selfSnapshot.ownerName,
          built: branch.built,
        });
      }
    }

    const keyParts: string[] = [this.localUid || ''];
    for (const def of PURCHASABLE_LAND_PLOTS) {
      const owner = ownersByLandIdx.get(def.plotIndex);
      if (owner) {
        keyParts.push(`${def.plotIndex}:${owner.ownerUid}:${owner.ownerName}:${owner.built ? 1 : 0}`);
      }
    }
    const markersKey = keyParts.join('|');
    if (markersKey === this.lastLandMarkersKey) {
      return;
    }
    this.lastLandMarkersKey = markersKey;

    while (this.landPlotMarkersGroup.children.length > 0) {
      const child = this.landPlotMarkersGroup.children[0];
      this.landPlotMarkersGroup.remove(child);
      disposeNonSharedResources(child);
    }
    for (const tex of this.landMarkerTextures) {
      tex.dispose();
    }
    this.landMarkerTextures = [];

    for (const def of PURCHASABLE_LAND_PLOTS) {
      const owner = ownersByLandIdx.get(def.plotIndex);
      if (owner?.built) continue; // Full 3D branch showroom renders here instead

      const plotGroup = new THREE.Group();
      plotGroup.position.set(def.x, 0, def.z);
      plotGroup.rotation.y = def.rotY;

      const isMine = Boolean(owner && this.localUid && owner.ownerUid === this.localUid);
      const borderHex = owner ? (isMine ? '#34d399' : '#60a5fa') : '#facc15';

      const pad = new THREE.Mesh(
        sharedLandPadGeo,
        owner ? sharedLandPadMatOwned : sharedLandPadMatAvail,
      );
      pad.position.y = 0.05;
      pad.receiveShadow = true;
      plotGroup.add(pad);

      const border = new THREE.Mesh(
        sharedLandBorderGeo,
        owner ? (isMine ? sharedLandBorderMatMine : sharedLandBorderMatOther) : sharedLandBorderMatAvail,
      );
      border.position.y = 0.03;
      plotGroup.add(border);

      const postL = new THREE.Mesh(sharedLandPostGeo, sharedLandPostMat);
      postL.position.set(-2.4, 1.8, 0);
      const postR = new THREE.Mesh(sharedLandPostGeo, sharedLandPostMat);
      postR.position.set(2.4, 1.8, 0);
      plotGroup.add(postL, postR);

      const priceText = owner
        ? isMine
          ? `YOUR PLOT · ${owner.ownerName.toUpperCase()}`
          : `OWNED BY ${owner.ownerName.toUpperCase()}`
        : `FOR SALE · ${formatMoney(def.price)}`;
      const statusText = owner
        ? isMine
          ? `BUILD SHOWROOM · ${formatMoney(def.buildCost)}`
          : 'OWNED LAND PLOT'
        : `${def.district} · BUILD ${formatMoney(def.buildCost)}`;

      const signTex = createLandPlotSignTexture(def.name.toUpperCase(), priceText, statusText, borderHex);
      this.landMarkerTextures.push(signTex);
      const signFront = new THREE.Mesh(
        sharedLandSignGeo,
        new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide }),
      );
      signFront.position.set(0, 3.3, 0);
      plotGroup.add(signFront);

      this.landPlotMarkersGroup.add(plotGroup);
    }
  }

  public syncShowrooms(list: PublicShowroomSummary[]): void {
    const activeOwners = new Set(list.map((s) => s.ownerUid));
    for (const ownerUid of Array.from(this.showroomsByOwnerUid.keys())) {
      if (!activeOwners.has(ownerUid)) {
        this.removeShowroom(ownerUid);
      }
    }
    for (const [plotIndex, vis] of Array.from(this.showroomVisuals.entries())) {
      if (!activeOwners.has(vis.ownerUid)) {
        this.removePlotVisual(plotIndex, vis.ownerUid);
      }
    }
    // Keep one primary owner per plotIndex so a stale snapshot never visually evicts another live owner
    const seenPrimaryPlotOwners = new Map<number, PublicShowroomSummary>();
    const dedupedList: PublicShowroomSummary[] = [];
    for (const sr of list) {
      const existing = seenPrimaryPlotOwners.get(sr.plotIndex);
      if (!existing) {
        seenPrimaryPlotOwners.set(sr.plotIndex, sr);
        dedupedList.push(sr);
      } else if ((Number(sr.updatedAt) || 0) > (Number(existing.updatedAt) || 0)) {
        const idx = dedupedList.indexOf(existing);
        if (idx >= 0) dedupedList[idx] = sr;
        seenPrimaryPlotOwners.set(sr.plotIndex, sr);
      }
    }
    for (const sr of dedupedList) {
      this.upsertShowroom(sr);
    }
    this.refreshPropertySigns();
    this.refreshLandPlotMarkers();
  }

  private disposeShowroomVisual(vis: ShowroomVisual): void {
    this.scene.remove(vis.group);
    vis.signTex?.dispose();
    vis.earnTex?.dispose();
    for (const entry of vis.carByInstanceId.values()) {
      entry.labelTex.dispose();
    }
    for (const entry of vis.marketByKey.values()) {
      entry.labelTex.dispose();
    }
    for (const t of vis.extraTextures) t.dispose();
    disposeNonSharedResources(vis.group);
  }

  private removePlotVisual(plotIndex: number, ownerUid?: string): void {
    const vis = this.showroomVisuals.get(plotIndex);
    if (vis && (!ownerUid || vis.ownerUid === ownerUid)) {
      this.disposeShowroomVisual(vis);
      this.showroomVisuals.delete(plotIndex);
    }
    const existingSr = this.showroomsByPlot.get(plotIndex);
    if (existingSr && (!ownerUid || existingSr.ownerUid === ownerUid)) {
      this.showroomsByPlot.delete(plotIndex);
      this.primaryLevelByPlot.delete(plotIndex);
      this.primaryExpansionByPlot.delete(plotIndex);
      this.levelByPlot.delete(plotIndex);
      this.expansionByPlot.delete(plotIndex);
      this.liftByPlot.delete(plotIndex);
    }
  }

  public removeShowroom(ownerUid: string, plotIndexHint?: number): void {
    const owned = this.ownerPlotsMap.get(ownerUid) || [];
    for (const idx of owned) {
      this.removePlotVisual(idx, ownerUid);
    }
    this.ownerPlotsMap.delete(ownerUid);
    const trackedPrimary = this.plotByOwnerUid.get(ownerUid);
    if (trackedPrimary !== undefined) {
      this.removePlotVisual(trackedPrimary, ownerUid);
      this.plotByOwnerUid.delete(ownerUid);
    }
    if (plotIndexHint !== undefined) {
      this.removePlotVisual(plotIndexHint, ownerUid);
    }
    this.showroomsByOwnerUid.delete(ownerUid);
    this.refreshPropertySigns();
    this.refreshLandPlotMarkers();
  }

  public upsertShowroom(sr: PublicShowroomSummary): void {
    const nextPlotIndices = [
      sr.plotIndex,
      ...((sr.ownedPlots || []).filter((b) => b.built).map((b) => b.plotIndex)),
    ];
    const prevOwned = this.ownerPlotsMap.get(sr.ownerUid) || [];
    for (const oldIdx of prevOwned) {
      if (!nextPlotIndices.includes(oldIdx)) {
        this.removePlotVisual(oldIdx, sr.ownerUid);
      }
    }
    const prevPrimary = this.plotByOwnerUid.get(sr.ownerUid);
    if (prevPrimary !== undefined && prevPrimary !== sr.plotIndex) {
      this.removePlotVisual(prevPrimary, sr.ownerUid);
    }

    this.showroomsByOwnerUid.set(sr.ownerUid, sr);
    this.plotByOwnerUid.set(sr.ownerUid, sr.plotIndex);
    this.ownerPlotsMap.set(sr.ownerUid, nextPlotIndices);

    this.primaryLevelByPlot.set(sr.plotIndex, sr.level);
    this.primaryExpansionByPlot.set(sr.plotIndex, Math.max(0, Math.floor(sr.expansionLevel || 0)));

    this.buildShowroomBuilding({
      sr,
      plotIndex: sr.plotIndex,
      level: sr.level,
      lightsLevel: sr.lightsLevel || 0,
      expansionLevel: sr.expansionLevel || 0,
      hasLift: Boolean(sr.hasLift),
      placedCars: sr.placedCars,
      marketListings: sr.marketListings || [],
      isPrimary: true,
    });

    for (const branch of sr.ownedPlots || []) {
      if (!branch.built) continue;
      this.buildShowroomBuilding({
        sr,
        plotIndex: branch.plotIndex,
        level: branch.level,
        lightsLevel: branch.lightsLevel ?? sr.lightsLevel ?? 0,
        expansionLevel: branch.expansionLevel ?? 0,
        hasLift: Boolean(branch.hasLift),
        placedCars: branch.placedCars || [],
        marketListings: [],
        isPrimary: false,
      });
    }

    this.refreshPropertySigns();
    this.refreshLandPlotMarkers();
  }

  private syncShowroomDynamicContent(
    vis: ShowroomVisual,
    sr: PublicShowroomSummary,
    plotIndex: number,
    level: number,
    expLv: number,
    placedCars: PlacedCar[],
    marketListings: MarketplaceListing[],
    isPrimary: boolean,
    preservedRotYById?: Map<string, number>,
  ): void {
    const plot = getPlot(plotIndex);
    const incomeCents = Math.round((sr.incomePerSec || 0) * 100);
    const nextSignKey = `${sr.ownerName}|${sr.avatarColor}|${level}|${incomeCents}|${isPrimary ? 1 : 0}`;
    if (nextSignKey !== vis.signKey) {
      const subtitle = isPrimary
        ? `LVL ${level} · ${formatMoney(sr.incomePerSec)}/s`
        : `BRANCH · ${plot.label.toUpperCase()} · ${formatMoney(sr.incomePerSec)}/s`;
      const nextSignTex = createSignboardTexture(sr.ownerName.toUpperCase(), subtitle, sr.avatarColor);
      const signMat = vis.signMesh.material as THREE.MeshBasicMaterial;
      vis.signTex?.dispose();
      signMat.map = nextSignTex;
      signMat.needsUpdate = true;
      vis.signTex = nextSignTex;
      vis.signKey = nextSignKey;
    }

    const nextEarnKey = `${sr.ownerName}|${incomeCents}|${level}|${placedCars.length}|${sr.avatarColor}`;
    if (nextEarnKey !== vis.earnKey) {
      const nextEarnTex = createEarningsBoardTexture(
        sr.ownerName,
        formatMoney(sr.incomePerSec),
        level,
        placedCars.length,
        sr.avatarColor,
      );
      const earnMat = vis.earnBoardMesh.material as THREE.MeshBasicMaterial;
      vis.earnTex?.dispose();
      earnMat.map = nextEarnTex;
      earnMat.needsUpdate = true;
      vis.earnTex = nextEarnTex;
      vis.earnKey = nextEarnKey;
    }

    const offsets = getPedestalOffsets(level, expLv);
    const nextCarIds = new Set<string>();
    for (const placed of placedCars) {
      if (placed.floor < 1 || placed.floor > level) continue;
      const model = CAR_BY_ID[placed.carId];
      if (!model) continue;
      nextCarIds.add(placed.instanceId);

      const offset = offsets[placed.slot % offsets.length];
      const carY = (placed.floor - 1) * FLOOR_HEIGHT + 0.39;
      const effIncome = getEffectiveCarIncome(model.incomePerSec, placed.custom);
      const carLv = getCarLevel(placed.custom);
      const nextUpgradeCost = carLv >= MAX_CAR_LEVEL ? null : getCarLevelUpgradeCost(model.price, carLv);
      const wp = getPedestalWorldPosition(plotIndex, placed.floor, placed.slot, level, expLv);

      const visualSig = [
        placed.carId,
        placed.color || '',
        placed.custom?.paintColor || '',
        placed.custom?.rimColor || '',
        placed.custom?.neonColor || '',
        carLv,
        placed.custom?.engineLevel || 0,
        placed.custom?.turboLevel || 0,
        placed.custom?.handlingLevel || 0,
        sr.avatarColor,
      ].join('|');
      const fullKey = `${visualSig}|${placed.floor}|${placed.slot}|${level}|${expLv}`;

      const prev = vis.carByInstanceId.get(placed.instanceId);
      if (prev && prev.fullKey === fullKey) {
        continue;
      }
      if (prev && prev.visualSig === visualSig) {
        prev.mesh.position.set(offset.x, carY, offset.z);
        prev.mesh.rotation.y = offset.rotY;
        prev.labelSprite.position.set(offset.x, carY + 2.35, offset.z);
        prev.floor = placed.floor;
        prev.slot = placed.slot;
        prev.carLevel = carLv;
        prev.incomePerSec = effIncome;
        prev.nextUpgradeCost = nextUpgradeCost;
        prev.fullKey = fullKey;
        prev.worldPos.set(wp.x, wp.y, wp.z);
        continue;
      }

      const initialRotY = prev ? prev.mesh.rotation.y : (preservedRotYById?.get(placed.instanceId) ?? offset.rotY);
      if (prev) {
        vis.carsGroup.remove(prev.mesh);
        vis.carsGroup.remove(prev.labelSprite);
        disposeNonSharedResources(prev.mesh);
        (prev.labelSprite.material as THREE.SpriteMaterial).dispose();
        prev.labelTex.dispose();
      }

      const carMesh = buildCarMesh(model, placed.color, placed.custom, { castShadow: false });
      carMesh.position.set(offset.x, carY, offset.z);
      carMesh.rotation.y = initialRotY;
      vis.carsGroup.add(carMesh);

      const labelTex = createCarLabelTexture(
        `${model.brand} ${model.name} · Lv ${carLv}`,
        `+${formatMoney(effIncome)}/s`,
        sr.avatarColor,
      );
      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false }),
      );
      labelSprite.position.set(offset.x, carY + 2.35, offset.z);
      labelSprite.scale.set(2.9, 0.72, 1);
      vis.carsGroup.add(labelSprite);

      vis.carByInstanceId.set(placed.instanceId, {
        instanceId: placed.instanceId,
        carId: placed.carId,
        name: `${model.brand} ${model.name}`,
        floor: placed.floor,
        slot: placed.slot,
        carLevel: carLv,
        incomePerSec: effIncome,
        nextUpgradeCost,
        mesh: carMesh,
        labelSprite,
        labelTex,
        visualSig,
        fullKey,
        worldPos: new THREE.Vector3(wp.x, wp.y, wp.z),
      });
    }

    for (const [instanceId, prev] of Array.from(vis.carByInstanceId.entries())) {
      if (!nextCarIds.has(instanceId)) {
        vis.carsGroup.remove(prev.mesh);
        vis.carsGroup.remove(prev.labelSprite);
        disposeNonSharedResources(prev.mesh);
        (prev.labelSprite.material as THREE.SpriteMaterial).dispose();
        prev.labelTex.dispose();
        vis.carByInstanceId.delete(instanceId);
      }
    }
    vis.carEntries = Array.from(vis.carByInstanceId.values());

    // Outdoor 4-Podium Marketplace Displays (2 left, 2 right)
    const mktOffsets = getMarketplacePodiumOffsets(level, expLv);
    const nextMarketKeys = new Set<string>();
    if (isPrimary) {
      for (const listing of marketListings) {
        const mModel = CAR_BY_ID[listing.carId];
        if (!mModel) continue;
        const mKey = `${listing.slot}:${listing.instanceId}`;
        nextMarketKeys.add(mKey);
        const sellerLabel = listing.sellerName || sr.ownerName;
        const carLv = getCarLevel(listing.custom);
        const fullKey = [
          listing.carId,
          listing.slot,
          listing.price,
          sellerLabel,
          listing.color || '',
          listing.custom?.paintColor || '',
          listing.custom?.rimColor || '',
          listing.custom?.neonColor || '',
          carLv,
          sr.avatarColor || '#10b981',
          level,
          expLv,
        ].join('|');

        const prevM = vis.marketByKey.get(mKey);
        if (prevM && prevM.fullKey === fullKey) {
          continue;
        }
        if (prevM) {
          vis.marketGroup.remove(prevM.mesh);
          vis.marketGroup.remove(prevM.labelSprite);
          disposeNonSharedResources(prevM.mesh);
          (prevM.labelSprite.material as THREE.SpriteMaterial).dispose();
          prevM.labelTex.dispose();
        }

        const off = mktOffsets[listing.slot % mktOffsets.length];
        const mCar = buildCarMesh(mModel, listing.color, listing.custom, { castShadow: false });
        mCar.scale.setScalar(0.58);
        mCar.position.set(off.x, 0.26, off.z);
        vis.marketGroup.add(mCar);

        const effIncome = getEffectiveCarIncome(mModel.incomePerSec, listing.custom);
        const mTex = createPodiumLabelTexture(
          `${mModel.brand} ${mModel.name} · Lv ${carLv}`,
          `${formatMoney(listing.price)} · +${formatMoney(effIncome)}/s`,
          `Owner: ${sellerLabel}`,
          sr.avatarColor || '#10b981',
        );
        const mSprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: mTex, transparent: true, depthWrite: false }),
        );
        mSprite.position.set(off.x, 2.24, off.z);
        mSprite.scale.set(2.95, 0.88, 1);
        vis.marketGroup.add(mSprite);

        vis.marketByKey.set(mKey, {
          key: mKey,
          fullKey,
          mesh: mCar,
          labelSprite: mSprite,
          labelTex: mTex,
        });
      }
    }

    for (const [mKey, prevM] of Array.from(vis.marketByKey.entries())) {
      if (!nextMarketKeys.has(mKey)) {
        vis.marketGroup.remove(prevM.mesh);
        vis.marketGroup.remove(prevM.labelSprite);
        disposeNonSharedResources(prevM.mesh);
        (prevM.labelSprite.material as THREE.SpriteMaterial).dispose();
        prevM.labelTex.dispose();
        vis.marketByKey.delete(mKey);
      }
    }
  }

  private buildShowroomBuilding(opts: {
    sr: PublicShowroomSummary;
    plotIndex: number;
    level: number;
    lightsLevel: number;
    expansionLevel: number;
    hasLift: boolean;
    placedCars: PlacedCar[];
    marketListings: MarketplaceListing[];
    isPrimary: boolean;
  }): void {
    const { sr, plotIndex, level, placedCars, marketListings, isPrimary } = opts;
    const expLv = Math.max(0, Math.floor(opts.expansionLevel || 0));
    const lightsLv = Math.max(0, Math.floor(opts.lightsLevel || 0));
    const hasLift = Boolean(opts.hasLift || level > 1);
    const lp = getShowroomLightingProfile(lightsLv);

    const structureKey = JSON.stringify({
      uid: sr.ownerUid,
      color: sr.avatarColor,
      plotIndex,
      level,
      lightsLv,
      expLv,
      hasLift,
      isPrimary,
    });

    const old = this.showroomVisuals.get(plotIndex);
    if (old && old.structureKey === structureKey) {
      this.showroomsByPlot.set(plotIndex, sr);
      this.levelByPlot.set(plotIndex, level);
      this.expansionByPlot.set(plotIndex, expLv);
      this.liftByPlot.set(plotIndex, hasLift);
      this.syncShowroomDynamicContent(old, sr, plotIndex, level, expLv, placedCars, marketListings, isPrimary);
      return;
    }

    let preservedDoorOpen = 0;
    let preservedLiftCurrentY: number | null = null;
    let preservedLiftTargetY: number | null = null;
    let preservedRotYById: Map<string, number> | undefined;
    if (old) {
      if (old.ownerUid !== sr.ownerUid) {
        this.plotByOwnerUid.delete(old.ownerUid);
      } else {
        preservedDoorOpen = old.doors.openAmount;
        if (old.lift) {
          const maxFloorY = getShowroomFloorY(level);
          preservedLiftCurrentY = Math.min(old.lift.currentY, maxFloorY);
          preservedLiftTargetY = Math.min(old.lift.targetY, maxFloorY);
        }
        preservedRotYById = new Map();
        for (const e of old.carEntries) {
          preservedRotYById.set(e.instanceId, e.mesh.rotation.y);
        }
      }
      this.disposeShowroomVisual(old);
    }

    this.showroomsByPlot.set(plotIndex, sr);
    this.levelByPlot.set(plotIndex, level);
    this.expansionByPlot.set(plotIndex, expLv);
    this.liftByPlot.set(plotIndex, hasLift);

    const plot = getPlot(plotIndex);
    const group = new THREE.Group();
    group.position.set(plot.x, 0, plot.z);
    group.rotation.y = plot.rotY;

    const { width, depth } = getShowroomDimensions(level, expLv);
    const halfW = width / 2;
    const halfD = depth / 2;
    const offsets = getPedestalOffsets(level, expLv);

    const colMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(lp.colColor),
      metalness: 0.22,
      roughness: 0.28,
      envMapIntensity: lightsLv === 0 ? 0.25 : 1.0,
    });
    const frameMat = sharedShowroomFrameMat;
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      metalness: 0.85,
      roughness: 0.2,
      envMapIntensity: lightsLv === 0 ? 0.35 : 1.15,
    });
    const marbleMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(lp.marbleColor),
      emissive: new THREE.Color(lp.marbleColor),
      emissiveIntensity: lp.marbleEmissive,
      roughness: 0.18,
      metalness: 0.08,
      envMapIntensity: lightsLv === 0 ? 0.2 : 1.1,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(lp.glassColor),
      transparent: true,
      opacity: lp.glassOpacity,
      roughness: lightsLv === 0 ? 0.14 : 0.04,
      metalness: 0.12,
      clearcoat: 1.0,
      envMapIntensity: lightsLv === 0 ? 0.35 : 1.2,
    });
    const doorGlassMat = new THREE.MeshPhysicalMaterial({
      color: lightsLv === 0 ? 0x334155 : 0xe0f2fe,
      transparent: true,
      opacity: lightsLv === 0 ? 0.45 : 0.32,
      roughness: 0.04,
      metalness: 0.14,
      clearcoat: 1.0,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(sr.avatarColor),
      emissive: new THREE.Color(sr.avatarColor),
      emissiveIntensity: lp.accentEmissive,
      roughness: 0.22,
    });
    const ceilingLedMat = new THREE.MeshStandardMaterial({
      color: lightsLv === 0 ? 0x1e293b : 0xffffff,
      emissive: lightsLv === 0 ? 0x475569 : 0xf8fafc,
      emissiveIntensity: lp.ceilingLedEmissive,
      roughness: 0.15,
    });
    const warmLedMat = new THREE.MeshStandardMaterial({
      color: lightsLv === 0 ? 0x1e293b : 0xfffbeb,
      emissive: lightsLv === 0 ? 0x334155 : 0xfef3c7,
      emissiveIntensity: lp.warmLedEmissive,
      roughness: 0.18,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.showroomFloorTex,
      color: new THREE.Color(lp.floorColor),
      emissive: new THREE.Color(lp.floorColor),
      emissiveIntensity: lp.floorEmissive,
      roughness: lightsLv === 0 ? 0.34 : 0.14,
      metalness: 0.22,
      envMapIntensity: lp.floorEnvIntensity,
    });
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(lp.pedestalColor),
      emissive: new THREE.Color(lp.pedestalColor),
      emissiveIntensity: lp.pedestalEmissive,
      metalness: 0.45,
      roughness: 0.2,
      envMapIntensity: lightsLv === 0 ? 0.22 : 1.15,
    });
    const loungeMat = sharedShowroomLoungeMat;

    const extraTextures: THREE.CanvasTexture[] = [];

    // Dynamic Showroom Lot Foundation Pad & 4 Outdoor Display Podiums (2 Left, 2 Right — Center Entrance Empty)
    const padMinX = hasLift ? -halfW - LIFT_WING_WIDTH - 1.5 : -halfW - 2.2;
    const padMaxX = level > 1 ? halfW + STAIR_WING_WIDTH + 1.5 : halfW + 2.2;
    const padW = padMaxX - padMinX;
    const padCenterX = (padMinX + padMaxX) / 2;
    const mktOffsets = getMarketplacePodiumOffsets(level, expLv);
    const frontApronZ = mktOffsets[0]?.z ?? halfD + 4.4;
    const padMaxZ = frontApronZ + 3.2;
    const padMinZ = -halfD - 3.0;
    const padD = padMaxZ - padMinZ;
    const padCenterZ = (padMinZ + padMaxZ) / 2;

    const lotPad = new THREE.Mesh(
      new THREE.BoxGeometry(padW, 0.08, padD),
      sharedShowroomLotPadMat,
    );
    lotPad.position.set(padCenterX, 0.02, padCenterZ);
    lotPad.receiveShadow = true;
    group.add(lotPad);

    const lotRim = new THREE.Mesh(
      new THREE.BoxGeometry(padW + 0.4, 0.04, padD + 0.4),
      goldMat,
    );
    lotRim.position.set(padCenterX, 0.01, padCenterZ);
    group.add(lotRim);

    for (const off of mktOffsets) {
      const mPed = new THREE.Mesh(sharedMktPedGeo, sharedShowroomMktPadMat);
      mPed.position.set(off.x, 0.11, off.z);
      mPed.receiveShadow = true;
      group.add(mPed);

      const mRing = new THREE.Mesh(sharedMktRingGeo, sharedShowroomMktRingMat);
      mRing.position.set(off.x, 0.22, off.z);
      group.add(mRing);
    }

    // Welcoming Front Entry Plaza + Luxury Carpet Mat (outside Floor 1 Front Door — Unobstructed Center)
    const frontMat = new THREE.Mesh(
      new THREE.BoxGeometry(FRONT_DOOR_HALF_WIDTH * 2 + 1.2, 0.05, 3.4),
      sharedShowroomWalkMat,
    );
    frontMat.position.set(0, 0.03, halfD + 1.6);
    frontMat.receiveShadow = true;
    group.add(frontMat);

    const frontMatTrim = new THREE.Mesh(
      new THREE.BoxGeometry(FRONT_DOOR_HALF_WIDTH * 2 + 1.4, 0.04, 3.6),
      goldMat,
    );
    frontMatTrim.position.set(0, 0.02, halfD + 1.6);
    group.add(frontMatTrim);

    // Rear Exit Walkway Pad
    const rearMat = new THREE.Mesh(
      new THREE.BoxGeometry(REAR_DOOR_HALF_WIDTH * 2 + 1.0, 0.05, 2.4),
      sharedShowroomWalkMat,
    );
    rearMat.position.set(0, 0.03, -halfD - 1.15);
    group.add(rearMat);

    let doorsVisual!: ShowroomDoorsVisual;
    let earnBoardMesh!: THREE.Mesh;
    let earnTex!: THREE.CanvasTexture;
    const earnKey = `${sr.ownerName}|${Math.round((sr.incomePerSec || 0) * 100)}|${level}|${placedCars.length}|${sr.avatarColor}`;

    for (let f = 1; f <= level; f++) {
      const baseY = (f - 1) * FLOOR_HEIGHT;

      const slab = new THREE.Mesh(new THREE.BoxGeometry(width, 0.24, depth), floorMat);
      slab.position.y = baseY + 0.12;
      slab.receiveShadow = true;
      slab.castShadow = false;
      group.add(slab);

      const trimSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.36, 0.14, depth + 0.36), marbleMat);
      trimSlab.position.y = baseY + 0.07;
      trimSlab.receiveShadow = true;
      trimSlab.castShadow = false;
      group.add(trimSlab);

      const colXs = [-halfW + 0.32, halfW - 0.32];
      for (const cx of colXs) {
        for (const cz of [-halfD + 0.32, halfD - 0.32]) {
          const col = new THREE.Mesh(sharedColGeo, colMat);
          col.position.set(cx, baseY + FLOOR_HEIGHT / 2, cz);
          col.castShadow = false;
          group.add(col);

          const cap = new THREE.Mesh(sharedCapGeo, goldMat);
          cap.position.set(cx, baseY + FLOOR_HEIGHT - 0.16, cz);
          group.add(cap);
        }
      }

      const band = new THREE.Mesh(new THREE.BoxGeometry(width + 0.32, 0.2, depth + 0.32), accentMat);
      band.position.y = baseY + FLOOR_HEIGHT - 0.12;
      group.add(band);

      const panelWidth = width * (lightsLv >= 1 ? 0.36 : 0.28);
      const panelDepth = depth * (lightsLv >= 1 ? 0.26 : 0.14);
      const zOffsets = lightsLv >= 1 ? [-depth * 0.24, 0, depth * 0.24] : [-depth * 0.22, depth * 0.22];
      const xOffsets = lightsLv >= 1 ? [-width * 0.24, width * 0.24] : [0];
      for (const lxLed of xOffsets) {
        for (const lzLed of zOffsets) {
          const lightPanel = new THREE.Mesh(
            new THREE.BoxGeometry(panelWidth, 0.08, panelDepth),
            ceilingLedMat,
          );
          lightPanel.position.set(lxLed, baseY + FLOOR_HEIGHT - 0.24, lzLed);
          group.add(lightPanel);
        }
      }

      if (lightsLv >= 1) {
        const coveF = new THREE.Mesh(new THREE.BoxGeometry(width - 1.4, 0.07, 0.12), warmLedMat);
        coveF.position.set(0, baseY + FLOOR_HEIGHT - 0.3, halfD - 0.5);
        const coveB = coveF.clone();
        coveB.position.z = -halfD + 0.5;
        const coveL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, depth - 1.4), warmLedMat);
        coveL.position.set(-halfW + 0.5, baseY + FLOOR_HEIGHT - 0.3, 0);
        const coveR = coveL.clone();
        coveR.position.x = halfW - 0.5;
        group.add(coveF, coveB, coveL, coveR);
      }

      if (lightsLv >= 2) {
        for (const cx of [-halfW + 0.72, halfW - 0.72]) {
          for (const cz of [-halfD + 0.72, halfD - 0.72]) {
            const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, FLOOR_HEIGHT - 0.8, 0.1), warmLedMat);
            strip.position.set(cx, baseY + FLOOR_HEIGHT / 2, cz);
            group.add(strip);
          }
        }
        if (f === 1) {
          const desk = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.98, 0.85), marbleMat);
          desk.position.set(-halfW + 2.1, baseY + 0.62, halfD - 2.3);
          const deskGold = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.12, 0.89), goldMat);
          deskGold.position.set(-halfW + 2.1, baseY + 1.12, halfD - 2.3);
          const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.55, 0.95), loungeMat);
          sofa.position.set(halfW - 2.2, baseY + 0.45, halfD - 2.3);
          group.add(desk, deskGold, sofa);
        }
      }

      if (lightsLv >= 3) {
        const halo = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.09, 10, 42), ceilingLedMat);
        halo.rotation.x = Math.PI / 2;
        halo.position.set(0, baseY + FLOOR_HEIGHT - 0.42, 0);
        const innerHalo = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.06, 8, 32), goldMat);
        innerHalo.rotation.x = Math.PI / 2;
        innerHalo.position.set(0, baseY + FLOOR_HEIGHT - 0.56, 0);
        group.add(halo, innerHalo);
      }

      if (hasLift) {
        const wingD = Math.max(1.2, (depth - 4.8) / 2);
        const leftFrontSeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, FLOOR_HEIGHT - 0.5, wingD), glassMat);
        leftFrontSeg.position.set(-halfW + 0.14, baseY + FLOOR_HEIGHT / 2, halfD - wingD / 2 - 0.25);
        const leftBackSeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, FLOOR_HEIGHT - 0.5, wingD), glassMat);
        leftBackSeg.position.set(-halfW + 0.14, baseY + FLOOR_HEIGHT / 2, -halfD + wingD / 2 + 0.25);
        const liftFrameTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 4.7), goldMat);
        liftFrameTop.position.set(-halfW + 0.14, baseY + FLOOR_HEIGHT - 0.26, 0);
        group.add(leftFrontSeg, leftBackSeg, liftFrameTop);
      } else {
        const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, FLOOR_HEIGHT - 0.5, depth - 0.8), glassMat);
        leftWall.position.set(-halfW + 0.14, baseY + FLOOR_HEIGHT / 2, 0);
        group.add(leftWall);
      }

      if (level > 1) {
        const runHalfZ = Math.max(4.0, halfD - 2.6);
        const isOddFloor = f % 2 === 1;
        const wallLen = Math.max(2.0, halfD + runHalfZ - 0.65);
        const wallCenterZ = isOddFloor ? (-halfD + runHalfZ + 0.05) / 2 : (halfD - runHalfZ - 0.05) / 2;
        const rightPartition = new THREE.Mesh(new THREE.BoxGeometry(0.14, FLOOR_HEIGHT - 0.5, wallLen), glassMat);
        rightPartition.position.set(halfW - 0.14, baseY + FLOOR_HEIGHT / 2, wallCenterZ);
        const doorEdgeZ = isOddFloor ? runHalfZ - 0.25 : -runHalfZ + 0.25;
        const stairPost = new THREE.Mesh(new THREE.BoxGeometry(0.22, FLOOR_HEIGHT - 0.4, 0.22), goldMat);
        stairPost.position.set(halfW - 0.14, baseY + FLOOR_HEIGHT / 2, doorEdgeZ);
        group.add(rightPartition, stairPost);
      } else {
        const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, FLOOR_HEIGHT - 0.5, depth - 0.8), glassMat);
        rightWall.position.set(halfW - 0.14, baseY + FLOOR_HEIGHT / 2, 0);
        group.add(rightWall);
      }

      if (f === 1) {
        const doorH = FLOOR_HEIGHT - 0.9;
        const frontWingW = Math.max(1.2, halfW - FRONT_DOOR_HALF_WIDTH - 0.35);
        const frontLeftWing = new THREE.Mesh(new THREE.BoxGeometry(frontWingW, FLOOR_HEIGHT - 0.5, 0.14), glassMat);
        frontLeftWing.position.set(-halfW + frontWingW / 2 + 0.35, baseY + FLOOR_HEIGHT / 2, halfD - 0.14);
        const frontRightWing = new THREE.Mesh(new THREE.BoxGeometry(frontWingW, FLOOR_HEIGHT - 0.5, 0.14), glassMat);
        frontRightWing.position.set(halfW - frontWingW / 2 - 0.35, baseY + FLOOR_HEIGHT / 2, halfD - 0.14);
        group.add(frontLeftWing, frontRightWing);

        const frontPostGeo = new THREE.BoxGeometry(0.24, doorH, 0.32);
        const fPostL = new THREE.Mesh(frontPostGeo, goldMat);
        fPostL.position.set(-FRONT_DOOR_HALF_WIDTH - 0.1, baseY + doorH / 2 + 0.24, halfD - 0.08);
        const fPostR = new THREE.Mesh(frontPostGeo, goldMat);
        fPostR.position.set(FRONT_DOOR_HALF_WIDTH + 0.1, baseY + doorH / 2 + 0.24, halfD - 0.08);
        const fHeader = new THREE.Mesh(new THREE.BoxGeometry(FRONT_DOOR_HALF_WIDTH * 2 + 0.6, 0.55, 0.36), frameMat);
        fHeader.position.set(0, baseY + doorH + 0.5, halfD - 0.08);
        const fGoldBar = new THREE.Mesh(new THREE.BoxGeometry(FRONT_DOOR_HALF_WIDTH * 2 + 0.72, 0.16, 0.42), goldMat);
        fGoldBar.position.set(0, baseY + doorH + 0.24, halfD - 0.08);
        group.add(fPostL, fPostR, fHeader, fGoldBar);

        const doorSignTex = createSignboardTexture('SHOWROOM', 'ENTRANCE · EXIT', '#34d399');
        extraTextures.push(doorSignTex);
        const fDoorSign = new THREE.Mesh(
          sharedDoorSignGeo,
          new THREE.MeshBasicMaterial({ map: doorSignTex }),
        );
        fDoorSign.position.set(0, baseY + doorH + 0.52, halfD + 0.12);
        group.add(fDoorSign);

        const leafW = FRONT_DOOR_HALF_WIDTH - 0.04;
        const frontDoorL = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH - 0.1, 0.1), doorGlassMat);
        frontDoorL.position.set(-leafW / 2 - 0.02, baseY + doorH / 2 + 0.22, halfD - 0.14);
        const frontDoorR = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH - 0.1, 0.1), doorGlassMat);
        frontDoorR.position.set(leafW / 2 + 0.02, baseY + doorH / 2 + 0.22, halfD - 0.14);
        const handleGeo = new THREE.BoxGeometry(0.08, 1.35, 0.16);
        const hL = new THREE.Mesh(handleGeo, goldMat);
        hL.position.set(leafW / 2 - 0.16, 0, 0);
        frontDoorL.add(hL);
        const hR = new THREE.Mesh(handleGeo, goldMat);
        hR.position.set(-leafW / 2 + 0.16, 0, 0);
        frontDoorR.add(hR);
        group.add(frontDoorL, frontDoorR);

        const rearWingW = Math.max(1.2, halfW - REAR_DOOR_HALF_WIDTH - 0.35);
        const rearLeftWing = new THREE.Mesh(new THREE.BoxGeometry(rearWingW, FLOOR_HEIGHT - 0.5, 0.14), glassMat);
        rearLeftWing.position.set(-halfW + rearWingW / 2 + 0.35, baseY + FLOOR_HEIGHT / 2, -halfD + 0.14);
        const rearRightWing = new THREE.Mesh(new THREE.BoxGeometry(rearWingW, FLOOR_HEIGHT - 0.5, 0.14), glassMat);
        rearRightWing.position.set(halfW - rearWingW / 2 - 0.35, baseY + FLOOR_HEIGHT / 2, -halfD + 0.14);
        group.add(rearLeftWing, rearRightWing);

        const rPostL = new THREE.Mesh(frontPostGeo, goldMat);
        rPostL.position.set(-REAR_DOOR_HALF_WIDTH - 0.1, baseY + doorH / 2 + 0.24, -halfD + 0.08);
        const rPostR = new THREE.Mesh(frontPostGeo, goldMat);
        rPostR.position.set(REAR_DOOR_HALF_WIDTH + 0.1, baseY + doorH / 2 + 0.24, -halfD + 0.08);
        const rHeader = new THREE.Mesh(new THREE.BoxGeometry(REAR_DOOR_HALF_WIDTH * 2 + 0.6, 0.55, 0.36), frameMat);
        rHeader.position.set(0, baseY + doorH + 0.5, -halfD + 0.08);
        group.add(rPostL, rPostR, rHeader);

        const exitSignTex = createSignboardTexture('EXIT', 'BACK DOOR', '#10b981');
        extraTextures.push(exitSignTex);
        const rExitSignIn = new THREE.Mesh(
          sharedExitSignGeo,
          new THREE.MeshBasicMaterial({ map: exitSignTex }),
        );
        rExitSignIn.position.set(0, baseY + doorH + 0.52, -halfD + 0.28);
        const rExitSignOut = rExitSignIn.clone();
        rExitSignOut.rotation.y = Math.PI;
        rExitSignOut.position.z = -halfD - 0.12;
        group.add(rExitSignIn, rExitSignOut);

        const rLeafW = REAR_DOOR_HALF_WIDTH - 0.04;
        const rearDoorL = new THREE.Mesh(new THREE.BoxGeometry(rLeafW, doorH - 0.1, 0.1), doorGlassMat);
        rearDoorL.position.set(-rLeafW / 2 - 0.02, baseY + doorH / 2 + 0.22, -halfD + 0.14);
        const rearDoorR = new THREE.Mesh(new THREE.BoxGeometry(rLeafW, doorH - 0.1, 0.1), doorGlassMat);
        rearDoorR.position.set(rLeafW / 2 + 0.02, baseY + doorH / 2 + 0.22, -halfD + 0.14);
        group.add(rearDoorL, rearDoorR);

        // Razor-Sharp Interior Showroom Earnings Board mounted above rear transom facing visitors
        earnTex = createEarningsBoardTexture(
          sr.ownerName,
          formatMoney(sr.incomePerSec),
          level,
          placedCars.length,
          sr.avatarColor,
        );
        earnBoardMesh = new THREE.Mesh(
          sharedEarnBoardGeo,
          new THREE.MeshBasicMaterial({ map: earnTex }),
        );
        earnBoardMesh.position.set(0, 3.65, -halfD + 0.42);
        group.add(earnBoardMesh);

        doorsVisual = {
          frontLeft: frontDoorL,
          frontRight: frontDoorR,
          frontClosedX: leafW / 2 + 0.02,
          frontOpenOffset: leafW + 0.25,
          rearLeft: rearDoorL,
          rearRight: rearDoorR,
          rearClosedX: rLeafW / 2 + 0.02,
          rearOpenOffset: rLeafW + 0.2,
          openAmount: preservedDoorOpen,
          halfD,
        };
      } else {
        const backWall = new THREE.Mesh(new THREE.BoxGeometry(width - 0.8, FLOOR_HEIGHT - 0.5, 0.14), glassMat);
        backWall.position.set(0, baseY + FLOOR_HEIGHT / 2, -halfD + 0.14);
        const upperFront = new THREE.Mesh(new THREE.BoxGeometry(width - 0.8, FLOOR_HEIGHT - 0.5, 0.14), glassMat);
        upperFront.position.set(0, baseY + FLOOR_HEIGHT / 2, halfD - 0.14);
        group.add(backWall, upperFront);
      }

      for (const offset of offsets) {
        const ped = new THREE.Mesh(sharedPedGeo, pedestalMat);
        ped.position.set(offset.x, baseY + 0.24, offset.z);
        ped.receiveShadow = true;
        group.add(ped);

        const ring = new THREE.Mesh(sharedPedRingGeo, accentMat);
        ring.position.set(offset.x, baseY + 0.37, offset.z);
        group.add(ring);

        if (lightsLv >= 2) {
          const ceilRing = new THREE.Mesh(sharedCeilRingGeo, ceilingLedMat);
          ceilRing.position.set(offset.x, baseY + FLOOR_HEIGHT - 0.28, offset.z);
          group.add(ceilRing);
        }
      }
    }

    let liftVisual: ShowroomLiftVisual | undefined;
    if (hasLift) {
      const liftX = -halfW - LIFT_WING_WIDTH / 2;
      const totalH = level * FLOOR_HEIGHT + 0.4;
      const startCabinY = preservedLiftCurrentY ?? getShowroomFloorY(1);
      const startTargetY = preservedLiftTargetY ?? startCabinY;
      const shaftBase = new THREE.Mesh(new THREE.BoxGeometry(LIFT_WING_WIDTH, 0.16, 4.9), marbleMat);
      shaftBase.position.set(liftX, 0.08, 0);
      group.add(shaftBase);

      const shaftColGeo = new THREE.BoxGeometry(0.24, totalH, 0.24);
      for (const sx of [-LIFT_WING_WIDTH / 2 + 0.15, LIFT_WING_WIDTH / 2 - 0.15]) {
        for (const sz of [-2.35, 2.35]) {
          const sc = new THREE.Mesh(shaftColGeo, goldMat);
          sc.position.set(liftX + sx, totalH / 2, sz);
          group.add(sc);
        }
      }
      const shaftGlassBack = new THREE.Mesh(new THREE.BoxGeometry(0.12, totalH, 4.7), glassMat);
      shaftGlassBack.position.set(-halfW - LIFT_WING_WIDTH + 0.1, totalH / 2, 0);
      const shaftGlassFront = new THREE.Mesh(new THREE.BoxGeometry(LIFT_WING_WIDTH - 0.2, totalH, 0.12), glassMat);
      shaftGlassFront.position.set(liftX, totalH / 2, 2.35);
      const shaftGlassRear = shaftGlassFront.clone();
      shaftGlassRear.position.z = -2.35;
      group.add(shaftGlassBack, shaftGlassFront, shaftGlassRear);

      const liftSignTex = createSignboardTexture('ELEVATOR', 'FLOOR SELECTOR', '#fbbf24');
      extraTextures.push(liftSignTex);
      const liftSign = new THREE.Mesh(
        sharedLiftSignGeo,
        new THREE.MeshBasicMaterial({ map: liftSignTex }),
      );
      liftSign.position.set(liftX, FLOOR_HEIGHT - 0.4, 2.46);
      group.add(liftSign);

      const cabin = new THREE.Group();
      cabin.position.set(liftX, startCabinY, 0);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(LIFT_WING_WIDTH - 0.3, 0.18, 4.4), marbleMat);
      deck.position.y = -0.09;
      const deckTrim = new THREE.Mesh(new THREE.BoxGeometry(LIFT_WING_WIDTH - 0.22, 0.08, 4.48), goldMat);
      deckTrim.position.y = -0.14;
      const deckRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.45, 0.05, 8, 32),
        sharedShowroomLiftRingMat,
      );
      deckRing.rotation.x = Math.PI / 2;
      deckRing.position.y = 0.02;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(LIFT_WING_WIDTH - 0.3, 0.12, 4.4), ceilingLedMat);
      canopy.position.y = 3.5;
      cabin.add(deck, deckTrim, deckRing, canopy);
      group.add(cabin);

      liftVisual = {
        cabin,
        currentY: startCabinY,
        targetY: startTargetY,
      };
    }

    if (level > 1) {
      const stairWingCenterX = halfW + STAIR_WING_WIDTH / 2;
      const innerLaneX = halfW + STAIR_WING_WIDTH * 0.28;
      const outerLaneX = halfW + STAIR_WING_WIDTH * 0.72;
      const laneWidth = STAIR_WING_WIDTH * 0.4;
      const runHalfZ = Math.max(4.0, halfD - 2.6);
      const landingDepth = Math.max(2.1, halfD - runHalfZ);
      const stepCount = 16;
      const totalH = level * FLOOR_HEIGHT + 0.3;

      const stairOuterWall = new THREE.Mesh(new THREE.BoxGeometry(0.12, totalH, depth - 0.6), glassMat);
      stairOuterWall.position.set(halfW + STAIR_WING_WIDTH - 0.06, totalH / 2, 0);
      const stairTopCap = new THREE.Mesh(new THREE.BoxGeometry(STAIR_WING_WIDTH + 0.2, 0.22, depth + 0.2), frameMat);
      stairTopCap.position.set(stairWingCenterX, level * FLOOR_HEIGHT + 0.18, 0);
      group.add(stairOuterWall, stairTopCap);

      const centerDividerLen = Math.max(2.0, runHalfZ * 2 - 0.4);
      const centerDivider = new THREE.Mesh(new THREE.BoxGeometry(0.08, Math.max(4, totalH - 2), centerDividerLen), glassMat);
      centerDivider.position.set(halfW + STAIR_WING_WIDTH * 0.5, totalH / 2, 0);
      group.add(centerDivider);

      for (let f = 1; f <= level; f++) {
        const floorY = getShowroomFloorY(f);
        const frontLand = new THREE.Mesh(new THREE.BoxGeometry(STAIR_WING_WIDTH + 0.2, 0.22, landingDepth + 0.2), marbleMat);
        frontLand.position.set(stairWingCenterX - 0.05, floorY - 0.11, runHalfZ + landingDepth / 2);
        frontLand.receiveShadow = true;
        const backLand = new THREE.Mesh(new THREE.BoxGeometry(STAIR_WING_WIDTH + 0.2, 0.22, landingDepth + 0.2), marbleMat);
        backLand.position.set(stairWingCenterX - 0.05, floorY - 0.11, -(runHalfZ + landingDepth / 2));
        backLand.receiveShadow = true;
        group.add(frontLand, backLand);

        const stairDoorSign = createSignboardTexture(
          `FLOOR ${formatShowroomFloorLabel(f)}`,
          f === 1 ? 'STAIRS UP ↑' : 'STAIRS ↑ ↓',
          '#38bdf8',
        );
        extraTextures.push(stairDoorSign);
        const plaque = new THREE.Mesh(
          sharedExitSignGeo,
          new THREE.MeshBasicMaterial({ map: stairDoorSign }),
        );
        plaque.rotation.y = -Math.PI / 2;
        plaque.position.set(
          halfW - 0.12,
          (f - 1) * FLOOR_HEIGHT + 3.6,
          f % 2 === 1 ? runHalfZ + landingDepth * 0.45 : -(runHalfZ + landingDepth * 0.45),
        );
        group.add(plaque);
      }

      for (let f = 1; f < level; f++) {
        const isOdd = f % 2 === 1;
        const laneX = isOdd ? innerLaneX : outerLaneX;
        const yBottom = (f - 1) * FLOOR_HEIGHT + 0.25;
        const yTop = f * FLOOR_HEIGHT + 0.25;
        const zStart = isOdd ? runHalfZ : -runHalfZ;
        const zEnd = -zStart;
        const zDir = Math.sign(zEnd - zStart);
        const runLen = Math.abs(zEnd - zStart);
        const treadDepth = runLen / stepCount + 0.16;

        for (let s = 0; s < stepCount; s++) {
          const t = (s + 0.5) / stepCount;
          const sy = yBottom + t * FLOOR_HEIGHT;
          const sz = zStart + (zEnd - zStart) * t;
          const tread = new THREE.Mesh(new THREE.BoxGeometry(laneWidth, 0.2, treadDepth), marbleMat);
          tread.position.set(laneX, sy - 0.1, sz);
          tread.castShadow = false;
          tread.receiveShadow = true;
          group.add(tread);

          if (s % 2 === 0) {
            const led = new THREE.Mesh(new THREE.BoxGeometry(laneWidth * 0.85, 0.04, 0.06), warmLedMat);
            led.position.set(laneX, sy - 0.18, sz);
            group.add(led);
          }
        }

        const slopeLen = Math.hypot(runLen, FLOOR_HEIGHT);
        const slopeAngle = Math.atan2(FLOOR_HEIGHT, runLen) * zDir;
        const midY = (yBottom + yTop) / 2;

        for (const railSide of [-laneWidth / 2 + 0.06, laneWidth / 2 - 0.06]) {
          const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, slopeLen), goldMat);
          stringer.position.set(laneX + railSide, midY - 0.12, 0);
          stringer.rotation.x = -slopeAngle;
          group.add(stringer);

          const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, slopeLen), goldMat);
          handrail.position.set(laneX + railSide, midY + 0.92, 0);
          handrail.rotation.x = -slopeAngle;
          group.add(handrail);
        }
      }
    }

    const roofY = level * FLOOR_HEIGHT;
    if (lp.opaqueDarkRoof) {
      const solidRoof = new THREE.Mesh(new THREE.BoxGeometry(width - 0.6, 0.28, depth - 0.6), sharedShowroomDarkRoofMat);
      solidRoof.position.y = roofY + 0.16;
      solidRoof.castShadow = !this.isSoftwareGl;
      group.add(solidRoof);
    } else {
      const skylight = new THREE.Mesh(new THREE.BoxGeometry(width - 2.4, 0.12, depth - 2.4), glassMat);
      skylight.position.y = roofY + 0.18;
      skylight.castShadow = false;
      group.add(skylight);
    }

    const beamF = new THREE.Mesh(new THREE.BoxGeometry(width + 0.7, 0.44, 1.4), frameMat);
    beamF.position.set(0, roofY + 0.22, halfD - 0.35);
    const beamB = beamF.clone();
    beamB.position.z = -halfD + 0.35;
    const beamL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.44, depth + 0.7), frameMat);
    beamL.position.set(-halfW + 0.35, roofY + 0.22, 0);
    const beamR = beamL.clone();
    beamR.position.x = halfW - 0.35;
    group.add(beamF, beamB, beamL, beamR);

    const roofGold = new THREE.Mesh(new THREE.BoxGeometry(width + 0.82, 0.14, depth + 0.82), goldMat);
    roofGold.position.y = roofY + 0.46;
    group.add(roofGold);

    const signKey = `${sr.ownerName}|${sr.avatarColor}|${level}|${Math.round((sr.incomePerSec || 0) * 100)}|${isPrimary ? 1 : 0}`;
    const subtitle = isPrimary
      ? `LVL ${level} · ${formatMoney(sr.incomePerSec)}/s`
      : `BRANCH · ${plot.label.toUpperCase()} · ${formatMoney(sr.incomePerSec)}/s`;
    const signTex = createSignboardTexture(sr.ownerName.toUpperCase(), subtitle, sr.avatarColor);
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(13.5, width * 0.62), 2.5),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    signMesh.position.set(0, Math.max(FLOOR_HEIGHT + 0.75, roofY * 0.42 + 4.0), halfD + 0.32);
    group.add(signMesh);

    const carsGroup = new THREE.Group();
    const marketGroup = new THREE.Group();
    group.add(carsGroup, marketGroup);

    const vis: ShowroomVisual = {
      group,
      structureKey,
      plotIndex,
      level,
      lightsLevel: lightsLv,
      expansionLevel: expLv,
      hasLift,
      isPrimary,
      ownerUid: sr.ownerUid,
      doors: doorsVisual,
      lift: liftVisual,
      carsGroup,
      carByInstanceId: new Map(),
      carEntries: [],
      marketGroup,
      marketByKey: new Map(),
      signMesh,
      signKey,
      signTex,
      earnBoardMesh,
      earnKey,
      earnTex,
      extraTextures,
    };

    this.syncShowroomDynamicContent(
      vis,
      sr,
      plotIndex,
      level,
      expLv,
      placedCars,
      marketListings,
      isPrimary,
      preservedRotYById,
    );

    this.scene.add(group);
    this.showroomVisuals.set(plotIndex, vis);
  }

  public isInWorld(): boolean {
    return !this.titleMode && Boolean(this.localUid);
  }

  public enterWorld(self: ShowroomSnapshot, players: PlayerPresence[]): void {
    this.titleMode = false;
    this.localUid = self.ownerUid;
    this.selfSnapshot = self;
    this.levelByPlot.set(self.plotIndex, self.level);
    this.expansionByPlot.set(self.plotIndex, self.expansionLevel || 0);
    this.liftByPlot.set(self.plotIndex, Boolean(self.hasLift));
    this.exitDriving(false);

    for (const oldRemote of this.remoteAvatars.values()) {
      this.scene.remove(oldRemote.rig.root);
      if (oldRemote.carRig) this.scene.remove(oldRemote.carRig.group);
    }
    this.remoteAvatars.clear();

    if (this.localRig) {
      this.scene.remove(this.localRig.root);
    }
    this.localRig = buildAvatarRig(self.ownerName, self.avatarColor);
    this.localRig.nameSprite.visible = false;
    setAvatarCarriedCar(
      this.localRig,
      self.carriedCar?.carId,
      self.carriedCar?.color || (self.carriedCar ? CAR_BY_ID[self.carriedCar.carId]?.primaryColor : undefined),
    );
    const spawn = getDealershipSpawn();
    this.localPos.set(spawn.x, 0, spawn.z);
    this.localRotY = spawn.rotY;
    this.localFloor = 1;
    this.localVelX = 0;
    this.localVelZ = 0;
    this.localSpeed = 0;
    this.onLiftNow = false;
    this.liftRideTargetFloor = null;
    this.jumpVelY = 0;
    this.jumpOffsetY = 0;
    this.camDistance = 4.2;
    this.camPitch = 0.24;
    this.localRig.root.position.copy(this.localPos);
    this.localRig.root.rotation.y = this.localRotY;
    this.scene.add(this.localRig.root);

    this.camYaw = this.localRotY + Math.PI;
    this.camYawTarget = this.camYaw;
    const horizDist = Math.cos(this.camPitch) * this.camDistance;
    const vertDist = Math.sin(this.camPitch) * this.camDistance + 1.46;
    this.camCurrentPos.set(
      this.localPos.x + Math.sin(this.camYaw) * horizDist,
      this.localPos.y + vertDist,
      this.localPos.z + Math.cos(this.camYaw) * horizDist,
    );
    this.camCurrentLook.set(this.localPos.x, this.localPos.y + 1.32, this.localPos.z);
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);

    for (const p of players) {
      if (p.uid !== this.localUid) {
        this.addOrUpdateRemotePlayer(p);
      }
    }
    this.refreshPropertySigns();
    this.refreshLandPlotMarkers();
  }

  public syncRemotePlayers(players: PlayerPresence[]): void {
    const activeUids = new Set<string>();
    for (const p of players) {
      if (!p?.uid || p.uid === this.localUid) continue;
      activeUids.add(p.uid);
      this.addOrUpdateRemotePlayer(p);
    }
    for (const uid of Array.from(this.remoteAvatars.keys())) {
      if (!activeUids.has(uid)) {
        this.removeRemotePlayer(uid);
      }
    }
  }

  public dedupeAndResync(showrooms: PublicShowroomSummary[], players: PlayerPresence[]): void {
    const validShowroomOwners = new Set(showrooms.map((s) => s.ownerUid));
    for (const [plotIndex, vis] of Array.from(this.showroomVisuals.entries())) {
      if (!validShowroomOwners.has(vis.ownerUid)) {
        this.removePlotVisual(plotIndex, vis.ownerUid);
      }
    }
    this.syncShowrooms(showrooms);

    const uniquePlayers = new Map<string, PlayerPresence>();
    for (const p of players) {
      if (!p?.uid || p.uid === this.localUid) continue;
      uniquePlayers.set(p.uid, p);
    }
    for (const uid of Array.from(this.remoteAvatars.keys())) {
      if (!uniquePlayers.has(uid)) {
        this.removeRemotePlayer(uid);
      }
    }
    this.syncRemotePlayers(Array.from(uniquePlayers.values()));
    this.emitPresenceNow();
  }

  public showPlayerChatBubble(uid: string, text: string, durationMs = 5000): void {
    const clean = text.trim().slice(0, 72);
    if (!clean) return;

    if (uid === this.localUid) {
      this.activeChatBubbleText = clean;
      this.activeChatBubbleExpiresAt = performance.now() + durationMs;
      if (this.localRig) {
        setAvatarChatBubble(this.localRig, clean, durationMs);
      }
      if (this.localCarRig) {
        if (!this.localCarChatSprite) {
          const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false });
          this.localCarChatSprite = new THREE.Sprite(mat);
          this.localCarChatSprite.position.set(0, 3.08, 0);
          this.localCarChatSprite.scale.set(3.0, 0.96, 1);
          this.localCarChatSprite.renderOrder = 30;
        }
        const mat = this.localCarChatSprite.material as THREE.SpriteMaterial;
        mat.map?.dispose();
        mat.map = createChatBubbleTexture(clean);
        mat.needsUpdate = true;
        this.localCarChatSprite.visible = true;
        if (this.localCarChatSprite.parent !== this.localCarRig.group) {
          this.localCarRig.group.add(this.localCarChatSprite);
        }
      }
      return;
    }

    const remote = this.remoteAvatars.get(uid);
    if (!remote) {
      this.pendingChatBubbles.set(uid, { text: clean, expiresAt: performance.now() + durationMs });
      return;
    }
    setAvatarChatBubble(remote.rig, clean, durationMs);
    remote.carChatExpiresAt = performance.now() + durationMs;
    if (remote.carRig) {
      if (!remote.carChatSprite) {
        const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false });
        remote.carChatSprite = new THREE.Sprite(mat);
        remote.carChatSprite.position.set(0, 3.08, 0);
        remote.carChatSprite.scale.set(3.0, 0.96, 1);
        remote.carChatSprite.renderOrder = 30;
      }
      const mat = remote.carChatSprite.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.map = createChatBubbleTexture(clean);
      mat.needsUpdate = true;
      remote.carChatSprite.visible = true;
      if (remote.carChatSprite.parent !== remote.carRig.group) {
        remote.carRig.group.add(remote.carChatSprite);
      }
    }
  }

  public addOrUpdateRemotePlayer(p: PlayerPresence, options?: { isJoinEvent?: boolean }): void {
    if (!p?.uid || p.uid === this.localUid) return;
    const nowPerf = performance.now();
    const isJoinEvent = Boolean(options?.isJoinEvent);
    const hasSeq = typeof p.seq === 'number';
    const packetSourceTs = hasSeq
      ? (typeof p.sentAt === 'number' ? p.sentAt : 0)
      : (typeof p.updatedAt === 'number' ? p.updatedAt : 0);
    const sig = `${p.x.toFixed(3)}|${p.y.toFixed(3)}|${p.z.toFixed(3)}|${p.rotY.toFixed(3)}|${p.anim}|${p.floor}|${Boolean(p.airborne)}|${p.driving?.carId || ''}|${p.driving ? p.driving.speed.toFixed(2) : ''}|${p.carriedCar?.carId || ''}`;

    const carriedSig = p.carriedCar ? `${p.carriedCar.carId}|${p.carriedCar.color}` : '';

    let remote = this.remoteAvatars.get(p.uid);
    let pendingBubbleToApply: { text: string; remaining: number } | null = null;
    if (!remote) {
      const rig = buildAvatarRig(p.name, p.color);
      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.y = p.rotY;
      this.scene.add(rig.root);
      remote = {
        uid: p.uid,
        name: p.name,
        color: p.color,
        rig,
        carRig: null,
        carKey: '',
        carNameSprite: null,
        carChatSprite: null,
        carChatExpiresAt: 0,
        targetPos: new THREE.Vector3(p.x, p.y, p.z),
        targetRotY: p.rotY,
        vel: new THREE.Vector3(0, 0, 0),
        lastPacketAt: nowPerf,
        lastSentAt: packetSourceTs,
        lastSourceUpdatedAt: !hasSeq && typeof p.updatedAt === 'number' ? p.updatedAt : 0,
        lastWsPacketAt: hasSeq ? nowPerf : 0,
        expectedIntervalSec: hasSeq ? 0.018 : 0.42,
        prevVisualX: p.x,
        prevVisualZ: p.z,
        lastSnapshotSig: sig,
        lastCarriedSig: carriedSig,
        lastSeq: hasSeq ? p.seq! : -1,
        anim: p.anim,
        floor: p.floor || 1,
        airborne: Boolean(p.airborne),
        driving: p.driving ?? null,
        lastPlotX: Number.NaN,
        lastPlotZ: Number.NaN,
        cachedPlot: null,
      };
      this.remoteAvatars.set(p.uid, remote);

      const pending = this.pendingChatBubbles.get(p.uid);
      if (pending) {
        this.pendingChatBubbles.delete(p.uid);
        const remaining = pending.expiresAt - performance.now();
        if (remaining > 150) {
          pendingBubbleToApply = { text: pending.text, remaining };
        }
      }
    } else {
      const carriedChanged = carriedSig !== remote.lastCarriedSig;
      // Detect fresh WebSocket session reconnect where client moveSeq restarts from 1
      const isSeqRestart =
        hasSeq &&
        remote.lastSeq > 8 &&
        p.seq! < remote.lastSeq &&
        (p.seq! <= 4 || (packetSourceTs > 0 && remote.lastSentAt > 0 && packetSourceTs > remote.lastSentAt + 900));

      if (isJoinEvent) {
        remote.lastSeq = hasSeq ? p.seq! : -1;
        remote.lastWsPacketAt = hasSeq ? nowPerf : 0;
        remote.lastSentAt = packetSourceTs;
        remote.lastSourceUpdatedAt = !hasSeq && typeof p.updatedAt === 'number' ? p.updatedAt : 0;
        remote.vel.set(0, 0, 0);
      } else if (isSeqRestart) {
        remote.lastSeq = p.seq!;
        remote.lastWsPacketAt = nowPerf;
        remote.vel.set(0, 0, 0);
      } else {
        // Drop duplicate or out-of-order WebSocket packets, except discrete server-emitted carriedCar changes at equal seq
        if (hasSeq && remote.lastSeq >= 0 && (p.seq! < remote.lastSeq || (p.seq! === remote.lastSeq && !carriedChanged))) {
          return;
        }
        // Do not let periodic/unchanged cloud snapshots overwrite an actively streaming WS peer
        if (!hasSeq && remote.lastWsPacketAt > 0 && nowPerf - remote.lastWsPacketAt < 2500 && !carriedChanged) {
          return;
        }
        if (!hasSeq && sig === remote.lastSnapshotSig) {
          return;
        }
        if (!hasSeq && typeof p.updatedAt === 'number' && remote.lastSourceUpdatedAt > 0 && p.updatedAt < remote.lastSourceUpdatedAt && !carriedChanged) {
          return;
        }
        if (hasSeq) {
          remote.lastSeq = Math.max(remote.lastSeq, p.seq!);
          remote.lastWsPacketAt = nowPerf;
        } else if (typeof p.updatedAt === 'number') {
          remote.lastSourceUpdatedAt = p.updatedAt;
        }
      }
      remote.lastSnapshotSig = sig;
      remote.lastCarriedSig = carriedSig;

      if (remote.name !== p.name || remote.color !== p.color) {
        remote.name = p.name;
        remote.color = p.color;
        updateAvatarNameTag(remote.rig, p.name, p.color);
        if (remote.carNameSprite) {
          const mat = remote.carNameSprite.material as THREE.SpriteMaterial;
          mat.map?.dispose();
          mat.map = createNameTagTexture(p.name, p.color);
          mat.needsUpdate = true;
        }
      }

      const dx = p.x - remote.targetPos.x;
      const dy = p.y - remote.targetPos.y;
      const dz = p.z - remote.targetPos.z;
      const arrivalDtSec = (nowPerf - remote.lastPacketAt) / 1000;
      const senderDtSec =
        packetSourceTs > 0 && remote.lastSentAt > 0 && packetSourceTs > remote.lastSentAt
          ? (packetSourceTs - remote.lastSentAt) / 1000
          : 0;
      const dtSec = senderDtSec >= 0.008 && senderDtSec <= 2.5 ? senderDtSec : arrivalDtSec;
      const wasAirborne = remote.airborne;
      const nextAirborne = Boolean(p.airborne);

      const smoothedVel = smoothVelocityEstimate({
        dx,
        dy,
        dz,
        dtSec,
        prevVx: remote.vel.x,
        prevVy: remote.vel.y,
        prevVz: remote.vel.z,
        isGroundedIdle: p.anim === 'idle' && !nextAirborne && !p.driving,
        minDtSec: hasSeq ? 0.012 : 0.028,
        baseAlpha: hasSeq ? 0.78 : 0.52,
      });

      let nextVy = smoothedVel.vy;
      if (!wasAirborne && nextAirborne && dy >= -0.05 && nextVy < 7.0) {
        // Immediate takeoff upward impulse matching local jump velocity (9.4)
        nextVy = 9.4;
      } else if (wasAirborne && !nextAirborne) {
        nextVy = 0;
      }

      remote.vel.set(smoothedVel.vx, nextVy, smoothedVel.vz);
      const isActiveSample =
        p.anim !== 'idle' || nextAirborne || Boolean(p.driving && Math.abs(p.driving.speed) > 0.25);
      if (isActiveSample) {
        const clampedSample = hasSeq
          ? THREE.MathUtils.clamp(dtSec, 0.012, 0.16)
          : THREE.MathUtils.clamp(dtSec, 0.18, 1.2);
        const emaAlpha = hasSeq ? 0.35 : 0.35;
        remote.expectedIntervalSec =
          remote.expectedIntervalSec + (clampedSample - remote.expectedIntervalSec) * emaAlpha;
      }
      remote.lastPacketAt = nowPerf;
      if (packetSourceTs > 0) {
        remote.lastSentAt = packetSourceTs;
      }
      remote.targetPos.set(p.x, p.y, p.z);
      remote.targetRotY = p.rotY;
      remote.anim = p.anim;
      remote.floor = p.floor || 1;
      remote.airborne = nextAirborne;
      remote.driving = p.driving ?? null;
    }

    setAvatarCarriedCar(remote.rig, p.carriedCar?.carId, p.carriedCar?.color);

    // Sync remote driving vehicle mesh
    if (remote.driving) {
      const d = remote.driving;
      const key = `${d.carId}|${d.color}|${d.rimColor || ''}|${d.neonColor || ''}`;
      if (remote.carKey !== key) {
        if (remote.carRig) this.scene.remove(remote.carRig.group);
        const carModel = CAR_BY_ID[d.carId] || CAR_CATALOG[0];
        const carRig = buildCarRig(carModel, d.color, {
          paintColor: d.color,
          rimColor: d.rimColor,
          neonColor: d.neonColor,
        });
        const tagTex = createNameTagTexture(remote.name, remote.color);
        const tagSprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: true, depthWrite: false }),
        );
        tagSprite.position.set(0, 2.46, 0);
        tagSprite.scale.set(2.45, 0.54, 1);
        tagSprite.renderOrder = 22;
        carRig.group.add(tagSprite);

        if (remote.carChatSprite && performance.now() < remote.carChatExpiresAt) {
          carRig.group.add(remote.carChatSprite);
        }

        carRig.group.position.copy(remote.targetPos);
        carRig.group.rotation.y = remote.targetRotY;
        this.scene.add(carRig.group);
        remote.carRig = carRig;
        remote.carNameSprite = tagSprite;
        remote.carKey = key;
      }
      remote.rig.root.visible = false;
      if (remote.carRig) remote.carRig.group.visible = true;
    } else {
      remote.rig.root.visible = true;
      if (remote.carRig) remote.carRig.group.visible = false;
    }

    if (pendingBubbleToApply) {
      this.showPlayerChatBubble(p.uid, pendingBubbleToApply.text, pendingBubbleToApply.remaining);
    }
  }

  public removeRemotePlayer(uid: string): void {
    const remote = this.remoteAvatars.get(uid);
    if (!remote) return;
    this.scene.remove(remote.rig.root);
    disposeNonSharedResources(remote.rig.root);
    if (remote.carRig) {
      this.scene.remove(remote.carRig.group);
      disposeNonSharedResources(remote.carRig.group);
    }
    if (remote.carChatSprite) {
      (remote.carChatSprite.material as THREE.SpriteMaterial).map?.dispose();
    }
    this.remoteAvatars.delete(uid);
  }

  private resolveActiveVehicle(): { model: CarModel; custom?: CarCustomization; color?: string } {
    const sr = this.selfSnapshot;
    if (sr) {
      const allOwned = [
        ...sr.placedCars.map((c) => ({ instanceId: c.instanceId, carId: c.carId, color: c.color, custom: c.custom })),
        ...sr.garage.map((g) => ({ instanceId: g.instanceId, carId: g.carId, color: g.color, custom: g.custom })),
      ];
      if (allOwned.length > 0) {
        const chosen = allOwned.find((c) => c.instanceId === sr.activeCarInstanceId) || allOwned[allOwned.length - 1];
        const model = CAR_BY_ID[chosen.carId] || CAR_CATALOG[0];
        return { model, custom: chosen.custom, color: chosen.color };
      }
    }
    return { model: CAR_CATALOG[0], custom: undefined, color: this.selfSnapshot?.avatarColor || '#38bdf8' };
  }

  private rebuildActiveLocalCarMesh(): void {
    const active = this.resolveActiveVehicle();
    this.localCarModel = active.model;
    this.localCarCustom = active.custom;
    if (this.localCarRig) {
      this.scene.remove(this.localCarRig.group);
    }
    this.localCarRig = buildCarRig(active.model, active.color, active.custom);
    this.localCarRig.group.position.copy(this.localPos);
    this.localCarRig.group.rotation.y = this.driveHeading;
    if (this.activeChatBubbleText && performance.now() < this.activeChatBubbleExpiresAt) {
      if (!this.localCarChatSprite) {
        const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: true, depthWrite: false });
        this.localCarChatSprite = new THREE.Sprite(mat);
        this.localCarChatSprite.position.set(0, 3.08, 0);
        this.localCarChatSprite.scale.set(2.9, 0.92, 1);
      }
      const mat = this.localCarChatSprite.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.map = createChatBubbleTexture(this.activeChatBubbleText);
      mat.needsUpdate = true;
      this.localCarChatSprite.visible = true;
      this.localCarRig.group.add(this.localCarChatSprite);
    }
    this.scene.add(this.localCarRig.group);
  }

  public toggleDrive(): boolean {
    if (this.isDriving) {
      this.exitDriving(true);
      return false;
    }
    this.enterDriving();
    return true;
  }

  public enterDriving(): void {
    if (this.titleMode) return;
    // Exit upper showroom floor to front street if needed
    const plot = findContainingPlot(
      this.localPos.x,
      this.localPos.z,
      this.levelByPlot,
      this.expansionByPlot,
      this.liftByPlot,
    );
    if (plot) {
      const lv = this.levelByPlot.get(plot.index) ?? 1;
      const expLv = this.expansionByPlot.get(plot.index) ?? 0;
      const spawn = getShowroomDoorSpawn(plot.index, lv, expLv);
      this.localPos.set(spawn.x, 0, spawn.z);
      this.localFloor = 1;
    }
    this.localVelX = 0;
    this.localVelZ = 0;
    this.localSpeed = 0;
    this.onLiftNow = false;
    this.liftRideTargetFloor = null;
    this.jumpVelY = 0;
    this.jumpOffsetY = 0;
    this.isDriving = true;
    this.driveSpeed = 0;
    this.driveHeading = this.localRotY;
    this.camDistance = 9.5;
    if (this.localRig) this.localRig.root.visible = false;
    this.rebuildActiveLocalCarMesh();
    sfx.playPlace();
    this.emitPresenceNow();
  }

  public exitDriving(stepAside = true): void {
    if (!this.isDriving) return;
    this.isDriving = false;
    this.driveSpeed = 0;
    this.localVelX = 0;
    this.localVelZ = 0;
    this.localSpeed = 0;
    if (this.localCarRig) {
      this.scene.remove(this.localCarRig.group);
      this.localCarRig = null;
    }
    if (stepAside) {
      this.localPos.x += Math.cos(this.driveHeading) * 2.2;
      this.localPos.z -= Math.sin(this.driveHeading) * 2.2;
      this.localPos.y = groundHeightAt(this.localPos.x, this.localPos.z);
      this.localRotY = this.driveHeading;
    }
    if (this.localRig) {
      this.localRig.root.position.copy(this.localPos);
      this.localRig.root.visible = true;
    }
    this.camDistance = 4.2;
    this.emitPresenceNow();
  }

  public teleportTo(x: number, z: number): void {
    this.localFloor = 1;
    this.localVelX = 0;
    this.localVelZ = 0;
    this.localSpeed = 0;
    this.onLiftNow = false;
    this.liftRideTargetFloor = null;
    this.jumpVelY = 0;
    this.jumpOffsetY = 0;
    this.driveSpeed = 0;
    this.localPos.set(x, groundHeightAt(x, z), z);
    if (this.localCarRig && this.isDriving) {
      this.localCarRig.group.position.copy(this.localPos);
    }
    if (this.localRig) {
      this.localRig.root.position.copy(this.localPos);
    }
    const snapDist = Math.max(this.camDistance, 4.8);
    const horizDist = Math.cos(this.camPitch) * snapDist;
    const vertDist = Math.sin(this.camPitch) * snapDist + 1.56;
    this.camCurrentLook.set(this.localPos.x, this.localPos.y + 1.5, this.localPos.z);
    this.camCurrentPos.set(
      this.localPos.x + Math.sin(this.camYaw) * horizDist,
      this.localPos.y + vertDist,
      this.localPos.z + Math.cos(this.camYaw) * horizDist,
    );
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
    this.detectActiveZone();
    this.detectProximity();
    this.emitPresenceNow();
  }

  public teleportToDealership(): void {
    this.exitDriving(false);
    this.teleportTo(DEALERSHIP_POS.x, DEALERSHIP_POS.z + 13.5);
    this.localRotY = Math.PI;
    this.camYaw = 0;
    this.camYawTarget = 0;
  }

  public teleportToTuningShop(): void {
    this.exitDriving(false);
    this.teleportTo(TUNING_SHOP_POS.x, TUNING_SHOP_POS.z + 12.5);
    this.localRotY = Math.PI;
    this.camYaw = 0;
    this.camYawTarget = 0;
  }

  public teleportToShowroom(plotIndex: number, floor = 1): void {
    this.exitDriving(false);
    const plot = getPlot(plotIndex);
    const sr = this.showroomsByPlot.get(plotIndex);
    const maxFloor = sr ? sr.level : 1;
    const targetFloor = Math.max(1, Math.min(maxFloor, floor));
    this.localFloor = targetFloor;
    this.localVelX = 0;
    this.localVelZ = 0;
    this.localSpeed = 0;
    this.onLiftNow = false;
    this.liftRideTargetFloor = null;
    this.jumpVelY = 0;
    this.jumpOffsetY = 0;
    if (targetFloor === 1) {
      const world = showroomLocalToWorld(0, 5.2, plot);
      this.localPos.set(world.x, 0, world.z);
      this.localRotY = plot.rotY + Math.PI;
    } else {
      const world = showroomLocalToWorld(0, 4.2, plot);
      this.localPos.set(world.x, getShowroomFloorY(targetFloor), world.z);
      this.localRotY = plot.rotY + Math.PI;
    }
    this.camCurrentLook.set(this.localPos.x, this.localPos.y + 1.45, this.localPos.z);
    this.camYaw = this.localRotY + Math.PI;
    this.camYawTarget = this.camYaw;
    const snapDist = Math.min(this.camDistance, 5.2);
    const horizDist = Math.cos(this.camPitch) * snapDist;
    const vertDist = Math.sin(this.camPitch) * snapDist + 1.5;
    this.camCurrentPos.set(
      this.localPos.x + Math.sin(this.camYaw) * horizDist,
      this.localPos.y + vertDist,
      this.localPos.z + Math.cos(this.camYaw) * horizDist,
    );
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
    if (this.localRig) {
      this.localRig.root.position.copy(this.localPos);
    }
    this.detectActiveZone();
    this.detectProximity();
    this.emitPresenceNow();
  }

  public setLocalFloor(floor: number): void {
    const plot = findContainingPlot(
      this.localPos.x,
      this.localPos.z,
      this.levelByPlot,
      this.expansionByPlot,
      this.liftByPlot,
    );
    if (!plot) return;
    const sr = this.showroomsByPlot.get(plot.index);
    const maxFloor = sr ? sr.level : 1;
    const clamped = Math.max(1, Math.min(maxFloor, floor));
    this.localFloor = clamped;
    this.localVelX = 0;
    this.localVelZ = 0;
    this.localSpeed = 0;
    this.jumpVelY = 0;
    this.jumpOffsetY = 0;
    this.localPos.y = clamped === 1 ? 0 : getShowroomFloorY(clamped);
    this.emitPresenceNow();
  }

  public rideLiftToFloor(targetFloor: number): void {
    const plot = findContainingPlot(
      this.localPos.x,
      this.localPos.z,
      this.levelByPlot,
      this.expansionByPlot,
      this.liftByPlot,
    );
    if (!plot) return;
    const vis = this.showroomVisuals.get(plot.index);
    const sr = this.showroomsByPlot.get(plot.index);
    const maxFloor = vis?.level ?? sr?.level ?? 1;
    const hasLift = vis?.hasLift ?? Boolean(sr?.hasLift || maxFloor > 1);
    if (!hasLift) return;
    const nextFloor = Math.max(1, Math.min(maxFloor, Math.floor(targetFloor)));
    const destY = getShowroomFloorY(nextFloor);
    if (nextFloor === this.localFloor && Math.abs((vis?.lift?.currentY ?? destY) - destY) < 0.08) {
      return;
    }
    this.liftRideTargetFloor = nextFloor;
    if (vis?.lift) {
      vis.lift.targetY = destY;
    }
    sfx.playPlace();
  }

  public rideLiftFloor(delta: 1 | -1): void {
    this.rideLiftToFloor(this.localFloor + delta);
  }

  public clearInputs(): void {
    this.keys.clear();
    this.joystick.x = 0;
    this.joystick.y = 0;
    this.touchSprint = false;
    this.touchDrive = { throttle: 0, brake: 0, steer: 0, nitro: false, handbrake: false };
    this.draggingCam = false;
    this.activePointerId = null;
  }

  public getDebugState() {
    const activeChatBubble =
      this.activeChatBubbleText && performance.now() < this.activeChatBubbleExpiresAt
        ? this.activeChatBubbleText
        : null;
    const remotePlayers = Array.from(this.remoteAvatars.values()).map((r) => ({
      uid: r.uid,
      name: r.name,
      x: r.targetPos.x,
      y: r.targetPos.y,
      z: r.targetPos.z,
      rotY: r.targetRotY,
      visualX: r.rig.root.position.x,
      visualY: r.rig.root.position.y,
      visualZ: r.rig.root.position.z,
      visualRotY: r.rig.root.rotation.y,
      floor: r.floor,
      anim: r.anim,
      airborne: r.airborne,
      driving: Boolean(r.driving),
      visible: r.rig.root.visible || Boolean(r.carRig?.group.visible),
    }));
    const showroomPlots = Array.from(this.showroomsByPlot.entries()).map(([plotIndex, sr]) => ({
      plotIndex,
      ownerUid: sr.ownerUid,
      ownerName: sr.ownerName,
      level: sr.level,
      placedCount: sr.placedCars.length,
    }));
    const drivingSync: DrivingVehicleSync | null = this.isDriving
      ? {
          carId: this.localCarModel.id,
          color: this.localCarCustom?.paintColor || this.localCarModel.primaryColor,
          rimColor: this.localCarCustom?.rimColor,
          neonColor: this.localCarCustom?.neonColor,
          speed: this.driveSpeed,
          steerAngle: this.steerVisual,
        }
      : null;
    return {
      x: this.localPos.x,
      y: this.localPos.y,
      z: this.localPos.z,
      rotY: this.localRotY,
      anim: this.localAnim,
      isDriving: this.isDriving,
      drivingSync,
      camYaw: this.camYaw,
      camYawTarget: this.camYawTarget,
      localFloor: this.localFloor,
      onLift: this.onLiftNow,
      jumpOffsetY: this.jumpOffsetY,
      activeChatBubble,
      remoteCount: this.remoteAvatars.size,
      showroomCount: this.showroomVisuals.size,
      showroomPlots,
      remotePlayers,
    };
  }

  public emitPresenceNow(): void {
    if (this.titleMode || !this.onMoveEmit) return;
    const now = performance.now();
    const isAirborne = !this.isDriving && (this.jumpOffsetY > 0.05 || this.jumpVelY > 0.05);
    const anim: AvatarAnimState = this.isDriving ? 'drive' : this.localAnim;
    const carriedCarId = this.selfSnapshot?.carriedCar?.carId || null;
    const currentRotY = this.isDriving ? this.driveHeading : this.localRotY;
    this.lastMoveEmitAt = now;
    this.lastEmittedAnim = anim;
    this.lastEmittedDriving = this.isDriving;
    this.lastEmittedAirborne = isAirborne;
    this.lastEmittedFloor = this.localFloor;
    this.lastEmittedCarriedCarId = carriedCarId;
    this.lastEmittedRotY = currentRotY;
    this.moveSeq += 1;

    const drivingSync: DrivingVehicleSync | null = this.isDriving
      ? {
          carId: this.localCarModel.id,
          color: this.localCarCustom?.paintColor || this.localCarModel.primaryColor,
          rimColor: this.localCarCustom?.rimColor,
          neonColor: this.localCarCustom?.neonColor,
          speed: this.driveSpeed,
          steerAngle: this.steerVisual,
        }
      : null;

    const carriedSync: CarriedVehicleSync | null = this.selfSnapshot?.carriedCar
      ? {
          carId: this.selfSnapshot.carriedCar.carId,
          color:
            this.selfSnapshot.carriedCar.color ||
            CAR_BY_ID[this.selfSnapshot.carriedCar.carId]?.primaryColor ||
            '#38bdf8',
        }
      : null;

    this.onMoveEmit({
      x: this.localPos.x,
      y: this.localPos.y,
      z: this.localPos.z,
      rotY: currentRotY,
      anim,
      floor: this.localFloor,
      airborne: isAirborne,
      driving: drivingSync,
      carriedCar: carriedSync,
      seq: this.moveSeq,
      sentAt: Date.now(),
    });
  }

  public jump(): void {
    if (this.titleMode || this.isDriving) return;
    // Prevent unlimited mid-air jumping: only allow jump when grounded
    if (this.jumpOffsetY <= 0.01 && this.jumpVelY <= 0) {
      this.jumpVelY = 9.4;
      sfx.playJump();
      this.emitPresenceNow();
    }
  }

  public setCameraSensitivity(val: number): void {
    this.cameraSensitivity = THREE.MathUtils.clamp(val, 0.3, 3.0);
  }

  public setAutoOrbitSpeed(val: number): void {
    this.autoOrbitSpeed = THREE.MathUtils.clamp(val, 0, 3.5);
  }

  public setRotatedLandscape(rotated: boolean): void {
    this.rotatedLandscape = rotated;
  }

  public resizeViewport(width?: number, height?: number): void {
    const w = Math.max(1, width ?? (this.container.clientWidth || window.innerWidth));
    const h = Math.max(1, height ?? (this.container.clientHeight || window.innerHeight));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public setJoystick(x: number, y: number, sprint: boolean): void {
    this.joystick.x = x;
    this.joystick.y = y;
    this.touchSprint = sprint;
  }

  public setDriveInput(input: Partial<typeof this.touchDrive>): void {
    Object.assign(this.touchDrive, input);
  }

  public setTimePreset(preset: TimePreset): void {
    this.timePreset = preset;
    if (preset === 'dawn') this.timeOfDayHours = 6.3;
    else if (preset === 'noon') this.timeOfDayHours = 12.6;
    else if (preset === 'sunset') this.timeOfDayHours = 18.1;
    else if (preset === 'night') this.timeOfDayHours = 22.5;
  }

  public setWeatherSetting(mode: WeatherMode | 'auto'): void {
    this.weatherSetting = mode;
    if (mode !== 'auto') {
      this.activeWeather = mode;
    }
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsSetting = quality;
    if (quality !== 'auto') {
      this.applyQualityPreset(quality);
    }
  }

  private applyQualityPreset(preset: 'low' | 'medium' | 'high'): void {
    if (this.appliedQuality === preset) return;
    this.appliedQuality = preset;
    const baseDpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
    if (preset === 'low') {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(baseDpr, 1));
      this.renderer.shadowMap.enabled = false;
      this.camera.far = 480;
    } else if (preset === 'medium') {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(baseDpr, 1.35));
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
      this.camera.far = 620;
    } else {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(baseDpr, 1.85));
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
      this.camera.far = 780;
    }
    this.camera.updateProjectionMatrix();
  }

  public getCarThumbnail(carId: string): string {
    const car = CAR_BY_ID[carId];
    if (!car) return '';
    return renderCarThumbnail(this.renderer, this.envMap, car);
  }

  private bindInputs(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.keys.add(e.code);
      if (e.code === 'KeyH' && this.isDriving) {
        sfx.playHorn();
      } else if (e.code === 'Space' && !this.isDriving) {
        this.jump();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    const onBlur = () => {
      this.clearInputs();
    };

    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    const onPointerDown = (e: PointerEvent) => {
      if (e.target !== canvas) return;
      if (e.pointerType === 'touch') {
        e.preventDefault();
      }
      this.draggingCam = true;
      this.activePointerId = e.pointerId;
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture optional in synthetic/test environments
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!this.draggingCam || e.pointerId !== this.activePointerId) return;
      const rawDx = e.clientX - this.lastPointer.x;
      const rawDy = e.clientY - this.lastPointer.y;
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;
      // Remap pointer axes when container is rotated 90deg clockwise in forced horizontal mode
      const dx = this.rotatedLandscape ? rawDy : rawDx;
      const dy = this.rotatedLandscape ? -rawDx : rawDy;
      // Smooth Free-Fire drag sensitivity for full 360 rotation while standing still; stops dead on release
      const baseSens = e.pointerType === 'touch' ? 0.009 : 0.006;
      const sens = baseSens * this.cameraSensitivity;
      this.camYawTarget -= dx * sens;
      this.camYaw = this.camYawTarget;
      if (Math.abs(dx) > 1.2) {
        this.lastOrbitDir = dx > 0 ? -1 : 1;
      }
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * (sens * 0.72), 0.05, 1.22);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId === this.activePointerId || this.activePointerId === null) {
        this.draggingCam = false;
        this.activePointerId = null;
        this.camYawTarget = this.camYaw;
        try {
          if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release failure
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      this.camDistance = THREE.MathUtils.clamp(this.camDistance + e.deltaY * 0.008, 2.8, 22);
    };
    const onResize = () => {
      this.resizeViewport();
    };
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            this.resizeViewport();
          })
        : null;
    resizeObserver?.observe(this.container);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onResize);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: true });

    this.cleanupListeners = () => {
      resizeObserver?.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onResize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }

  private cleanupListeners: () => void = () => {};

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 25);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const rawDt = Math.max(0.001, this.clock.getDelta());
      const dt = Math.min(rawDt, 0.05);
      const camDt = this.isSoftwareGl ? Math.min(rawDt, 0.28) : dt;
      const elapsed = this.clock.elapsedTime;

      this.updatePerformanceMonitor(dt);
      this.updateDayNightAndWeather(dt, elapsed);
      this.updateWorld(dt, elapsed, camDt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private updatePerformanceMonitor(dt: number): void {
    if (dt <= 0) return;
    const instFps = Math.min(120, 1 / dt);
    this.fpsSamples.push(instFps);
    if (this.fpsSamples.length > 45) {
      this.fpsSamples.shift();
      const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
      this.currentFps = Math.round(avg);
      if (this.graphicsSetting === 'auto' && !this.isSoftwareGl) {
        if (avg < 36) this.applyQualityPreset('low');
        else if (avg < 50 && this.appliedQuality === 'high') this.applyQualityPreset('medium');
        else if (avg > 57 && this.appliedQuality === 'low') this.applyQualityPreset('medium');
      }
    }
  }

  private updateDayNightAndWeather(dt: number, elapsed: number): void {
    if (this.timePreset === 'cycle') {
      // 1 full 24h cycle every 4 minutes
      this.timeOfDayHours = (this.timeOfDayHours + dt * 0.1) % 24;
    }

    if (this.weatherSetting === 'auto') {
      this.autoWeatherTimer += dt;
      if (this.autoWeatherTimer > 55) {
        this.autoWeatherTimer = 0;
        const cycle: WeatherMode[] = ['clear', 'sunset', 'overcast', 'rain'];
        const idx = (cycle.indexOf(this.activeWeather) + 1) % cycle.length;
        this.activeWeather = cycle[idx];
      }
    }

    const h = this.timeOfDayHours;
    // Daylight factor (0 at deep night, 1 at midday)
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const dayFactor = THREE.MathUtils.clamp((sunElev + 0.18) / 1.18, 0, 1);
    const twilight = THREE.MathUtils.clamp(1 - Math.abs(sunElev) * 3.5, 0, 1);
    this.currentDayFactor = dayFactor;

    // Sun trajectory tracks player to preserve crisp shadows across the 1120m city
    const focusX = this.localPos.x;
    const focusZ = this.localPos.z;
    const sunDirX = Math.cos(sunAngle);
    const sunDirY = sunElev;
    const sunDirZ = 0.42;
    this.sunLight.position.set(
      focusX + sunDirX * 140,
      Math.max(22, sunDirY * 165),
      focusZ + 70,
    );
    this.sunLight.target.position.set(focusX, 0, focusZ);
    this.sunLight.target.updateMatrixWorld();

    // Update Atmospheric Sky Dome + Sun/Moon Discs
    this.skyDome.position.copy(this.camera.position);
    this.skyUniforms.uSunDir.value.set(sunDirX, sunDirY, sunDirZ).normalize();
    this.skyUniforms.uNightMix.value = 1 - dayFactor;

    const sunOrbitDist = 590;
    this.sunDisc.position.set(
      this.camera.position.x + this.skyUniforms.uSunDir.value.x * sunOrbitDist,
      this.camera.position.y + this.skyUniforms.uSunDir.value.y * sunOrbitDist,
      this.camera.position.z + this.skyUniforms.uSunDir.value.z * sunOrbitDist,
    );
    this.sunDisc.lookAt(this.camera.position);
    this.sunDisc.visible = sunElev > -0.08 && this.activeWeather !== 'rain';

    this.moonDisc.position.set(
      this.camera.position.x - this.skyUniforms.uSunDir.value.x * sunOrbitDist,
      this.camera.position.y - this.skyUniforms.uSunDir.value.y * sunOrbitDist,
      this.camera.position.z - this.skyUniforms.uSunDir.value.z * sunOrbitDist,
    );
    this.moonDisc.lookAt(this.camera.position);
    this.moonDisc.visible = sunElev < 0.08;

    // Sky & Fog palette
    if (this.activeWeather === 'rain') {
      _skyScratch.setHex(0x334155).lerp(new THREE.Color(0x0b1120), 1 - dayFactor);
      this.skyUniforms.uZenithColor.value.setHex(0x1e293b).lerp(new THREE.Color(0x070b14), 1 - dayFactor);
      this.skyUniforms.uHorizonColor.value.copy(_skyScratch);
      (this.scene.fog as THREE.FogExp2).density = 0.0032;
    } else if (this.activeWeather === 'overcast') {
      _skyScratch.setHex(0x7c8ea3).lerp(new THREE.Color(0x0f172a), 1 - dayFactor);
      this.skyUniforms.uZenithColor.value.setHex(0x475569).lerp(new THREE.Color(0x0a101d), 1 - dayFactor);
      this.skyUniforms.uHorizonColor.value.copy(_skyScratch);
      (this.scene.fog as THREE.FogExp2).density = 0.0022;
    } else if (this.activeWeather === 'sunset' || twilight > 0.35) {
      _skyScratch.setHex(0x12192c).lerp(new THREE.Color(0x64748b), dayFactor).lerp(new THREE.Color(0xea580c), twilight * 0.55);
      this.skyUniforms.uZenithColor.value.setHex(0x091020).lerp(new THREE.Color(0x1d4ed8), dayFactor * 0.7);
      this.skyUniforms.uHorizonColor.value.copy(_skyScratch);
      (this.scene.fog as THREE.FogExp2).density = 0.0017;
    } else {
      _skyScratch.setHex(0x0b1326).lerp(new THREE.Color(0xdbeafe), dayFactor * 0.96);
      this.skyUniforms.uZenithColor.value.setHex(0x050914).lerp(new THREE.Color(0x0284c7), dayFactor);
      this.skyUniforms.uHorizonColor.value.copy(_skyScratch);
      (this.scene.fog as THREE.FogExp2).density = 0.0005;
    }
    this.scene.background = _skyScratch;
    (this.scene.fog as THREE.FogExp2).color.copy(_skyScratch);

    // Sun & Sky fill intensity
    _sunColor.setHex(0xfffbeb).lerp(new THREE.Color(0xf97316), twilight * 0.55);
    this.sunLight.color.copy(_sunColor);
    const weatherDim = this.activeWeather === 'rain' ? 0.62 : this.activeWeather === 'overcast' ? 0.78 : 1.0;
    this.sunLight.intensity = (0.55 + dayFactor * 2.65) * weatherDim;
    this.hemiLight.intensity = 0.65 + dayFactor * 0.85;
    this.ambientLight.intensity = 0.25 + dayFactor * 0.24;

    // Drifting Clouds
    const cloudMat = this.cloudsMesh.material as THREE.MeshStandardMaterial;
    cloudMat.opacity = this.appliedQuality === 'low' ? 0 : 0.65 + dayFactor * 0.28;
    this.cloudsMesh.visible = this.appliedQuality !== 'low';
    if (this.cloudsMesh.visible) {
      for (let i = 0; i < this.cloudItems.length; i++) {
        const c = this.cloudItems[i];
        c.x += c.speed * dt;
        if (c.x > 480) c.x = -480;
        _rainDummy.position.set(c.x, c.y, c.z);
        _rainDummy.rotation.set(0, i * 0.4, 0);
        _rainDummy.scale.set(c.sx, c.sy, c.sz);
        _rainDummy.updateMatrix();
        this.cloudsMesh.setMatrixAt(i, _rainDummy.matrix);
      }
      this.cloudsMesh.instanceMatrix.needsUpdate = true;
    }

    // Night skyline window lights, aviation warning beacons & water wave ripples
    const nightGlow = 1 - dayFactor;
    this.worldRefs.towerMat.emissiveIntensity = 0.25 + nightGlow * 1.15;
    this.worldRefs.lampBulbMat.emissiveIntensity = 0.4 + nightGlow * 2.2;
    this.worldRefs.beaconMat.emissiveIntensity = 0.5 + Math.pow(Math.max(0, Math.sin(elapsed * 3.2)), 4) * 3.0;
    this.worldRefs.oceanMat.emissiveIntensity = 0.2 + Math.sin(elapsed * 1.2) * 0.06;
    this.worldRefs.waterNormalTex.offset.x = (this.worldRefs.waterNormalTex.offset.x + dt * 0.028) % 1;
    this.worldRefs.waterNormalTex.offset.y = (this.worldRefs.waterNormalTex.offset.y + dt * 0.019) % 1;

    // Wet Asphalt Reflections during rain
    const isRain = this.activeWeather === 'rain';
    const targetRoadRough = isRain ? 0.24 : 0.82;
    const targetRoadMetal = isRain ? 0.32 : 0.06;
    for (let i = 0; i < this.worldRefs.roadMats.length; i++) {
      const rm = this.worldRefs.roadMats[i];
      rm.roughness = THREE.MathUtils.lerp(rm.roughness, targetRoadRough, 0.05);
      rm.metalness = THREE.MathUtils.lerp(rm.metalness, targetRoadMetal, 0.05);
    }

    // Rain particle curtain around camera
    if (isRain && this.appliedQuality !== 'low') {
      this.rainMesh.visible = true;
      const cx = this.camera.position.x;
      const cz = this.camera.position.z;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const drop = this.rainDrops[i];
        drop.y -= drop.speed * dt;
        if (drop.y < 0) drop.y = 26 + Math.random() * 4;
        _rainDummy.position.set(cx + drop.x, drop.y, cz + drop.z);
        _rainDummy.rotation.set(0, 0, 0.06);
        _rainDummy.scale.setScalar(1);
        _rainDummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, _rainDummy.matrix);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }
  }

  private resolveWorldCollisions(x: number, z: number, radius: number): { x: number; z: number } {
    let rx = x;
    let rz = z;
    const colliders: WorldBoxCollider[] = this.worldRefs.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (rx + radius > b.minX && rx - radius < b.maxX && rz + radius > b.minZ && rz - radius < b.maxZ) {
        const pushLeft = Math.abs(rx - b.minX);
        const pushRight = Math.abs(b.maxX - rx);
        const pushTop = Math.abs(rz - b.minZ);
        const pushBottom = Math.abs(b.maxZ - rz);
        const m = Math.min(pushLeft, pushRight, pushTop, pushBottom);
        if (m === pushLeft) rx = b.minX - radius;
        else if (m === pushRight) rx = b.maxX + radius;
        else if (m === pushTop) rz = b.minZ - radius;
        else rz = b.maxZ + radius;
      }
    }
    return { x: rx, z: rz };
  }

  private updateWorld(dt: number, elapsed: number, camDt = dt): void {
    if (this.dealershipTurntable) {
      this.dealershipTurntable.rotation.y += dt * 0.38;
    }
    this.worldRefs.plazaSculpture.rotation.y += dt * 0.6;
    this.worldRefs.plazaSculpture.position.y = 5.4 + Math.sin(elapsed * 2) * 0.18;
    this.worldRefs.airportRadar.rotation.y += dt * 1.1;

    for (const srVis of this.showroomVisuals.values()) {
      for (const entry of srVis.carEntries) {
        entry.mesh.rotation.y += dt * 0.22;
      }

      // Automatic Sliding Glass Doors open smoothly when player approaches front or rear doorway
      const plot = getPlot(srVis.plotIndex);
      const localP = worldToShowroomLocal(this.localPos.x, this.localPos.z, plot);
      const distFrontDoor = Math.hypot(localP.lx, localP.lz - srVis.doors.halfD);
      const distRearDoor = Math.hypot(localP.lx, localP.lz + srVis.doors.halfD);
      const wantsOpen =
        !this.titleMode &&
        this.localFloor === 1 &&
        (distFrontDoor < 6.5 || distRearDoor < 6.0);
      srVis.doors.openAmount = THREE.MathUtils.lerp(
        srVis.doors.openAmount,
        wantsOpen ? 1 : 0,
        1 - Math.exp(-8 * dt),
      );
      const openFrac = srVis.doors.openAmount;
      srVis.doors.frontLeft.position.x = -srVis.doors.frontClosedX - srVis.doors.frontOpenOffset * openFrac;
      srVis.doors.frontRight.position.x = srVis.doors.frontClosedX + srVis.doors.frontOpenOffset * openFrac;
      srVis.doors.rearLeft.position.x = -srVis.doors.rearClosedX - srVis.doors.rearOpenOffset * openFrac;
      srVis.doors.rearRight.position.x = srVis.doors.rearClosedX + srVis.doors.rearOpenOffset * openFrac;

      // Animate Vehicle & Player Elevator Lift smoothly at constant travel speed with exact floor stop
      if (srVis.lift) {
        const diff = srVis.lift.targetY - srVis.lift.currentY;
        if (Math.abs(diff) <= 0.03) {
          srVis.lift.currentY = srVis.lift.targetY;
        } else {
          const maxStep = 10.5 * dt;
          const smoothStep = Math.sign(diff) * Math.min(Math.abs(diff), Math.max(maxStep * 0.45, Math.min(maxStep, Math.abs(diff) * 4.2 * dt + 2.6 * dt)));
          srVis.lift.currentY += smoothStep;
        }
        srVis.lift.cabin.position.y = srVis.lift.currentY;
      }
    }

    // Ambient AI Highway Traffic Cruisers
    const isNightLights = this.currentDayFactor < 0.48 || this.activeWeather === 'rain';
    for (const tc of this.trafficCars) {
      const perim = 2 * (tc.loopW + tc.loopH);
      tc.progress = (tc.progress + (tc.speed * dt) / perim) % 1;
      const d = tc.progress * perim;
      const hw = tc.loopW / 2;
      const hh = tc.loopH / 2;
      let tx = tc.centerX;
      let tz = tc.centerZ;
      let heading = 0;

      if (d < tc.loopW) {
        tx = tc.centerX - hw + d;
        tz = tc.centerZ - hh;
        heading = Math.PI / 2;
      } else if (d < tc.loopW + tc.loopH) {
        tx = tc.centerX + hw;
        tz = tc.centerZ - hh + (d - tc.loopW);
        heading = 0;
      } else if (d < 2 * tc.loopW + tc.loopH) {
        tx = tc.centerX + hw - (d - tc.loopW - tc.loopH);
        tz = tc.centerZ + hh;
        heading = -Math.PI / 2;
      } else {
        tx = tc.centerX - hw;
        tz = tc.centerZ + hh - (d - 2 * tc.loopW - tc.loopH);
        heading = Math.PI;
      }

      tc.rig.group.position.set(tx, groundHeightAt(tx, tz), tz);
      tc.rig.group.rotation.y = shortestAngleLerp(tc.rig.group.rotation.y, heading, 1 - Math.exp(-8 * dt));
      const spin = (tc.speed * dt) / Math.max(0.25, tc.rig.wheelRadius);
      for (const w of tc.rig.wheels) w.rotation.x += spin;
      tc.rig.nightBeamsGroup.visible = isNightLights;
    }

    // Update Drift Tire Smoke Pool
    for (const s of this.smokePool) {
      if (!s.active) continue;
      s.age += dt;
      const t = s.age / s.maxAge;
      if (t >= 1) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      s.sprite.position.x += s.vx * dt;
      s.sprite.position.y += dt * 1.4;
      s.sprite.position.z += s.vz * dt;
      const sc = 0.65 + t * 1.9;
      s.sprite.scale.set(sc, sc, 1);
      s.sprite.material.opacity = 0.48 * (1 - t);
    }

    // "+$" floating income popups
    this.popupTimer += dt;
    if (this.popupTimer >= 1.25) {
      this.popupTimer = 0;
      for (const srVis of this.showroomVisuals.values()) {
        for (const entry of srVis.carEntries) {
          if (entry.worldPos.distanceToSquared(this.localPos) < 4200) {
            this.spawnIncomePopup(entry.worldPos, entry.incomePerSec);
          }
        }
      }
    }

    for (const p of this.popupPool) {
      if (!p.active) continue;
      p.age += dt;
      const t = p.age / p.maxAge;
      if (t >= 1) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.sprite.position.y = p.startY + t * 1.45;
      p.sprite.material.opacity = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
    }

    if (this.titleMode) {
      const orbitAngle = elapsed * 0.14;
      const r = 36;
      this.camera.position.set(
        Math.sin(orbitAngle) * r,
        16 + Math.sin(elapsed * 0.25) * 2.5,
        -24 + Math.cos(orbitAngle) * r,
      );
      this.camera.lookAt(0, 3.5, -32);
      return;
    }

    let drivingSync: DrivingVehicleSync | null = null;

    if (this.isDriving && this.localCarRig) {
      // Vehicle Physics Simulation
      const engBonus = 1 + (this.localCarCustom?.engineLevel || 0) * 0.1;
      const turboBonus = 1 + (this.localCarCustom?.turboLevel || 0) * 0.12;
      const handBonus = 1 + (this.localCarCustom?.handlingLevel || 0) * 0.08;

      const maxSpeedMs = (this.localCarModel.topSpeedKmh / 3.6) * engBonus;
      const accelRate = this.localCarModel.accel * engBonus * turboBonus;
      const brakeRate = 34;

      const keyGas = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
      const keyBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
      const keySteer =
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
      const keyNitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const keyHandbrake = this.keys.has('Space');

      const throttle = Math.max(keyGas, this.touchDrive.throttle);
      const brake = Math.max(keyBrake, this.touchDrive.brake);
      const steerInput = Math.abs(this.touchDrive.steer) > 0.05 ? -this.touchDrive.steer : keySteer;
      const handbrake = keyHandbrake || this.touchDrive.handbrake;
      const wantsNitro = (keyNitro || this.touchDrive.nitro) && throttle > 0.1 && this.nitro > 2;

      if (wantsNitro) {
        this.nitro = Math.max(0, this.nitro - 26 * dt);
        if (performance.now() - this.nitroCooldownSfxAt > 1200) {
          this.nitroCooldownSfxAt = performance.now();
          sfx.playNitro();
        }
      } else {
        this.nitro = Math.min(100, this.nitro + 11 * dt);
      }

      const nitroBoost = wantsNitro ? 1.42 : 1.0;
      if (throttle > 0) {
        this.driveSpeed += accelRate * nitroBoost * throttle * dt;
      } else if (brake > 0) {
        if (this.driveSpeed > 1) {
          this.driveSpeed -= brakeRate * brake * dt;
        } else {
          this.driveSpeed -= accelRate * 0.55 * brake * dt;
        }
      } else {
        // Natural rolling resistance
        const drag = this.activeWeather === 'rain' ? 0.985 : 0.98;
        this.driveSpeed *= Math.pow(drag, dt * 60);
        if (Math.abs(this.driveSpeed) < 0.15) this.driveSpeed = 0;
      }

      if (handbrake) {
        this.driveSpeed *= Math.pow(0.94, dt * 60);
      }

      this.driveSpeed = THREE.MathUtils.clamp(this.driveSpeed, -maxSpeedMs * 0.35, maxSpeedMs * nitroBoost);

      // Speed-sensitive steering (scales smoothly with speed & reverses when backing up)
      const speedFactor = Math.min(1, Math.abs(this.driveSpeed) / 9);
      const turnDir = this.driveSpeed >= -0.2 ? 1 : -1;
      const driftTurn = handbrake ? 1.38 : 1.0;
      const turnRate = (1.55 + this.localCarModel.handling * 0.95) * handBonus * driftTurn;
      this.driveHeading += steerInput * turnRate * speedFactor * turnDir * dt;
      this.steerVisual = THREE.MathUtils.lerp(this.steerVisual, steerInput * 0.45, 1 - Math.exp(-14 * dt));

      const nextX = THREE.MathUtils.clamp(
        this.localPos.x + Math.sin(this.driveHeading) * this.driveSpeed * dt,
        -CITY_HALF_EXTENT + 8,
        CITY_HALF_EXTENT - 8,
      );
      const nextZ = THREE.MathUtils.clamp(
        this.localPos.z + Math.cos(this.driveHeading) * this.driveSpeed * dt,
        -CITY_HALF_EXTENT + 8,
        CITY_HALF_EXTENT - 8,
      );

      // Check water hazard (unless on Harbor Bridge)
      if (isPointInWater(nextX, nextZ)) {
        this.driveSpeed = -this.driveSpeed * 0.3;
      } else {
        const resolved = this.resolveWorldCollisions(nextX, nextZ, 2.0);
        if (Math.abs(resolved.x - nextX) > 0.05 || Math.abs(resolved.z - nextZ) > 0.05) {
          this.driveSpeed *= 0.65;
        }
        this.localPos.x = resolved.x;
        this.localPos.z = resolved.z;
      }

      this.localPos.y = groundHeightAt(this.localPos.x, this.localPos.z);
      this.localRotY = this.driveHeading;
      this.localAnim = 'drive';

      // Update Car Rig Transform, Wheel Spin, Steer & Body Suspension Roll/Pitch
      this.localCarRig.group.position.copy(this.localPos);
      this.localCarRig.group.rotation.y = this.driveHeading;
      const wheelSpin = (this.driveSpeed * dt) / Math.max(0.25, this.localCarRig.wheelRadius);
      for (const w of this.localCarRig.wheels) {
        w.rotation.x += wheelSpin;
      }
      for (const pivot of this.localCarRig.frontWheelSteerPivots) {
        pivot.rotation.y = this.steerVisual;
      }
      const targetRoll = -steerInput * Math.min(1, Math.abs(this.driveSpeed) / 25) * 0.055;
      const targetPitch = throttle > 0 ? -0.028 : brake > 0 && this.driveSpeed > 2 ? 0.04 : 0;
      this.localCarRig.bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(
        this.localCarRig.bodyTiltGroup.rotation.z,
        targetRoll,
        1 - Math.exp(-10 * dt),
      );
      this.localCarRig.bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(
        this.localCarRig.bodyTiltGroup.rotation.x,
        targetPitch,
        1 - Math.exp(-10 * dt),
      );

      // Dynamic Brake Lights, Headlight Beams, Nitro Exhaust Flames & Drift Tire Smoke
      const isBraking = (brake > 0 && this.driveSpeed > 0.5) || handbrake;
      this.localCarRig.brakeLightMat.emissiveIntensity = isBraking ? 4.4 : 1.5;
      this.localCarRig.nightBeamsGroup.visible = this.currentDayFactor < 0.48 || this.activeWeather === 'rain';
      this.localCarRig.nitroFlamesGroup.visible = wantsNitro;
      if (wantsNitro) {
        this.localCarRig.nitroFlamesGroup.scale.z = 0.85 + Math.random() * 0.45;
      }

      const isDrifting =
        this.appliedQuality !== 'low' &&
        Math.abs(this.driveSpeed) > 12 &&
        (handbrake || (Math.abs(steerInput) > 0.65 && Math.abs(this.driveSpeed) > 22));
      if (isDrifting) {
        this.smokeSpawnAcc += dt;
        if (this.smokeSpawnAcc >= 0.045) {
          this.smokeSpawnAcc = 0;
          const sinH = Math.sin(this.driveHeading);
          const cosH = Math.cos(this.driveHeading);
          const backX = this.localPos.x - sinH * 1.45;
          const backZ = this.localPos.z - cosH * 1.45;
          this.spawnTireSmoke(backX - cosH * 0.72, this.localPos.y, backZ + sinH * 0.72);
          this.spawnTireSmoke(backX + cosH * 0.72, this.localPos.y, backZ - sinH * 0.72);
        }
      }

      // Gently auto-align follow camera behind car when not dragging camera
      if (!this.draggingCam && Math.abs(this.driveSpeed) > 3) {
        const behindYaw = this.driveHeading + Math.PI;
        this.camYaw = shortestAngleLerp(this.camYaw, behindYaw, 1 - Math.exp(-3.4 * dt));
        this.camYawTarget = this.camYaw;
      }

      drivingSync = {
        carId: this.localCarModel.id,
        color: this.localCarCustom?.paintColor || this.localCarModel.primaryColor,
        rimColor: this.localCarCustom?.rimColor,
        neonColor: this.localCarCustom?.neonColor,
        speed: this.driveSpeed,
        steerAngle: this.steerVisual,
      };
    } else if (this.localRig) {
      // On-Foot Walking / Sprinting Movement
      let ix = 0;
      let iy = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iy -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iy += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;

      if (Math.abs(this.joystick.x) > 0.08 || Math.abs(this.joystick.y) > 0.08) {
        ix = this.joystick.x;
        iy = this.joystick.y;
      }

      const curPlot = findContainingPlot(
        this.localPos.x,
        this.localPos.z,
        this.levelByPlot,
        this.expansionByPlot,
        this.liftByPlot,
      );

      // Smooth elevator lift ride when player selects a floor on the elevator panel
      let liftMovingNow = false;
      if (this.liftRideTargetFloor !== null && curPlot) {
        const vis = this.showroomVisuals.get(curPlot.index);
        if (vis?.lift) {
          const targetY = getShowroomFloorY(this.liftRideTargetFloor);
          vis.lift.targetY = targetY;
          this.localPos.y = vis.lift.currentY + this.jumpOffsetY;
          if (Math.abs(vis.lift.currentY - targetY) <= 0.05) {
            this.localPos.y = targetY + this.jumpOffsetY;
            this.localFloor = this.liftRideTargetFloor;
            this.liftRideTargetFloor = null;
          } else {
            liftMovingNow = true;
          }
        } else {
          this.liftRideTargetFloor = null;
        }
      }

      const inputMag = Math.hypot(ix, iy);
      const isSprintInput =
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.touchSprint ||
        inputMag > 0.82;

      const kin = stepLocalFootKinematics({
        curVx: this.localVelX,
        curVz: this.localVelZ,
        curRotY: this.localRotY,
        inputX: ix,
        inputY: iy,
        sprint: isSprintInput,
        camYaw: this.camYaw,
        dt,
      });
      this.localVelX = kin.vx;
      this.localVelZ = kin.vz;
      this.localSpeed = kin.speed;
      this.localAnim = kin.anim;

      if (kin.moving) {
        const nextX = THREE.MathUtils.clamp(
          this.localPos.x + kin.vx * dt,
          -CITY_HALF_EXTENT + 6,
          CITY_HALF_EXTENT - 6,
        );
        const nextZ = THREE.MathUtils.clamp(
          this.localPos.z + kin.vz * dt,
          -CITY_HALF_EXTENT + 6,
          CITY_HALF_EXTENT - 6,
        );

        const nextPlot = findContainingPlot(
          nextX,
          nextZ,
          this.levelByPlot,
          this.expansionByPlot,
          this.liftByPlot,
        );

        const prevFootY = Math.max(0, this.localPos.y - this.jumpOffsetY);
        const heightSmoothK = 1 - Math.exp(-26 * dt);

        if (curPlot) {
          const srLv = this.levelByPlot.get(curPlot.index) ?? 1;
          const expLv = this.expansionByPlot.get(curPlot.index) ?? 0;
          const hasLift = (this.liftByPlot.get(curPlot.index) ?? false) || srLv > 1;
          const localCoords = worldToShowroomLocal(nextX, nextZ, curPlot);
          const resolvedMove = resolveShowroomLocalMovement(
            localCoords.lx,
            localCoords.lz,
            prevFootY,
            this.localFloor,
            srLv,
            expLv,
            hasLift,
            liftMovingNow,
          );
          if (resolvedMove.exited) {
            // Clean exit through automatic front or rear showroom door
            this.localFloor = 1;
            this.onLiftNow = false;
            this.liftRideTargetFloor = null;
            this.localPos.x = nextX;
            this.localPos.z = nextZ;
            const targetGround = groundHeightAt(nextX, nextZ);
            this.localPos.y = THREE.MathUtils.lerp(prevFootY, targetGround, heightSmoothK) + this.jumpOffsetY;
          } else {
            const worldClamped = showroomLocalToWorld(resolvedMove.lx, resolvedMove.lz, curPlot);
            this.localPos.x = worldClamped.x;
            this.localPos.z = worldClamped.z;
            const walkInfo = getShowroomWalkElevation(
              resolvedMove.lx,
              resolvedMove.lz,
              prevFootY,
              srLv,
              expLv,
              hasLift,
            );
            this.localFloor = walkInfo.floor;
            this.onLiftNow = walkInfo.onLift;
            if (walkInfo.onLift && this.liftRideTargetFloor !== null) {
              const vis = this.showroomVisuals.get(curPlot.index);
              this.localPos.y = (vis?.lift?.currentY ?? walkInfo.y) + this.jumpOffsetY;
            } else {
              const targetY = walkInfo.onStairs ? walkInfo.y : walkInfo.y;
              this.localPos.y = THREE.MathUtils.lerp(prevFootY, targetY, heightSmoothK) + this.jumpOffsetY;
              if (walkInfo.onLift) {
                const vis = this.showroomVisuals.get(curPlot.index);
                if (vis?.lift) {
                  vis.lift.targetY = getShowroomFloorY(walkInfo.floor);
                }
              }
            }
          }
        } else if (nextPlot) {
          const srLv = this.levelByPlot.get(nextPlot.index) ?? 1;
          const expLv = this.expansionByPlot.get(nextPlot.index) ?? 0;
          const hasLift = (this.liftByPlot.get(nextPlot.index) ?? false) || srLv > 1;
          const { width, depth } = getShowroomDimensions(srLv, expLv);
          const halfW = width / 2;
          const halfD = depth / 2;
          const localCoords = worldToShowroomLocal(nextX, nextZ, nextPlot);
          const inFrontDoor = Math.abs(localCoords.lx) <= FRONT_DOOR_HALF_WIDTH && localCoords.lz > 0;
          const inRearDoor = Math.abs(localCoords.lx) <= REAR_DOOR_HALF_WIDTH && localCoords.lz < 0;
          if (inFrontDoor || inRearDoor) {
            // Enter smoothly through front or rear sliding doors
            this.localPos.x = nextX;
            this.localPos.z = nextZ;
            const walkInfo = getShowroomWalkElevation(localCoords.lx, localCoords.lz, 0, srLv, expLv, hasLift);
            this.localFloor = walkInfo.floor;
            this.onLiftNow = walkInfo.onLift;
            this.localPos.y = THREE.MathUtils.lerp(prevFootY, walkInfo.y, heightSmoothK) + this.jumpOffsetY;
          } else {
            // Outside solid glass wall — push outward cleanly along exterior
            let outLx = localCoords.lx;
            let outLz = localCoords.lz;
            if (Math.abs(outLz) >= halfD - 0.8) {
              outLz = outLz >= 0 ? halfD + 0.55 : -halfD - 0.55;
            } else {
              outLx = outLx >= 0 ? halfW + (srLv > 1 ? STAIR_WING_WIDTH + 0.4 : 0.55) : -halfW - (hasLift ? LIFT_WING_WIDTH + 0.4 : 0.55);
            }
            const worldOut = showroomLocalToWorld(outLx, outLz, nextPlot);
            this.localPos.x = worldOut.x;
            this.localPos.z = worldOut.z;
            const targetGround = groundHeightAt(this.localPos.x, this.localPos.z);
            this.localPos.y = THREE.MathUtils.lerp(prevFootY, targetGround, heightSmoothK) + this.jumpOffsetY;
            this.onLiftNow = false;
          }
        } else {
          this.localFloor = 1;
          this.onLiftNow = false;
          this.liftRideTargetFloor = null;
          if (!isPointInWater(nextX, nextZ)) {
            const resolved = this.resolveWorldCollisions(nextX, nextZ, 0.75);
            this.localPos.x = resolved.x;
            this.localPos.z = resolved.z;
            const targetGround = groundHeightAt(this.localPos.x, this.localPos.z);
            this.localPos.y = THREE.MathUtils.lerp(prevFootY, targetGround, heightSmoothK) + this.jumpOffsetY;
          }
        }

        this.localRotY = shortestAngleLerp(this.localRotY, kin.targetRotY, 1 - Math.exp(-16 * dt));
      } else {
        if (curPlot) {
          const srLv = this.levelByPlot.get(curPlot.index) ?? 1;
          const expLv = this.expansionByPlot.get(curPlot.index) ?? 0;
          const hasLift = (this.liftByPlot.get(curPlot.index) ?? false) || srLv > 1;
          const localCoords = worldToShowroomLocal(this.localPos.x, this.localPos.z, curPlot);
          const walkInfo = getShowroomWalkElevation(
            localCoords.lx,
            localCoords.lz,
            Math.max(0, this.localPos.y - this.jumpOffsetY),
            srLv,
            expLv,
            hasLift,
          );
          this.onLiftNow = walkInfo.onLift;
          this.localFloor = walkInfo.floor;
          if (walkInfo.onLift && this.liftRideTargetFloor === null) {
            const vis = this.showroomVisuals.get(curPlot.index);
            if (vis?.lift) {
              vis.lift.targetY = getShowroomFloorY(walkInfo.floor);
            }
          }
        } else {
          this.onLiftNow = false;
        }
      }

      // Vertical jump integration with landing sound + recovery
      if (this.jumpOffsetY > 0 || this.jumpVelY > 0) {
        const prevOffset = this.jumpOffsetY;
        this.jumpVelY -= 26 * dt;
        this.jumpOffsetY = Math.max(0, this.jumpOffsetY + this.jumpVelY * dt);
        if (this.jumpOffsetY === 0) {
          this.jumpVelY = 0;
          if (prevOffset > 0.05) {
            sfx.playLand();
          }
        }
        this.localPos.y += this.jumpOffsetY - prevOffset;
      }

      this.localRig.root.position.copy(this.localPos);
      this.localRig.root.rotation.y = this.localRotY;
      updateAvatarAnimation(this.localRig, this.localAnim, elapsed, dt, this.jumpOffsetY > 0.05, this.localSpeed);

      // Free-Fire camera: stays completely stationary on finger release unless optional autoOrbitSpeed > 0
      const nextYaw = stepCameraYaw({
        camYawTarget: this.camYawTarget,
        joystickX: this.joystick.x,
        isDriving: false,
        draggingCam: this.draggingCam,
        autoOrbitSpeed: this.autoOrbitSpeed,
        lastOrbitDir: this.lastOrbitDir,
        dt: camDt,
      });
      this.camYawTarget = nextYaw.camYawTarget;
      this.lastOrbitDir = nextYaw.lastOrbitDir;
      if (this.draggingCam || this.autoOrbitSpeed <= 0) {
        this.camYaw = this.camYawTarget;
      } else {
        const yawLerpK = 1 - Math.exp(-14 * camDt);
        this.camYaw = THREE.MathUtils.lerp(this.camYaw, this.camYawTarget, yawLerpK);
      }
    }

    // Update active showroom interior PointLights & smooth interior atmospheric dimming for Lv 0..3
    const activePlot = findContainingPlot(
      this.localPos.x,
      this.localPos.z,
      this.levelByPlot,
      this.expansionByPlot,
      this.liftByPlot,
    );
    const activeVis = activePlot ? this.showroomVisuals.get(activePlot.index) : undefined;
    const targetVis =
      activeVis || (this.selfSnapshot ? this.showroomVisuals.get(this.selfSnapshot.plotIndex) : undefined);

    if (activeVis) {
      const lp = getShowroomLightingProfile(activeVis.lightsLevel);
      const envLerp = 1 - Math.exp(-8 * dt);
      this.interiorSunScale = THREE.MathUtils.lerp(this.interiorSunScale, lp.exteriorSunScale, envLerp);
      this.interiorHemiScale = THREE.MathUtils.lerp(this.interiorHemiScale, lp.exteriorHemiScale, envLerp);
      this.interiorEnvIntensity = THREE.MathUtils.lerp(this.interiorEnvIntensity, lp.envIntensity, envLerp);
    } else {
      const envLerp = 1 - Math.exp(-8 * dt);
      this.interiorSunScale = THREE.MathUtils.lerp(this.interiorSunScale, 1, envLerp);
      this.interiorHemiScale = THREE.MathUtils.lerp(this.interiorHemiScale, 1, envLerp);
      this.interiorEnvIntensity = THREE.MathUtils.lerp(this.interiorEnvIntensity, 1, envLerp);
    }
    this.sunLight.intensity *= this.interiorSunScale;
    this.hemiLight.intensity *= this.interiorHemiScale;
    this.scene.environmentIntensity = this.interiorEnvIntensity;

    if (targetVis) {
      const plot = getPlot(targetVis.plotIndex);
      const lLv = targetVis.lightsLevel;
      const lp = getShowroomLightingProfile(lLv);
      const baseFloorY = (Math.max(1, this.localFloor) - 1) * FLOOR_HEIGHT + 4.9;
      this.showroomLightMain.position.set(plot.x, baseFloorY, plot.z);
      this.showroomLightMain.color.setHex(lLv === 0 ? 0x94a3b8 : 0xfffdf5);
      this.showroomLightMain.intensity = lp.ambientFillIntensity;
      this.showroomLightMain.distance = 36 + targetVis.expansionLevel * 4;
      this.showroomLightMain.visible = true;

      if (targetVis.level > 1 || lLv >= 2 || lLv === 0) {
        const upFloorY = Math.min(targetVis.level - 1, Math.max(1, this.localFloor)) * FLOOR_HEIGHT + 4.9;
        this.showroomLightUpper.position.set(plot.x, upFloorY, plot.z);
        this.showroomLightUpper.color.setHex(lLv === 0 ? 0x64748b : 0xe0f2fe);
        this.showroomLightUpper.intensity = lp.upperFillIntensity;
        this.showroomLightUpper.visible = true;
      } else {
        this.showroomLightUpper.visible = false;
      }
    } else {
      this.showroomLightMain.visible = false;
      this.showroomLightUpper.visible = false;
    }

    // Emit smooth real-time presence updates (~60Hz while moving/turning/driving/airborne, immediate on state/jump change, ~1800ms idle keepalive)
    const now = performance.now();
    const isAirborne = !this.isDriving && (this.jumpOffsetY > 0.05 || this.jumpVelY > 0.05);
    const isMoving = this.isDriving ? Math.abs(this.driveSpeed) > 0.25 : this.localAnim !== 'idle';
    const currentRotY = this.isDriving ? this.driveHeading : this.localRotY;
    let rotDiff = Math.abs(((currentRotY - this.lastEmittedRotY + Math.PI) % (Math.PI * 2)) - Math.PI);
    if (rotDiff > Math.PI) rotDiff = Math.PI * 2 - rotDiff;
    const turnedSignificantly = rotDiff > 0.04 && now - this.lastMoveEmitAt > 16;
    const currentCarriedId = this.selfSnapshot?.carriedCar?.carId || null;
    const stateChanged =
      this.localAnim !== this.lastEmittedAnim ||
      this.isDriving !== this.lastEmittedDriving ||
      isAirborne !== this.lastEmittedAirborne ||
      this.localFloor !== this.lastEmittedFloor ||
      currentCarriedId !== this.lastEmittedCarriedCarId;
    const cadenceMs = isMoving || isAirborne ? 16 : 1800;
    if (this.onMoveEmit && (stateChanged || turnedSignificantly || now - this.lastMoveEmitAt > cadenceMs)) {
      this.emitPresenceNow();
    }

    // Smooth Third-Person Camera Framing
    const inShowroom = !this.isDriving && Boolean(activePlot);
    const baseDist = this.isDriving
      ? this.camDistance + Math.min(4.5, Math.abs(this.driveSpeed) * 0.08)
      : inShowroom
        ? Math.min(Math.max(this.camDistance, 4.75), 5.0)
        : Math.max(this.camDistance, 4.8);
    const horizDist = Math.cos(this.camPitch) * baseDist;
    const vertDist = Math.sin(this.camPitch) * baseDist + (this.isDriving ? 2.1 : inShowroom ? 1.56 : 1.58);
    _desiredCamPos.set(
      this.localPos.x + Math.sin(this.camYaw) * horizDist,
      this.localPos.y + vertDist,
      this.localPos.z + Math.cos(this.camYaw) * horizDist,
    );
    _lookTarget.set(
      this.localPos.x,
      this.localPos.y + (this.isDriving ? 1.35 : inShowroom ? 1.52 : 1.52),
      this.localPos.z,
    );

    const camK = this.draggingCam
      ? 1
      : this.autoOrbitSpeed <= 0
        ? 1 - Math.exp(-28 * dt)
        : 1 - Math.exp(-16 * dt);
    this.camCurrentPos.lerp(_desiredCamPos, camK);
    this.camCurrentLook.lerp(_lookTarget, camK);
    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);

    // Subtle speed-reactive FOV widening while driving
    const targetFov = this.isDriving ? 58 + Math.min(10, Math.abs(this.driveSpeed) * 0.14) : 56;
    if (Math.abs(this.camera.fov - targetFov) > 0.06) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-8 * dt));
      this.camera.updateProjectionMatrix();
    }

    this.detectActiveZone();
    this.detectProximity();

    // Auto-expire 5-second overhead chat speech bubbles
    const bubbleNow = performance.now();
    if (this.activeChatBubbleText && bubbleNow >= this.activeChatBubbleExpiresAt) {
      this.activeChatBubbleText = null;
      this.activeChatBubbleExpiresAt = 0;
    }
    if (this.localRig && this.localRig.chatSprite.visible && bubbleNow >= this.localRig.chatExpiresAt) {
      setAvatarChatBubble(this.localRig, null);
    }
    if (this.localCarChatSprite && this.localCarChatSprite.visible && bubbleNow >= this.activeChatBubbleExpiresAt) {
      this.localCarChatSprite.visible = false;
    }

    // Smoothly interpolate Remote Players with low-latency WS tracking & responsive jump prediction
    const remoteRotKBase = 1 - Math.exp(-18 * dt);
    const remoteRotKLive = 1 - Math.exp(-28 * dt);
    const remoteNight = this.currentDayFactor < 0.48 || this.activeWeather === 'rain';
    for (const remote of this.remoteAvatars.values()) {
      const isLiveWs = remote.lastWsPacketAt > 0 && now - remote.lastWsPacketAt < 2000;
      const remoteRotK = isLiveWs ? remoteRotKLive : remoteRotKBase;
      if (remote.rig.chatSprite.visible && bubbleNow >= remote.rig.chatExpiresAt) {
        setAvatarChatBubble(remote.rig, null);
      }
      if (remote.carChatSprite && remote.carChatSprite.visible && bubbleNow >= remote.carChatExpiresAt) {
        remote.carChatSprite.visible = false;
      }
      if (
        Number.isNaN(remote.lastPlotX) ||
        Math.abs(remote.targetPos.x - remote.lastPlotX) > 0.05 ||
        Math.abs(remote.targetPos.z - remote.lastPlotZ) > 0.05
      ) {
        remote.lastPlotX = remote.targetPos.x;
        remote.lastPlotZ = remote.targetPos.z;
        remote.cachedPlot = findContainingPlot(
          remote.targetPos.x,
          remote.targetPos.z,
          this.levelByPlot,
          this.expansionByPlot,
          this.liftByPlot,
        );
      }
      const remotePlot = remote.cachedPlot;
      const expectedGroundY = remotePlot
        ? (Math.max(1, remote.floor) - 1) * FLOOR_HEIGHT + (remote.floor > 1 ? 0.25 : 0.16)
        : groundHeightAt(remote.targetPos.x, remote.targetPos.z);

      const elapsedSinceUpdateSec = Math.max(0, (now - remote.lastPacketAt) / 1000);
      const isStopped =
        remote.anim === 'idle' && !remote.airborne && (!remote.driving || Math.abs(remote.driving.speed) < 0.25);
      if (isStopped) {
        remote.vel.multiplyScalar(Math.exp(-22 * dt));
        if (remote.vel.lengthSq() < 0.0004) remote.vel.set(0, 0, 0);
      } else if (elapsedSinceUpdateSec > remote.expectedIntervalSec * 1.45) {
        remote.vel.multiplyScalar(Math.exp(-8 * dt));
      }
      const maxLeadSec = isStopped
        ? 0
        : isLiveWs
          ? THREE.MathUtils.clamp(remote.expectedIntervalSec * 1.25, 0.022, 0.11)
          : THREE.MathUtils.clamp(remote.expectedIntervalSec * 1.35, 0.14, 0.72);
      const predicted = computeRemoteTargetWithPrediction({
        x: remote.targetPos.x,
        y: remote.targetPos.y,
        z: remote.targetPos.z,
        vx: remote.vel.x,
        vy: remote.vel.y,
        vz: remote.vel.z,
        elapsedSinceUpdateSec,
        maxLeadSec,
        expectedIntervalSec: remote.expectedIntervalSec,
        airborne: remote.airborne,
        groundY: expectedGroundY,
        gravity: 26,
        isStopped,
      });
      _lookTarget.set(predicted.x, predicted.y, predicted.z);

      if (remote.driving && remote.carRig) {
        const curPos = remote.carRig.group.position;
        if (curPos.distanceToSquared(_lookTarget) > 1600) {
          curPos.copy(_lookTarget);
        } else {
          const errHoriz = Math.hypot(_lookTarget.x - curPos.x, _lookTarget.z - curPos.z);
          const horizRate = isLiveWs
            ? Math.min(44, 28 + Math.max(0, errHoriz - 0.18) * 2.5)
            : Math.min(24, 15 + Math.max(0, errHoriz - 0.35) * 1.6);
          const horizK = 1 - Math.exp(-horizRate * dt);
          const vertK = 1 - Math.exp(-(isLiveWs ? 28 : 20) * dt);
          curPos.x += (_lookTarget.x - curPos.x) * horizK;
          curPos.z += (_lookTarget.z - curPos.z) * horizK;
          curPos.y += (_lookTarget.y - curPos.y) * vertK;
        }
        remote.rig.root.position.copy(remote.carRig.group.position);
        remote.rig.root.rotation.y = remote.carRig.group.rotation.y;
        remote.carRig.group.rotation.y = shortestAngleLerp(remote.carRig.group.rotation.y, remote.targetRotY, remoteRotK);
        const wSpin = (remote.driving.speed * dt) / Math.max(0.25, remote.carRig.wheelRadius);
        for (const w of remote.carRig.wheels) w.rotation.x += wSpin;
        for (const p of remote.carRig.frontWheelSteerPivots) p.rotation.y = remote.driving.steerAngle;
        remote.carRig.nightBeamsGroup.visible = remoteNight;
        if (remote.carNameSprite) {
          const camDist = this.camera.position.distanceTo(remote.carRig.group.position);
          const distScale = THREE.MathUtils.clamp(0.84 + camDist * 0.018, 0.9, 1.95);
          remote.carNameSprite.scale.set(2.1 * distScale, 0.46 * distScale, 1);
        }
        remote.prevVisualX = remote.carRig.group.position.x;
        remote.prevVisualZ = remote.carRig.group.position.z;
      } else {
        const curPos = remote.rig.root.position;
        if (curPos.distanceToSquared(_lookTarget) > 1600) {
          curPos.copy(_lookTarget);
        } else {
          const errHoriz = Math.hypot(_lookTarget.x - curPos.x, _lookTarget.z - curPos.z);
          const horizRate = isLiveWs
            ? Math.min(44, 28 + Math.max(0, errHoriz - 0.18) * 2.5)
            : Math.min(24, 15 + Math.max(0, errHoriz - 0.35) * 1.6);
          const horizK = 1 - Math.exp(-horizRate * dt);
          const vertRate = remote.airborne ? (isLiveWs ? 42 : 26) : (isLiveWs ? 28 : 20);
          const vertK = 1 - Math.exp(-vertRate * dt);
          curPos.x += (_lookTarget.x - curPos.x) * horizK;
          curPos.z += (_lookTarget.z - curPos.z) * horizK;
          curPos.y += (_lookTarget.y - curPos.y) * vertK;
        }
        remote.rig.root.rotation.y = shortestAngleLerp(remote.rig.root.rotation.y, remote.targetRotY, remoteRotK);
        const visualSpeed =
          Math.hypot(curPos.x - remote.prevVisualX, curPos.z - remote.prevVisualZ) / Math.max(dt, 0.004);
        remote.prevVisualX = curPos.x;
        remote.prevVisualZ = curPos.z;
        const remoteAirborne = isRemoteAvatarAirborne(
          Math.max(remote.targetPos.y, curPos.y),
          expectedGroundY,
          remote.airborne,
        );
        const effectiveAnim: AvatarAnimState =
          !remoteAirborne && remote.anim === 'idle' && visualSpeed > 1.35
            ? (visualSpeed > 11 ? 'run' : 'walk')
            : remote.anim;
        updateAvatarAnimation(remote.rig, effectiveAnim, elapsed, dt, remoteAirborne);
        const camDist = this.camera.position.distanceTo(remote.rig.root.position);
        const distScale = THREE.MathUtils.clamp(0.84 + camDist * 0.018, 0.9, 1.95);
        remote.rig.nameSprite.scale.set(1.48 * distScale, 0.33 * distScale, 1);
        if (remote.rig.chatSprite.visible) {
          remote.rig.chatSprite.scale.set(2.45 * distScale, 0.76 * distScale, 1);
        }
      }
    }

    // Telemetry snapshot for HUD / Speedometer / Minimap (~12Hz while moving, ~2Hz when completely idle)
    const telemetryCadence = isMoving || this.isDriving ? 85 : 500;
    if (this.onTelemetry && now - this.lastTelemetryAt > telemetryCadence) {
      this.lastTelemetryAt = now;
      const radarPlayers: EngineTelemetry['radarPlayers'] = [];
      for (const r of this.remoteAvatars.values()) {
        radarPlayers.push({
          uid: r.uid,
          name: r.name,
          color: r.color,
          x: r.targetPos.x,
          z: r.targetPos.z,
        });
      }
      this.onTelemetry({
        speedKmh: Math.round(Math.abs(this.driveSpeed) * 3.6),
        nitro: Math.round(this.nitro),
        isDriving: this.isDriving,
        activeCarName: `${this.localCarModel.brand} ${this.localCarModel.name}`,
        fps: this.currentFps,
        x: this.localPos.x,
        z: this.localPos.z,
        rotY: this.localRotY,
        hourOfDay: this.timeOfDayHours,
        weather: this.activeWeather,
        radarPlayers,
      });
    }
  }

  private detectActiveZone(): void {
    if (!this.onZoneChange) return;

    const distDealership = Math.hypot(this.localPos.x - DEALERSHIP_POS.x, this.localPos.z - DEALERSHIP_POS.z);
    if (distDealership <= DEALERSHIP_POS.radius && this.localFloor === 1) {
      const key = 'dealership';
      if (key !== this.lastZoneKey) {
        this.lastZoneKey = key;
        this.onZoneChange({ kind: 'dealership', localFloor: 1 });
      }
      return;
    }

    const distTuning = Math.hypot(this.localPos.x - TUNING_SHOP_POS.x, this.localPos.z - TUNING_SHOP_POS.z);
    if (distTuning <= TUNING_SHOP_POS.radius && this.localFloor === 1) {
      const key = 'tuning';
      if (key !== this.lastZoneKey) {
        this.lastZoneKey = key;
        this.onZoneChange({ kind: 'tuning', localFloor: 1 });
      }
      return;
    }

    const plot = findContainingPlot(
      this.localPos.x,
      this.localPos.z,
      this.levelByPlot,
      this.expansionByPlot,
      this.liftByPlot,
    );
    if (plot) {
      const sr = this.showroomsByPlot.get(plot.index);
      const vis = this.showroomVisuals.get(plot.index);
      if (sr) {
        const effLevel = vis?.level ?? sr.level;
        const effHasLift = vis?.hasLift ?? Boolean(sr.hasLift || effLevel > 1);
        const key = `sr:${sr.ownerUid}:${plot.index}:${effLevel}:${this.localFloor}:${this.onLiftNow}:${effHasLift}:${sr.incomePerSec}`;
        if (key !== this.lastZoneKey) {
          this.lastZoneKey = key;
          this.onZoneChange({
            kind: 'showroom',
            showroom: sr,
            isOwnShowroom: sr.ownerUid === this.localUid,
            plotIndex: plot.index,
            localFloor: this.localFloor,
            onLift: this.onLiftNow,
            hasLift: effHasLift,
            maxFloor: effLevel,
          });
        }
        return;
      }
    }

    const mktPlot =
      this.localFloor === 1
        ? findNearMarketplacePlot(this.localPos.x, this.localPos.z, this.primaryLevelByPlot, this.primaryExpansionByPlot)
        : null;
    if (mktPlot) {
      const sr = this.showroomsByPlot.get(mktPlot.index);
      if (sr) {
        const key = `mkt:${sr.ownerUid}:${sr.marketListings?.length || 0}`;
        if (key !== this.lastZoneKey) {
          this.lastZoneKey = key;
          this.onZoneChange({
            kind: 'marketplace',
            showroom: sr,
            isOwnShowroom: sr.ownerUid === this.localUid,
            plotIndex: mktPlot.index,
            localFloor: 1,
          });
        }
        return;
      }
    }

    const key = 'city';
    if (key !== this.lastZoneKey) {
      this.lastZoneKey = key;
      this.onZoneChange({ kind: 'city', localFloor: 1 });
    }
  }

  private detectProximity(): void {
    if (!this.onProximityChange) return;

    let nearCar: ProximityInfo['nearCar'] = null;
    let nearEmptySlot: ProximityInfo['nearEmptySlot'] = null;
    let nearOutdoorPodium: ProximityInfo['nearOutdoorPodium'] = null;
    let nearPlayer: ProximityInfo['nearPlayer'] = null;

    if (!this.isDriving && !this.titleMode && this.selfSnapshot) {
      const sr = this.selfSnapshot;
      // Check whichever owned showroom plot (primary or branch) the player is currently inside
      const containingPlot = findContainingPlot(
        this.localPos.x,
        this.localPos.z,
        this.levelByPlot,
        this.expansionByPlot,
        this.liftByPlot,
      );
      const containingVis = containingPlot ? this.showroomVisuals.get(containingPlot.index) : undefined;
      const vis =
        containingVis && containingVis.ownerUid === sr.ownerUid
          ? containingVis
          : undefined;

      if (vis && vis.ownerUid === sr.ownerUid) {
        const isPrimary = vis.plotIndex === sr.plotIndex;
        const branch = !isPrimary ? sr.ownedPlots?.find((b) => b.plotIndex === vis.plotIndex && b.built) : undefined;
        const placedList = isPrimary ? sr.placedCars : branch?.placedCars || [];
        const targetLv = isPrimary ? sr.level : branch?.level || 1;
        const expLv = isPrimary ? sr.expansionLevel || 0 : branch?.expansionLevel || 0;
        const maxSlots = getSlotsPerFloorForLevel(targetLv, expLv);

        if (!sr.carriedCar) {
          let bestDist = 4.3;
          for (const entry of vis.carEntries) {
            if (entry.floor !== this.localFloor) continue;
            const d = Math.hypot(entry.worldPos.x - this.localPos.x, entry.worldPos.z - this.localPos.z);
            if (d <= bestDist) {
              bestDist = d;
              nearCar = {
                instanceId: entry.instanceId,
                carId: entry.carId,
                name: entry.name,
                carLevel: entry.carLevel,
                incomePerSec: entry.incomePerSec,
                nextUpgradeCost: entry.nextUpgradeCost,
                plotIndex: vis.plotIndex,
              };
            }
          }
          // Also detect empty podiums on the current floor when player has cars in garage to place
          if (!nearCar && sr.garage.length > 0 && this.localFloor >= 1 && this.localFloor <= targetLv) {
            let bestSlotDist = 4.1;
            for (let s = 0; s < maxSlots; s++) {
              const occupied = placedList.some((c) => c.floor === this.localFloor && c.slot === s);
              if (occupied) continue;
              const wp = getPedestalWorldPosition(vis.plotIndex, this.localFloor, s, targetLv, expLv);
              const d = Math.hypot(wp.x - this.localPos.x, wp.z - this.localPos.z);
              if (d <= bestSlotDist) {
                bestSlotDist = d;
                nearEmptySlot = { floor: this.localFloor, slot: s, plotIndex: vis.plotIndex };
              }
            }
          }
        } else {
          let bestDist = 4.3;
          for (let s = 0; s < maxSlots; s++) {
            const occupied = placedList.some((c) => c.floor === this.localFloor && c.slot === s);
            if (occupied) continue;
            const wp = getPedestalWorldPosition(vis.plotIndex, this.localFloor, s, targetLv, expLv);
            const d = Math.hypot(wp.x - this.localPos.x, wp.z - this.localPos.z);
            if (d <= bestDist) {
              bestDist = d;
              nearEmptySlot = { floor: this.localFloor, slot: s, plotIndex: vis.plotIndex };
            }
          }
        }
      }

      // Detect proximity to any of the 4 outdoor car selling podiums (either owner or visitor buyer)
      if (this.localFloor === 1) {
        const hit = findNearOutdoorPodium(
          this.localPos.x,
          this.localPos.z,
          this.primaryLevelByPlot,
          this.primaryExpansionByPlot,
          4.4,
        );
        if (hit) {
          const ownerSr = this.showroomsByPlot.get(hit.plot.index);
          if (ownerSr) {
            const listing = ownerSr.marketListings?.find((m) => m.slot === hit.slot) ?? null;
            nearOutdoorPodium = {
              ownerUid: ownerSr.ownerUid,
              ownerName: ownerSr.ownerName,
              plotIndex: hit.plot.index,
              slot: hit.slot,
              isOwn: ownerSr.ownerUid === this.localUid,
              listing,
            };
          }
        }
      }

      // Detect closest nearby online player within 5.5m for instant Chat / Friend / Visit interaction
      let bestPlayerDist = 5.5;
      for (const remote of this.remoteAvatars.values()) {
        if (Math.abs(remote.targetPos.y - this.localPos.y) > 3.2) continue;
        const d = Math.hypot(remote.targetPos.x - this.localPos.x, remote.targetPos.z - this.localPos.z);
        if (d <= bestPlayerDist) {
          bestPlayerDist = d;
          nearPlayer = {
            uid: remote.uid,
            name: remote.name,
            color: remote.color,
            plotIndex: this.plotByOwnerUid.get(remote.uid) ?? null,
            distance: d,
          };
        }
      }
    }

    const podiumKey = nearOutdoorPodium
      ? `${nearOutdoorPodium.ownerUid}:${nearOutdoorPodium.slot}:${nearOutdoorPodium.listing?.instanceId || 'empty'}:${nearOutdoorPodium.listing?.price || 0}`
      : 'none';
    const playerKey = nearPlayer ? `${nearPlayer.uid}:${nearPlayer.plotIndex ?? 'x'}` : 'none';
    const key = `${nearCar ? `${nearCar.plotIndex}:${nearCar.instanceId}:${nearCar.carLevel}` : 'none'}|${nearEmptySlot ? `${nearEmptySlot.plotIndex}:${nearEmptySlot.floor}:${nearEmptySlot.slot}` : 'none'}|${podiumKey}|${playerKey}`;
    if (key !== this.lastProximityKey) {
      this.lastProximityKey = key;
      this.onProximityChange({ nearCar, nearEmptySlot, nearOutdoorPodium, nearPlayer });
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupListeners();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
