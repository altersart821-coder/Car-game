import {
  get,
  limitToLast,
  onDisconnect,
  onValue,
  orderByChild,
  query,
  ref,
  remove,
  runTransaction,
  serverTimestamp as rtdbServerTimestamp,
  set,
  type DatabaseReference,
} from 'firebase/database';
import { RTDB_BASE_URL, rtdb } from './firebase.ts';
import {
  deduplicatePublicShowroomSummary,
  deduplicateShowroomVehicles,
  getShowroomProgressScore,
  normalizeShowroomProgression,
} from '../shared/showroomLogic.ts';
import {
  MARKETPLACE_SLOTS,
  STARTING_MONEY,
  type AvatarAnimState,
  type ChatMessage,
  type ExtraShowroomPlot,
  type FriendEntry,
  type FriendRequest,
  type MarketplaceListing,
  type OutgoingFriendRequest,
  type PlayerPresence,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
} from '../shared/types.ts';

type DrivingSyncState = NonNullable<PlayerPresence['driving']>;

let rtdbServerOffsetMs = 0;
let offsetListenerInitialized = false;

function ensureRtdbOffsetListener(): void {
  if (offsetListenerInitialized || typeof window === 'undefined') return;
  offsetListenerInitialized = true;
  try {
    onValue(
      ref(rtdb, '.info/serverTimeOffset'),
      (snap) => {
        const val = snap.val();
        if (typeof val === 'number' && Number.isFinite(val)) {
          rtdbServerOffsetMs = val;
        }
      },
      () => {
        // Ignore transient offset listener warnings
      },
    );
  } catch {
    // Ignore in non-browser environments
  }
}

export function getRtdbAlignedNowMs(): number {
  ensureRtdbOffsetListener();
  return Date.now() + rtdbServerOffsetMs;
}

export function sanitizeRtdbKey(raw: string, maxLen = 128): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, maxLen);
  return cleaned || 'unknown';
}

function sanitizeDisplayName(name: string | undefined | null, fallback = 'Tycoon'): string {
  const clean = String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return clean || fallback;
}

function sanitizeHexColor(color: string | undefined | null, fallback = '#38bdf8'): string {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim().slice(0, 16);
  }
  return fallback;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return 0 as unknown as T;
  }
  return value;
}

export interface RtdbPresenceInput {
  uid: string;
  name: string;
  avatarColor: string;
  online: boolean;
  lobbyId: string;
  plotIndex: number;
  x?: number;
  y?: number;
  z?: number;
  rotY?: number;
  anim?: AvatarAnimState;
  floor?: number;
  airborne?: boolean;
  driving?: DrivingSyncState | null;
  carriedCar?: { carId: string; color: string } | null;
}

export type RtdbPresenceRecord = PlayerPresence & {
  updatedAt: number;
  plotIndex: number;
  online: boolean;
};

function buildRtdbPresencePayload(input: RtdbPresenceInput): Record<string, unknown> {
  const safeUid = sanitizeRtdbKey(input.uid, 128);
  const safeLobby = sanitizeRtdbKey(input.lobbyId || 'city-alpha', 64);
  const anim: AvatarAnimState =
    input.anim === 'run' || input.anim === 'walk' || input.anim === 'drive' ? input.anim : 'idle';
  return stripUndefinedDeep({
    uid: safeUid,
    name: sanitizeDisplayName(input.name),
    avatarColor: sanitizeHexColor(input.avatarColor),
    online: Boolean(input.online),
    lobbyId: safeLobby,
    plotIndex: Math.max(0, Math.min(10000, Math.floor(Number(input.plotIndex) || 0))),
    x: Number.isFinite(input.x) ? Number(input.x) : 0,
    y: Number.isFinite(input.y) ? Number(input.y) : 0,
    z: Number.isFinite(input.z) ? Number(input.z) : 12,
    rotY: Number.isFinite(input.rotY) ? Number(input.rotY) : Math.PI,
    anim,
    floor: Math.max(1, Math.min(20, Math.floor(Number(input.floor) || 1))),
    airborne: Boolean(input.airborne),
    driving: input.driving
      ? {
          carId: String(input.driving.carId || '').slice(0, 64),
          color: sanitizeHexColor(input.driving.color),
          ...(input.driving.rimColor ? { rimColor: sanitizeHexColor(input.driving.rimColor) } : {}),
          ...(input.driving.neonColor ? { neonColor: sanitizeHexColor(input.driving.neonColor) } : {}),
          speed: Number.isFinite(input.driving.speed) ? Number(input.driving.speed) : 0,
          steerAngle: Number.isFinite(input.driving.steerAngle) ? Number(input.driving.steerAngle) : 0,
        }
      : null,
    carriedCar: input.carriedCar
      ? {
          carId: String(input.carriedCar.carId || '').slice(0, 64),
          color: sanitizeHexColor(input.carriedCar.color),
        }
      : null,
    updatedAt: rtdbServerTimestamp(),
  });
}

function buildRtdbLiveShowroomPayload(summary: PublicShowroomSummary): Record<string, unknown> {
  const clean = deduplicatePublicShowroomSummary(summary);
  return stripUndefinedDeep({
    ownerUid: sanitizeRtdbKey(clean.ownerUid, 128),
    ownerName: sanitizeDisplayName(clean.ownerName),
    avatarColor: sanitizeHexColor(clean.avatarColor),
    level: Math.max(1, Math.min(20, Math.floor(clean.level || 1))),
    playerLevel: Math.max(1, Math.min(500, Math.floor(clean.playerLevel || 1))),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(clean.lightsLevel || 0))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(clean.expansionLevel || 0))),
    hasLift: Boolean(clean.hasLift),
    plotIndex: Math.max(0, Math.min(10000, Math.floor(clean.plotIndex || 0))),
    incomePerSec: Number.isFinite(clean.incomePerSec) ? clean.incomePerSec : 0,
    money: Number.isFinite(clean.money) ? clean.money : 0,
    placedCars: clean.placedCars || [],
    marketListings: clean.marketListings || [],
    ownedProperties: clean.ownedProperties || [],
    ownedPlots: clean.ownedPlots || [],
    updatedAt: rtdbServerTimestamp(),
  });
}

