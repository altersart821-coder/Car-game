export type RarityTierId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type CarBodyStyle =
  | 'hatchback'
  | 'sedan'
  | 'suv'
  | 'truck'
  | 'sports'
  | 'supercar'
  | 'hypercar'
  | 'concept'
  | 'legendary';

export type AvatarAnimState = 'idle' | 'walk' | 'run' | 'drive';

export type WeatherMode = 'clear' | 'overcast' | 'rain' | 'sunset';
export type GraphicsQuality = 'auto' | 'low' | 'medium' | 'high';
export type DayNightPreset = 'cycle' | 'dawn' | 'noon' | 'sunset' | 'night';

export interface PlayerSettings {
  muted: boolean;
  graphics: GraphicsQuality;
  timePreset: DayNightPreset;
  weatherSetting: WeatherMode | 'auto';
  cameraSensitivity: number;
  autoOrbitSpeed: number;
}

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  muted: false,
  graphics: 'auto',
  timePreset: 'noon',
  weatherSetting: 'clear',
  cameraSensitivity: 1.0,
  autoOrbitSpeed: 0,
};

export interface TierMetadata {
  id: RarityTierId;
  name: string;
  color: string;
  badgeBg: string;
  incomeRate: number; // fraction of buy price earned per second
  maxStock: number;
  restockIntervalSec: number;
}

export interface CarModel {
  id: string;
  name: string;
  brand: string;
  tier: RarityTierId;
  tierName: string;
  price: number;
  incomePerSec: number;
  maxStock: number;
  restockIntervalSec: number;
  bodyStyle: CarBodyStyle;
  primaryColor: string;
  accentColor: string;
  rimColor: string;
  glowColor?: string;
  topSpeedKmh: number;
  accel: number;
  handling: number;
}

export interface CarCustomization {
  paintColor?: string;
  rimColor?: string;
  neonColor?: string; // empty/undefined = off
  engineLevel?: number; // 0..5
  turboLevel?: number; // 0..5
  handlingLevel?: number; // 0..5
  carLevel?: number; // 1..200 car passive-income upgrade level
}

export interface PlacedCar {
  instanceId: string;
  carId: string;
  floor: number; // 1-indexed floor
  slot: number;  // 0..7
  color?: string;
  custom?: CarCustomization;
}

export interface GarageCar {
  instanceId: string;
  carId: string;
  color?: string;
  custom?: CarCustomization;
}

export interface CarriedCar {
  instanceId: string;
  carId: string;
  color?: string;
  custom?: CarCustomization;
}

export interface MarketplaceListing {
  instanceId: string;
  carId: string;
  sellerUid: string;
  sellerName: string;
  slot: number; // 0..3 (4 outdoor selling podiums: 2 left, 2 right of showroom entrance)
  price: number;
  listedAt: number;
  color?: string;
  custom?: CarCustomization;
}

export interface ExtraShowroomPlot {
  plotIndex: number;
  built: boolean;
  level: number;
  lightsLevel?: number;
  expansionLevel?: number;
  hasLift?: boolean;
  placedCars: PlacedCar[];
}

export interface PurchasablePlotDef {
  id: string;
  plotIndex: number;
  name: string;
  district: string;
  price: number;
  buildCost: number;
  x: number;
  z: number;
  rotY: number;
  accentColor: string;
  description: string;
}

export interface CityPropertyDef {
  id: string;
  name: string;
  category: 'business' | 'residential' | 'commercial' | 'airport';
  district: string;
  price: number;
  incomePerSec: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  accentColor: string;
}

export interface LobbyInfo {
  id: string;
  name: string;
  region: string;
  playerCount: number;
  maxPlayers: number;
  isPrivate: boolean;
}

export interface FriendEntry {
  uid: string;
  name: string;
  avatarColor: string;
  online: boolean;
  lobbyId?: string;
  lobbyName?: string;
}

export interface FriendRequest {
  fromUid: string;
  fromName: string;
  fromColor: string;
  sentAt: number;
}

