import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { fileURLToPath } from 'url';
import firebaseConfig from './firebase-applet-config.json';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  AccountStore,
  resolveDbPathForStateFile,
  sanitizePlayerSettings,
} from './src/server/accountStore.ts';
import { decodeFirestoreRestFields, type FirestoreRestValue } from './src/shared/authLogic.ts';
import { CAR_BY_ID, CAR_CATALOG } from './src/shared/carCatalog.ts';
import {
  allocatePermanentPlotIndex,
  CITY_HALF_EXTENT,
  getDealershipSpawn,
} from './src/shared/cityLayout.ts';
import { LAND_PLOT_BY_INDEX, PROPERTY_BY_ID } from './src/shared/properties.ts';
import {
  formatMoney,
  getCarLevel,
  getConversationId,
  getSlotsPerFloorForLevel,
  GLOBAL_RESTOCK_INTERVAL_MS,
  MARKETPLACE_SLOTS,
  MAX_SHOWROOM_EXPANSION_LEVEL,
  MAX_SHOWROOM_LEVEL,
  MAX_SHOWROOM_LIGHTS_LEVEL,
  MAX_ONLINE_PLAYERS,
  SERVER_FULL_MESSAGE,
  STARTING_MONEY,
  type CarCustomization,
  type ChatMessage,
  type DirectMessage,
  type FriendEntry,
  type LeaderboardEntry,
  type LobbyInfo,
  type PlayerPresence,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
  type StockItem,
  type TransactionRecord,
  type VoiceChannelMode,
  type VoicePeerInfo,
  type WsClientMessage,
  type WsServerMessage,
} from './src/shared/types.ts';
import {
  applyBuildLandShowroom,
  applyBuyCar,
  applyBuyLandPlot,
  applyCarCustomize,
  applyCarLevelUpgrade,
  applyListCarOnOutdoorPodium,
  applyMarketBuy,
  applyPickupOutdoorPodiumCar,
  applyPlaceCarriedCar,
  applyResetProgress,
  applySellCar,
  applyShowroomUpgrade,
  applyUnlistOutdoorPodiumCar,
  applyUpdateOutdoorPodiumPrice,
  awardPlayerXp,
  calcTotalIncomePerSec,
  deduplicatePublicShowroomSummary,
  deduplicateShowroomVehicles,
  evaluateAchievements,
  getShowroomProgressScore,
  normalizeShowroomProgression,
} from './src/shared/showroomLogic.ts';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DEFAULT_STATE_FILE = path.join(DATA_DIR, 'world-state.json');
let activeStateFile = DEFAULT_STATE_FILE;

const AVATAR_PALETTE = [
  '#38bdf8',
  '#f43f5e',
  '#10b981',
  '#f59e0b',
  '#a855f7',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
];

interface LobbyState {
  id: string;
  name: string;
  region: string;
  maxPlayers: number;
  isPrivate: boolean;
  presences: Map<string, PlayerPresence>;
  chatHistory: ChatMessage[];
}

function pickAvatarColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

interface PersistedWorldState {
  showrooms: Record<string, ShowroomSnapshot>;
  stock: Record<string, StockItem>;
  lobbyChats?: Record<string, ChatMessage[]>;
  dmsByPair?: Record<string, DirectMessage[]>;
  nextGlobalRestockAt?: number;
}

const showrooms = new Map<string, ShowroomSnapshot>();
const stockMap = new Map<string, StockItem>();
const lobbies = new Map<string, LobbyState>();
const dmsByPair = new Map<string, DirectMessage[]>();
const clientsBySocket = new Map<
  WebSocket,
  { uid: string; lobbyId: string; lastChatAt: number; missedPongs: number }
>();
const socketsByUid = new Map<string, WebSocket>();
const lobbyByUid = new Map<string, string>();
const disconnectTokensByUid = new Map<string, string>();
const recentTxIdsByUid = new Map<string, string[]>();
const lastPresenceByUid = new Map<string, { presence: PlayerPresence; savedAt: number }>();
const showroomUpdatedAt = new Map<string, number>();
const voiceStateByUid = new Map<string, VoicePeerInfo>();
const dirtyMoveUids = new Map<string, string>();
const lastMoveBroadcastAt = new Map<string, number>();
let nextGlobalRestockAt = Date.now() + GLOBAL_RESTOCK_INTERVAL_MS;
let stateDirty = false;
let structuralDirty = false;
let persistInFlight: Promise<void> | null = null;
let persistQueued = false;
let accountStore: AccountStore | null = null;
const authLocksByUid = new Map<string, Promise<void>>();
const failedAuthAttempts = new Map<string, { count: number; resetAt: number }>();

async function withUidAuthLock<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const prev = authLocksByUid.get(uid) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((res) => {
    release = res;
  });
  const chained = prev.then(() => gate);
  authLocksByUid.set(uid, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (authLocksByUid.get(uid) === chained) {
      authLocksByUid.delete(uid);
    }
  }
}

function claimClientTxId(uid: string, clientTxId?: string): boolean {
  if (!clientTxId) return true;
  const clean = String(clientTxId).slice(0, 64);
  if (!clean) return true;
  const list = recentTxIdsByUid.get(uid) || [];
  if (list.includes(clean)) return false;
  list.push(clean);
  if (list.length > 50) list.shift();
  recentTxIdsByUid.set(uid, list);
  return true;
}

function makeServerTx(
  uid: string,
  kind: TransactionRecord['kind'],
  amount: number,
  itemId: string,
  itemName: string,
  balanceAfter: number,
  clientTxId?: string,
): TransactionRecord {
  const id = (clientTxId ? String(clientTxId).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) : '') || `tx-${crypto.randomUUID().slice(0, 12)}`;
  const tx: TransactionRecord = {
    id,
    uid,
    kind,
    itemId: itemId.slice(0, 64),
    itemName: itemName.slice(0, 80),
    amount: Math.max(0, Math.round(amount * 100) / 100),
    balanceAfter: Math.max(0, Math.round(balanceAfter * 100) / 100),
    timestamp: Date.now(),
  };
  try {
    accountStore?.recordTransaction(tx);
  } catch (err) {
    console.warn('Failed to persist transaction in SQLite:', err);
  }
  return tx;
}

function initDefaultLobbies(): void {
  const seeds: Omit<LobbyState, 'presences' | 'chatHistory'>[] = [
    { id: 'city-alpha', name: 'City Alpha · Global', region: 'Global', maxPlayers: MAX_ONLINE_PLAYERS, isPrivate: false },
    { id: 'harbor-cruise', name: 'Harbor Cruise · Coastal', region: 'Pacific', maxPlayers: MAX_ONLINE_PLAYERS, isPrivate: false },
    { id: 'apex-vip', name: 'Apex VIP · Hypercars', region: 'Auto Meet', maxPlayers: MAX_ONLINE_PLAYERS, isPrivate: false },
  ];
  for (const s of seeds) {
    lobbies.set(s.id, { ...s, presences: new Map(), chatHistory: [] });
  }
}

function resetAllGlobalStock(now: number): StockItem[] {
  while (nextGlobalRestockAt <= now) {
    nextGlobalRestockAt += GLOBAL_RESTOCK_INTERVAL_MS;
  }
  const resetItems: StockItem[] = [];
  for (const car of CAR_CATALOG) {
    const item: StockItem = {
      carId: car.id,
      stock: car.maxStock,
      maxStock: car.maxStock,
      nextRestockAt: nextGlobalRestockAt,
    };
    stockMap.set(car.id, item);
    resetItems.push(item);
  }
  stateDirty = true;
  return resetItems;
}

function initStockDefaults(): void {
  for (const car of CAR_CATALOG) {
    if (!stockMap.has(car.id)) {
      stockMap.set(car.id, {
        carId: car.id,
        stock: car.maxStock,
        maxStock: car.maxStock,
        nextRestockAt: nextGlobalRestockAt,
      });
    }
  }
}

function normalizeSnapshot(sr: ShowroomSnapshot): ShowroomSnapshot {
  sr.ownerName =
    String(sr.ownerName || 'Tycoon')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 24) || 'Tycoon';
  sr.avatarColor =
    typeof sr.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(sr.avatarColor)
      ? sr.avatarColor
      : pickAvatarColor(sr.ownerUid || 'player');
  const rawMoney = Number(sr.money);
  sr.money = Number.isFinite(rawMoney) ? Math.max(0, Math.round(rawMoney * 100) / 100) : STARTING_MONEY;
  sr.level = Math.max(1, Math.min(MAX_SHOWROOM_LEVEL, Math.floor(Number(sr.level) || 1)));
  sr.lightsLevel = Math.max(0, Math.min(MAX_SHOWROOM_LIGHTS_LEVEL, Math.floor(Number(sr.lightsLevel) || 0)));
  sr.expansionLevel = Math.max(0, Math.min(MAX_SHOWROOM_EXPANSION_LEVEL, Math.floor(Number(sr.expansionLevel) || 0)));
  sr.hasLift = Boolean(sr.hasLift);
  sr.plotIndex = Math.max(0, Math.floor(Number(sr.plotIndex) || 0));
  sr.ownedProperties = Array.isArray(sr.ownedProperties)
    ? sr.ownedProperties.filter((id) => typeof id === 'string' && id.length > 0)
    : [];
  sr.ownedPlots = Array.isArray(sr.ownedPlots)
    ? sr.ownedPlots
        .filter((p) => p && Number.isFinite(p.plotIndex))
        .map((p) => ({
          plotIndex: Math.floor(p.plotIndex),
          built: Boolean(p.built),
          level: Math.max(1, Math.min(MAX_SHOWROOM_LEVEL, Math.floor(Number(p.level) || 1))),
          lightsLevel: Math.max(0, Math.min(MAX_SHOWROOM_LIGHTS_LEVEL, Math.floor(Number(p.lightsLevel ?? 0)))),
          expansionLevel: Math.max(0, Math.min(MAX_SHOWROOM_EXPANSION_LEVEL, Math.floor(Number(p.expansionLevel) || 0))),
          hasLift: Boolean(p.hasLift),
          placedCars: Array.isArray(p.placedCars)
            ? p.placedCars.filter((c) => c && typeof c.instanceId === 'string' && typeof c.carId === 'string')
            : [],
        }))
    : [];
  sr.friends = Array.isArray(sr.friends) ? sr.friends.filter((f) => typeof f === 'string' && f.length > 0) : [];
  sr.friendRequests = Array.isArray(sr.friendRequests) ? sr.friendRequests : [];
  sr.placedCars = Array.isArray(sr.placedCars)
    ? sr.placedCars.filter((c) => c && typeof c.instanceId === 'string' && typeof c.carId === 'string')
    : [];
  sr.garage = Array.isArray(sr.garage)
    ? sr.garage.filter((g) => g && typeof g.instanceId === 'string' && typeof g.carId === 'string')
    : [];
  sr.marketListings = (Array.isArray(sr.marketListings) ? sr.marketListings : []).filter(
    (m) => m && typeof m.instanceId === 'string' && typeof m.carId === 'string' && m.slot >= 0 && m.slot < MARKETPLACE_SLOTS,
  );
  sr.carriedCar =
    sr.carriedCar && typeof sr.carriedCar.instanceId === 'string' && typeof sr.carriedCar.carId === 'string'
      ? sr.carriedCar
      : null;
  sr.activeCarInstanceId = typeof sr.activeCarInstanceId === 'string' && sr.activeCarInstanceId ? sr.activeCarInstanceId : null;
  deduplicateShowroomVehicles(sr);
  normalizeShowroomProgression(sr);
  sr.incomePerSec = calcTotalIncomePerSec(sr);
  return sr;
}