function mapRawPresenceRecord(
  fallbackUid: string,
  raw: Record<string, unknown> | null | undefined,
): RtdbPresenceRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.online !== true) return null;
  const uid = String(raw.uid || fallbackUid || '').trim();
  if (!uid) return null;
  const rawUpdated = Number(raw.updatedAt);
  const updatedAt = Number.isFinite(rawUpdated) && rawUpdated > 0 ? rawUpdated : getRtdbAlignedNowMs();
  const anim: AvatarAnimState =
    raw.anim === 'run' || raw.anim === 'walk' || raw.anim === 'drive' ? raw.anim : 'idle';
  const rawDriving = raw.driving as Record<string, unknown> | null | undefined;
  const driving: DrivingSyncState | null =
    rawDriving && typeof rawDriving === 'object' && typeof rawDriving.carId === 'string' && rawDriving.carId
      ? {
          carId: rawDriving.carId,
          color: sanitizeHexColor(typeof rawDriving.color === 'string' ? rawDriving.color : undefined),
          ...(typeof rawDriving.rimColor === 'string' && rawDriving.rimColor
            ? { rimColor: rawDriving.rimColor }
            : {}),
          ...(typeof rawDriving.neonColor === 'string' && rawDriving.neonColor
            ? { neonColor: rawDriving.neonColor }
            : {}),
          speed: Number(rawDriving.speed) || 0,
          steerAngle: Number(rawDriving.steerAngle) || 0,
        }
      : null;
  const rawCarried = raw.carriedCar as Record<string, unknown> | null | undefined;
  const carriedCar =
    rawCarried && typeof rawCarried === 'object' && typeof rawCarried.carId === 'string' && rawCarried.carId
      ? {
          carId: rawCarried.carId,
          color: sanitizeHexColor(typeof rawCarried.color === 'string' ? rawCarried.color : undefined),
        }
      : null;

  return {
    uid,
    name: sanitizeDisplayName(typeof raw.name === 'string' ? raw.name : undefined),
    color: sanitizeHexColor(typeof raw.avatarColor === 'string' ? raw.avatarColor : undefined),
    x: Number.isFinite(Number(raw.x)) ? Number(raw.x) : 0,
    y: Number.isFinite(Number(raw.y)) ? Number(raw.y) : 0,
    z: Number.isFinite(Number(raw.z)) ? Number(raw.z) : 12,
    rotY: Number.isFinite(Number(raw.rotY)) ? Number(raw.rotY) : Math.PI,
    anim,
    floor: Math.max(1, Math.min(20, Math.floor(Number(raw.floor) || 1))),
    airborne: Boolean(raw.airborne),
    driving,
    carriedCar,
    updatedAt,
    plotIndex: Math.max(0, Math.min(10000, Math.floor(Number(raw.plotIndex) || 0))),
    online: true,
  };
}

function mapRawLiveShowroom(
  fallbackUid: string,
  raw: Record<string, unknown> | null | undefined,
): PublicShowroomSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const ownerUid = String(raw.ownerUid || fallbackUid || '').trim();
  if (!ownerUid) return null;
  const rawUpdated = Number(raw.updatedAt);
  const updatedAt = Number.isFinite(rawUpdated) && rawUpdated > 0 ? rawUpdated : getRtdbAlignedNowMs();
  return deduplicatePublicShowroomSummary({
    ownerUid,
    ownerName: sanitizeDisplayName(typeof raw.ownerName === 'string' ? raw.ownerName : undefined),
    avatarColor: sanitizeHexColor(typeof raw.avatarColor === 'string' ? raw.avatarColor : undefined),
    level: Math.max(1, Math.min(20, Math.floor(Number(raw.level) || 1))),
    playerLevel: Math.max(1, Math.min(500, Math.floor(Number(raw.playerLevel) || 1))),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(Number(raw.lightsLevel) || 0))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(Number(raw.expansionLevel) || 0))),
    hasLift: Boolean(raw.hasLift),
    plotIndex: Math.max(0, Math.min(10000, Math.floor(Number(raw.plotIndex) || 0))),
    incomePerSec: Number(raw.incomePerSec) || 0,
    money: Number(raw.money) || 0,
    placedCars: Array.isArray(raw.placedCars) ? (raw.placedCars as PublicShowroomSummary['placedCars']) : [],
    marketListings: Array.isArray(raw.marketListings)
      ? (raw.marketListings as PublicShowroomSummary['marketListings'])
      : [],
    ownedProperties: Array.isArray(raw.ownedProperties) ? (raw.ownedProperties as string[]) : [],
    ownedPlots: Array.isArray(raw.ownedPlots) ? (raw.ownedPlots as ExtraShowroomPlot[]) : [],
    updatedAt,
  });
}

function mapRawSavedShowroom(
  uid: string,
  raw: Record<string, unknown>,
): ShowroomSnapshot {
  const rawUpdated = Number(raw.updatedAt);
  const snap: ShowroomSnapshot = normalizeShowroomProgression({
    ownerUid: String(raw.ownerUid || uid),
    ownerName: sanitizeDisplayName(typeof raw.ownerName === 'string' ? raw.ownerName : undefined),
    avatarColor: sanitizeHexColor(typeof raw.avatarColor === 'string' ? raw.avatarColor : undefined),
    money: Number(raw.money) || 0,
    incomePerSec: Number(raw.incomePerSec) || 0,
    level: Math.max(1, Math.min(20, Math.floor(Number(raw.level) || 1))),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(Number(raw.lightsLevel) || 0))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(Number(raw.expansionLevel) || 0))),
    hasLift: Boolean(raw.hasLift),
    plotIndex: Math.max(0, Math.min(10000, Math.floor(Number(raw.plotIndex) || 0))),
    placedCars: Array.isArray(raw.placedCars) ? (raw.placedCars as ShowroomSnapshot['placedCars']) : [],
    garage: Array.isArray(raw.garage) ? (raw.garage as ShowroomSnapshot['garage']) : [],
    carriedCar:
      raw.carriedCar && typeof raw.carriedCar === 'object'
        ? (raw.carriedCar as ShowroomSnapshot['carriedCar'])
        : null,
    marketListings: Array.isArray(raw.marketListings)
      ? (raw.marketListings as ShowroomSnapshot['marketListings'])
      : [],
    ownedProperties: Array.isArray(raw.ownedProperties) ? (raw.ownedProperties as string[]) : [],
    ownedPlots: Array.isArray(raw.ownedPlots) ? (raw.ownedPlots as ExtraShowroomPlot[]) : [],
    activeCarInstanceId: typeof raw.activeCarInstanceId === 'string' && raw.activeCarInstanceId ? raw.activeCarInstanceId : null,
    friends: Array.isArray(raw.friends) ? (raw.friends as string[]) : [],
    friendRequests: [],
    unlockedCars: Array.isArray(raw.unlockedCars) ? (raw.unlockedCars as string[]) : [],
    playerLevel: Math.max(1, Math.min(500, Math.floor(Number(raw.playerLevel) || 1))),
    playerXp: Math.max(0, Math.floor(Number(raw.playerXp) || 0)),
    achievements: Array.isArray(raw.achievements) ? (raw.achievements as string[]) : [],
    updatedAt: Number.isFinite(rawUpdated) && rawUpdated > 0 ? rawUpdated : Date.now(),
  });
  deduplicateShowroomVehicles(snap);
  return snap;
}