export interface OutgoingFriendRequest {
  toUid: string;
  toName: string;
  toColor: string;
  status: 'pending' | 'accepted' | 'rejected';
  sentAt: number;
}

export type VoiceChannelMode = 'none' | 'friends' | 'world';
export type VoiceSignalKind = 'offer' | 'answer' | 'ice' | 'bye';

export interface VoicePeerInfo {
  uid: string;
  name: string;
  avatarColor: string;
  channel: 'friends' | 'world';
  muted: boolean;
  speaking: boolean;
  lobbyId?: string;
}

export interface DrivingVehicleSync {
  carId: string;
  color: string;
  rimColor?: string;
  neonColor?: string;
  speed: number;
  steerAngle: number;
}

export interface CarriedVehicleSync {
  carId: string;
  color: string;
}

export interface ShowroomSnapshot {
  ownerUid: string;
  ownerName: string;
  avatarColor: string;
  money: number;
  incomePerSec: number;
  level: number;
  lightsLevel?: number;
  expansionLevel?: number;
  hasLift?: boolean;
  plotIndex: number;
  placedCars: PlacedCar[];
  garage: GarageCar[];
  carriedCar?: CarriedCar | null;
  marketListings?: MarketplaceListing[];
  ownedProperties: string[];
  ownedPlots?: ExtraShowroomPlot[];
  activeCarInstanceId?: string | null;
  friends: string[];
  friendRequests: FriendRequest[];
  unlockedCars?: string[];
  playerLevel?: number;
  playerXp?: number;
  achievements?: string[];
  updatedAt?: number;
}

export interface PublicShowroomSummary {
  ownerUid: string;
  ownerName: string;
  avatarColor: string;
  level: number;
  lightsLevel?: number;
  expansionLevel?: number;
  hasLift?: boolean;
  plotIndex: number;
  incomePerSec: number;
  money: number;
  playerLevel?: number;
  placedCars: PlacedCar[];
  marketListings?: MarketplaceListing[];
  ownedProperties: string[];
  ownedPlots?: ExtraShowroomPlot[];
  updatedAt?: number;
}

export interface PlayerPresence {
  uid: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  anim: AvatarAnimState;
  floor: number;
  airborne?: boolean;
  seq?: number;
  sentAt?: number;
  updatedAt?: number;
  driving?: DrivingVehicleSync | null;
  carriedCar?: CarriedVehicleSync | null;
}

export interface PresenceRecord {
  uid: string;
  name: string;
  avatarColor: string;
  online: boolean;
  lobbyId: string;
  plotIndex: number;
  updatedAt: number;
  x?: number;
  y?: number;
  z?: number;
  rotY?: number;
  anim?: AvatarAnimState;
  floor?: number;
  airborne?: boolean;
  driving?: DrivingVehicleSync | null;
  carriedCar?: CarriedVehicleSync | null;
}

export interface StockItem {
  carId: string;
  stock: number;
  maxStock: number;
  nextRestockAt: number | null;
}

export interface ChatMessage {
  id: string;
  uid: string;
  name: string;
  color: string;
  text: string;
  timestamp: number;
}

export interface DirectMessage {
  id: string;
  conversationId: string;
  fromUid: string;
  toUid: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
}

export function getConversationId(uidA: string, uidB: string): string {
  const a = String(uidA || '').trim();
  const b = String(uidB || '').trim();
  return a <= b ? `${a}__${b}` : `${b}__${a}`;
}

export interface TransactionRecord {
  id: string;
  uid: string;
  kind:
    | 'car_buy'
    | 'car_sell'
    | 'car_level_upgrade'
    | 'car_tune'
    | 'showroom_upgrade'
    | 'market_buy'
    | 'market_sell'
    | 'land_buy'
    | 'land_build'
    | 'property_buy';
  itemId: string;
  itemName: string;
  amount: number;
  balanceAfter: number;
  timestamp: number;
}

export interface LeaderboardEntry {
  uid: string;
  name: string;
  avatarColor: string;
  money: number;
  incomePerSec: number;
  level: number;
  playerLevel?: number;
  carCount: number;
  propertyCount: number;
  plotIndex: number;
  online: boolean;
  lobbyId?: string;
}