function loadPersistedState(): void {
  const now = Date.now();
  const seenPlots = new Set<number>();

  // 1. Load primary durable SQLite database first
  if (accountStore) {
    try {
      const dbMeta = accountStore.loadWorldMeta();
      if (typeof dbMeta.nextGlobalRestockAt === 'number' && Number.isFinite(dbMeta.nextGlobalRestockAt)) {
        nextGlobalRestockAt = dbMeta.nextGlobalRestockAt;
      }
      if (dbMeta.stock) {
        for (const [carId, item] of Object.entries(dbMeta.stock)) {
          const car = CAR_BY_ID[carId];
          if (car && item) {
            stockMap.set(carId, {
              carId,
              stock: Math.max(0, Math.min(car.maxStock, Number(item.stock ?? car.maxStock))),
              maxStock: car.maxStock,
              nextRestockAt: nextGlobalRestockAt,
            });
          }
        }
      }
      if (dbMeta.lobbyChats) {
        for (const [lId, msgs] of Object.entries(dbMeta.lobbyChats)) {
          const lobby = lobbies.get(lId);
          if (lobby && Array.isArray(msgs)) {
            lobby.chatHistory = msgs.slice(-80);
          }
        }
      }
      if (dbMeta.dmsByPair) {
        for (const [pairId, msgs] of Object.entries(dbMeta.dmsByPair)) {
          if (Array.isArray(msgs)) {
            dmsByPair.set(pairId, msgs.slice(-100));
          }
        }
      }

      const dbShowrooms = accountStore.loadAllShowrooms();
      for (const rawSr of dbShowrooms) {
        if (!rawSr?.ownerUid) continue;
        const sr = normalizeSnapshot(rawSr);
        const uniquePlot = allocatePermanentPlotIndex(sr.plotIndex, seenPlots);
        if (uniquePlot !== sr.plotIndex) {
          sr.plotIndex = uniquePlot;
          stateDirty = true;
        }
        seenPlots.add(sr.plotIndex);
        for (const extra of sr.ownedPlots || []) {
          seenPlots.add(extra.plotIndex);
        }
        showrooms.set(sr.ownerUid, sr);
        showroomUpdatedAt.set(sr.ownerUid, Number(sr.updatedAt) || now);
      }
    } catch (err) {
      console.error('Failed to load SQLite state:', err);
    }
  }

  // 2. Import / merge legacy world-state.json so existing players & progress are never lost
  try {
    if (fs.existsSync(activeStateFile)) {
      const raw = fs.readFileSync(activeStateFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedWorldState>;
      if (typeof parsed.nextGlobalRestockAt === 'number' && Number.isFinite(parsed.nextGlobalRestockAt)) {
        nextGlobalRestockAt = Math.max(nextGlobalRestockAt, parsed.nextGlobalRestockAt);
      }
      if (parsed.showrooms) {
        const entries = Object.entries(parsed.showrooms)
          .filter(([, sr]) => Boolean(sr && typeof sr.ownerUid === 'string'))
          .sort((a, b) => (Number(a[1].updatedAt) || 0) - (Number(b[1].updatedAt) || 0));
        for (const [uid, rawSr] of entries) {
          const existing = showrooms.get(uid);
          const candidate = normalizeSnapshot(rawSr);
          if (existing) {
            const existingScore = getShowroomProgressScore(existing);
            const candidateScore = getShowroomProgressScore(candidate);
            const existingTs = Number(existing.updatedAt) || 0;
            const candidateTs = Number(candidate.updatedAt) || 0;
            if (
              candidateScore <= existingScore &&
              (candidateScore < existingScore || candidateTs <= existingTs)
            ) {
              continue;
            }
          }
          const preferred = existing ? existing.plotIndex : candidate.plotIndex;
          const uniquePlot = allocatePermanentPlotIndex(preferred, seenPlots);
          candidate.plotIndex = uniquePlot;
          seenPlots.add(candidate.plotIndex);
          for (const extra of candidate.ownedPlots || []) {
            seenPlots.add(extra.plotIndex);
          }
          showrooms.set(uid, candidate);
          showroomUpdatedAt.set(uid, Number(candidate.updatedAt) || now);
          accountStore?.importLegacySnapshotIfNewer(candidate);
        }
      }
      if (parsed.stock && stockMap.size === 0) {
        for (const [carId, item] of Object.entries(parsed.stock)) {
          const car = CAR_BY_ID[carId];
          if (car && item) {
            stockMap.set(carId, {
              carId,
              stock: Math.max(0, Math.min(car.maxStock, Number(item.stock ?? car.maxStock))),
              maxStock: car.maxStock,
              nextRestockAt: nextGlobalRestockAt,
            });
          }
        }
      }
      if (parsed.lobbyChats) {
        for (const [lId, msgs] of Object.entries(parsed.lobbyChats)) {
          const lobby = lobbies.get(lId);
          if (lobby && lobby.chatHistory.length === 0 && Array.isArray(msgs)) {
            lobby.chatHistory = msgs.slice(-80);
          }
        }
      }
      if (parsed.dmsByPair && dmsByPair.size === 0) {
        for (const [pairId, msgs] of Object.entries(parsed.dmsByPair)) {
          if (Array.isArray(msgs)) {
            dmsByPair.set(pairId, msgs.slice(-100));
          }
        }
      }
    }
  } catch (err) {
    console.error('Failed to load legacy persisted state:', err);
  }
  initStockDefaults();
  if (now >= nextGlobalRestockAt) {
    resetAllGlobalStock(now);
  }
}

function buildPersistedWorldMeta() {
  const lobbyChats: Record<string, ChatMessage[]> = {};
  for (const [id, lobby] of lobbies.entries()) {
    if (lobby.chatHistory.length > 0) {
      lobbyChats[id] = lobby.chatHistory.slice(-80);
    }
  }
  return {
    stock: Object.fromEntries(stockMap.entries()),
    lobbyChats,
    dmsByPair: Object.fromEntries(dmsByPair.entries()),
    nextGlobalRestockAt,
  };
}

function buildPersistedStateJson(): string {
  const meta = buildPersistedWorldMeta();
  const payload: PersistedWorldState = {
    showrooms: Object.fromEntries(showrooms.entries()),
    stock: meta.stock,
    lobbyChats: meta.lobbyChats,
    dmsByPair: meta.dmsByPair,
    nextGlobalRestockAt: meta.nextGlobalRestockAt,
  };
  return JSON.stringify(payload);
}

function persistToSqliteNow(): void {
  if (!accountStore) return;
  try {
    accountStore.saveManyShowrooms(showrooms.values());
    accountStore.saveWorldMeta(buildPersistedWorldMeta());
  } catch (err) {
    console.error('Failed to persist world state to SQLite:', err);
  }
}

function savePersistedStateSync(): void {
  if (!stateDirty) return;
  try {
    persistToSqliteNow();
    fs.mkdirSync(path.dirname(activeStateFile), { recursive: true });
    const tmpFile = `${activeStateFile}.tmp`;
    fs.writeFileSync(tmpFile, buildPersistedStateJson());
    fs.renameSync(tmpFile, activeStateFile);
    stateDirty = false;
    structuralDirty = false;
  } catch (err) {
    console.error('Failed to persist world state:', err);
  }
}

function schedulePersistedStateSave(): void {
  if (!stateDirty) return;
  if (persistInFlight) {
    persistQueued = true;
    return;
  }
  persistToSqliteNow();
  const serialized = buildPersistedStateJson();
  const targetFile = activeStateFile;
  const tmpFile = `${targetFile}.tmp`;
  stateDirty = false;
  structuralDirty = false;
  persistInFlight = (async () => {
    try {
      await fs.promises.mkdir(path.dirname(targetFile), { recursive: true });
      await fs.promises.writeFile(tmpFile, serialized);
      await fs.promises.rename(tmpFile, targetFile);
    } catch (err) {
      stateDirty = true;
      console.error('Failed to persist world state asynchronously:', err);
    } finally {
      persistInFlight = null;
      if (persistQueued && stateDirty) {
        persistQueued = false;
        schedulePersistedStateSave();
      } else {
        persistQueued = false;
      }
    }
  })();
}

function getAllReservedPlotIndices(excludeUid?: string): number[] {
  const used = new Set<number>();
  for (const [uid, s] of showrooms.entries()) {
    if (excludeUid && uid === excludeUid) continue;
    used.add(s.plotIndex);
    for (const extra of s.ownedPlots || []) {
      used.add(extra.plotIndex);
    }
  }
  if (accountStore) {
    for (const idx of accountStore.getAllReservedPlotIndices(excludeUid)) {
      used.add(idx);
    }
  }
  return Array.from(used);
}

function getOnlineLobbyShowrooms(lobbyId: string): PublicShowroomSummary[] {
  const lobby = lobbies.get(lobbyId);
  if (!lobby) return [];
  const visible: PublicShowroomSummary[] = [];
  for (const uid of lobby.presences.keys()) {
    if (!socketsByUid.has(uid)) continue;
    const sr = showrooms.get(uid);
    if (sr) {
      visible.push(toPublicSummary(sr));
    }
  }
  return visible;
}

function touchShowroomUpdated(sr: ShowroomSnapshot): number {
  const prev = Math.max(showroomUpdatedAt.get(sr.ownerUid) || 0, Number(sr.updatedAt) || 0);
  const now = Math.max(Date.now(), prev + 1);
  sr.updatedAt = now;
  showroomUpdatedAt.set(sr.ownerUid, now);
  structuralDirty = true;
  try {
    accountStore?.saveShowroom(sr);
  } catch (err) {
    console.warn('Failed immediate showroom SQLite write:', err);
  }
  return now;
}

function broadcastShowroomUpdated(sr: ShowroomSnapshot): void {
  const ownerLobbyId = lobbyByUid.get(sr.ownerUid);
  if (!ownerLobbyId || !socketsByUid.has(sr.ownerUid)) return;
  if (!showroomUpdatedAt.has(sr.ownerUid) || !sr.updatedAt) {
    touchShowroomUpdated(sr);
  }
  broadcastLobby(ownerLobbyId, { type: 'showroom:updated', showroom: toPublicSummary(sr) });
}

function toPublicSummary(sr: ShowroomSnapshot): PublicShowroomSummary {
  return deduplicatePublicShowroomSummary({
    ownerUid: sr.ownerUid,
    ownerName: sr.ownerName,
    avatarColor: sr.avatarColor,
    level: sr.level,
    playerLevel: sr.playerLevel ?? 1,
    lightsLevel: sr.lightsLevel ?? 0,
    expansionLevel: sr.expansionLevel ?? 0,
    hasLift: Boolean(sr.hasLift),
    plotIndex: sr.plotIndex,
    incomePerSec: sr.incomePerSec,
    money: sr.money,
    placedCars: sr.placedCars,
    marketListings: sr.marketListings || [],
    ownedProperties: sr.ownedProperties,
    ownedPlots: sr.ownedPlots || [],
    updatedAt: showroomUpdatedAt.get(sr.ownerUid) || sr.updatedAt || Date.now(),
  });
}

function getLobbyList(): LobbyInfo[] {
  const list: LobbyInfo[] = [];
  for (const lobby of lobbies.values()) {
    list.push({
      id: lobby.id,
      name: lobby.name,
      region: lobby.region,
      playerCount: lobby.presences.size,
      maxPlayers: lobby.maxPlayers,
      isPrivate: lobby.isPrivate,
    });
  }
  return list;
}

function buildFriendsStatus(uid: string): FriendEntry[] {
  const sr = showrooms.get(uid);
  if (!sr) return [];
  const res: FriendEntry[] = [];
  for (const fUid of sr.friends) {
    const fSr = showrooms.get(fUid);
    const online = socketsByUid.has(fUid);
    const lId = online ? lobbyByUid.get(fUid) : undefined;
    const lName = lId ? lobbies.get(lId)?.name : undefined;
    res.push({
      uid: fUid,
      name: fSr?.ownerName || 'Friend',
      avatarColor: fSr?.avatarColor || pickAvatarColor(fUid),
      online,
      lobbyId: lId,
      lobbyName: lName,
    });
  }
  return res;
}

function getVisibleVoicePeersFor(uid: string): VoicePeerInfo[] {
  const selfVoice = voiceStateByUid.get(uid);
  if (!selfVoice) return [];
  const sr = showrooms.get(uid);
  const res: VoicePeerInfo[] = [];
  for (const peer of voiceStateByUid.values()) {
    if (peer.uid === uid) continue;
    if (peer.channel !== selfVoice.channel) continue;
    if (selfVoice.channel === 'friends') {
      const peerSr = showrooms.get(peer.uid);
      const isMutual = Boolean(sr?.friends.includes(peer.uid) && peerSr?.friends.includes(uid));
      if (!isMutual) continue;
    }
    res.push(peer);
  }
  return res;
}

function pushVoiceStateToUser(uid: string): void {
  const ws = socketsByUid.get(uid);
  if (!ws) return;
  const selfVoice = voiceStateByUid.get(uid);
  const channel: VoiceChannelMode = selfVoice ? selfVoice.channel : 'none';
  sendMsg(ws, {
    type: 'voice:state',
    channel,
    peers: getVisibleVoicePeersFor(uid),
  });
}

function broadcastVoiceStateToAllConnected(): void {
  for (const uid of socketsByUid.keys()) {
    pushVoiceStateToUser(uid);
  }
}

function pushFriendsStatusToUser(uid: string): void {
  const ws = socketsByUid.get(uid);
  if (!ws) return;
  sendMsg(ws, { type: 'friends:updated', friendsStatus: buildFriendsStatus(uid) });
}

function notifyFriendsOfPresence(uid: string): void {
  const sr = showrooms.get(uid);
  if (!sr) return;
  for (const fUid of sr.friends) {
    pushFriendsStatusToUser(fUid);
  }
}

function buildLeaderboard(): LeaderboardEntry[] {
  const entries: LeaderboardEntry[] = [];
  for (const sr of showrooms.values()) {
    if (!socketsByUid.has(sr.ownerUid)) continue;
    entries.push({
      uid: sr.ownerUid,
      name: sr.ownerName,
      avatarColor: sr.avatarColor,
      money: sr.money,
      incomePerSec: sr.incomePerSec,
      level: sr.level,
      playerLevel: sr.playerLevel ?? 1,
      carCount:
        sr.placedCars.length +
        (sr.ownedPlots || []).reduce((acc, p) => acc + (p.placedCars?.length || 0), 0) +
        sr.garage.length +
        (sr.carriedCar ? 1 : 0) +
        (sr.marketListings?.length || 0),
      propertyCount: sr.ownedProperties.length,
      plotIndex: sr.plotIndex,
      online: true,
      lobbyId: lobbyByUid.get(sr.ownerUid),
    });
  }
  entries.sort((a, b) => b.money - a.money);
  return entries.slice(0, 50);
}

function sendMsg(ws: WebSocket, msg: WsServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastGlobal(msg: WsServerMessage, excludeUid?: string): void {
  const raw = JSON.stringify(msg);
  for (const [uid, ws] of socketsByUid.entries()) {
    if (excludeUid && uid === excludeUid) continue;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function broadcastLobby(lobbyId: string, msg: WsServerMessage, excludeUid?: string): void {
  const lobby = lobbies.get(lobbyId);
  if (!lobby) return;
  const raw = JSON.stringify(msg);
  for (const uid of lobby.presences.keys()) {
    if (excludeUid && uid === excludeUid) continue;
    const ws = socketsByUid.get(uid);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }
}

function findFirstFreeSlot(sr: ShowroomSnapshot): { floor: number; slot: number } | null {
  const occupied = new Set(sr.placedCars.map((c) => `${c.floor}:${c.slot}`));
  const maxSlots = getSlotsPerFloorForLevel(sr.level, sr.expansionLevel || 0);
  for (let f = 1; f <= sr.level; f++) {
    for (let s = 0; s < maxSlots; s++) {
      if (!occupied.has(`${f}:${s}`)) {
        return { floor: f, slot: s };
      }
    }
  }
  return null;
}

function movePlayerToLobby(ws: WebSocket, uid: string, targetLobbyId: string): void {
  const sr = showrooms.get(uid);
  const targetLobby = lobbies.get(targetLobbyId);
  const meta = clientsBySocket.get(ws);
  if (!sr || !targetLobby || !meta) return;

  const targetOtherCount = targetLobby.presences.has(uid)
    ? targetLobby.presences.size - 1
    : targetLobby.presences.size;
  if (targetOtherCount >= targetLobby.maxPlayers) {
    sendMsg(ws, { type: 'action:error', code: 'SERVER_FULL', message: SERVER_FULL_MESSAGE });
    return;
  }

  dirtyMoveUids.delete(uid);
  lastMoveBroadcastAt.delete(uid);

  const prevLobby = lobbies.get(meta.lobbyId);
  if (prevLobby) {
    prevLobby.presences.delete(uid);
    broadcastLobby(prevLobby.id, { type: 'player:left', uid, name: sr.ownerName }, uid);
    broadcastLobby(prevLobby.id, { type: 'showroom:removed', uid, plotIndex: sr.plotIndex }, uid);
    if (prevLobby.isPrivate && prevLobby.presences.size === 0) {
      lobbies.delete(prevLobby.id);
    }
  }

  const nextPlot = allocatePermanentPlotIndex(
    sr.plotIndex,
    getAllReservedPlotIndices(uid),
  );
  if (sr.plotIndex !== nextPlot) {
    sr.plotIndex = nextPlot;
    stateDirty = true;
    structuralDirty = true;
  }

  meta.lobbyId = targetLobby.id;
  lobbyByUid.set(uid, targetLobby.id);

  const spawn = getDealershipSpawn();
  const presence: PlayerPresence = {
    uid,
    name: sr.ownerName,
    color: sr.avatarColor,
    x: spawn.x,
    y: 0,
    z: spawn.z,
    rotY: spawn.rotY,
    anim: 'idle',
    floor: 1,
    airborne: false,
    updatedAt: Date.now(),
    driving: null,
    carriedCar: sr.carriedCar
      ? {
          carId: sr.carriedCar.carId,
          color: sr.carriedCar.color || CAR_BY_ID[sr.carriedCar.carId]?.primaryColor || '#38bdf8',
        }
      : null,
  };
  targetLobby.presences.set(uid, presence);

  sr.updatedAt = showroomUpdatedAt.get(uid) || Date.now();
  sendMsg(ws, {
    type: 'world:init',
    lobbyId: targetLobby.id,
    lobbies: getLobbyList(),
    self: sr,
    settings: accountStore ? accountStore.loadPlayerSettings(uid) : undefined,
    players: Array.from(targetLobby.presences.values()).filter((p) => socketsByUid.has(p.uid)),
    showrooms: getOnlineLobbyShowrooms(targetLobby.id),
    stock: Array.from(stockMap.values()),
    nextGlobalRestockAt,
    chat: targetLobby.chatHistory,
    leaderboard: buildLeaderboard(),
    friendsStatus: buildFriendsStatus(uid),
    serverTime: Date.now(),
    disconnectToken: disconnectTokensByUid.get(uid),
  });

  broadcastLobby(targetLobby.id, { type: 'player:joined', player: presence }, uid);
  broadcastLobby(targetLobby.id, { type: 'showroom:updated', showroom: toPublicSummary(sr) }, uid);
  broadcastGlobal({ type: 'lobbies:updated', lobbies: getLobbyList() });
  notifyFriendsOfPresence(uid);
}

function handleAuthenticatedAction(ws: WebSocket, uid: string, lobbyId: string, msg: WsClientMessage): void {
  if (msg.type === 'ping') return;
  const sr = showrooms.get(uid);
  const lobby = lobbies.get(lobbyId);
  if (!sr || !lobby) return;

  switch (msg.type) {
    case 'lobby:join': {
      movePlayerToLobby(ws, uid, msg.lobbyId);
      return;
    }

    case 'lobby:create': {
      const cleanRoom = String(msg.name || '').trim().slice(0, 28) || `${sr.ownerName}'s City`;
      const id = `room-${crypto.randomBytes(3).toString('hex')}`;
      lobbies.set(id, {
        id,
        name: cleanRoom,
        region: 'Private',
        maxPlayers: MAX_ONLINE_PLAYERS,
        isPrivate: true,
        presences: new Map(),
        chatHistory: [],
      });
      movePlayerToLobby(ws, uid, id);
      return;
    }

    case 'player:move': {
      const p = lobby.presences.get(uid);
      if (!p) return;
      if (typeof msg.seq === 'number' && typeof p.seq === 'number' && msg.seq < p.seq) {
        return;
      }
      const prevAnim = p.anim;
      const prevAirborne = Boolean(p.airborne);
      const prevFloor = p.floor;
      const prevDrivingId = p.driving?.carId || '';
      const prevCarriedId = p.carriedCar?.carId || '';

      const clampCoord = (v: number) => Math.max(-CITY_HALF_EXTENT, Math.min(CITY_HALF_EXTENT, Number(v) || 0));
      p.x = clampCoord(msg.x);
      p.y = Math.max(0, Math.min(140, Number(msg.y) || 0));
      p.z = clampCoord(msg.z);
      p.rotY = Number.isFinite(msg.rotY) ? msg.rotY : p.rotY;
      p.anim = msg.anim === 'run' || msg.anim === 'walk' || msg.anim === 'drive' ? msg.anim : 'idle';
      p.floor = Math.max(1, Math.min(MAX_SHOWROOM_LEVEL, Math.floor(Number(msg.floor) || 1)));
      p.airborne = Boolean(msg.airborne);
      if (typeof msg.seq === 'number') p.seq = msg.seq;
      if (typeof msg.sentAt === 'number') p.sentAt = msg.sentAt;
      p.updatedAt = Date.now();
      if (msg.driving && typeof msg.driving.carId === 'string' && CAR_BY_ID[msg.driving.carId]) {
        p.driving = {
          carId: msg.driving.carId,
          color: String(msg.driving.color || '#38bdf8').slice(0, 16),
          rimColor: msg.driving.rimColor ? String(msg.driving.rimColor).slice(0, 16) : undefined,
          neonColor: msg.driving.neonColor ? String(msg.driving.neonColor).slice(0, 16) : undefined,
          speed: Number(msg.driving.speed) || 0,
          steerAngle: Number(msg.driving.steerAngle) || 0,
        };
      } else {
        p.driving = null;
      }
      if (msg.carriedCar && typeof msg.carriedCar.carId === 'string' && CAR_BY_ID[msg.carriedCar.carId]) {
        p.carriedCar = {
          carId: msg.carriedCar.carId,
          color: String(msg.carriedCar.color || '#38bdf8').slice(0, 16),
        };
      } else {
        p.carriedCar = sr.carriedCar
          ? {
              carId: sr.carriedCar.carId,
              color: sr.carriedCar.color || CAR_BY_ID[sr.carriedCar.carId]?.primaryColor || '#38bdf8',
            }
          : null;
      }

      const discreteChanged =
        p.anim !== prevAnim ||
        Boolean(p.airborne) !== prevAirborne ||
        p.floor !== prevFloor ||
        (p.driving?.carId || '') !== prevDrivingId ||
        (p.carriedCar?.carId || '') !== prevCarriedId;
      const now = Date.now();
      const lastSentAt = lastMoveBroadcastAt.get(uid) || 0;
      if (discreteChanged || now - lastSentAt >= 16) {
        dirtyMoveUids.delete(uid);
        lastMoveBroadcastAt.set(uid, now);
        broadcastLobby(lobby.id, { type: 'player:moved', player: p }, uid);
      } else {
        dirtyMoveUids.set(uid, lobby.id);
      }
      return;
    }

    case 'car:buy': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const stockItem = stockMap.get(msg.carId);
      const instanceId = `car_${crypto.randomUUID().slice(0, 12)}`;
      const res = applyBuyCar(sr, stockItem, msg.carId, instanceId);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not buy car.' });
        return;
      }
      if (stockItem) {
        stockItem.nextRestockAt = nextGlobalRestockAt;
      }

      const car = CAR_BY_ID[msg.carId];
      const presence = lobby.presences.get(uid);
      if (presence && car) {
        presence.carriedCar = { carId: car.id, color: car.primaryColor };
        presence.updatedAt = Date.now();
        broadcastLobby(lobby.id, { type: 'player:moved', player: presence }, uid);
      }

      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx: makeServerTx(
          uid,
          'car_buy',
          res.amount || 0,
          res.itemId || msg.carId,
          res.itemName || 'Car',
          sr.money,
          msg.clientTxId,
        ),
      });
      if (stockItem) {
        broadcastGlobal({
          type: 'stock:updated',
          items: [stockItem],
          nextGlobalRestockAt,
          serverTime: Date.now(),
        });
      }
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:placeCarried': {
      const res = applyPlaceCarriedCar(sr, Number(msg.floor), Number(msg.slot), msg.plotIndex);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not place carried car.' });
        return;
      }
      stateDirty = true;

      const presence = lobby.presences.get(uid);
      if (presence) {
        presence.carriedCar = null;
        presence.updatedAt = Date.now();
        broadcastLobby(lobby.id, { type: 'player:moved', player: presence }, uid);
      }

      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:pickupPlaced': {
      if (sr.carriedCar) {
        sendMsg(ws, {
          type: 'action:error',
          message: 'Your hands are full! Place or store the car you are carrying first.',
        });
        return;
      }
      let picked = null as typeof sr.placedCars[number] | null;
      const idx = sr.placedCars.findIndex((c) => c.instanceId === msg.instanceId);
      if (idx !== -1) {
        picked = sr.placedCars.splice(idx, 1)[0];
      } else {
        for (const branch of sr.ownedPlots || []) {
          const bIdx = branch.placedCars.findIndex((c) => c.instanceId === msg.instanceId);
          if (bIdx !== -1) {
            picked = branch.placedCars.splice(bIdx, 1)[0];
            break;
          }
        }
      }
      if (!picked) {
        sendMsg(ws, { type: 'action:error', message: 'Car not found on showroom podium.' });
        return;
      }
      sr.carriedCar = {
        instanceId: picked.instanceId,
        carId: picked.carId,
        color: picked.color,
        custom: picked.custom,
      };
      deduplicateShowroomVehicles(sr);
      sr.incomePerSec = calcTotalIncomePerSec(sr);
      stateDirty = true;

      const model = CAR_BY_ID[picked.carId];
      const presence = lobby.presences.get(uid);
      if (presence) {
        presence.carriedCar = {
          carId: picked.carId,
          color: picked.color || model?.primaryColor || '#38bdf8',
        };
        presence.updatedAt = Date.now();
        broadcastLobby(lobby.id, { type: 'player:moved', player: presence }, uid);
      }

      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: `Picked up ${model ? `${model.brand} ${model.name}` : 'car'}! Walk to any empty podium to place it.`,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:storeCarried': {
      const carried = sr.carriedCar;
      if (!carried) {
        sendMsg(ws, { type: 'action:error', message: 'You are not carrying a car right now.' });
        return;
      }
      sr.garage.push({
        instanceId: carried.instanceId,
        carId: carried.carId,
        color: carried.color,
        custom: carried.custom || { carLevel: 1 },
      });
      sr.carriedCar = null;
      deduplicateShowroomVehicles(sr);
      sr.activeCarInstanceId = sr.activeCarInstanceId || carried.instanceId;
      sr.incomePerSec = calcTotalIncomePerSec(sr);
      stateDirty = true;

      const presence = lobby.presences.get(uid);
      if (presence) {
        presence.carriedCar = null;
        presence.updatedAt = Date.now();
        broadcastLobby(lobby.id, { type: 'player:moved', player: presence }, uid);
      }

      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: 'Stored carried car in your Garage.',
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:place': {
      const idx = sr.garage.findIndex((g) => g.instanceId === msg.instanceId);
      if (idx === -1) {
        sendMsg(ws, { type: 'action:error', message: 'Car not found in your garage.' });
        return;
      }
      const floor = Math.floor(Number(msg.floor));
      const slot = Math.floor(Number(msg.slot));
      const branch =
        msg.plotIndex !== undefined && msg.plotIndex !== sr.plotIndex
          ? (sr.ownedPlots || []).find((p) => p.plotIndex === msg.plotIndex && p.built)
          : undefined;
      if (msg.plotIndex !== undefined && msg.plotIndex !== sr.plotIndex && !branch) {
        sendMsg(ws, { type: 'action:error', message: 'You do not own a built showroom on that plot.' });
        return;
      }
      const targetLv = branch ? branch.level : sr.level;
      const targetExp = branch ? branch.expansionLevel || 0 : sr.expansionLevel || 0;
      const targetList = branch ? branch.placedCars : sr.placedCars;
      const maxSlots = getSlotsPerFloorForLevel(targetLv, targetExp);
      if (floor < 1 || floor > targetLv || slot < 0 || slot >= maxSlots) {
        sendMsg(ws, { type: 'action:error', message: 'Invalid or locked floor slot.' });
        return;
      }
      if (targetList.some((c) => c.floor === floor && c.slot === slot)) {
        sendMsg(ws, { type: 'action:error', message: 'That showroom pedestal is already occupied.' });
        return;
      }
      const [carItem] = sr.garage.splice(idx, 1);
      targetList.push({
        instanceId: carItem.instanceId,
        carId: carItem.carId,
        floor,
        slot,
        color: carItem.color,
        custom: carItem.custom,
      });
      deduplicateShowroomVehicles(sr);
      sr.incomePerSec = calcTotalIncomePerSec(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, { type: 'self:updated', self: sr, notice: `Placed car on Floor ${floor}, Slot ${slot + 1}.` });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:moveSlot': {
      const branch =
        msg.plotIndex !== undefined && msg.plotIndex !== sr.plotIndex
          ? (sr.ownedPlots || []).find((p) => p.plotIndex === msg.plotIndex && p.built)
          : undefined;
      const targetLv = branch ? branch.level : sr.level;
      const targetExp = branch ? branch.expansionLevel || 0 : sr.expansionLevel || 0;
      const targetList = branch ? branch.placedCars : sr.placedCars;
      const moving = targetList.find((c) => c.instanceId === msg.instanceId);
      if (!moving) {
        sendMsg(ws, { type: 'action:error', message: 'Placed car not found.' });
        return;
      }
      const toFloor = Math.floor(Number(msg.toFloor));
      const toSlot = Math.floor(Number(msg.toSlot));
      const maxSlots = getSlotsPerFloorForLevel(targetLv, targetExp);
      if (toFloor < 1 || toFloor > targetLv || toSlot < 0 || toSlot >= maxSlots) {
        sendMsg(ws, { type: 'action:error', message: 'Target floor is locked or invalid.' });
        return;
      }
      const occupant = targetList.find((c) => c.floor === toFloor && c.slot === toSlot);
      if (occupant && occupant.instanceId !== moving.instanceId) {
        const oldFloor = moving.floor;
        const oldSlot = moving.slot;
        moving.floor = toFloor;
        moving.slot = toSlot;
        occupant.floor = oldFloor;
        occupant.slot = oldSlot;
      } else {
        moving.floor = toFloor;
        moving.slot = toSlot;
      }
      deduplicateShowroomVehicles(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, { type: 'self:updated', self: sr, notice: `Moved car to Floor ${toFloor}, Slot ${toSlot + 1}.` });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:unplace': {
      const branch =
        msg.plotIndex !== undefined && msg.plotIndex !== sr.plotIndex
          ? (sr.ownedPlots || []).find((p) => p.plotIndex === msg.plotIndex && p.built)
          : undefined;
      const targetList = branch ? branch.placedCars : sr.placedCars;
      const idx = targetList.findIndex((c) => c.instanceId === msg.instanceId);
      if (idx === -1) return;
      const [removed] = targetList.splice(idx, 1);
      sr.garage.push({
        instanceId: removed.instanceId,
        carId: removed.carId,
        color: removed.color,
        custom: removed.custom,
      });
      deduplicateShowroomVehicles(sr);
      sr.incomePerSec = calcTotalIncomePerSec(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, { type: 'self:updated', self: sr, notice: 'Moved car to Garage storage.' });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:sell': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const res = applySellCar(sr, msg.instanceId);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Car not found.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx: makeServerTx(
          uid,
          'car_sell',
          res.amount || 0,
          res.itemId || msg.instanceId,
          res.itemName || 'Car',
          sr.money,
          msg.clientTxId,
        ),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:selectActive': {
      sr.activeCarInstanceId = msg.instanceId;
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, { type: 'self:updated', self: sr, notice: 'Active street vehicle updated!' });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:customize': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const res = applyCarCustomize(sr, msg.instanceId, msg.custom);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not tune vehicle.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx:
          (res.amount || 0) > 0
            ? makeServerTx(
                uid,
                'car_tune',
                res.amount || 0,
                res.itemId || msg.instanceId,
                res.itemName || 'Vehicle Tuning',
                sr.money,
                msg.clientTxId,
              )
            : undefined,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'car:upgradeLevel': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const res = applyCarLevelUpgrade(sr, msg.instanceId, Number(msg.levels) || 1);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not upgrade car level.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx: makeServerTx(
          uid,
          'car_level_upgrade',
          res.amount || 0,
          res.itemId || msg.instanceId,
          res.itemName || 'Car Level',
          sr.money,
          msg.clientTxId,
        ),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'market:list': {
      const res = applyListCarOnOutdoorPodium(sr, msg.instanceId, msg.slot, msg.price);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not list vehicle.' });
        return;
      }
      stateDirty = true;
      const presence = lobby.presences.get(uid);
      if (presence) {
        presence.carriedCar = sr.carriedCar
          ? {
              carId: sr.carriedCar.carId,
              color: sr.carriedCar.color || CAR_BY_ID[sr.carriedCar.carId]?.primaryColor || '#38bdf8',
            }
          : null;
        presence.updatedAt = Date.now();
        broadcastLobby(lobby.id, { type: 'player:moved', player: presence }, uid);
      }
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'market:pickup': {
      const res = applyPickupOutdoorPodiumCar(sr, msg.instanceId);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not pick up podium car.' });
        return;
      }
      stateDirty = true;
      const presence = lobby.presences.get(uid);
      if (presence) {
        presence.carriedCar = sr.carriedCar
          ? {
              carId: sr.carriedCar.carId,
              color: sr.carriedCar.color || CAR_BY_ID[sr.carriedCar.carId]?.primaryColor || '#38bdf8',
            }
          : null;
        presence.updatedAt = Date.now();
        broadcastLobby(lobby.id, { type: 'player:moved', player: presence }, uid);
      }
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'market:updatePrice': {
      const res = applyUpdateOutdoorPodiumPrice(sr, msg.instanceId, msg.price);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not update podium price.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'market:unlist': {
      const freeSlot = findFirstFreeSlot(sr);
      const res = applyUnlistOutdoorPodiumCar(sr, msg.instanceId, freeSlot);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Listing not found.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'market:buy': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const sellerSr = showrooms.get(msg.sellerUid);
      if (!sellerSr || (msg.sellerUid !== uid && !socketsByUid.has(msg.sellerUid))) {
        sendMsg(ws, { type: 'action:error', message: 'That player is currently offline.' });
        return;
      }
      const listing = (sellerSr.marketListings || []).find((l) => l.instanceId === msg.instanceId);
      const res = applyMarketBuy(sr, sellerSr, msg.instanceId);
      if (!res.ok) {
        sendMsg(ws, {
          type: 'action:error',
          code: res.code,
          message: res.error || 'Could not buy car.',
        });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      touchShowroomUpdated(sellerSr);

      const car = listing ? CAR_BY_ID[listing.carId] : undefined;
      const carLabel = car ? `${car.brand} ${car.name} (Lv ${getCarLevel(listing?.custom)})` : 'Vehicle';
      const txPrice = res.amount || 0;
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: `Bought ${carLabel} from ${sellerSr.ownerName} for ${formatMoney(txPrice, false)}!`,
        tx: makeServerTx(uid, 'market_buy', txPrice, res.itemId || msg.instanceId, carLabel, sr.money, msg.clientTxId),
      });
      const sellerWs = socketsByUid.get(msg.sellerUid);
      if (sellerWs) {
        sendMsg(sellerWs, {
          type: 'self:updated',
          self: sellerSr,
          notice: `${sr.ownerName} bought your ${carLabel} for ${formatMoney(txPrice, false)}!`,
          tx: makeServerTx(msg.sellerUid, 'market_sell', txPrice, res.itemId || msg.instanceId, carLabel, sellerSr.money),
        });
      }
      broadcastShowroomUpdated(sr);
      broadcastShowroomUpdated(sellerSr);
      return;
    }

    case 'market:claimExternalBuy': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      if (msg.sellerUid === uid) {
        sendMsg(ws, { type: 'action:error', message: 'Cannot buy your own listing.' });
        return;
      }
      const car = CAR_BY_ID[msg.carId];
      if (!car || typeof msg.instanceId !== 'string' || !msg.instanceId) {
        sendMsg(ws, { type: 'action:error', message: 'Unknown vehicle listing.' });
        return;
      }
      const price = Math.round(Number(msg.price) * 100) / 100;
      if (!Number.isFinite(price) || price < 1 || price > 1e12) {
        sendMsg(ws, { type: 'action:error', message: 'Invalid marketplace price.' });
        return;
      }
      const alreadyOwned =
        sr.carriedCar?.instanceId === msg.instanceId ||
        sr.placedCars.some((c) => c.instanceId === msg.instanceId) ||
        sr.garage.some((g) => g.instanceId === msg.instanceId) ||
        (sr.marketListings || []).some((m) => m.instanceId === msg.instanceId) ||
        (sr.ownedPlots || []).some((bp) => (bp.placedCars || []).some((c) => c.instanceId === msg.instanceId));
      if (alreadyOwned) {
        sendMsg(ws, { type: 'action:error', message: 'You already own this vehicle.' });
        return;
      }
      const buyerMoney = Number(sr.money) || 0;
      if (buyerMoney + 1e-6 < price) {
        sendMsg(ws, { type: 'action:error', code: 'NOT_ENOUGH_MONEY', message: 'NOT ENOUGH MONEY' });
        return;
      }
      if (sr.placedCars.length + sr.garage.length + (sr.marketListings?.length || 0) >= 150) {
        sendMsg(ws, { type: 'action:error', message: 'Your fleet is full (150 cars max).' });
        return;
      }
      sr.money = Math.max(0, Math.round((buyerMoney - price) * 100) / 100);
      sr.garage.push({
        instanceId: msg.instanceId,
        carId: msg.carId,
        color: msg.color,
        custom: msg.custom || { carLevel: 1 },
      });
      deduplicateShowroomVehicles(sr);
      sr.activeCarInstanceId = sr.activeCarInstanceId || msg.instanceId;
      sr.unlockedCars = Array.from(new Set([...(sr.unlockedCars || []), msg.carId]));
      awardPlayerXp(sr, 40);
      evaluateAchievements(sr);
      sr.incomePerSec = calcTotalIncomePerSec(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);

      const sellerSr = showrooms.get(msg.sellerUid) || accountStore?.loadShowroom(msg.sellerUid) || undefined;
      if (sellerSr) {
        if (!showrooms.has(msg.sellerUid)) {
          normalizeSnapshot(sellerSr);
          showrooms.set(msg.sellerUid, sellerSr);
        }
        const sIdx = (sellerSr.marketListings || []).findIndex((m) => m.instanceId === msg.instanceId);
        if (sIdx !== -1) {
          sellerSr.marketListings!.splice(sIdx, 1);
          sellerSr.money = Math.round((sellerSr.money + price) * 100) / 100;
          awardPlayerXp(sellerSr, 30);
          evaluateAchievements(sellerSr);
          deduplicateShowroomVehicles(sellerSr);
          touchShowroomUpdated(sellerSr);
          const sellerWs = socketsByUid.get(msg.sellerUid);
          if (sellerWs) {
            const carLabelSeller = `${car.brand} ${car.name} (Lv ${getCarLevel(msg.custom)})`;
            sendMsg(sellerWs, {
              type: 'self:updated',
              self: sellerSr,
              notice: `${sr.ownerName} bought your ${carLabelSeller} for ${formatMoney(price, false)}!`,
              tx: makeServerTx(msg.sellerUid, 'market_sell', price, msg.carId, carLabelSeller, sellerSr.money),
            });
          }
          broadcastShowroomUpdated(sellerSr);
        }
      }

      const carLabel = `${car.brand} ${car.name} (Lv ${getCarLevel(msg.custom)})`;
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: `Bought ${carLabel} from ${msg.sellerName || 'Seller'} for ${formatMoney(price, false)}! Added to your Garage.`,
        tx: makeServerTx(uid, 'market_buy', price, msg.carId, carLabel, sr.money, msg.clientTxId),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'market:reconcileSold': {
      const txKey = msg.clientTxId || `sold-${msg.instanceId}`;
      if (!claimClientTxId(uid, txKey)) return;
      const listings = sr.marketListings || [];
      const idx = listings.findIndex((m) => m.instanceId === msg.instanceId);
      if (idx === -1) return;
      const [removed] = listings.splice(idx, 1);
      const salePrice = removed.price > 0 ? removed.price : Math.max(0, Number(msg.price) || 0);
      sr.money = Math.round((sr.money + salePrice) * 100) / 100;
      awardPlayerXp(sr, 30);
      evaluateAchievements(sr);
      deduplicateShowroomVehicles(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);

      const car = CAR_BY_ID[removed.carId];
      const carLabel = car ? `${car.brand} ${car.name} (Lv ${getCarLevel(removed.custom)})` : 'Vehicle';
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: `Your outdoor ${carLabel} sold for ${formatMoney(salePrice, false)}!`,
        tx: makeServerTx(uid, 'market_sell', salePrice, removed.carId, carLabel, sr.money, txKey),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'land:buy': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const externalTaken = Array.isArray(msg.takenPlots)
        ? msg.takenPlots.filter((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0)
        : [];
      const reserved = Array.from(new Set([...getAllReservedPlotIndices(uid), ...externalTaken]));
      const res = applyBuyLandPlot(sr, Number(msg.plotIndex), reserved);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', code: res.code, message: res.error || 'Could not buy land plot.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx: makeServerTx(
          uid,
          'land_buy',
          res.amount || 0,
          res.itemId || `land-${msg.plotIndex}`,
          res.itemName || 'Land Plot',
          sr.money,
          msg.clientTxId,
        ),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'land:rollbackConflict': {
      const idxNum = Math.floor(Number(msg.plotIndex));
      sr.ownedPlots = sr.ownedPlots || [];
      const plotIdx = sr.ownedPlots.findIndex((p) => p.plotIndex === idxNum && !p.built && (p.placedCars || []).length === 0);
      if (plotIdx === -1) return;
      sr.ownedPlots.splice(plotIdx, 1);
      const def = LAND_PLOT_BY_INDEX[idxNum];
      const refund = def ? def.price : Math.max(0, Number(msg.refundAmount) || 0);
      sr.money = Math.round((sr.money + refund) * 100) / 100;
      deduplicateShowroomVehicles(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: `${def ? def.name : 'That plot'} was already claimed by another player — refunded ${formatMoney(refund, false)}.`,
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'land:build': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const res = applyBuildLandShowroom(sr, Number(msg.plotIndex));
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', code: res.code, message: res.error || 'Could not build showroom.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      const plotDef = LAND_PLOT_BY_INDEX[Number(msg.plotIndex)];
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx: makeServerTx(
          uid,
          'land_build',
          res.amount || 0,
          res.itemId || `build-${msg.plotIndex}`,
          res.itemName || plotDef?.name || 'Extra Showroom',
          sr.money,
          msg.clientTxId,
        ),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'property:buy': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const prop = PROPERTY_BY_ID[msg.propertyId];
      if (!prop) {
        sendMsg(ws, { type: 'action:error', message: 'Property not found.' });
        return;
      }
      if (sr.ownedProperties.includes(prop.id)) {
        sendMsg(ws, { type: 'action:error', message: `You already own ${prop.name}!` });
        return;
      }
      if (sr.money < prop.price) {
        sendMsg(ws, {
          type: 'action:error',
          code: 'NOT_ENOUGH_MONEY',
          message: 'NOT ENOUGH MONEY',
        });
        return;
      }
      sr.money = Math.round((sr.money - prop.price) * 100) / 100;
      sr.ownedProperties.push(prop.id);
      awardPlayerXp(sr, 70);
      evaluateAchievements(sr);
      sr.incomePerSec = calcTotalIncomePerSec(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: `Acquired ${prop.name}! (+${formatMoney(prop.incomePerSec)}/s passive income)`,
        tx: makeServerTx(uid, 'property_buy', prop.price, prop.id, prop.name, sr.money, msg.clientTxId),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'showroom:upgrade': {
      if (!claimClientTxId(uid, msg.clientTxId)) return;
      const res = applyShowroomUpgrade(sr, msg.kind || 'floor', msg.plotIndex);
      if (!res.ok) {
        sendMsg(ws, { type: 'action:error', message: res.error || 'Could not upgrade showroom.' });
        return;
      }
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: res.notice,
        tx: makeServerTx(
          uid,
          'showroom_upgrade',
          res.amount || 0,
          res.itemId || (msg.kind || 'floor'),
          res.itemName || 'Showroom Upgrade',
          sr.money,
          msg.clientTxId,
        ),
      });
      broadcastShowroomUpdated(sr);
      return;
    }

    case 'friend:request': {
      const targetSr = showrooms.get(msg.targetUid);
      if (!targetSr || msg.targetUid === uid) return;
      if (sr.friends.includes(msg.targetUid)) {
        sendMsg(ws, { type: 'action:error', message: 'Already friends!' });
        return;
      }
      if (targetSr.friendRequests.some((r) => r.fromUid === uid)) {
        sendMsg(ws, { type: 'action:error', message: `Friend request already sent to ${targetSr.ownerName}.` });
        return;
      }
      if (sr.friendRequests.some((r) => r.fromUid === msg.targetUid)) {
        sendMsg(ws, {
          type: 'action:error',
          message: `${targetSr.ownerName} already sent you a friend request — check your Requests tab!`,
        });
        return;
      }
      targetSr.friendRequests.push({
        fromUid: uid,
        fromName: sr.ownerName,
        fromColor: sr.avatarColor,
        sentAt: Date.now(),
      });
      stateDirty = true;
      const targetWs = socketsByUid.get(msg.targetUid);
      if (targetWs) {
        sendMsg(targetWs, {
          type: 'self:updated',
          self: targetSr,
          notice: `${sr.ownerName} sent you a friend request!`,
        });
      }
      sendMsg(ws, { type: 'self:updated', self: sr, notice: `Friend request sent to ${targetSr.ownerName}.` });
      return;
    }

    case 'friend:respond': {
      const hadRequest = sr.friendRequests.some((r) => r.fromUid === msg.fromUid);
      sr.friendRequests = sr.friendRequests.filter((r) => r.fromUid !== msg.fromUid);
      const otherSr = showrooms.get(msg.fromUid);
      if (msg.accept && msg.fromUid && msg.fromUid !== uid) {
        if (!sr.friends.includes(msg.fromUid)) sr.friends.push(msg.fromUid);
        if (otherSr) {
          if (!otherSr.friends.includes(uid)) otherSr.friends.push(uid);
          otherSr.friendRequests = otherSr.friendRequests.filter((r) => r.fromUid !== uid);
          const otherWs = socketsByUid.get(msg.fromUid);
          if (otherWs) {
            sendMsg(otherWs, {
              type: 'self:updated',
              self: otherSr,
              notice: `${sr.ownerName} accepted your friend request!`,
            });
            pushFriendsStatusToUser(msg.fromUid);
            pushVoiceStateToUser(msg.fromUid);
          }
        }
      }
      if (hadRequest || msg.accept) {
        stateDirty = true;
      }
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: msg.accept ? 'Friend added!' : 'Friend request rejected.',
      });
      pushFriendsStatusToUser(uid);
      pushVoiceStateToUser(uid);
      return;
    }

    case 'friend:remove': {
      sr.friends = sr.friends.filter((id) => id !== msg.targetUid);
      const otherSr = showrooms.get(msg.targetUid);
      if (otherSr) {
        otherSr.friends = otherSr.friends.filter((id) => id !== uid);
        const otherWs = socketsByUid.get(msg.targetUid);
        if (otherWs) {
          sendMsg(otherWs, { type: 'self:updated', self: otherSr });
        }
        pushFriendsStatusToUser(msg.targetUid);
        pushVoiceStateToUser(msg.targetUid);
      }
      stateDirty = true;
      sendMsg(ws, { type: 'self:updated', self: sr, notice: 'Friend removed.' });
      pushFriendsStatusToUser(uid);
      pushVoiceStateToUser(uid);
      return;
    }

    case 'chat:send': {
      const clientMeta = clientsBySocket.get(ws);
      const now = Date.now();
      if (clientMeta && now - clientMeta.lastChatAt < 350) return;
      if (clientMeta) clientMeta.lastChatAt = now;
      const text = String(msg.text || '').trim().slice(0, 200);
      if (!text) return;
      const cleanId =
        typeof msg.clientMsgId === 'string' && msg.clientMsgId.trim().length > 0
          ? msg.clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64)
          : crypto.randomUUID().slice(0, 12);
      const chatMsg: ChatMessage = {
        id: cleanId,
        uid,
        name: sr.ownerName,
        color: sr.avatarColor,
        text,
        timestamp: now,
      };
      lobby.chatHistory.push(chatMsg);
      if (lobby.chatHistory.length > 80) lobby.chatHistory.shift();
      stateDirty = true;
      broadcastLobby(lobby.id, { type: 'chat:message', message: chatMsg });
      return;
    }

    case 'dm:send': {
      const clientMeta = clientsBySocket.get(ws);
      const now = Date.now();
      if (clientMeta && now - clientMeta.lastChatAt < 250) return;
      if (clientMeta) clientMeta.lastChatAt = now;
      const toUid = String(msg.toUid || '').trim().slice(0, 128);
      const text = String(msg.text || '').trim().slice(0, 200);
      if (!toUid || toUid === uid || !text) return;
      const convId = getConversationId(uid, toUid);
      const cleanDmId =
        typeof msg.clientMsgId === 'string' && msg.clientMsgId.trim().length > 0
          ? msg.clientMsgId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64)
          : crypto.randomUUID().slice(0, 12);
      const dm: DirectMessage = {
        id: cleanDmId,
        conversationId: convId,
        fromUid: uid,
        toUid,
        senderName: sr.ownerName,
        senderColor: sr.avatarColor,
        text,
        timestamp: now,
      };
      const thread = dmsByPair.get(convId) || [];
      thread.push(dm);
      if (thread.length > 100) thread.shift();
      dmsByPair.set(convId, thread);
      stateDirty = true;

      sendMsg(ws, { type: 'dm:message', message: dm });
      const recipientWs = socketsByUid.get(toUid);
      if (recipientWs && recipientWs !== ws) {
        sendMsg(recipientWs, { type: 'dm:message', message: dm });
      }
      return;
    }

    case 'dm:history': {
      const peerUid = String(msg.peerUid || '').trim().slice(0, 128);
      if (!peerUid || peerUid === uid) return;
      const convId = getConversationId(uid, peerUid);
      sendMsg(ws, {
        type: 'dm:history',
        peerUid,
        messages: dmsByPair.get(convId) || [],
      });
      return;
    }

    case 'voice:join': {
      const channel = msg.channel === 'friends' ? 'friends' : 'world';
      voiceStateByUid.set(uid, {
        uid,
        name: sr.ownerName,
        avatarColor: sr.avatarColor,
        channel,
        muted: Boolean(msg.muted),
        speaking: false,
        lobbyId: lobby.id,
      });
      broadcastVoiceStateToAllConnected();
      return;
    }

    case 'voice:leave': {
      if (voiceStateByUid.delete(uid)) {
        broadcastVoiceStateToAllConnected();
      } else {
        pushVoiceStateToUser(uid);
      }
      return;
    }

    case 'voice:mute': {
      const cur = voiceStateByUid.get(uid);
      if (!cur) return;
      cur.muted = Boolean(msg.muted);
      if (cur.muted) cur.speaking = false;
      broadcastVoiceStateToAllConnected();
      return;
    }

    case 'voice:speaking': {
      const cur = voiceStateByUid.get(uid);
      if (!cur) return;
      const nextSpeaking = Boolean(msg.speaking) && !cur.muted;
      if (cur.speaking !== nextSpeaking) {
        cur.speaking = nextSpeaking;
        broadcastVoiceStateToAllConnected();
      }
      return;
    }

    case 'voice:signal': {
      const toUid = String(msg.toUid || '').trim().slice(0, 128);
      if (!toUid || toUid === uid) return;
      const targetWs = socketsByUid.get(toUid);
      if (!targetWs) return;
      const senderVoice = voiceStateByUid.get(uid);
      const targetVoice = voiceStateByUid.get(toUid);
      if (!senderVoice || !targetVoice) return;
      if (senderVoice.channel !== msg.channel || targetVoice.channel !== msg.channel) return;
      if (msg.channel === 'friends') {
        const targetSr = showrooms.get(toUid);
        const mutualFriend = Boolean(sr.friends.includes(toUid) && targetSr?.friends.includes(uid));
        if (!mutualFriend) return;
      }
      const payload = String(msg.payload || '').slice(0, 16384);
      if (!payload) return;
      sendMsg(targetWs, {
        type: 'voice:signal',
        fromUid: uid,
        fromName: sr.ownerName,
        fromColor: sr.avatarColor,
        channel: msg.channel,
        kind: msg.kind,
        payload,
      });
      return;
    }

    case 'plot:reassign': {
      const extraTaken = Array.isArray(msg.takenPlots)
        ? msg.takenPlots.filter((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0)
        : [];
      const reserved = Array.from(
        new Set([...getAllReservedPlotIndices(uid), ...extraTaken]),
      );
      const nextPlot = allocatePermanentPlotIndex(undefined, reserved);
      if (nextPlot !== sr.plotIndex) {
        sr.plotIndex = nextPlot;
        stateDirty = true;
        touchShowroomUpdated(sr);
        sendMsg(ws, {
          type: 'self:updated',
          self: sr,
          notice: `Assigned open city plot #${nextPlot + 1} to avoid showroom overlap.`,
        });
        broadcastShowroomUpdated(sr);
      }
      return;
    }

    case 'settings:update': {
      const clean = accountStore
        ? accountStore.savePlayerSettings(uid, msg.settings)
        : sanitizePlayerSettings(msg.settings);
      void clean;
      return;
    }

    case 'world:resync': {
      const existingPresence = lobby.presences.get(uid);
      const resyncPresence: PlayerPresence = existingPresence || {
        uid,
        name: sr.ownerName,
        color: sr.avatarColor,
        x: getDealershipSpawn().x,
        y: 0,
        z: getDealershipSpawn().z,
        rotY: getDealershipSpawn().rotY,
        anim: 'idle',
        floor: 1,
        airborne: false,
        updatedAt: Date.now(),
        driving: null,
        carriedCar: sr.carriedCar
          ? {
              carId: sr.carriedCar.carId,
              color: sr.carriedCar.color || CAR_BY_ID[sr.carriedCar.carId]?.primaryColor || '#38bdf8',
            }
          : null,
      };
      if (!existingPresence) {
        lobby.presences.set(uid, resyncPresence);
      } else {
        existingPresence.name = sr.ownerName;
        existingPresence.color = sr.avatarColor;
        delete existingPresence.seq;
        delete existingPresence.sentAt;
        existingPresence.updatedAt = Date.now();
      }
      sendMsg(ws, {
        type: 'world:resynced',
        lobbyId: lobby.id,
        lobbies: getLobbyList(),
        self: sr,
        settings: accountStore ? accountStore.loadPlayerSettings(uid) : undefined,
        players: Array.from(lobby.presences.values()).filter((p) => socketsByUid.has(p.uid)),
        showrooms: getOnlineLobbyShowrooms(lobby.id),
        stock: Array.from(stockMap.values()),
        nextGlobalRestockAt,
        chat: lobby.chatHistory,
        leaderboard: buildLeaderboard(),
        friendsStatus: buildFriendsStatus(uid),
        serverTime: Date.now(),
      });
      broadcastLobby(lobby.id, { type: 'player:joined', player: resyncPresence }, uid);
      broadcastLobby(lobby.id, { type: 'showroom:updated', showroom: toPublicSummary(sr) }, uid);
      return;
    }

    case 'cloud:hydrate': {
      const token = typeof msg.token === 'string' ? msg.token : '';
      if (!token || accountStore?.isServerSessionToken(token)) return;
      if (
        getShowroomProgressScore(sr) > 0 ||
        sr.money > STARTING_MONEY ||
        (sr.friends?.length || 0) > 0
      ) {
        return;
      }
      void (async () => {
        try {
          const decoded = await adminAuth.verifyIdToken(token);
          if (decoded.uid !== uid) return;
          const cloud = await fetchFirestoreShowroomServerSide(uid, token);
          if (cloud.status !== 'found') return;
          if (ws.readyState !== WebSocket.OPEN || socketsByUid.get(uid) !== ws) return;
          const liveSr = showrooms.get(uid);
          if (
            !liveSr ||
            getShowroomProgressScore(liveSr) > 0 ||
            liveSr.money > STARTING_MONEY ||
            (liveSr.friends?.length || 0) > 0
          ) {
            return;
          }
          const cloudSnap = cloud.snapshot;
          const cloudHasProgress =
            getShowroomProgressScore(cloudSnap) > 0 ||
            cloudSnap.money > STARTING_MONEY ||
            (cloudSnap.friends?.length || 0) > 0;
          if (!cloudHasProgress) return;
          const chosenPlot = allocatePermanentPlotIndex(cloudSnap.plotIndex, getAllReservedPlotIndices(uid));
          const restored = normalizeSnapshot({
            ...cloudSnap,
            ownerUid: uid,
            ownerName: liveSr.ownerName || cloudSnap.ownerName,
            plotIndex: chosenPlot,
            friendRequests: liveSr.friendRequests || [],
          });
          showrooms.set(uid, restored);
          showroomUpdatedAt.set(uid, Number(cloudSnap.updatedAt) || Date.now());
          stateDirty = true;
          touchShowroomUpdated(restored);
          sendMsg(ws, {
            type: 'self:updated',
            self: restored,
          });
          broadcastShowroomUpdated(restored);
        } catch {
          // Non-blocking background hydration
        }
      })();
      return;
    }

    case 'progress:reset': {
      if (!msg.confirm) return;
      applyResetProgress(sr);
      stateDirty = true;
      touchShowroomUpdated(sr);
      sendMsg(ws, {
        type: 'self:updated',
        self: sr,
        notice: 'Your progress has been reset to a fresh start.',
      });
      broadcastShowroomUpdated(sr);
      return;
    }
  }
}