export function registerRtdbLiveSession(params: {
  uid: string;
  lobbyId: string;
  getPresence: () => RtdbPresenceInput | null;
  getLiveShowroomSummary: () => PublicShowroomSummary | null;
}): () => void {
  ensureRtdbOffsetListener();
  const safeUid = sanitizeRtdbKey(params.uid, 128);
  const safeLobby = sanitizeRtdbKey(params.lobbyId || 'city-alpha', 64);
  const presenceRef: DatabaseReference = ref(rtdb, `livePresence/${safeLobby}/${safeUid}`);
  const showroomRef: DatabaseReference = ref(rtdb, `liveShowrooms/${safeLobby}/${safeUid}`);
  const connectedRef: DatabaseReference = ref(rtdb, '.info/connected');

  let disposed = false;

  const publishInitial = async () => {
    if (disposed) return;
    try {
      await Promise.all([
        onDisconnect(presenceRef).remove(),
        onDisconnect(showroomRef).remove(),
      ]);
      if (disposed) return;
      const p = params.getPresence();
      const s = params.getLiveShowroomSummary();
      const writes: Promise<void>[] = [];
      if (p) {
        writes.push(set(presenceRef, buildRtdbPresencePayload({ ...p, uid: safeUid, lobbyId: safeLobby, online: true })));
      }
      if (s) {
        writes.push(set(showroomRef, buildRtdbLiveShowroomPayload(s)));
      }
      await Promise.all(writes);
    } catch {
      // Non-fatal network retry happens on next .info/connected toggle or move emit
    }
  };

  const unsubConnected = onValue(
    connectedRef,
    (snap) => {
      if (disposed) return;
      if (snap.val() === true) {
        void publishInitial();
      }
    },
    () => {
      // Ignore connection monitor warning
    },
  );

  // Also write immediately in case socket is already connected
  void publishInitial();

  return () => {
    disposed = true;
    unsubConnected();
    onDisconnect(presenceRef).cancel().catch(() => {});
    onDisconnect(showroomRef).cancel().catch(() => {});
    remove(presenceRef).catch(() => {});
    remove(showroomRef).catch(() => {});
  };
}

export async function pushRtdbPresence(input: RtdbPresenceInput): Promise<void> {
  ensureRtdbOffsetListener();
  if (!input.uid) return;
  const safeUid = sanitizeRtdbKey(input.uid, 128);
  const safeLobby = sanitizeRtdbKey(input.lobbyId || 'city-alpha', 64);
  const presenceRef = ref(rtdb, `livePresence/${safeLobby}/${safeUid}`);
  try {
    if (!input.online) {
      await onDisconnect(presenceRef).cancel().catch(() => {});
      await remove(presenceRef);
      return;
    }
    await set(presenceRef, buildRtdbPresencePayload(input));
  } catch {
    // Ignore transient RTDB errors
  }
}

export async function pushRtdbLiveShowroom(
  lobbyId: string,
  summary: PublicShowroomSummary,
): Promise<void> {
  ensureRtdbOffsetListener();
  if (!summary.ownerUid) return;
  const safeUid = sanitizeRtdbKey(summary.ownerUid, 128);
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const showroomRef = ref(rtdb, `liveShowrooms/${safeLobby}/${safeUid}`);
  try {
    await set(showroomRef, buildRtdbLiveShowroomPayload(summary));
  } catch {
    // Ignore transient RTDB errors
  }
}

export function clearRtdbLiveSessionImmediate(lobbyId: string, uid: string): void {
  if (!uid) return;
  const safeUid = sanitizeRtdbKey(uid, 128);
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const presenceRef = ref(rtdb, `livePresence/${safeLobby}/${safeUid}`);
  const showroomRef = ref(rtdb, `liveShowrooms/${safeLobby}/${safeUid}`);

  onDisconnect(presenceRef).cancel().catch(() => {});
  onDisconnect(showroomRef).cancel().catch(() => {});
  remove(presenceRef).catch(() => {});
  remove(showroomRef).catch(() => {});

  if (typeof fetch !== 'undefined') {
    const pUrl = `${RTDB_BASE_URL}/livePresence/${encodeURIComponent(safeLobby)}/${encodeURIComponent(safeUid)}.json`;
    const sUrl = `${RTDB_BASE_URL}/liveShowrooms/${encodeURIComponent(safeLobby)}/${encodeURIComponent(safeUid)}.json`;
    fetch(pUrl, { method: 'DELETE', keepalive: true }).catch(() => {});
    fetch(sUrl, { method: 'DELETE', keepalive: true }).catch(() => {});
  }
}

export function subscribeRtdbLobbyPresence(
  lobbyId: string,
  onPlayers: (players: RtdbPresenceRecord[]) => void,
): () => void {
  ensureRtdbOffsetListener();
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const lobbyRef = ref(rtdb, `livePresence/${safeLobby}`);
  return onValue(
    lobbyRef,
    (snap) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      const list: RtdbPresenceRecord[] = [];
      if (val && typeof val === 'object') {
        for (const [key, entry] of Object.entries(val)) {
          const mapped = mapRawPresenceRecord(key, entry);
          if (mapped) list.push(mapped);
        }
      }
      onPlayers(list);
    },
    () => {
      // Non-fatal RTDB listener error
    },
  );
}

export function subscribeRtdbLobbyShowrooms(
  lobbyId: string,
  onShowrooms: (showrooms: PublicShowroomSummary[]) => void,
): () => void {
  ensureRtdbOffsetListener();
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const lobbyRef = ref(rtdb, `liveShowrooms/${safeLobby}`);
  return onValue(
    lobbyRef,
    (snap) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      const list: PublicShowroomSummary[] = [];
      if (val && typeof val === 'object') {
        for (const [key, entry] of Object.entries(val)) {
          const mapped = mapRawLiveShowroom(key, entry);
          if (mapped) list.push(mapped);
        }
      }
      onShowrooms(list);
    },
    () => {
      // Non-fatal RTDB listener error
    },
  );
}

export async function fetchRtdbLobbyPresenceOnce(lobbyId: string): Promise<RtdbPresenceRecord[]> {
  ensureRtdbOffsetListener();
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  try {
    const snap = await get(ref(rtdb, `livePresence/${safeLobby}`));
    const val = snap.val() as Record<string, Record<string, unknown>> | null;
    const list: RtdbPresenceRecord[] = [];
    if (val && typeof val === 'object') {
      for (const [key, entry] of Object.entries(val)) {
        const mapped = mapRawPresenceRecord(key, entry);
        if (mapped) list.push(mapped);
      }
    }
    return list;
  } catch {
    return [];
  }
}

export async function fetchRtdbLobbyShowroomsOnce(lobbyId: string): Promise<PublicShowroomSummary[]> {
  ensureRtdbOffsetListener();
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  try {
    const snap = await get(ref(rtdb, `liveShowrooms/${safeLobby}`));
    const val = snap.val() as Record<string, Record<string, unknown>> | null;
    const list: PublicShowroomSummary[] = [];
    if (val && typeof val === 'object') {
      for (const [key, entry] of Object.entries(val)) {
        const mapped = mapRawLiveShowroom(key, entry);
        if (mapped) list.push(mapped);
      }
    }
    return list;
  } catch {
    return [];
  }
}