export type ShowroomUpgradeKind = 'lights' | 'expand' | 'lift' | 'floor';

export type WsClientMessage =
  | {
      type: 'auth';
      token: string;
      displayName?: string;
      lobbyId?: string;
      savedSnapshot?: ShowroomSnapshot | null;
      savedSnapshotStatus?: 'found' | 'not_found' | 'error';
      takenPlots?: number[];
    }
  | { type: 'lobby:join'; lobbyId: string }
  | { type: 'lobby:create'; name: string }
  | {
      type: 'player:move';
      x: number;
      y: number;
      z: number;
      rotY: number;
      anim: AvatarAnimState;
      floor: number;
      airborne?: boolean;
      seq?: number;
      sentAt?: number;
      driving?: DrivingVehicleSync | null;
      carriedCar?: CarriedVehicleSync | null;
    }
  | { type: 'car:buy'; carId: string; autoPlace?: boolean; clientTxId?: string }
  | { type: 'car:placeCarried'; floor: number; slot: number; plotIndex?: number }
  | { type: 'car:pickupPlaced'; instanceId: string; plotIndex?: number }
  | { type: 'car:storeCarried' }
  | { type: 'car:place'; instanceId: string; floor: number; slot: number; plotIndex?: number }
  | { type: 'car:moveSlot'; instanceId: string; toFloor: number; toSlot: number; plotIndex?: number }
  | { type: 'car:unplace'; instanceId: string; plotIndex?: number }
  | { type: 'car:sell'; instanceId: string; clientTxId?: string }
  | { type: 'car:selectActive'; instanceId: string | null }
  | { type: 'car:customize'; instanceId: string; custom: CarCustomization; clientTxId?: string }
  | { type: 'car:upgradeLevel'; instanceId: string; levels?: number; clientTxId?: string }
  | { type: 'market:list'; instanceId: string; slot: number; price: number }
  | { type: 'market:pickup'; instanceId: string }
  | { type: 'market:updatePrice'; instanceId: string; price: number }
  | { type: 'market:unlist'; instanceId: string }
  | { type: 'market:buy'; sellerUid: string; instanceId: string; clientTxId?: string }
  | {
      type: 'market:claimExternalBuy';
      sellerUid: string;
      sellerName: string;
      instanceId: string;
      carId: string;
      price: number;
      color?: string;
      custom?: CarCustomization;
      clientTxId?: string;
    }
  | {
      type: 'market:reconcileSold';
      instanceId: string;
      price: number;
      buyerUid: string;
      clientTxId?: string;
    }
  | { type: 'land:buy'; plotIndex: number; clientTxId?: string; takenPlots?: number[] }
  | { type: 'land:rollbackConflict'; plotIndex: number; refundAmount?: number; clientTxId?: string }
  | { type: 'land:build'; plotIndex: number; clientTxId?: string }
  | { type: 'property:buy'; propertyId: string; clientTxId?: string }
  | { type: 'showroom:upgrade'; kind?: ShowroomUpgradeKind; plotIndex?: number; clientTxId?: string }
  | { type: 'friend:request'; targetUid: string }
  | { type: 'friend:respond'; fromUid: string; accept: boolean }
  | { type: 'friend:remove'; targetUid: string }
  | { type: 'chat:send'; text: string; clientMsgId?: string }
  | { type: 'dm:send'; toUid: string; text: string; clientMsgId?: string }
  | { type: 'dm:history'; peerUid: string }
  | { type: 'voice:join'; channel: 'friends' | 'world'; muted?: boolean }
  | { type: 'voice:leave' }
  | { type: 'voice:mute'; muted: boolean }
  | { type: 'voice:speaking'; speaking: boolean }
  | {
      type: 'voice:signal';
      toUid: string;
      channel: 'friends' | 'world';
      kind: VoiceSignalKind;
      payload: string;
    }
  | { type: 'plot:reassign'; takenPlots?: number[] }
  | { type: 'cloud:hydrate'; token: string }
  | { type: 'settings:update'; settings: PlayerSettings }
  | { type: 'world:resync' }
  | { type: 'progress:reset'; confirm: true }
  | { type: 'ping' };