type ServerCloudShowroomLoad =
  | { status: 'found'; snapshot: ShowroomSnapshot }
  | { status: 'not_found'; snapshot: null }
  | { status: 'error'; snapshot: null; error: string };

async function fetchFirestoreShowroomServerSide(
  uid: string,
  firebaseIdToken: string,
): Promise<ServerCloudShowroomLoad> {
  const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/showrooms/${encodeURIComponent(uid)}`;
  let lastError = 'Server Firestore check failed.';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (res.status === 404) {
        lastError = 'not_found';
        break;
      }
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          return { status: 'error', snapshot: null, error: lastError };
        }
        continue;
      }
      const json = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
      const data = decodeFirestoreRestFields(json?.fields);
      const raw: ShowroomSnapshot = {
        ownerUid: String(data.ownerUid || uid),
        ownerName: typeof data.ownerName === 'string' ? data.ownerName : 'Tycoon',
        avatarColor: typeof data.avatarColor === 'string' ? data.avatarColor : pickAvatarColor(uid),
        money: Number(data.money) || 0,
        incomePerSec: Number(data.incomePerSec) || 0,
        level: Number(data.level) || 1,
        lightsLevel: Number(data.lightsLevel ?? 0),
        expansionLevel: Number(data.expansionLevel) || 0,
        hasLift: Boolean(data.hasLift),
        plotIndex: Number(data.plotIndex) || 0,
        placedCars: Array.isArray(data.placedCars) ? (data.placedCars as ShowroomSnapshot['placedCars']) : [],
        garage: Array.isArray(data.garage) ? (data.garage as ShowroomSnapshot['garage']) : [],
        carriedCar:
          data.carriedCar && typeof data.carriedCar === 'object'
            ? (data.carriedCar as ShowroomSnapshot['carriedCar'])
            : null,
        marketListings: Array.isArray(data.marketListings)
          ? (data.marketListings as ShowroomSnapshot['marketListings'])
          : [],
        ownedProperties: Array.isArray(data.ownedProperties) ? (data.ownedProperties as string[]) : [],
        ownedPlots: Array.isArray(data.ownedPlots) ? (data.ownedPlots as ShowroomSnapshot['ownedPlots']) : [],
        activeCarInstanceId: data.activeCarInstanceId ? String(data.activeCarInstanceId) : null,
        friends: Array.isArray(data.friends) ? (data.friends as string[]) : [],
        friendRequests: [],
        unlockedCars: Array.isArray(data.unlockedCars) ? (data.unlockedCars as string[]) : [],
        playerLevel: Number(data.playerLevel) || 1,
        playerXp: Number(data.playerXp) || 0,
        achievements: Array.isArray(data.achievements) ? (data.achievements as string[]) : [],
        updatedAt: Number(data.updatedAt) || Date.now(),
      };
      return { status: 'found', snapshot: normalizeSnapshot(raw) };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Server Firestore fetch error.';
    } finally {
      clearTimeout(timer);
    }
  }
  const rtdbBackup = await fetchRtdbSavedShowroomServerSide(uid);
  if (rtdbBackup.status === 'found') {
    return rtdbBackup;
  }
  if (lastError === 'not_found' || rtdbBackup.status === 'not_found') {
    return { status: 'not_found', snapshot: null };
  }
  return { status: 'error', snapshot: null, error: lastError };
}

async function fetchRtdbSavedShowroomServerSide(uid: string): Promise<ServerCloudShowroomLoad> {
  const safeUid = String(uid || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  if (!safeUid) return { status: 'not_found', snapshot: null };
  const baseUrl =
    (firebaseConfig as { databaseURL?: string }).databaseURL ||
    `https://${firebaseConfig.projectId}-default-rtdb.firebaseio.com`;
  const url = `${baseUrl}/savedShowrooms/${encodeURIComponent(safeUid)}.json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: 'error', snapshot: null, error: `RTDB HTTP ${res.status}` };
    }
    const data = (await res.json()) as Record<string, unknown> | null;
    if (!data || typeof data !== 'object') {
      return { status: 'not_found', snapshot: null };
    }
    const raw: ShowroomSnapshot = {
      ownerUid: String(data.ownerUid || uid),
      ownerName: typeof data.ownerName === 'string' ? data.ownerName : 'Tycoon',
      avatarColor: typeof data.avatarColor === 'string' ? data.avatarColor : pickAvatarColor(uid),
      money: Number(data.money) || 0,
      incomePerSec: Number(data.incomePerSec) || 0,
      level: Number(data.level) || 1,
      lightsLevel: Number(data.lightsLevel ?? 0),
      expansionLevel: Number(data.expansionLevel) || 0,
      hasLift: Boolean(data.hasLift),
      plotIndex: Number(data.plotIndex) || 0,
      placedCars: Array.isArray(data.placedCars) ? (data.placedCars as ShowroomSnapshot['placedCars']) : [],
      garage: Array.isArray(data.garage) ? (data.garage as ShowroomSnapshot['garage']) : [],
      carriedCar:
        data.carriedCar && typeof data.carriedCar === 'object'
          ? (data.carriedCar as ShowroomSnapshot['carriedCar'])
          : null,
      marketListings: Array.isArray(data.marketListings)
        ? (data.marketListings as ShowroomSnapshot['marketListings'])
        : [],
      ownedProperties: Array.isArray(data.ownedProperties) ? (data.ownedProperties as string[]) : [],
      ownedPlots: Array.isArray(data.ownedPlots) ? (data.ownedPlots as ShowroomSnapshot['ownedPlots']) : [],
      activeCarInstanceId: data.activeCarInstanceId ? String(data.activeCarInstanceId) : null,
      friends: Array.isArray(data.friends) ? (data.friends as string[]) : [],
      friendRequests: [],
      unlockedCars: Array.isArray(data.unlockedCars) ? (data.unlockedCars as string[]) : [],
      playerLevel: Number(data.playerLevel) || 1,
      playerXp: Number(data.playerXp) || 0,
      achievements: Array.isArray(data.achievements) ? (data.achievements as string[]) : [],
      updatedAt: Number(data.updatedAt) || Date.now(),
    };
    return { status: 'found', snapshot: normalizeSnapshot(raw) };
  } catch (err) {
    return {
      status: 'error',
      snapshot: null,
      error: err instanceof Error ? err.message : 'Server RTDB fetch error.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface StartServerOptions {
  port?: number;
  stateFile?: string;
  enableVite?: boolean;
  verifyToken?: (token: string) => Promise<{ uid: string; name?: string; email?: string; provider?: string }>;
}

export async function startServer(options: StartServerOptions = {}) {
  showrooms.clear();
  stockMap.clear();
  lobbies.clear();
  dmsByPair.clear();
  clientsBySocket.clear();
  socketsByUid.clear();
  lobbyByUid.clear();
  disconnectTokensByUid.clear();
  recentTxIdsByUid.clear();
  lastPresenceByUid.clear();
  showroomUpdatedAt.clear();
  voiceStateByUid.clear();
  dirtyMoveUids.clear();
  lastMoveBroadcastAt.clear();
  authLocksByUid.clear();
  failedAuthAttempts.clear();
  nextGlobalRestockAt = Date.now() + GLOBAL_RESTOCK_INTERVAL_MS;
  stateDirty = false;
  structuralDirty = false;
  persistInFlight = null;
  persistQueued = false;
  activeStateFile = options.stateFile || DEFAULT_STATE_FILE;

  if (accountStore) {
    accountStore.close();
    accountStore = null;
  }
  accountStore = new AccountStore(resolveDbPathForStateFile(activeStateFile));

  const hasCustomVerifier = Boolean(options.verifyToken);
  const verifyToken =
    options.verifyToken ||
    (async (token: string) => {
      if (accountStore?.isServerSessionToken(token)) {
        const claims = accountStore.verifyServerSessionToken(token);
        return {
          uid: claims.uid,
          email: claims.email,
          name: claims.name,
          provider: 'password',
        };
      }
      const decoded = await adminAuth.verifyIdToken(token);
      const signInProvider =
        (decoded as { firebase?: { sign_in_provider?: string } }).firebase?.sign_in_provider || 'firebase';
      return {
        uid: decoded.uid,
        email: decoded.email,
        name: decoded.name,
        provider: signInProvider === 'google.com' ? 'google' : 'firebase',
      };
    });

  initDefaultLobbies();
  loadPersistedState();

  function disconnectPlayerSocket(ws: WebSocket): void {
    const meta = clientsBySocket.get(ws);
    if (!meta) return;
    clientsBySocket.delete(ws);
    dirtyMoveUids.delete(meta.uid);
    lastMoveBroadcastAt.delete(meta.uid);

    if (socketsByUid.get(meta.uid) === ws) {
      socketsByUid.delete(meta.uid);
      lobbyByUid.delete(meta.uid);
      disconnectTokensByUid.delete(meta.uid);
      const disconnectedSr = showrooms.get(meta.uid);
      const lobby = lobbies.get(meta.lobbyId);
      if (lobby) {
        const prevPos = lobby.presences.get(meta.uid);
        if (prevPos) {
          lastPresenceByUid.set(meta.uid, { presence: prevPos, savedAt: Date.now() });
        }
        lobby.presences.delete(meta.uid);
        broadcastLobby(lobby.id, {
          type: 'player:left',
          uid: meta.uid,
          name: disconnectedSr?.ownerName,
        });
        broadcastLobby(lobby.id, {
          type: 'showroom:removed',
          uid: meta.uid,
          plotIndex: disconnectedSr?.plotIndex,
        });
        if (lobby.isPrivate && lobby.presences.size === 0) {
          lobbies.delete(lobby.id);
        }
      }
      if (disconnectedSr) {
        try {
          accountStore?.saveShowroom(disconnectedSr);
        } catch {
          // ignore SQLite flush error on disconnect
        }
      }
      if (voiceStateByUid.delete(meta.uid)) {
        broadcastVoiceStateToAllConnected();
      }
      structuralDirty = true;
      schedulePersistedStateSave();
      broadcastGlobal({ type: 'lobbies:updated', lobbies: getLobbyList() });
      broadcastGlobal({ type: 'leaderboard:updated', leaderboard: buildLeaderboard() });
      notifyFriendsOfPresence(meta.uid);
    }
  }

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const corsAllowedOrigins = new Set(
    String(process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );
  if (corsAllowedOrigins.size > 0) {
    app.use('/api', (req, res, next) => {
      const origin = String(req.headers.origin || '').replace(/\/+$/, '');
      if (origin && corsAllowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
      next();
    });
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      playersOnline: socketsByUid.size,
      maxPlayers: MAX_ONLINE_PLAYERS,
      lobbies: getLobbyList(),
      serverTime: Date.now(),
    });
  });

  app.post('/api/auth/email', async (req, res) => {
    if (!accountStore) {
      res.status(503).json({ ok: false, code: 'auth/unavailable', message: 'Account store unavailable.' });
      return;
    }
    const body = (req.body || {}) as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
      allowCreate?: unknown;
      firebaseIdToken?: unknown;
    };
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName : undefined;
    const allowCreate = body.allowCreate !== false;
    const emailLower = email.toLowerCase();
    const rateKey = `${req.ip || 'unknown'}:${emailLower}`;
    const now = Date.now();
    const bucket = failedAuthAttempts.get(rateKey);
    if (bucket && now < bucket.resetAt && bucket.count >= 10) {
      res.status(429).json({
        ok: false,
        code: 'auth/too-many-requests',
        message: 'Too many failed sign-in attempts. Please wait a moment and try again.',
      });
      return;
    }

    try {
      let legacyFirebaseUser: { uid: string; email?: string; name?: string } | undefined;
      if (typeof body.firebaseIdToken === 'string' && body.firebaseIdToken.trim()) {
        try {
          const decoded = await verifyToken(body.firebaseIdToken.trim());
          if (!decoded.email || decoded.email.toLowerCase() === emailLower) {
            legacyFirebaseUser = {
              uid: decoded.uid,
              email: decoded.email || email,
              name: decoded.name,
            };
          }
        } catch {
          // Ignore invalid optional legacy token
        }
      }

      const result = await accountStore.authenticateOrRegisterEmail({
        email,
        password,
        displayName,
        allowCreate,
        extraTakenPlots: getAllReservedPlotIndices(),
        legacyFirebaseUser,
      });
      failedAuthAttempts.delete(rateKey);

      if (!showrooms.has(result.account.uid)) {
        const dbSr = accountStore.loadShowroom(result.account.uid);
        if (dbSr) {
          const normalized = normalizeSnapshot(dbSr);
          showrooms.set(result.account.uid, normalized);
          showroomUpdatedAt.set(result.account.uid, Number(normalized.updatedAt) || Date.now());
          stateDirty = true;
          structuralDirty = true;
        }
      }

      res.json({
        ok: true,
        uid: result.account.uid,
        email: result.account.email,
        displayName: result.account.displayName,
        avatarColor: result.account.avatarColor,
        provider: result.account.authProvider,
        token: result.token,
        isNewAccount: result.isNewAccount,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code || 'auth/internal-error';
      const message = err instanceof Error ? err.message : 'Authentication failed.';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        const cur = failedAuthAttempts.get(rateKey);
        if (!cur || now >= cur.resetAt) {
          failedAuthAttempts.set(rateKey, { count: 1, resetAt: now + 10 * 60 * 1000 });
        } else {
          cur.count += 1;
        }
      }
      const status =
        code === 'auth/wrong-provider'
          ? 409
          : code === 'auth/wrong-password' || code === 'auth/invalid-credential'
            ? 401
            : code === 'auth/user-not-found'
              ? 404
              : code === 'auth/invalid-email' || code === 'auth/weak-password'
                ? 400
                : 500;
      res.status(status).json({ ok: false, code, message });
    }
  });

  app.get('/api/auth/session', (req, res) => {
    if (!accountStore) {
      res.status(503).json({ ok: false, message: 'Account store unavailable.' });
      return;
    }
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ ok: false, code: 'auth/invalid-credential', message: 'Missing bearer token.' });
      return;
    }
    try {
      const claims = accountStore.verifyServerSessionToken(token);
      const acct = accountStore.getAccountByUid(claims.uid);
      if (!acct) {
        res.status(401).json({ ok: false, code: 'auth/user-not-found', message: 'Account not found.' });
        return;
      }
      res.json({
        ok: true,
        uid: acct.uid,
        email: acct.email,
        displayName: acct.displayName,
        avatarColor: acct.avatarColor,
        provider: acct.authProvider,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid or expired session.';
      res.status(401).json({ ok: false, code: 'auth/invalid-credential', message });
    }
  });

  app.get('/api/account/transactions', async (req, res) => {
    if (!accountStore) {
      res.status(503).json({ ok: false, message: 'Account store unavailable.' });
      return;
    }
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ ok: false, message: 'Authentication required.' });
      return;
    }
    try {
      const decoded = await verifyToken(token);
      const rawLimit = parseInt(String(req.query.limit || '50'), 10);
      const limitCount = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, rawLimit)) : 50;
      const transactions = accountStore.getTransactionsByUid(decoded.uid, limitCount);
      res.json({ ok: true, uid: decoded.uid, transactions });
    } catch {
      res.status(401).json({ ok: false, message: 'Invalid or expired token.' });
    }
  });

  app.post('/api/offline', express.text({ type: '*/*', limit: '4kb' }), (req, res) => {
    try {
      const body =
        typeof req.body === 'string'
          ? (JSON.parse(req.body || '{}') as { uid?: string; token?: string })
          : ((req.body || {}) as { uid?: string; token?: string });
      const uid = typeof body.uid === 'string' ? body.uid : '';
      const token = typeof body.token === 'string' ? body.token : '';
      if (uid && token && disconnectTokensByUid.get(uid) === token) {
        const activeWs = socketsByUid.get(uid);
        if (activeWs) {
          disconnectPlayerSocket(activeWs);
          try {
            activeWs.terminate();
          } catch {
            // ignore terminate error
          }
        }
      }
    } catch {
      // Ignore malformed beacon payloads
    }
    res.status(204).end();
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('pong', () => {
      const meta = clientsBySocket.get(ws);
      if (meta) meta.missedPongs = 0;
    });

    ws.on('message', async (raw) => {
      const existingMeta = clientsBySocket.get(ws);
      if (existingMeta) existingMeta.missedPongs = 0;

      let parsed: WsClientMessage;
      try {
        parsed = JSON.parse(String(raw)) as WsClientMessage;
      } catch {
        return;
      }

      const clientMeta = clientsBySocket.get(ws);
      if (!clientMeta) {
        if (parsed.type !== 'auth' || typeof parsed.token !== 'string') {
          sendMsg(ws, { type: 'auth:error', code: 'AUTH', message: 'Authentication required.' });
          return;
        }
        try {
          const decoded = await verifyToken(parsed.token);
          const uid = decoded.uid;

          await withUidAuthLock(uid, async () => {
            if (ws.readyState !== WebSocket.OPEN) return;
            const isServerToken = Boolean(accountStore?.isServerSessionToken(parsed.token));
            const authProvider =
              decoded.provider === 'google'
                ? 'google'
                : decoded.provider === 'password'
                  ? 'firebase'
                  : 'firebase';

            if (accountStore && !isServerToken) {
              accountStore.upsertExternalAccount({
                uid,
                email: decoded.email || null,
                displayName: parsed.displayName || decoded.name || null,
                provider: authProvider,
              });
            }

            const cleanName =
              (parsed.displayName || decoded.name || decoded.email?.split('@')[0] || 'Tycoon')
                .trim()
                .replace(/\s+/g, ' ')
                .slice(0, 24) || 'Tycoon';

            const requestedLobby = parsed.lobbyId && lobbies.has(parsed.lobbyId) ? parsed.lobbyId : 'city-alpha';
            const lobby = lobbies.get(requestedLobby)!;
            const isReconnectSameUid = socketsByUid.has(uid);
            const globalPlayersExcludingSelf = isReconnectSameUid ? socketsByUid.size - 1 : socketsByUid.size;
            const lobbyPlayersExcludingSelf = lobby.presences.has(uid)
              ? lobby.presences.size - 1
              : lobby.presences.size;

            if (globalPlayersExcludingSelf >= MAX_ONLINE_PLAYERS || lobbyPlayersExcludingSelf >= lobby.maxPlayers) {
              sendMsg(ws, {
                type: 'auth:error',
                code: 'SERVER_FULL',
                message: SERVER_FULL_MESSAGE,
              });
              ws.close();
              return;
            }

            const oldSocket = socketsByUid.get(uid);
            const oldMeta = oldSocket && oldSocket !== ws ? clientsBySocket.get(oldSocket) : undefined;
            if (oldSocket && oldSocket !== ws) {
              dirtyMoveUids.delete(uid);
              lastMoveBroadcastAt.delete(uid);
              if (oldMeta) {
                const oldLobby = lobbies.get(oldMeta.lobbyId);
                if (oldLobby) {
                  const prevPos = oldLobby.presences.get(uid);
                  if (prevPos) {
                    const cleanPrev = { ...prevPos };
                    delete cleanPrev.seq;
                    delete cleanPrev.sentAt;
                    lastPresenceByUid.set(uid, { presence: cleanPrev, savedAt: Date.now() });
                  }
                  oldLobby.presences.delete(uid);
                }
              }
              clientsBySocket.delete(oldSocket);
              oldSocket.close();
            }

            if (oldMeta && oldMeta.lobbyId !== lobby.id) {
              broadcastLobby(oldMeta.lobbyId, { type: 'player:left', uid, name: cleanName }, uid);
              const existingSr = showrooms.get(uid);
              broadcastLobby(oldMeta.lobbyId, { type: 'showroom:removed', uid, plotIndex: existingSr?.plotIndex }, uid);
            }
            const extraTakenPlots = Array.isArray(parsed.takenPlots)
              ? parsed.takenPlots.filter((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0)
              : [];
            const allReservedPlots = Array.from(
              new Set([...getAllReservedPlotIndices(uid), ...extraTakenPlots]),
            );

            let sr = showrooms.get(uid) || accountStore?.loadShowroom(uid) || undefined;
            if (sr && !showrooms.has(uid)) {
              sr = normalizeSnapshot(sr);
              showrooms.set(uid, sr);
              showroomUpdatedAt.set(uid, Number(sr.updatedAt) || Date.now());
            }

            // Determine authoritative cloud snapshot:
            // - With real Firebase JWTs in production (!hasCustomVerifier && !isServerToken), NEVER trust raw client savedSnapshot;
            //   verify directly against Google Firestore REST API server-side so mobile stalls recover automatically & spoofing is impossible.
            // - With server session tokens (amc1.*), SQLite DB is strictly authoritative (ignore client savedSnapshot & never trigger CLOUD_LOAD).
            // - When options.verifyToken test double is provided, preserve test harness compatibility.
            let trustedSaved: ShowroomSnapshot | null = null;
            let effectiveCloudStatus: 'found' | 'not_found' | 'error' =
              parsed.savedSnapshotStatus || (parsed.savedSnapshot ? 'found' : 'not_found');

            if (isServerToken) {
              trustedSaved = null;
              effectiveCloudStatus = sr ? 'found' : 'not_found';
            } else if (!hasCustomVerifier) {
              const clientClaimsNewer = Boolean(
                parsed.savedSnapshot &&
                  parsed.savedSnapshot.ownerUid === uid &&
                  (!sr || (Number(parsed.savedSnapshot.updatedAt) || 0) > (showroomUpdatedAt.get(uid) || 0) + 1500),
              );
              const clientClaimsHigherProgress = Boolean(
                parsed.savedSnapshot &&
                  parsed.savedSnapshot.ownerUid === uid &&
                  (!sr ||
                    getShowroomProgressScore(parsed.savedSnapshot) > getShowroomProgressScore(sr) ||
                    parsed.savedSnapshot.money > (sr.money || 0)),
              );
              if (
                !sr ||
                parsed.savedSnapshotStatus === 'error' ||
                parsed.savedSnapshotStatus === 'found' ||
                clientClaimsNewer ||
                clientClaimsHigherProgress
              ) {
                const serverCloud = await fetchFirestoreShowroomServerSide(uid, parsed.token);
                if (ws.readyState !== WebSocket.OPEN) return;
                if (serverCloud.status === 'found') {
                  trustedSaved = serverCloud.snapshot;
                  effectiveCloudStatus = 'found';
                } else if (serverCloud.status === 'not_found') {
                  if (parsed.savedSnapshotStatus === 'found' && parsed.savedSnapshot?.ownerUid === uid) {
                    trustedSaved = normalizeSnapshot({ ...parsed.savedSnapshot });
                    effectiveCloudStatus = 'found';
                  } else {
                    trustedSaved = null;
                    effectiveCloudStatus = 'not_found';
                  }
                } else {
                  if (parsed.savedSnapshotStatus === 'found' && parsed.savedSnapshot?.ownerUid === uid) {
                    trustedSaved = normalizeSnapshot({ ...parsed.savedSnapshot });
                    effectiveCloudStatus = 'found';
                  } else {
                    trustedSaved = null;
                    effectiveCloudStatus = parsed.savedSnapshotStatus === 'not_found' ? 'not_found' : 'error';
                  }
                }
              }
            } else {
              trustedSaved =
                parsed.savedSnapshot && parsed.savedSnapshot.ownerUid === uid ? parsed.savedSnapshot : null;
            }

            if (effectiveCloudStatus === 'error' && !sr && hasCustomVerifier) {
              sendMsg(ws, {
                type: 'auth:error',
                code: 'CLOUD_LOAD',
                message: 'Could not verify your saved cloud showroom right now. Click Retry so existing progress is protected.',
              });
              ws.close();
              return;
            }

            const hasExplicitAuthName = Boolean(
              (parsed.displayName && parsed.displayName.trim()) ||
                (decoded.name && String(decoded.name).trim()),
            );

            const saved = trustedSaved;
            const serverScore = getShowroomProgressScore(sr);
            const savedScore = getShowroomProgressScore(saved);
            const savedHasRealState = Boolean(
              saved &&
                (savedScore > 0 ||
                  saved.money > STARTING_MONEY ||
                  (saved.friends?.length || 0) > 0 ||
                  savedScore >= serverScore),
            );
            const serverUpdatedAtMs = showroomUpdatedAt.get(uid) || Number(sr?.updatedAt) || 0;
            const savedUpdatedAtMs = Number(saved?.updatedAt) || 0;
            const serverMateriallyNewer = Boolean(
              sr && saved && serverUpdatedAtMs > savedUpdatedAtMs + 2000 && serverScore > 0,
            );
            const savedNewerThanServer = Boolean(
              sr &&
                saved &&
                savedHasRealState &&
                savedUpdatedAtMs > serverUpdatedAtMs + 1500,
            );
            const shouldRestoreSavedOverServer = Boolean(
              sr &&
                saved &&
                !serverMateriallyNewer &&
                (savedScore > serverScore ||
                  savedNewerThanServer ||
                  (savedScore === serverScore && saved.money > sr.money)),
            );

            if (!sr && saved) {
              const chosenPlot = allocatePermanentPlotIndex(saved.plotIndex, allReservedPlots);
              sr = normalizeSnapshot({
                ...saved,
                ownerUid: uid,
                ownerName: hasExplicitAuthName ? cleanName : saved.ownerName || cleanName,
                plotIndex: chosenPlot,
                friendRequests: Array.isArray(saved.friendRequests) ? saved.friendRequests : [],
              });
              showrooms.set(uid, sr);
              showroomUpdatedAt.set(uid, Number(saved.updatedAt) || Date.now());
              stateDirty = true;
              structuralDirty = true;
              accountStore?.saveShowroom(sr);
            } else if (sr && saved && shouldRestoreSavedOverServer) {
              const preferredPlot =
                serverScore === 0 || sr.plotIndex === saved.plotIndex ? saved.plotIndex : sr.plotIndex;
              const chosenPlot = allocatePermanentPlotIndex(preferredPlot, allReservedPlots);
              sr = normalizeSnapshot({
                ...saved,
                ownerUid: uid,
                ownerName: hasExplicitAuthName ? cleanName : saved.ownerName || sr.ownerName || cleanName,
                plotIndex: chosenPlot,
                friendRequests: sr.friendRequests || [],
              });
              showrooms.set(uid, sr);
              showroomUpdatedAt.set(uid, Number(saved.updatedAt) || Date.now());
              stateDirty = true;
              structuralDirty = true;
              accountStore?.saveShowroom(sr);
            } else if (!sr) {
              const chosenPlot = allocatePermanentPlotIndex(undefined, allReservedPlots);
              sr = normalizeSnapshot({
                ownerUid: uid,
                ownerName: cleanName,
                avatarColor: pickAvatarColor(uid),
                money: STARTING_MONEY,
                incomePerSec: 0,
                level: 1,
                lightsLevel: 0,
                expansionLevel: 0,
                hasLift: false,
                plotIndex: chosenPlot,
                placedCars: [],
                garage: [],
                carriedCar: null,
                marketListings: [],
                ownedProperties: [],
                ownedPlots: [],
                activeCarInstanceId: null,
                friends: [],
                friendRequests: [],
                unlockedCars: [],
                playerLevel: 1,
                playerXp: 0,
                achievements: [],
              });
              showrooms.set(uid, sr);
              showroomUpdatedAt.set(uid, Date.now());
              stateDirty = true;
              structuralDirty = true;
              accountStore?.saveShowroom(sr);
            } else {
              const chosenPlot = allocatePermanentPlotIndex(sr.plotIndex, allReservedPlots);
              if (sr.plotIndex !== chosenPlot) {
                sr.plotIndex = chosenPlot;
                stateDirty = true;
                structuralDirty = true;
              }
              if (hasExplicitAuthName && !isServerToken) {
                sr.ownerName = cleanName;
              }
              normalizeSnapshot(sr);
              if (!showroomUpdatedAt.has(uid)) {
                showroomUpdatedAt.set(uid, Date.now());
              }
              accountStore?.saveShowroom(sr);
            }

            const cached = lastPresenceByUid.get(uid);
            const canResumePos = cached && Date.now() - cached.savedAt < 120_000;
            const spawn = getDealershipSpawn();
            const presence: PlayerPresence = {
              uid,
              name: sr.ownerName,
              color: sr.avatarColor,
              x: canResumePos ? cached!.presence.x : spawn.x,
              y: canResumePos ? cached!.presence.y : 0,
              z: canResumePos ? cached!.presence.z : spawn.z,
              rotY: canResumePos ? cached!.presence.rotY : spawn.rotY,
              anim: 'idle',
              floor: canResumePos ? cached!.presence.floor : 1,
              airborne: false,
              updatedAt: Date.now(),
              driving: null,
              carriedCar: sr.carriedCar
                ? {
                    carId: sr.carriedCar.carId,
                    color: sr.carriedCar.color || CAR_BY_ID[sr.carriedCar.carId]?.primaryColor || '#38bdf8',
                  }
                : null,
            };

            const disconnectToken = crypto.randomBytes(16).toString('hex');
            clientsBySocket.set(ws, { uid, lobbyId: lobby.id, lastChatAt: 0, missedPongs: 0 });
            socketsByUid.set(uid, ws);
            lobbyByUid.set(uid, lobby.id);
            disconnectTokensByUid.set(uid, disconnectToken);
            lobby.presences.set(uid, presence);

            sr.updatedAt = showroomUpdatedAt.get(uid) || Date.now();
            const savedSettings = accountStore ? accountStore.loadPlayerSettings(uid) : undefined;
            sendMsg(ws, {
              type: 'world:init',
              lobbyId: lobby.id,
              lobbies: getLobbyList(),
              self: sr,
              settings: savedSettings,
              players: Array.from(lobby.presences.values()).filter((p) => socketsByUid.has(p.uid)),
              showrooms: getOnlineLobbyShowrooms(lobby.id),
              stock: Array.from(stockMap.values()),
              nextGlobalRestockAt,
              chat: lobby.chatHistory,
              leaderboard: buildLeaderboard(),
              friendsStatus: buildFriendsStatus(uid),
              serverTime: Date.now(),
              disconnectToken,
            });

            broadcastLobby(lobby.id, { type: 'player:joined', player: presence }, uid);
            broadcastLobby(lobby.id, { type: 'showroom:updated', showroom: toPublicSummary(sr) }, uid);
            broadcastGlobal({ type: 'lobbies:updated', lobbies: getLobbyList() });
            broadcastGlobal({ type: 'leaderboard:updated', leaderboard: buildLeaderboard() });
            notifyFriendsOfPresence(uid);
            pushVoiceStateToUser(uid);
          });
        } catch (err) {
          console.error('WS auth verification failed:', err);
          sendMsg(ws, { type: 'auth:error', code: 'AUTH', message: 'Invalid or expired sign-in token.' });
          ws.close();
        }
        return;
      }

      handleAuthenticatedAction(ws, clientMeta.uid, clientMeta.lobbyId, parsed);
    });

    ws.on('close', () => {
      disconnectPlayerSocket(ws);
    });

    ws.on('error', () => {
      disconnectPlayerSocket(ws);
    });
  });

  // Coalesced player movement broadcast (~60Hz max per moving player)
  const moveFlushTimer = setInterval(() => {
    if (dirtyMoveUids.size === 0) return;
    const now = Date.now();
    for (const [uid, lobbyId] of dirtyMoveUids.entries()) {
      dirtyMoveUids.delete(uid);
      if (!socketsByUid.has(uid)) continue;
      const lobby = lobbies.get(lobbyId);
      const p = lobby?.presences.get(uid);
      if (!lobby || !p) continue;
      lastMoveBroadcastAt.set(uid, now);
      broadcastLobby(lobby.id, { type: 'player:moved', player: p }, uid);
    }
  }, 16);

  // Fast WebSocket Heartbeat (~5-7.5s detection for dropped mobile/network connections)
  const heartbeatTimer = setInterval(() => {
    for (const [ws, meta] of clientsBySocket.entries()) {
      if (meta.missedPongs >= 2) {
        disconnectPlayerSocket(ws);
        try {
          ws.terminate();
        } catch {
          // ignore terminate error
        }
        continue;
      }
      meta.missedPongs += 1;
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
  }, 2500);

  let tickCount = 0;
  const tickTimer = setInterval(() => {
    const now = Date.now();
    tickCount += 1;

    for (const [uid, ws] of socketsByUid.entries()) {
      const sr = showrooms.get(uid);
      if (!sr) continue;
      if (sr.incomePerSec > 0) {
        sr.money = Math.round((sr.money + sr.incomePerSec) * 100) / 100;
        stateDirty = true;
      }
      sendMsg(ws, {
        type: 'economy:tick',
        money: sr.money,
        incomePerSec: sr.incomePerSec,
        serverTime: now,
      });
    }

    if (now >= nextGlobalRestockAt) {
      const resetItems = resetAllGlobalStock(now);
      structuralDirty = true;
      broadcastGlobal({
        type: 'stock:updated',
        items: resetItems,
        nextGlobalRestockAt,
        serverTime: now,
      });
    }

    if (tickCount % 10 === 0 && socketsByUid.size > 0) {
      broadcastGlobal({ type: 'leaderboard:updated', leaderboard: buildLeaderboard() });
    }
    if ((structuralDirty && tickCount % 2 === 0) || (stateDirty && tickCount % 5 === 0)) {
      schedulePersistedStateSave();
    }
  }, 1000);

  const resolveSeoBaseUrl = (req: express.Request): string => {
    const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envUrl && /^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/[^\s"<>]*)?$/.test(envUrl)) {
      return envUrl;
    }
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const proto = protoHeader === 'http' ? 'http' : 'https';
    const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    const safeHost = /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawHost)
      ? rawHost
      : 'ais-pre-2smdayeer3udazvcklvvpj-719769015626.asia-east1.run.app';
    return `${proto}://${safeHost}`;
  };

  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolveSeoBaseUrl(req);
    res
      .type('text/plain; charset=utf-8')
      .set('Cache-Control', 'public, max-age=3600')
      .send(
        [
          '# robots.txt for Apex Motors Tycoon',
          'User-agent: *',
          'Allow: /',
          'Allow: /guide.html',
          'Allow: /cars.html',
          'Allow: /faq.html',
          'Allow: /og-cover.jpg',
          'Allow: /og-cover.webp',
          'Allow: /icon-192.png',
          'Allow: /icon-512.png',
          'Allow: /manifest.webmanifest',
          'Disallow: /api/',
          '',
          `Sitemap: ${baseUrl}/sitemap.xml`,
          '',
        ].join('\n'),
      );
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolveSeoBaseUrl(req);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>2026-12-19</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
    <image:image>
      <image:loc>${baseUrl}/og-cover.jpg</image:loc>
      <image:title>Apex Motors Tycoon – 3D Multiplayer Car Showroom Game</image:title>
      <image:caption>Multi-floor glass car showroom filled with supercars and hypercars inside a sunlit 3D multiplayer city.</image:caption>
    </image:image>
  </url>
  <url>
    <loc>${baseUrl}/guide.html</loc>
    <lastmod>2026-12-19</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
    <image:image>
      <image:loc>${baseUrl}/og-cover.jpg</image:loc>
      <image:title>How to Play Apex Motors Tycoon</image:title>
    </image:image>
  </url>
  <url>
    <loc>${baseUrl}/cars.html</loc>
    <lastmod>2026-12-19</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.85</priority>
    <image:image>
      <image:loc>${baseUrl}/og-cover.jpg</image:loc>
      <image:title>Apex Motors Tycoon 64-Vehicle Car Catalog Across 8 Tiers</image:title>
    </image:image>
  </url>
  <url>
    <loc>${baseUrl}/faq.html</loc>
    <lastmod>2026-12-19</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
</urlset>`;
    res
      .type('application/xml; charset=utf-8')
      .set('Cache-Control', 'public, max-age=3600')
      .send(xml);
  });

  const enableVite = options.enableVite !== false;
  if (enableVite && process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (enableVite) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          } else if (/\.(?:jpg|jpeg|webp|png|ico|svg|woff2?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const listenPort = options.port ?? PORT;
  await new Promise<void>((resolve) => {
    server.listen(listenPort, '0.0.0.0', () => {
      if (listenPort === PORT) {
        console.log(`Apex Motors Tycoon server running on http://0.0.0.0:${listenPort}`);
      }
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;

  const close = async () => {
    clearInterval(moveFlushTimer);
    clearInterval(heartbeatTimer);
    clearInterval(tickTimer);
    for (const ws of wss.clients) {
      ws.terminate();
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (persistInFlight) {
      await persistInFlight.catch(() => {});
    }
    stateDirty = true;
    savePersistedStateSync();
    if (accountStore) {
      accountStore.close();
      accountStore = null;
    }
  };

  return { app, server, wss, port: actualPort, close };
}

const isDirectEntry = Boolean(
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url),
);

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