const lastSavedRtdbSigByUid = new Map<string, string>();

export async function loadShowroomFromRtdbBackupWithStatus(
  uid: string,
): Promise<{ status: 'found'; snapshot: ShowroomSnapshot } | { status: 'not_found'; snapshot: null } | { status: 'error'; snapshot: null; error: string }> {
  if (!uid) return { status: 'not_found', snapshot: null };
  const safeUid = sanitizeRtdbKey(uid, 128);
  try {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${RTDB_BASE_URL}/savedShowrooms/${encodeURIComponent(safeUid)}.json`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        return { status: 'error', snapshot: null, error: `RTDB HTTP ${res.status}` };
      }
      const val = (await res.json()) as Record<string, unknown> | null;
      if (!val || typeof val !== 'object') {
        return { status: 'not_found', snapshot: null };
      }
      return {
        status: 'found',
        snapshot: mapRawSavedShowroom(uid, val),
      };
    } finally {
      globalThis.clearTimeout(timer);
    }
  } catch (err) {
    return {
      status: 'error',
      snapshot: null,
      error: err instanceof Error ? err.message : 'RTDB backup read failed.',
    };
  }
}

export async function saveShowroomToRtdbBackup(
  snapshot: ShowroomSnapshot,
  options?: { allowEmptyOverwrite?: boolean },
): Promise<void> {
  if (!snapshot?.ownerUid) return;
  const safeUid = sanitizeRtdbKey(snapshot.ownerUid, 128);
  const normalized = normalizeShowroomProgression({
    ...snapshot,
    placedCars: [...(snapshot.placedCars || [])],
    garage: [...(snapshot.garage || [])],
    marketListings: [...(snapshot.marketListings || [])],
    ownedProperties: [...(snapshot.ownedProperties || [])],
    ownedPlots: [...(snapshot.ownedPlots || [])],
    friends: [...(snapshot.friends || [])],
    friendRequests: [],
    unlockedCars: [...(snapshot.unlockedCars || [])],
    achievements: [...(snapshot.achievements || [])],
  });
  deduplicateShowroomVehicles(normalized);

  const payload = stripUndefinedDeep({
    ownerUid: snapshot.ownerUid,
    ownerName: sanitizeDisplayName(normalized.ownerName),
    avatarColor: sanitizeHexColor(normalized.avatarColor),
    money: Math.max(0, Number(normalized.money) || 0),
    incomePerSec: Math.max(0, Number(normalized.incomePerSec) || 0),
    level: Math.max(1, Math.min(20, Math.floor(normalized.level || 1))),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(normalized.lightsLevel || 0))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(normalized.expansionLevel || 0))),
    hasLift: Boolean(normalized.hasLift),
    plotIndex: Math.max(0, Math.min(10000, Math.floor(normalized.plotIndex || 0))),
    placedCars: normalized.placedCars || [],
    garage: normalized.garage || [],
    carriedCar: normalized.carriedCar ?? null,
    marketListings: normalized.marketListings || [],
    ownedProperties: normalized.ownedProperties || [],
    ownedPlots: normalized.ownedPlots || [],
    activeCarInstanceId: normalized.activeCarInstanceId || null,
    friends: normalized.friends || [],
    unlockedCars: normalized.unlockedCars || [],
    playerLevel: Math.max(1, Math.floor(normalized.playerLevel || 1)),
    playerXp: Math.max(0, Math.floor(normalized.playerXp || 0)),
    achievements: normalized.achievements || [],
  });

  const sig = JSON.stringify(payload);
  if (lastSavedRtdbSigByUid.get(safeUid) === sig) return;

  try {
    if (!options?.allowEmptyOverwrite) {
      const nextIsStarter =
        getShowroomProgressScore(normalized) === 0 &&
        normalized.money <= STARTING_MONEY &&
        (normalized.friends?.length || 0) === 0;
      if (nextIsStarter) {
        const existing = await loadShowroomFromRtdbBackupWithStatus(snapshot.ownerUid);
        if (existing.status === 'found') {
          const prevHasProgress =
            getShowroomProgressScore(existing.snapshot) > 0 ||
            existing.snapshot.money > STARTING_MONEY ||
            (existing.snapshot.friends?.length || 0) > 0;
          if (prevHasProgress) {
            return;
          }
        }
      }
    }

    await set(ref(rtdb, `savedShowrooms/${safeUid}`), {
      ...payload,
      updatedAt: rtdbServerTimestamp(),
    });
    lastSavedRtdbSigByUid.set(safeUid, sig);
  } catch {
    // Non-fatal RTDB save warning
  }
}

export async function claimPlotInRtdb(plotIndex: number, uid: string): Promise<void> {
  if (!uid) return;
  const safePlot = Math.max(0, Math.min(10000, Math.floor(plotIndex)));
  try {
    const claimRef = ref(rtdb, `savedPlotClaims/${safePlot}`);
    const existing = await get(claimRef);
    if (!existing.exists() || existing.val()?.ownerUid === uid) {
      await set(claimRef, {
        plotIndex: safePlot,
        ownerUid: uid,
        updatedAt: rtdbServerTimestamp(),
      });
    }
  } catch {
    // Ignore non-fatal RTDB claim write error
  }
}

export async function fetchTakenPlotIndicesFromRtdb(
  excludeUid?: string,
  lobbyId = 'city-alpha',
): Promise<number[]> {
  const taken = new Set<number>();
  try {
    const [claimsSnap, livePresSnap] = await Promise.all([
      get(ref(rtdb, 'savedPlotClaims')).catch(() => null),
      get(ref(rtdb, `livePresence/${sanitizeRtdbKey(lobbyId || 'city-alpha', 64)}`)).catch(() => null),
    ]);
    const claims = claimsSnap?.val() as Record<string, { plotIndex?: number; ownerUid?: string }> | null;
    if (claims && typeof claims === 'object') {
      for (const [k, v] of Object.entries(claims)) {
        const idx = Number(v?.plotIndex ?? k);
        if (!Number.isInteger(idx) || idx < 0) continue;
        if (excludeUid && v?.ownerUid === excludeUid) continue;
        taken.add(idx);
      }
    }
    const livePres = livePresSnap?.val() as Record<string, { plotIndex?: number; uid?: string; online?: boolean }> | null;
    if (livePres && typeof livePres === 'object') {
      for (const [k, v] of Object.entries(livePres)) {
        if (v?.online !== true) continue;
        const owner = String(v?.uid || k);
        if (excludeUid && owner === excludeUid) continue;
        const idx = Number(v?.plotIndex);
        if (Number.isInteger(idx) && idx >= 0) taken.add(idx);
      }
    }
  } catch {
    // Ignore
  }
  return Array.from(taken);
}

// ─── Real-Time RTDB Outdoor Podium Marketplace Sync & Atomic Purchases ────────

export interface RtdbMarketplaceDoc {
  id: string;
  instanceId: string;
  carId: string;
  sellerUid: string;
  sellerName: string;
  slot: number;
  price: number;
  listedAt: number;
  status: 'active' | 'sold';
  buyerUid?: string;
  buyerName?: string;
  color?: string;
  custom?: MarketplaceListing['custom'];
  soldAt?: number;
  updatedAt?: number;
}

export async function syncMyMarketplaceListingsToRtdb(
  sellerUid: string,
  ownerName: string,
  listings: MarketplaceListing[],
): Promise<void> {
  if (!sellerUid) return;
  const safeSeller = sanitizeRtdbKey(sellerUid, 128);
  const sellerListingsRef = ref(rtdb, `marketplaceListings/${safeSeller}`);
  const activeByKey = new Map<string, MarketplaceListing>();
  for (const m of listings || []) {
    if (!m?.instanceId || !m?.carId) continue;
    activeByKey.set(sanitizeRtdbKey(m.instanceId, 128), m);
  }

  try {
    const existingSnap = await get(sellerListingsRef);
    const existingObj = (existingSnap.val() as Record<string, Partial<RtdbMarketplaceDoc>> | null) || {};
    const ops: Promise<unknown>[] = [];

    for (const [key, raw] of Object.entries(existingObj)) {
      if (!activeByKey.has(key)) {
        if (raw?.status !== 'sold') {
          ops.push(remove(ref(rtdb, `marketplaceListings/${safeSeller}/${key}`)).catch(() => {}));
        }
      }
    }

    for (const [key, m] of activeByKey.entries()) {
      const existing = existingObj[key];
      if (existing?.status === 'sold') continue;
      const desiredPrice = Math.max(1, Math.round(Number(m.price) * 100) / 100 || 1);
      const desiredSlot = Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(Number(m.slot) || 0)));
      if (
        existing &&
        existing.status === 'active' &&
        Number(existing.price) === desiredPrice &&
        Number(existing.slot) === desiredSlot
      ) {
        continue;
      }
      ops.push(
        set(
          ref(rtdb, `marketplaceListings/${safeSeller}/${key}`),
          stripUndefinedDeep({
            id: `${safeSeller}__${key}`,
            instanceId: m.instanceId,
            carId: m.carId,
            sellerUid,
            sellerName: sanitizeDisplayName(m.sellerName || ownerName),
            slot: desiredSlot,
            price: desiredPrice,
            listedAt: Math.max(0, Math.floor(Number(m.listedAt) || Date.now())),
            status: 'active',
            ...(m.color ? { color: sanitizeHexColor(m.color) } : {}),
            ...(m.custom ? { custom: m.custom } : {}),
            updatedAt: rtdbServerTimestamp(),
          }),
        ).catch(() => {}),
      );
    }

    if (ops.length > 0) {
      await Promise.all(ops);
    }
  } catch {
    // Non-fatal RTDB listing sync error
  }
}

export async function buyListingTransactionInRtdb(params: {
  instanceId: string;
  sellerUid: string;
  buyerUid: string;
  buyerName: string;
  lobbyId?: string;
  fallbackListing?: MarketplaceListing | null;
}): Promise<{ ok: boolean; doc?: RtdbMarketplaceDoc; reason?: string }> {
  const { instanceId, sellerUid, buyerUid, buyerName, lobbyId = 'city-alpha', fallbackListing } = params;
  if (!buyerUid || !sellerUid || !instanceId) {
    return { ok: false, reason: 'Missing purchase details.' };
  }
  if (buyerUid === sellerUid) {
    return { ok: false, reason: 'Cannot buy your own listing.' };
  }

  const safeSeller = sanitizeRtdbKey(sellerUid, 128);
  const safeInstance = sanitizeRtdbKey(instanceId, 128);
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const listingRef = ref(rtdb, `marketplaceListings/${safeSeller}/${safeInstance}`);

  try {
    // Resolve active listing from marketplaceListings, liveShowrooms, savedShowrooms, or fallback UI listing
    const [directSnap, liveSrSnap, savedSrSnap] = await Promise.all([
      get(listingRef).catch(() => null),
      get(ref(rtdb, `liveShowrooms/${safeLobby}/${safeSeller}`)).catch(() => null),
      get(ref(rtdb, `savedShowrooms/${safeSeller}`)).catch(() => null),
    ]);

    const directVal = directSnap?.val() as Partial<RtdbMarketplaceDoc> | null;
    if (directVal && directVal.status === 'sold') {
      return { ok: false, reason: 'That car has already been sold or removed.' };
    }

    const liveSrVal = liveSrSnap?.val() as { ownerName?: string; marketListings?: MarketplaceListing[] } | null;
    const savedSrVal = savedSrSnap?.val() as { ownerName?: string; marketListings?: MarketplaceListing[] } | null;
    const liveMatch = Array.isArray(liveSrVal?.marketListings)
      ? liveSrVal!.marketListings.find((m) => m?.instanceId === instanceId)
      : undefined;
    const savedMatch = Array.isArray(savedSrVal?.marketListings)
      ? savedSrVal!.marketListings.find((m) => m?.instanceId === instanceId)
      : undefined;

    let seedDoc: RtdbMarketplaceDoc | null = null;
    if (directVal && directVal.status === 'active' && directVal.carId) {
      seedDoc = {
        id: String(directVal.id || `${safeSeller}__${safeInstance}`),
        instanceId: String(directVal.instanceId || instanceId),
        carId: String(directVal.carId),
        sellerUid: String(directVal.sellerUid || sellerUid),
        sellerName: sanitizeDisplayName(directVal.sellerName || liveSrVal?.ownerName || savedSrVal?.ownerName),
        slot: Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(Number(directVal.slot) || 0))),
        price: Math.max(1, Math.round(Number(directVal.price) * 100) / 100 || 1),
        listedAt: Math.max(0, Math.floor(Number(directVal.listedAt) || Date.now())),
        status: 'active',
        ...(directVal.color ? { color: directVal.color } : {}),
        ...(directVal.custom ? { custom: directVal.custom } : {}),
      };
    } else {
      const source = liveMatch || savedMatch || (!liveSrVal && !savedSrVal ? fallbackListing : null);
      if (source && source.carId) {
        seedDoc = {
          id: `${safeSeller}__${safeInstance}`,
          instanceId: source.instanceId || instanceId,
          carId: source.carId,
          sellerUid,
          sellerName: sanitizeDisplayName(source.sellerName || liveSrVal?.ownerName || savedSrVal?.ownerName),
          slot: Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(Number(source.slot) || 0))),
          price: Math.max(1, Math.round(Number(source.price) * 100) / 100 || 1),
          listedAt: Math.max(0, Math.floor(Number(source.listedAt) || Date.now())),
          status: 'active',
          ...(source.color ? { color: source.color } : {}),
          ...(source.custom ? { custom: source.custom } : {}),
        };
      }
    }

    if (!seedDoc) {
      return { ok: false, reason: 'That car has already been sold or removed.' };
    }

    const now = Date.now();
    const cleanBuyerName = sanitizeDisplayName(buyerName);

    const txRes = await runTransaction(listingRef, (current) => {
      if (current === null) {
        return stripUndefinedDeep({
          ...seedDoc,
          status: 'sold',
          buyerUid,
          buyerName: cleanBuyerName,
          soldAt: now,
          updatedAt: now,
        });
      }
      const cur = current as Partial<RtdbMarketplaceDoc>;
      if (cur.sellerUid === buyerUid || cur.status === 'sold') {
        return undefined; // Abort transaction cleanly
      }
      return stripUndefinedDeep({
        ...cur,
        status: 'sold',
        buyerUid,
        buyerName: cleanBuyerName,
        soldAt: now,
        updatedAt: now,
      });
    });

    if (!txRes.committed) {
      const checkSnap = await get(listingRef).catch(() => null);
      const checkVal = checkSnap?.val() as Partial<RtdbMarketplaceDoc> | null;
      if (checkVal?.status === 'sold') {
        return { ok: false, reason: 'That car has already been sold or removed.' };
      }
      return { ok: false, reason: 'Could not complete purchase right now. Please try again.' };
    }

    const soldDoc = txRes.snapshot.val() as RtdbMarketplaceDoc;
    const salePrice = Math.max(1, Math.round(Number(soldDoc.price) * 100) / 100 || 1);

    // Immediately remove listing & credit seller balance in both permanent savedShowrooms and liveShowrooms
    await Promise.all([
      runTransaction(ref(rtdb, `savedShowrooms/${safeSeller}`), (current) => {
        if (!current || typeof current !== 'object') return current;
        const cur = current as Record<string, unknown>;
        const curListings = Array.isArray(cur.marketListings) ? (cur.marketListings as MarketplaceListing[]) : [];
        const hasListing = curListings.some((m) => m?.instanceId === soldDoc.instanceId);
        const nextListings = curListings.filter((m) => m?.instanceId !== soldDoc.instanceId);
        const nextMoney = hasListing
          ? Math.max(0, Math.round(((Number(cur.money) || 0) + salePrice) * 100) / 100)
          : Math.max(0, Math.round(((Number(cur.money) || 0) + salePrice) * 100) / 100);
        return stripUndefinedDeep({
          ...cur,
          money: nextMoney,
          marketListings: nextListings,
          updatedAt: now,
        });
      }).catch(() => {}),
      runTransaction(ref(rtdb, `liveShowrooms/${safeLobby}/${safeSeller}`), (current) => {
        if (!current || typeof current !== 'object') return current;
        const cur = current as Record<string, unknown>;
        const curListings = Array.isArray(cur.marketListings) ? (cur.marketListings as MarketplaceListing[]) : [];
        const nextListings = curListings.filter((m) => m?.instanceId !== soldDoc.instanceId);
        const nextMoney = Math.max(0, Math.round(((Number(cur.money) || 0) + salePrice) * 100) / 100);
        return stripUndefinedDeep({
          ...cur,
          money: nextMoney,
          marketListings: nextListings,
          updatedAt: now,
        });
      }).catch(() => {}),
      set(
        ref(rtdb, `soldMarketplace/${safeSeller}/${safeInstance}`),
        stripUndefinedDeep({
          ...soldDoc,
          id: safeInstance,
          price: salePrice,
          status: 'sold',
          buyerUid,
          buyerName: cleanBuyerName,
          soldAt: now,
          updatedAt: now,
        }),
      ).catch(() => {}),
    ]);

    return { ok: true, doc: { ...soldDoc, price: salePrice } };
  } catch {
    return { ok: false, reason: 'Could not complete purchase right now. Please try again.' };
  }
}

export function subscribeRtdbSoldListingsForSeller(
  sellerUid: string,
  onSoldDocs: (docs: RtdbMarketplaceDoc[]) => void,
): () => void {
  if (!sellerUid) return () => {};
  const safeSeller = sanitizeRtdbKey(sellerUid, 128);
  const soldRef = ref(rtdb, `soldMarketplace/${safeSeller}`);
  return onValue(
    soldRef,
    (snap) => {
      const val = snap.val() as Record<string, Partial<RtdbMarketplaceDoc>> | null;
      const list: RtdbMarketplaceDoc[] = [];
      if (val && typeof val === 'object') {
        for (const [key, raw] of Object.entries(val)) {
          if (!raw || typeof raw !== 'object' || !raw.buyerUid || !raw.instanceId) continue;
          list.push({
            id: String(raw.id || key),
            instanceId: String(raw.instanceId),
            carId: String(raw.carId || ''),
            sellerUid: String(raw.sellerUid || sellerUid),
            sellerName: sanitizeDisplayName(raw.sellerName),
            slot: Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(Number(raw.slot) || 0))),
            price: Math.max(0, Number(raw.price) || 0),
            listedAt: Math.max(0, Number(raw.listedAt) || 0),
            status: 'sold',
            buyerUid: String(raw.buyerUid),
            buyerName: raw.buyerName ? sanitizeDisplayName(raw.buyerName) : undefined,
            color: raw.color,
            custom: raw.custom,
            soldAt: Number(raw.soldAt) || undefined,
            updatedAt: Number(raw.updatedAt) || undefined,
          });
        }
      }
      if (list.length > 0) {
        onSoldDocs(list);
      }
    },
    () => {
      // Non-fatal RTDB listener error
    },
  );
}

export async function deleteRtdbSoldListingDoc(sellerUid: string, docId: string, instanceId?: string): Promise<void> {
  if (!sellerUid || !docId) return;
  const safeSeller = sanitizeRtdbKey(sellerUid, 128);
  const safeDoc = sanitizeRtdbKey(docId, 128);
  const safeInst = sanitizeRtdbKey(instanceId || docId, 128);
  await Promise.all([
    remove(ref(rtdb, `soldMarketplace/${safeSeller}/${safeDoc}`)).catch(() => {}),
    remove(ref(rtdb, `marketplaceListings/${safeSeller}/${safeInst}`)).catch(() => {}),
  ]);
}

// ─── Real-Time RTDB Lobby Chat ───────────────────────────────────────────────

const sentRtdbLobbyChatKeys = new Set<string>();

export async function sendChatToRtdb(lobbyId: string, msg: ChatMessage): Promise<void> {
  if (!lobbyId || !msg?.id || !msg?.uid) return;
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const safeMsgId = sanitizeRtdbKey(msg.id, 64);
  const cleanText = String(msg.text || '').trim().slice(0, 200);
  if (!cleanText) return;
  const dedupeKey = `${safeLobby}:${safeMsgId}`;
  if (sentRtdbLobbyChatKeys.has(dedupeKey)) return;
  if (sentRtdbLobbyChatKeys.size > 400) sentRtdbLobbyChatKeys.clear();
  sentRtdbLobbyChatKeys.add(dedupeKey);

  try {
    await set(
      ref(rtdb, `lobbyChat/${safeLobby}/${safeMsgId}`),
      stripUndefinedDeep({
        id: safeMsgId,
        uid: msg.uid,
        name: sanitizeDisplayName(msg.name),
        color: sanitizeHexColor(msg.color),
        text: cleanText,
        timestamp: Math.max(0, Math.floor(Number(msg.timestamp) || Date.now())),
      }),
    );
  } catch {
    // Non-fatal RTDB chat write warning
  }
}

export function subscribeRtdbLobbyChat(
  lobbyId: string,
  onMessages: (messages: ChatMessage[]) => void,
): () => void {
  if (!lobbyId) return () => {};
  const safeLobby = sanitizeRtdbKey(lobbyId || 'city-alpha', 64);
  const chatQuery = query(ref(rtdb, `lobbyChat/${safeLobby}`), orderByChild('timestamp'), limitToLast(50));
  return onValue(
    chatQuery,
    (snap) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      const list: ChatMessage[] = [];
      if (val && typeof val === 'object') {
        for (const [key, data] of Object.entries(val)) {
          if (!data || typeof data !== 'object') continue;
          const uid = String(data.uid || '').trim();
          const text = String(data.text || '').trim().slice(0, 200);
          if (!uid || !text) continue;
          list.push({
            id: String(data.id || key),
            uid,
            name: sanitizeDisplayName(typeof data.name === 'string' ? data.name : undefined),
            color: sanitizeHexColor(typeof data.color === 'string' ? data.color : undefined),
            text,
            timestamp: Math.max(0, Number(data.timestamp) || 0),
          });
        }
      }
      list.sort((a, b) => a.timestamp - b.timestamp);
      onMessages(list);
    },
    () => {
      // Non-fatal RTDB chat listener warning
    },
  );
}

// ─── Real-Time RTDB Friend Requests & Mutual Friendships ─────────────────────

export async function sendFriendRequestInRtdb(
  fromUser: { uid: string; name: string; avatarColor: string },
  toUser: { uid: string; name: string; avatarColor: string },
): Promise<{ ok: boolean; error?: string }> {
  if (!fromUser?.uid || !toUser?.uid || fromUser.uid === toUser.uid) {
    return { ok: false, error: 'Invalid player.' };
  }
  const safeFrom = sanitizeRtdbKey(fromUser.uid, 128);
  const safeTo = sanitizeRtdbKey(toUser.uid, 128);
  try {
    const [friendSnap, reverseReqSnap, existingReqSnap] = await Promise.all([
      get(ref(rtdb, `friendships/${safeFrom}/${safeTo}`)).catch(() => null),
      get(ref(rtdb, `friendRequests/${safeFrom}/${safeTo}`)).catch(() => null),
      get(ref(rtdb, `friendRequests/${safeTo}/${safeFrom}`)).catch(() => null),
    ]);

    if (friendSnap?.exists()) {
      return { ok: false, error: 'Already friends!' };
    }
    if (reverseReqSnap?.exists() && reverseReqSnap.val()?.status === 'pending') {
      return {
        ok: false,
        error: `${sanitizeDisplayName(toUser.name)} already sent you a friend request — check your Requests tab!`,
      };
    }
    if (existingReqSnap?.exists() && existingReqSnap.val()?.status === 'pending') {
      return { ok: false, error: 'Friend request already sent!' };
    }

    const now = Date.now();
    const cleanFromName = sanitizeDisplayName(fromUser.name);
    const cleanFromColor = sanitizeHexColor(fromUser.avatarColor);
    const cleanToName = sanitizeDisplayName(toUser.name);
    const cleanToColor = sanitizeHexColor(toUser.avatarColor);

    await Promise.all([
      set(
        ref(rtdb, `friendRequests/${safeTo}/${safeFrom}`),
        stripUndefinedDeep({
          id: `${safeFrom}__${safeTo}`,
          fromUid: fromUser.uid,
          fromName: cleanFromName,
          fromColor: cleanFromColor,
          toUid: toUser.uid,
          toName: cleanToName,
          toColor: cleanToColor,
          status: 'pending',
          sentAt: now,
          updatedAt: now,
        }),
      ),
      set(
        ref(rtdb, `friendRequestsSent/${safeFrom}/${safeTo}`),
        stripUndefinedDeep({
          toUid: toUser.uid,
          toName: cleanToName,
          toColor: cleanToColor,
          status: 'pending',
          sentAt: now,
          updatedAt: now,
        }),
      ),
    ]);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not send friend request.' };
  }
}

export async function respondFriendRequestInRtdb(params: {
  fromUid: string;
  fromName: string;
  fromColor: string;
  toUid: string;
  toName: string;
  toColor: string;
  accept: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const { fromUid, fromName, fromColor, toUid, toName, toColor, accept } = params;
  if (!fromUid || !toUid || fromUid === toUid) {
    return { ok: false, error: 'Invalid friend request.' };
  }
  const safeFrom = sanitizeRtdbKey(fromUid, 128);
  const safeTo = sanitizeRtdbKey(toUid, 128);
  const now = Date.now();

  try {
    const reqSnap = await get(ref(rtdb, `friendRequests/${safeTo}/${safeFrom}`)).catch(() => null);
    const reqData = (reqSnap?.val() as Record<string, unknown> | null) || null;
    const resolvedFromName = sanitizeDisplayName(
      fromName && fromName !== 'Tycoon'
        ? fromName
        : typeof reqData?.fromName === 'string' && reqData.fromName
          ? reqData.fromName
          : fromName,
    );
    const resolvedFromColor = sanitizeHexColor(
      fromColor || (typeof reqData?.fromColor === 'string' ? reqData.fromColor : '#38bdf8'),
    );
    const resolvedToName = sanitizeDisplayName(toName);
    const resolvedToColor = sanitizeHexColor(toColor);

    const ops: Promise<unknown>[] = [
      remove(ref(rtdb, `friendRequests/${safeTo}/${safeFrom}`)).catch(() => {}),
      remove(ref(rtdb, `friendRequests/${safeFrom}/${safeTo}`)).catch(() => {}),
      remove(ref(rtdb, `friendRequestsSent/${safeFrom}/${safeTo}`)).catch(() => {}),
      remove(ref(rtdb, `friendRequestsSent/${safeTo}/${safeFrom}`)).catch(() => {}),
    ];

    if (accept) {
      ops.push(
        set(
          ref(rtdb, `friendships/${safeTo}/${safeFrom}`),
          stripUndefinedDeep({
            uid: fromUid,
            name: resolvedFromName,
            avatarColor: resolvedFromColor,
            createdAt: now,
            updatedAt: now,
          }),
        ),
        set(
          ref(rtdb, `friendships/${safeFrom}/${safeTo}`),
          stripUndefinedDeep({
            uid: toUid,
            name: resolvedToName,
            avatarColor: resolvedToColor,
            createdAt: now,
            updatedAt: now,
          }),
        ),
        runTransaction(ref(rtdb, `savedShowrooms/${safeTo}`), (current) => {
          if (!current || typeof current !== 'object') return current;
          const cur = current as Record<string, unknown>;
          const curFriends = Array.isArray(cur.friends) ? (cur.friends as string[]) : [];
          if (curFriends.includes(fromUid)) return cur;
          return { ...cur, friends: [...curFriends, fromUid], updatedAt: now };
        }).catch(() => {}),
        runTransaction(ref(rtdb, `savedShowrooms/${safeFrom}`), (current) => {
          if (!current || typeof current !== 'object') return current;
          const cur = current as Record<string, unknown>;
          const curFriends = Array.isArray(cur.friends) ? (cur.friends as string[]) : [];
          if (curFriends.includes(toUid)) return cur;
          return { ...cur, friends: [...curFriends, toUid], updatedAt: now };
        }).catch(() => {}),
      );
    }

    await Promise.all(ops);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not update friend request.' };
  }
}

export async function removeFriendshipInRtdb(selfUid: string, peerUid: string): Promise<void> {
  if (!selfUid || !peerUid || selfUid === peerUid) return;
  const safeSelf = sanitizeRtdbKey(selfUid, 128);
  const safePeer = sanitizeRtdbKey(peerUid, 128);
  const now = Date.now();
  await Promise.all([
    remove(ref(rtdb, `friendships/${safeSelf}/${safePeer}`)).catch(() => {}),
    remove(ref(rtdb, `friendships/${safePeer}/${safeSelf}`)).catch(() => {}),
    remove(ref(rtdb, `friendRequests/${safeSelf}/${safePeer}`)).catch(() => {}),
    remove(ref(rtdb, `friendRequests/${safePeer}/${safeSelf}`)).catch(() => {}),
    remove(ref(rtdb, `friendRequestsSent/${safeSelf}/${safePeer}`)).catch(() => {}),
    remove(ref(rtdb, `friendRequestsSent/${safePeer}/${safeSelf}`)).catch(() => {}),
    runTransaction(ref(rtdb, `savedShowrooms/${safeSelf}`), (current) => {
      if (!current || typeof current !== 'object') return current;
      const cur = current as Record<string, unknown>;
      const curFriends = Array.isArray(cur.friends) ? (cur.friends as string[]) : [];
      if (!curFriends.includes(peerUid)) return cur;
      return { ...cur, friends: curFriends.filter((id) => id !== peerUid), updatedAt: now };
    }).catch(() => {}),
    runTransaction(ref(rtdb, `savedShowrooms/${safePeer}`), (current) => {
      if (!current || typeof current !== 'object') return current;
      const cur = current as Record<string, unknown>;
      const curFriends = Array.isArray(cur.friends) ? (cur.friends as string[]) : [];
      if (!curFriends.includes(selfUid)) return cur;
      return { ...cur, friends: curFriends.filter((id) => id !== selfUid), updatedAt: now };
    }).catch(() => {}),
  ]);
}

export function subscribeRtdbIncomingFriendRequests(
  selfUid: string,
  onRequests: (requests: FriendRequest[]) => void,
): () => void {
  if (!selfUid) return () => {};
  const safeSelf = sanitizeRtdbKey(selfUid, 128);
  return onValue(
    ref(rtdb, `friendRequests/${safeSelf}`),
    (snap) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      const list: FriendRequest[] = [];
      if (val && typeof val === 'object') {
        for (const [key, data] of Object.entries(val)) {
          if (!data || typeof data !== 'object') continue;
          if (data.status && data.status !== 'pending') continue;
          const fromUid = String(data.fromUid || key).trim();
          if (!fromUid || fromUid === selfUid) continue;
          list.push({
            fromUid,
            fromName: sanitizeDisplayName(typeof data.fromName === 'string' ? data.fromName : undefined),
            fromColor: sanitizeHexColor(typeof data.fromColor === 'string' ? data.fromColor : undefined),
            sentAt: Math.max(0, Number(data.sentAt) || Number(data.updatedAt) || Date.now()),
          });
        }
      }
      list.sort((a, b) => b.sentAt - a.sentAt);
      onRequests(list);
    },
    () => {
      // Non-fatal RTDB listener warning
    },
  );
}

export function subscribeRtdbOutgoingFriendRequests(
  selfUid: string,
  onRequests: (requests: OutgoingFriendRequest[]) => void,
): () => void {
  if (!selfUid) return () => {};
  const safeSelf = sanitizeRtdbKey(selfUid, 128);
  return onValue(
    ref(rtdb, `friendRequestsSent/${safeSelf}`),
    (snap) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      const list: OutgoingFriendRequest[] = [];
      if (val && typeof val === 'object') {
        for (const [key, data] of Object.entries(val)) {
          if (!data || typeof data !== 'object') continue;
          const status = data.status;
          if (status !== 'pending' && status !== 'accepted' && status !== 'rejected') continue;
          const toUid = String(data.toUid || key).trim();
          if (!toUid || toUid === selfUid) continue;
          list.push({
            toUid,
            toName: sanitizeDisplayName(typeof data.toName === 'string' ? data.toName : undefined),
            toColor: sanitizeHexColor(typeof data.toColor === 'string' ? data.toColor : undefined),
            status,
            sentAt: Math.max(0, Number(data.sentAt) || Number(data.updatedAt) || Date.now()),
          });
        }
      }
      onRequests(list);
    },
    () => {
      // Non-fatal RTDB listener warning
    },
  );
}

export function subscribeRtdbFriendships(
  selfUid: string,
  onFriendships: (friends: FriendEntry[]) => void,
): () => void {
  if (!selfUid) return () => {};
  const safeSelf = sanitizeRtdbKey(selfUid, 128);
  return onValue(
    ref(rtdb, `friendships/${safeSelf}`),
    (snap) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      const list: FriendEntry[] = [];
      if (val && typeof val === 'object') {
        for (const [key, data] of Object.entries(val)) {
          if (!data || typeof data !== 'object') continue;
          const uid = String(data.uid || key).trim();
          if (!uid || uid === selfUid) continue;
          list.push({
            uid,
            name: sanitizeDisplayName(typeof data.name === 'string' ? data.name : undefined),
            avatarColor: sanitizeHexColor(typeof data.avatarColor === 'string' ? data.avatarColor : undefined),
            online: false,
          });
        }
      }
      onFriendships(list);
    },
    () => {
      // Non-fatal RTDB listener warning
    },
  );
}