export type WsServerMessage =
  | {
      type: 'world:init';
      lobbyId: string;
      lobbies: LobbyInfo[];
      self: ShowroomSnapshot;
      settings?: PlayerSettings;
      players: PlayerPresence[];
      showrooms: PublicShowroomSummary[];
      stock: StockItem[];
      nextGlobalRestockAt: number;
      chat: ChatMessage[];
      leaderboard: LeaderboardEntry[];
      friendsStatus: FriendEntry[];
      serverTime: number;
      disconnectToken?: string;
    }
  | {
      type: 'world:resynced';
      lobbyId: string;
      lobbies: LobbyInfo[];
      self: ShowroomSnapshot;
      settings?: PlayerSettings;
      players: PlayerPresence[];
      showrooms: PublicShowroomSummary[];
      stock: StockItem[];
      nextGlobalRestockAt: number;
      chat: ChatMessage[];
      leaderboard: LeaderboardEntry[];
      friendsStatus: FriendEntry[];
      serverTime: number;
    }
  | { type: 'auth:error'; message: string; code?: 'SERVER_FULL' | 'AUTH' | 'CLOUD_LOAD' }
  | { type: 'lobbies:updated'; lobbies: LobbyInfo[] }
  | { type: 'player:joined'; player: PlayerPresence }
  | { type: 'player:left'; uid: string; name?: string }
  | { type: 'player:moved'; player: PlayerPresence }
  | { type: 'self:updated'; self: ShowroomSnapshot; notice?: string; tx?: TransactionRecord }
  | { type: 'economy:tick'; money: number; incomePerSec: number; serverTime: number }
  | { type: 'showroom:updated'; showroom: PublicShowroomSummary }
  | { type: 'showroom:removed'; uid: string; plotIndex?: number }
  | { type: 'stock:updated'; items: StockItem[]; nextGlobalRestockAt: number; serverTime: number }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'dm:message'; message: DirectMessage }
  | { type: 'dm:history'; peerUid: string; messages: DirectMessage[] }
  | { type: 'leaderboard:updated'; leaderboard: LeaderboardEntry[] }
  | { type: 'friends:updated'; friendsStatus: FriendEntry[] }
  | { type: 'voice:state'; channel: VoiceChannelMode; peers: VoicePeerInfo[] }
  | {
      type: 'voice:signal';
      fromUid: string;
      fromName: string;
      fromColor: string;
      channel: 'friends' | 'world';
      kind: VoiceSignalKind;
      payload: string;
    }
  | { type: 'action:error'; message: string; code?: string };

export const SLOTS_PER_FLOOR = 6;
export const BASE_SLOTS_PER_FLOOR = 4;
export const MAX_SHOWROOM_LIGHTS_LEVEL = 3;
export const MAX_SHOWROOM_EXPANSION_LEVEL = 4;

export function getSlotsPerFloorForLevel(level: number, expansionLevel = 0): number {
  if (expansionLevel >= 3) return 8;
  if (expansionLevel >= 1 || level >= 2) return SLOTS_PER_FLOOR;
  return BASE_SLOTS_PER_FLOOR;
}
export const MARKETPLACE_SLOTS = 4;
export const MARKETPLACE_MIN_CAR_LEVEL = 70;
export const MAX_CAR_LEVEL = 200;
export const MAX_SHOWROOM_LEVEL = 15;
export const MAX_ONLINE_PLAYERS = 10;
export const SERVER_FULL_MESSAGE =
  'SERVER FULL – ALREADY 10 PLAYERS ONLINE. PLEASE WAIT FOR A PLAYER TO LEAVE.';
export const STARTING_MONEY = 100;
export const SELL_REFUND_RATIO = 0.7;
export const GLOBAL_RESTOCK_INTERVAL_MS = 5 * 60 * 1000;

export function getUpgradeCost(currentLevel: number): number {
  return 1000 * Math.pow(3, Math.max(0, currentLevel - 1));
}

export function getLightsUpgradeCost(currentLightsLevel: number): number {
  const costs = [250, 1500, 10000];
  const idx = Math.max(0, Math.min(costs.length - 1, Math.floor(currentLightsLevel)));
  return costs[idx];
}

export function getExpansionUpgradeCost(currentExpansionLevel: number): number {
  const costs = [600, 3500, 20000, 120000];
  const idx = Math.max(0, Math.min(costs.length - 1, Math.floor(currentExpansionLevel)));
  return costs[idx];
}

export const LIFT_UPGRADE_COST = 800;

export function getSellValue(buyPrice: number): number {
  return Math.round(buyPrice * SELL_REFUND_RATIO * 100) / 100;
}

export function getCarLevel(custom?: CarCustomization): number {
  const lv = Math.floor(Number(custom?.carLevel ?? 1));
  return Math.max(1, Math.min(MAX_CAR_LEVEL, Number.isFinite(lv) ? lv : 1));
}

export function getCarLevelUpgradeCost(carPrice: number, currentLevel: number): number {
  const lv = Math.max(1, Math.min(MAX_CAR_LEVEL - 1, Math.floor(currentLevel)));
  const base = Math.max(4, carPrice * 0.12);
  return Math.max(2, Math.round(base * Math.pow(1.068, lv - 1)));
}

export function getCarUpgradeCost(carPrice: number, nextLevel: number): number {
  return Math.max(25, Math.round(carPrice * 0.18 * nextLevel));
}

export function getEffectiveCarIncome(baseIncome: number, custom?: CarCustomization): number {
  const carLv = getCarLevel(custom);
  // Gradual +2.67%/level scaling: a $1,500 car ($22.50/s base) gains ~$3.00/sec across 5 levels.
  const levelMultiplier = 1 + (carLv - 1) * 0.0267;
  const totalTuning =
    (custom?.engineLevel || 0) + (custom?.turboLevel || 0) + (custom?.handlingLevel || 0);
  const tuningMultiplier = 1 + totalTuning * 0.03;
  const scaled = baseIncome * levelMultiplier * tuningMultiplier;
  // Ensure low-tier $1-$25 cars still show at least +$0.01/sec per level upgrade after 2-decimal rounding.
  const minStep = carLv > 1 ? baseIncome * tuningMultiplier + (carLv - 1) * 0.01 : scaled;
  return Math.round(Math.max(scaled, minStep) * 100) / 100;
}

export function formatMoney(value: number, compact = true): string {
  if (!Number.isFinite(value) || value < 0) return '$0';
  if (value === 0) return '$0';
  if (value < 1000) {
    if (value < 10 && value % 1 !== 0) return `$${value.toFixed(2)}`;
    if (value % 1 !== 0) return `$${value.toFixed(2)}`;
    return `$${Math.floor(value).toLocaleString('en-US')}`;
  }
  if (!compact && value < 1_000_000) {
    return `$${Math.floor(value).toLocaleString('en-US')}`;
  }
  const suffixes = [
    { threshold: 1e15, label: 'Qa' },
    { threshold: 1e12, label: 'T' },
    { threshold: 1e9, label: 'B' },
    { threshold: 1e6, label: 'M' },
    { threshold: 1e3, label: 'K' },
  ];
  for (const s of suffixes) {
    if (value >= s.threshold) {
      const scaled = value / s.threshold;
      const decimals = scaled >= 100 ? 1 : 2;
      return `$${scaled.toFixed(decimals).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}${s.label}`;
    }
  }
  return `$${value.toFixed(2)}`;
}

export function formatRestockTimer(nextRestockAt: number | null, now: number): string {
  if (!nextRestockAt) return 'Full';
  const remainingSec = Math.max(0, Math.ceil((nextRestockAt - now) / 1000));
  if (remainingSec === 0) return '00:00';
  const hrs = Math.floor(remainingSec / 3600);
  const mins = Math.floor((remainingSec % 3600) / 60);
  const secs = remainingSec % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
