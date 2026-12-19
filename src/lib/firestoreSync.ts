import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  DEFAULT_PLAYER_SETTINGS,
  getConversationId,
  MARKETPLACE_SLOTS,
  STARTING_MONEY,
  type CarCustomization,
  type ChatMessage,
  type DirectMessage,
  type ExtraShowroomPlot,
  type FriendEntry,
  type FriendRequest,
  type MarketplaceListing,
  type OutgoingFriendRequest,
  type PlayerPresence,
  type PlayerSettings,
  type PresenceRecord,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
  type TransactionRecord,
  type VoiceChannelMode,
  type VoicePeerInfo,
  type VoiceSignalKind,
} from '../shared/types.ts';
import {
  deduplicatePublicShowroomSummary,
  deduplicateShowroomVehicles,
  getShowroomProgressScore,
  normalizeShowroomProgression,
} from '../shared/showroomLogic.ts';
import {
  canAccountWriteToFirestore,
  decodeFirestoreRestFields,
  type FirestoreRestValue,
} from '../shared/authLogic.ts';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  OperationType,
  type AppAuthUser,
} from './firebase.ts';
import {
  claimPlotInRtdb,
  fetchTakenPlotIndicesFromRtdb,
  loadShowroomFromRtdbBackupWithStatus,
  saveShowroomToRtdbBackup,
} from './rtdbSync.ts';

function logFirestoreWarning(error: unknown, operationType: OperationType, path: string | null): void {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.warn('Firestore Sync Warning:', JSON.stringify(errInfo));
}

function sanitizeDisplayName(name: string | null | undefined): string {
  const clean = (name || 'Tycoon').trim().replace(/\s+/g, ' ').slice(0, 32);
  return clean.length >= 1 ? clean : 'Tycoon';
}

function sanitizeSafeId(id: string | null | undefined, maxLen = 64): string {
  const clean = String(id || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, maxLen);
  return clean.length >= 1 ? clean : `id-${Date.now()}`;
}

function sanitizeHexColor(hex: string | null | undefined, fallback = '#38bdf8'): string {
  return hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;
}

function sanitizeCustom(custom?: CarCustomization) {
  if (!custom) return undefined;
  return {
    ...(custom.paintColor ? { paintColor: String(custom.paintColor).slice(0, 16) } : {}),
    ...(custom.rimColor ? { rimColor: String(custom.rimColor).slice(0, 16) } : {}),
    ...(custom.neonColor !== undefined ? { neonColor: String(custom.neonColor).slice(0, 16) } : {}),
    engineLevel: Math.max(0, Math.min(5, Math.floor(custom.engineLevel || 0))),
    turboLevel: Math.max(0, Math.min(5, Math.floor(custom.turboLevel || 0))),
    handlingLevel: Math.max(0, Math.min(5, Math.floor(custom.handlingLevel || 0))),
    carLevel: Math.max(1, Math.min(200, Math.floor(custom.carLevel || 1))),
  };
}

export function sanitizeUserSettingsForFirestore(input?: Partial<PlayerSettings> | null): PlayerSettings {
  const src = (input || {}) as Partial<PlayerSettings>;
  const graphics =
    src.graphics === 'low' || src.graphics === 'medium' || src.graphics === 'high' || src.graphics === 'auto'
      ? src.graphics
      : DEFAULT_PLAYER_SETTINGS.graphics;
  const timePreset =
    src.timePreset === 'cycle' ||
    src.timePreset === 'dawn' ||
    src.timePreset === 'noon' ||
    src.timePreset === 'sunset' ||
    src.timePreset === 'night'
      ? src.timePreset
      : DEFAULT_PLAYER_SETTINGS.timePreset;
  const weatherSetting =
    src.weatherSetting === 'auto' ||
    src.weatherSetting === 'clear' ||
    src.weatherSetting === 'sunset' ||
    src.weatherSetting === 'overcast' ||
    src.weatherSetting === 'rain'
      ? src.weatherSetting
      : DEFAULT_PLAYER_SETTINGS.weatherSetting;
  const rawSens = Number(src.cameraSensitivity);
  const rawOrbit = Number(src.autoOrbitSpeed);
  return {
    muted: Boolean(src.muted),
    graphics,
    timePreset,
    weatherSetting,
    cameraSensitivity: Number.isFinite(rawSens)
      ? Math.round(Math.max(0.3, Math.min(3.0, rawSens)) * 100) / 100
      : DEFAULT_PLAYER_SETTINGS.cameraSensitivity,
    autoOrbitSpeed: Number.isFinite(rawOrbit)
      ? Math.round(Math.max(0, Math.min(3.5, rawOrbit)) * 100) / 100
      : DEFAULT_PLAYER_SETTINGS.autoOrbitSpeed,
  };
}

const lastSavedSettingsJsonByUid = new Map<string, string>();

export async function ensureUserProfile(user: AppAuthUser): Promise<void> {
  if (user.isServerAccount || !canAccountWriteToFirestore(user)) return;
  const email = (user.email || '').trim().slice(0, 254);
  if (!email.includes('@') || email.length < 3) return;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    await auth.authStateReady().catch(() => {});
    const snap = await getDoc(ref);
    const displayName = sanitizeDisplayName(user.displayName);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() as { email?: string; displayName?: string };
      if (existing.email !== email || existing.displayName !== displayName) {
        await updateDoc(ref, {
          email,
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, userPath);
  }
}

export async function loadUserSettingsFromFirestore(uid: string): Promise<PlayerSettings | null> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const raw = snap.data()?.settings;
    if (!raw || typeof raw !== 'object') return null;
    const clean = sanitizeUserSettingsForFirestore(raw as Partial<PlayerSettings>);
    lastSavedSettingsJsonByUid.set(uid, JSON.stringify(clean));
    return clean;
  } catch (error) {
    logFirestoreWarning(error, OperationType.GET, `users/${uid}`);
    return null;
  }
}

export async function saveUserSettingsToFirestore(uid: string, settings: PlayerSettings): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== uid) return;
  const clean = sanitizeUserSettingsForFirestore(settings);
  const sig = JSON.stringify(clean);
  if (lastSavedSettingsJsonByUid.get(uid) === sig) return;
  const email = (user.email || '').trim().slice(0, 254);
  if (!email.includes('@') || email.length < 3) return;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email,
        displayName: sanitizeDisplayName(user.displayName),
        settings: clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        settings: clean,
        updatedAt: serverTimestamp(),
      });
    }
    lastSavedSettingsJsonByUid.set(uid, sig);
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, `users/${uid}`);
  }
}

export const FIRESTORE_PRESENCE_TTL_MS = 30_000;

let fallbackServerClockOffsetMs = 0;
let firestoreClockOffsetMs = 0;
let hasMeasuredFirestoreClock = false;
let lastSelfPresenceWriteAtMs = 0;

export function setFallbackServerClockOffset(offsetMs: number): void {
  if (Number.isFinite(offsetMs)) {
    fallbackServerClockOffsetMs = offsetMs;
  }
}

export function getAlignedServerNowMs(): number {
  return Date.now() + (hasMeasuredFirestoreClock ? firestoreClockOffsetMs : fallbackServerClockOffsetMs);
}

export async function setPresenceInFirestore(record: PresenceRecord): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== record.uid) return;
  const path = `presence/${user.uid}`;
  try {
    lastSelfPresenceWriteAtMs = Date.now();
    const payload: Record<string, unknown> = {
      uid: user.uid,
      name: sanitizeDisplayName(record.name),
      avatarColor: sanitizeHexColor(record.avatarColor),
      online: Boolean(record.online),
      lobbyId: sanitizeSafeId(record.lobbyId || 'city-alpha', 64),
      plotIndex: Math.max(0, Math.min(10000, Math.floor(record.plotIndex || 0))),
      updatedAt: serverTimestamp(),
    };
    if (Number.isFinite(record.x)) payload.x = Math.max(-2550, Math.min(2550, Number(record.x)));
    if (Number.isFinite(record.y)) payload.y = Math.max(-5, Math.min(180, Number(record.y)));
    if (Number.isFinite(record.z)) payload.z = Math.max(-2550, Math.min(2550, Number(record.z)));
    if (Number.isFinite(record.rotY)) payload.rotY = Number(record.rotY);
    if (record.anim) payload.anim = record.anim;
    if (Number.isFinite(record.floor)) payload.floor = Math.max(1, Math.min(20, Math.floor(Number(record.floor))));
    if (record.airborne !== undefined) payload.airborne = Boolean(record.airborne);
    if (record.driving !== undefined) {
      payload.driving = record.driving
        ? {
            carId: String(record.driving.carId).slice(0, 64),
            color: String(record.driving.color || '#38bdf8').slice(0, 16),
            ...(record.driving.rimColor ? { rimColor: String(record.driving.rimColor).slice(0, 16) } : {}),
            ...(record.driving.neonColor ? { neonColor: String(record.driving.neonColor).slice(0, 16) } : {}),
            speed: Number(record.driving.speed) || 0,
            steerAngle: Number(record.driving.steerAngle) || 0,
          }
        : null;
    }
    if (record.carriedCar !== undefined) {
      payload.carriedCar = record.carriedCar
        ? {
            carId: String(record.carriedCar.carId).slice(0, 64),
            color: String(record.carriedCar.color || '#38bdf8').slice(0, 16),
          }
        : null;
    }
    await setDoc(doc(db, 'presence', user.uid), payload, { merge: true });
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, path);
  }
}

function extractMillis(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  return 0;
}

function mapDocToPresenceRecord(
  id: string,
  data: Record<string, unknown>,
  hasPendingWrites: boolean,
  alignedNow: number,
): (PlayerPresence & { updatedAt: number; plotIndex: number; online: boolean }) | null {
  if (data.online !== true) return null;
  const serverUpdatedAt = extractMillis(data.updatedAt);
  const updatedAt = serverUpdatedAt > 0 ? serverUpdatedAt : hasPendingWrites ? alignedNow : 0;
  if (updatedAt <= 0) return null;
  return {
    uid: String(data.uid || id),
    name: sanitizeDisplayName(typeof data.name === 'string' ? data.name : undefined),
    color: sanitizeHexColor(typeof data.avatarColor === 'string' ? data.avatarColor : undefined),
    x: Number.isFinite(data.x) ? Number(data.x) : 0,
    y: Number.isFinite(data.y) ? Number(data.y) : 0,
    z: Number.isFinite(data.z) ? Number(data.z) : 12,
    rotY: Number.isFinite(data.rotY) ? Number(data.rotY) : Math.PI,
    anim:
      data.anim === 'walk' || data.anim === 'run' || data.anim === 'drive'
        ? data.anim
        : 'idle',
    floor: Number.isFinite(data.floor) ? Number(data.floor) : 1,
    airborne: Boolean(data.airborne),
    driving:
      data.driving && typeof data.driving === 'object'
        ? (data.driving as PlayerPresence['driving'])
        : null,
    carriedCar:
      data.carriedCar && typeof data.carriedCar === 'object'
        ? (data.carriedCar as PlayerPresence['carriedCar'])
        : null,
    updatedAt,
    plotIndex: Number(data.plotIndex) || 0,
    online: true,
  };
}

export function subscribeLobbyPresenceFromFirestore(
  lobbyId: string,
  onPresences: (players: (PlayerPresence & { updatedAt: number; plotIndex: number; online?: boolean })[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !lobbyId) return () => {};
  const safeLobbyId = sanitizeSafeId(lobbyId, 64);
  const path = 'presence';
  const q = query(
    collection(db, path),
    orderBy('updatedAt', 'desc'),
    limit(200),
  );
  return onSnapshot(
    q,
    (snap) => {
      const localNow = Date.now();
      for (const d of snap.docs) {
        if (d.id === user.uid && !d.metadata.hasPendingWrites && localNow - lastSelfPresenceWriteAtMs < 15_000) {
          const ts = extractMillis(d.data().updatedAt);
          if (ts > 0) {
            firestoreClockOffsetMs = ts - localNow;
            hasMeasuredFirestoreClock = true;
          }
        }
      }
      const alignedNow = getAlignedServerNowMs();
      const players: (PlayerPresence & { updatedAt: number; plotIndex: number; online?: boolean })[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        if (String(data.lobbyId || '') !== safeLobbyId) continue;
        const mapped = mapDocToPresenceRecord(d.id, data, d.metadata.hasPendingWrites, alignedNow);
        if (!mapped) continue;
        // Let mergeLobbyPresences enforce exact aligned TTL once clock calibrates; reject ancient docs
        if (alignedNow - mapped.updatedAt > FIRESTORE_PRESENCE_TTL_MS * 4) continue;
        players.push(mapped);
      }
      onPresences(players);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, path);
    },
  );
}

export async function fetchOnlineLobbyPresenceOnce(
  lobbyId: string,
): Promise<(PlayerPresence & { updatedAt: number; plotIndex: number; online?: boolean })[]> {
  const user = auth.currentUser;
  if (!user || !lobbyId) return [];
  const safeLobbyId = sanitizeSafeId(lobbyId, 64);
  const path = 'presence';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    const localNow = Date.now();
    for (const d of snap.docs) {
      if (d.id === user.uid && !d.metadata.hasPendingWrites && localNow - lastSelfPresenceWriteAtMs < 15_000) {
        const ts = extractMillis(d.data().updatedAt);
        if (ts > 0) {
          firestoreClockOffsetMs = ts - localNow;
          hasMeasuredFirestoreClock = true;
        }
      }
    }
    const alignedNow = getAlignedServerNowMs();
    const players: (PlayerPresence & { updatedAt: number; plotIndex: number; online?: boolean })[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (String(data.lobbyId || '') !== safeLobbyId) continue;
      const mapped = mapDocToPresenceRecord(d.id, data, d.metadata.hasPendingWrites, alignedNow);
      if (!mapped) continue;
      if (alignedNow - mapped.updatedAt > FIRESTORE_PRESENCE_TTL_MS) continue;
      players.push(mapped);
    }
    return players;
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, path);
    return [];
  }
}

export type LoadShowroomResult =
  | { status: 'found'; snapshot: ShowroomSnapshot }
  | { status: 'not_found'; snapshot: null }
  | { status: 'error'; snapshot: null; error: string };

function mapFirestoreDocToShowroomSnapshot(uid: string, data: Record<string, unknown>): ShowroomSnapshot {
  const snapshot: ShowroomSnapshot = {
    ownerUid: String(data.ownerUid || uid),
    ownerName: sanitizeDisplayName(typeof data.ownerName === 'string' ? data.ownerName : undefined),
    avatarColor: sanitizeHexColor(typeof data.avatarColor === 'string' ? data.avatarColor : undefined),
    money: Math.max(0, Number(data.money) || 0),
    incomePerSec: Math.max(0, Number(data.incomePerSec) || 0),
    level: Math.max(1, Math.min(20, Math.floor(Number(data.level) || 1))),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(Number(data.lightsLevel ?? 0)))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(Number(data.expansionLevel) || 0))),
    hasLift: Boolean(data.hasLift),
    plotIndex: Math.max(0, Math.floor(Number(data.plotIndex) || 0)),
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
    ownedPlots: Array.isArray(data.ownedPlots) ? (data.ownedPlots as ExtraShowroomPlot[]) : [],
    activeCarInstanceId: data.activeCarInstanceId ? String(data.activeCarInstanceId) : null,
    friends: Array.isArray(data.friends) ? (data.friends as string[]) : [],
    friendRequests: [],
    unlockedCars: Array.isArray(data.unlockedCars) ? (data.unlockedCars as string[]) : [],
    playerLevel: Math.max(1, Math.min(500, Math.floor(Number(data.playerLevel) || 1))),
    playerXp: Math.max(0, Math.floor(Number(data.playerXp) || 0)),
    achievements: Array.isArray(data.achievements) ? (data.achievements as string[]) : [],
    updatedAt: extractMillis(data.updatedAt),
  };
  deduplicateShowroomVehicles(snapshot);
  return normalizeShowroomProgression(snapshot);
}

function isTransientFirestoreError(error: unknown): boolean {
  const code = (error as { code?: string })?.code || '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('timed out')
  );
}

async function loadShowroomViaFirestoreRest(
  uid: string,
  user: AppAuthUser,
): Promise<LoadShowroomResult> {
  const dbId = FIRESTORE_DATABASE_ID || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(dbId)}/documents/showrooms/${encodeURIComponent(uid)}`;
  let lastError = 'Failed to fetch cloud showroom.';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await user.getIdToken(attempt === 1).catch(() => '');
    if (!token) {
      lastError = 'Missing auth token for cloud showroom check.';
      continue;
    }
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (res.status === 404) {
        return { status: 'not_found', snapshot: null };
      }
      if ((res.status === 401 || res.status === 403) && attempt === 0) {
        continue;
      }
      if (!res.ok) {
        lastError = `Cloud showroom check returned HTTP ${res.status}.`;
        continue;
      }
      const json = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
      const decoded = decodeFirestoreRestFields(json?.fields);
      knownCreatedShowroomUids.add(uid);
      return {
        status: 'found',
        snapshot: mapFirestoreDocToShowroomSnapshot(uid, decoded),
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Cloud showroom network request failed.';
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  return { status: 'error', snapshot: null, error: lastError };
}

function firstNonErrorResult(promises: Promise<LoadShowroomResult>[]): Promise<LoadShowroomResult> {
  return new Promise((resolve) => {
    let settled = false;
    let remaining = promises.length;
    let lastErrorResult: LoadShowroomResult = {
      status: 'error',
      snapshot: null,
      error: 'Failed to load cloud showroom.',
    };
    for (const p of promises) {
      p.then(
        (res) => {
          if (settled) return;
          if (res.status !== 'error') {
            settled = true;
            resolve(res);
            return;
          }
          lastErrorResult = res;
          remaining -= 1;
          if (remaining === 0) {
            settled = true;
            resolve(lastErrorResult);
          }
        },
        (err) => {
          if (settled) return;
          lastErrorResult = {
            status: 'error',
            snapshot: null,
            error: err instanceof Error ? err.message : 'Failed to load cloud showroom.',
          };
          remaining -= 1;
          if (remaining === 0) {
            settled = true;
            resolve(lastErrorResult);
          }
        },
      );
    }
  });
}

export async function loadShowroomFromFirestoreWithStatus(
  uid: string,
  expectedUser?: AppAuthUser | User | null,
): Promise<LoadShowroomResult> {
  if ((expectedUser as { isServerAccount?: boolean } | null | undefined)?.isServerAccount) {
    return { status: 'not_found', snapshot: null };
  }
  await auth.authStateReady().catch(() => {});
  const user: AppAuthUser | null =
    auth.currentUser || (expectedUser && expectedUser.uid === uid ? expectedUser : null);
  if (!user || !uid || user.uid !== uid) {
    return { status: 'error', snapshot: null, error: 'Not authenticated for requested showroom.' };
  }
  const path = `showrooms/${uid}`;
  const docRef = doc(db, 'showrooms', uid);
  await user.getIdToken(false).catch(() => {});

  const sdkPromise: Promise<LoadShowroomResult> = (async () => {
    try {
      const snap = await Promise.race([
        getDoc(docRef),
        new Promise<never>((_, reject) => {
          globalThis.setTimeout(() => reject(new Error('Firestore SDK getDoc timed out')), 4500);
        }),
      ]);
      if (!snap.exists()) return { status: 'not_found', snapshot: null };
      knownCreatedShowroomUids.add(uid);
      return {
        status: 'found',
        snapshot: mapFirestoreDocToShowroomSnapshot(uid, snap.data() as Record<string, unknown>),
      };
    } catch (error) {
      const errCode = (error as { code?: string })?.code || '';
      if (errCode === 'permission-denied' || errCode === 'unauthenticated') {
        await user.getIdToken(true).catch(() => {});
      }
      return {
        status: 'error',
        snapshot: null,
        error: isTransientFirestoreError(error) || error instanceof Error ? (error as Error).message : 'Firestore SDK read failed.',
      };
    }
  })();

  // Run SDK, REST, and RTDB backup checks concurrently so progress never resets if Firestore (default) is 404 or slow
  const rtdbPromise = loadShowroomFromRtdbBackupWithStatus(uid);
  const fsResult = await firstNonErrorResult([
    sdkPromise,
    loadShowroomViaFirestoreRest(uid, user),
  ]);
  const rtdbResult = await rtdbPromise;

  if (fsResult.status === 'found' && rtdbResult.status === 'found') {
    const fsScore = getShowroomProgressScore(fsResult.snapshot);
    const rtdbScore = getShowroomProgressScore(rtdbResult.snapshot);
    if (rtdbScore > fsScore) {
      return rtdbResult;
    }
    if (fsScore === rtdbScore) {
      if (rtdbResult.snapshot.money > fsResult.snapshot.money) return rtdbResult;
      if ((Number(rtdbResult.snapshot.updatedAt) || 0) > (Number(fsResult.snapshot.updatedAt) || 0)) {
        return rtdbResult;
      }
    }
    return fsResult;
  }
  if (fsResult.status === 'found') return fsResult;
  if (rtdbResult.status === 'found') return rtdbResult;
  if (fsResult.status === 'not_found' || rtdbResult.status === 'not_found') {
    return { status: 'not_found', snapshot: null };
  }

  if (fsResult.status === 'error') {
    logFirestoreWarning(fsResult.error, OperationType.GET, path);
  }
  return fsResult;
}

export async function loadShowroomFromFirestore(uid: string): Promise<ShowroomSnapshot | null> {
  const res = await loadShowroomFromFirestoreWithStatus(uid);
  return res.snapshot;
}

interface CoalescedSaveState {
  inFlight: boolean;
  pending: { snapshot: ShowroomSnapshot; options?: { allowEmptyOverwrite?: boolean } } | null;
  waiters: Array<{ resolve: () => void; reject: (err: unknown) => void }>;
}

const showroomSaveStates = new Map<string, CoalescedSaveState>();
const knownCreatedShowroomUids = new Set<string>();
const lastSavedPayloadJsonByUid = new Map<string, string>();
let takenPlotsCache: { key: string; at: number; plots: number[] } | null = null;

export async function saveShowroomToFirestore(
  snapshot: ShowroomSnapshot,
  options?: { allowEmptyOverwrite?: boolean },
): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== snapshot.ownerUid) return;

  const uid = snapshot.ownerUid;
  let state = showroomSaveStates.get(uid);
  if (!state) {
    state = { inFlight: false, pending: null, waiters: [] };
    showroomSaveStates.set(uid, state);
  }

  return new Promise<void>((resolve, reject) => {
    const prevAllow = Boolean(state!.pending?.options?.allowEmptyOverwrite);
    state!.pending = {
      snapshot,
      options: options?.allowEmptyOverwrite || prevAllow ? { allowEmptyOverwrite: true } : options,
    };
    state!.waiters.push({ resolve, reject });
    if (!state!.inFlight) {
      void flushCoalescedShowroomSaves(uid, state!);
    }
  });
}

async function flushCoalescedShowroomSaves(uid: string, state: CoalescedSaveState): Promise<void> {
  state.inFlight = true;
  try {
    while (state.pending) {
      const batch = state.pending;
      state.pending = null;
      const batchWaiters = state.waiters.splice(0, state.waiters.length);
      try {
        await executeSaveShowroomToFirestore(batch.snapshot, batch.options);
        for (const w of batchWaiters) w.resolve();
      } catch (err) {
        for (const w of batchWaiters) w.reject(err);
      }
    }
  } finally {
    state.inFlight = false;
    if (!state.pending && state.waiters.length === 0) {
      showroomSaveStates.delete(uid);
    }
  }
}

async function executeSaveShowroomToFirestore(
  snapshot: ShowroomSnapshot,
  options?: { allowEmptyOverwrite?: boolean },
): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== snapshot.ownerUid) return;

  const showroomPath = `showrooms/${snapshot.ownerUid}`;
  const ref = doc(db, 'showrooms', snapshot.ownerUid);
  deduplicateShowroomVehicles(snapshot);

  const placedCars = snapshot.placedCars.slice(0, 120).map((c) => {
    const cleanCustom = sanitizeCustom(c.custom);
    return {
      instanceId: String(c.instanceId).slice(0, 64),
      carId: String(c.carId).slice(0, 64),
      floor: Math.max(1, Math.min(20, Math.floor(c.floor))),
      slot: Math.max(0, Math.min(7, Math.floor(c.slot))),
      ...(c.color ? { color: String(c.color).slice(0, 16) } : {}),
      ...(cleanCustom ? { custom: cleanCustom } : {}),
    };
  });

  const garage = snapshot.garage.slice(0, 100).map((g) => {
    const cleanCustom = sanitizeCustom(g.custom);
    return {
      instanceId: String(g.instanceId).slice(0, 64),
      carId: String(g.carId).slice(0, 64),
      ...(g.color ? { color: String(g.color).slice(0, 16) } : {}),
      ...(cleanCustom ? { custom: cleanCustom } : {}),
    };
  });

  const marketListings = (snapshot.marketListings || []).slice(0, MARKETPLACE_SLOTS).map((m) => {
    const cleanCustom = sanitizeCustom(m.custom);
    return {
      instanceId: String(m.instanceId).slice(0, 64),
      carId: String(m.carId).slice(0, 64),
      sellerUid: user.uid,
      sellerName: sanitizeDisplayName(m.sellerName),
      slot: Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(m.slot))),
      price: Math.max(1, Math.min(1000000000000000000.0, Number(m.price) || 1)),
      listedAt: Math.max(0, Math.floor(Number(m.listedAt) || Date.now())),
      ...(m.color ? { color: String(m.color).slice(0, 16) } : {}),
      ...(cleanCustom ? { custom: cleanCustom } : {}),
    };
  });

  const carriedCar = snapshot.carriedCar
    ? {
        instanceId: String(snapshot.carriedCar.instanceId).slice(0, 64),
        carId: String(snapshot.carriedCar.carId).slice(0, 64),
        ...(snapshot.carriedCar.color ? { color: String(snapshot.carriedCar.color).slice(0, 16) } : {}),
        ...(sanitizeCustom(snapshot.carriedCar.custom)
          ? { custom: sanitizeCustom(snapshot.carriedCar.custom) }
          : {}),
      }
    : null;

  const ownedProperties = (snapshot.ownedProperties || []).slice(0, 20).map((id) => String(id).slice(0, 64));
  const ownedPlots = (snapshot.ownedPlots || []).slice(0, 20).map((p) => ({
    plotIndex: Math.max(0, Math.min(10000, Math.floor(p.plotIndex))),
    built: Boolean(p.built),
    level: Math.max(1, Math.min(20, Math.floor(p.level || 1))),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(p.lightsLevel ?? 0))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(p.expansionLevel || 0))),
    hasLift: Boolean(p.hasLift),
    placedCars: (p.placedCars || []).slice(0, 60).map((c) => {
      const cleanCustom = sanitizeCustom(c.custom);
      return {
        instanceId: String(c.instanceId).slice(0, 64),
        carId: String(c.carId).slice(0, 64),
        floor: Math.max(1, Math.min(20, Math.floor(c.floor))),
        slot: Math.max(0, Math.min(7, Math.floor(c.slot))),
        ...(c.color ? { color: String(c.color).slice(0, 16) } : {}),
        ...(cleanCustom ? { custom: cleanCustom } : {}),
      };
    }),
  }));

  const friends = Array.from(
    new Set(
      (snapshot.friends || [])
        .map((id) => String(id || '').trim().slice(0, 128))
        .filter((id) => id.length >= 1 && id !== snapshot.ownerUid && /^[a-zA-Z0-9_-]+$/.test(id)),
    ),
  ).slice(0, 100);
  const activeCarInstanceId = snapshot.activeCarInstanceId
    ? String(snapshot.activeCarInstanceId).slice(0, 64)
    : '';
  const normalizedSnapshot = normalizeShowroomProgression({
    ...snapshot,
    unlockedCars: snapshot.unlockedCars ? [...snapshot.unlockedCars] : [],
    achievements: snapshot.achievements ? [...snapshot.achievements] : [],
  });
  const unlockedCars = (normalizedSnapshot.unlockedCars || [])
    .slice(0, 100)
    .map((id) => String(id).slice(0, 64));
  const achievements = (normalizedSnapshot.achievements || [])
    .slice(0, 50)
    .map((id) => String(id).slice(0, 64));
  const playerLevel = Math.max(1, Math.min(500, Math.floor(Number(normalizedSnapshot.playerLevel) || 1)));
  const playerXp = Math.max(0, Math.min(1000000000, Math.floor(Number(normalizedSnapshot.playerXp) || 0)));

  const payload = {
    ownerUid: snapshot.ownerUid,
    ownerName: sanitizeDisplayName(snapshot.ownerName),
    avatarColor: sanitizeHexColor(snapshot.avatarColor),
    money: Math.max(0, Math.min(1000000000000000000.0, Number(snapshot.money) || 0)),
    incomePerSec: Math.max(0, Math.min(10000000000000000.0, Number(snapshot.incomePerSec) || 0)),
    level: Math.max(1, Math.min(20, Math.floor(snapshot.level) || 1)),
    lightsLevel: Math.max(0, Math.min(3, Math.floor(snapshot.lightsLevel || 0))),
    expansionLevel: Math.max(0, Math.min(4, Math.floor(snapshot.expansionLevel || 0))),
    hasLift: Boolean(snapshot.hasLift),
    plotIndex: Math.max(0, Math.min(10000, Math.floor(snapshot.plotIndex) || 0)),
    placedCars,
    garage,
    carriedCar,
    marketListings,
    ownedProperties,
    ownedPlots,
    activeCarInstanceId,
    friends,
    unlockedCars,
    playerLevel,
    playerXp,
    achievements,
  };

  const rtdbSavePromise = saveShowroomToRtdbBackup(snapshot, options).catch(() => {});

  const payloadSig = JSON.stringify(payload);
  if (
    knownCreatedShowroomUids.has(snapshot.ownerUid) &&
    lastSavedPayloadJsonByUid.get(snapshot.ownerUid) === payloadSig
  ) {
    await rtdbSavePromise;
    return;
  }

  try {
    if (knownCreatedShowroomUids.has(snapshot.ownerUid)) {
      try {
        await updateDoc(ref, {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        lastSavedPayloadJsonByUid.set(snapshot.ownerUid, payloadSig);
        return;
      } catch (updateErr) {
        const updateCode = (updateErr as { code?: string })?.code || '';
        if (updateCode !== 'not-found') {
          throw updateErr;
        }
        knownCreatedShowroomUids.delete(snapshot.ownerUid);
      }
    }
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownCreatedShowroomUids.add(snapshot.ownerUid);
      lastSavedPayloadJsonByUid.set(snapshot.ownerUid, payloadSig);
    } else {
      const existingSnap = mapFirestoreDocToShowroomSnapshot(
        snapshot.ownerUid,
        existing.data() as Record<string, unknown>,
      );
      const existingHasProgress =
        getShowroomProgressScore(existingSnap) > 0 ||
        existingSnap.money > STARTING_MONEY ||
        (existingSnap.friends?.length || 0) > 0;
      const nextIsStarter =
        getShowroomProgressScore(normalizedSnapshot) === 0 &&
        normalizedSnapshot.money <= STARTING_MONEY &&
        friends.length === 0;
      if (!options?.allowEmptyOverwrite && existingHasProgress && nextIsStarter) {
        console.warn('Firestore Sync Guard: prevented empty overwrite of existing showroom', snapshot.ownerUid);
        return;
      }
      knownCreatedShowroomUids.add(snapshot.ownerUid);
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      lastSavedPayloadJsonByUid.set(snapshot.ownerUid, payloadSig);
    }
  } catch (error) {
    knownCreatedShowroomUids.delete(snapshot.ownerUid);
    lastSavedPayloadJsonByUid.delete(snapshot.ownerUid);
    logFirestoreWarning(error, OperationType.WRITE, showroomPath);
  } finally {
    await rtdbSavePromise;
  }
}

export async function fetchTakenPlotIndicesFromFirestore(
  excludeUid?: string,
  lobbyId = 'city-alpha',
  forceRefresh = false,
): Promise<number[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const safeLobbyId = sanitizeSafeId(lobbyId || 'city-alpha', 64);
  const cacheKey = `${excludeUid || ''}:${safeLobbyId}`;
  if (!forceRefresh && takenPlotsCache && takenPlotsCache.key === cacheKey && Date.now() - takenPlotsCache.at < 30_000) {
    return takenPlotsCache.plots;
  }

  const taken = new Set<number>();
  const myClaimedPlots = new Set<number>();
  const alignedNow = getAlignedServerNowMs();

  // 1. Read permanent plotClaims (bounded limit to conserve quota)
  try {
    const claimsSnap = await getDocs(query(collection(db, 'plotClaims'), limit(250)));
    for (const d of claimsSnap.docs) {
      const data = d.data();
      const idx = Number(data.plotIndex ?? d.id);
      if (!Number.isInteger(idx) || idx < 0) continue;
      const ownerUid = String(data.ownerUid || '');
      if (excludeUid && ownerUid === excludeUid) {
        myClaimedPlots.add(idx);
        continue;
      }
      taken.add(idx);
    }
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, 'plotClaims');
  }

  // 2. Read most recently updated showrooms
  try {
    const showroomsSnap = await getDocs(
      query(collection(db, 'showrooms'), orderBy('updatedAt', 'desc'), limit(100)),
    );
    for (const d of showroomsSnap.docs) {
      const data = d.data();
      const ownerUid = String(data.ownerUid || d.id);
      if (excludeUid && ownerUid === excludeUid) continue;
      const idx = Number(data.plotIndex);
      if (Number.isInteger(idx) && idx >= 0 && !myClaimedPlots.has(idx)) {
        taken.add(idx);
      }
      if (Array.isArray(data.ownedPlots)) {
        for (const extra of data.ownedPlots) {
          const eIdx = Number((extra as { plotIndex?: unknown })?.plotIndex);
          if (Number.isInteger(eIdx) && eIdx >= 0 && !myClaimedPlots.has(eIdx)) {
            taken.add(eIdx);
          }
        }
      }
    }
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, 'showrooms');
  }

  // 3. Read live lobby presence ordered by updatedAt desc
  try {
    const presenceSnap = await getDocs(
      query(collection(db, 'presence'), orderBy('updatedAt', 'desc'), limit(100)),
    );
    for (const d of presenceSnap.docs) {
      const data = d.data();
      if (String(data.lobbyId || '') !== safeLobbyId) continue;
      if (data.online !== true) continue;
      const updatedAt = extractMillis(data.updatedAt);
      if (updatedAt <= 0 || alignedNow - updatedAt > FIRESTORE_PRESENCE_TTL_MS) continue;
      const uid = String(data.uid || d.id);
      if (excludeUid && uid === excludeUid) continue;
      const idx = Number(data.plotIndex);
      if (Number.isInteger(idx) && idx >= 0 && !myClaimedPlots.has(idx)) {
        taken.add(idx);
      }
    }
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, 'presence');
  }

  const rtdbTaken = await fetchTakenPlotIndicesFromRtdb(excludeUid, safeLobbyId).catch(() => [] as number[]);
  for (const idx of rtdbTaken) {
    if (!myClaimedPlots.has(idx)) {
      taken.add(idx);
    }
  }

  const result = Array.from(taken);
  takenPlotsCache = { key: cacheKey, at: Date.now(), plots: result };
  return result;
}

export interface PlotClaimRecord {
  plotIndex: number;
  ownerUid: string;
}

export function subscribePlotClaimsFromFirestore(
  onClaims: (claims: PlotClaimRecord[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user) return () => {};
  const path = 'plotClaims';
  const q = query(collection(db, path), limit(450));
  return onSnapshot(
    q,
    (snap) => {
      const claims: PlotClaimRecord[] = [];
      for (const d of snap.docs) {
        const data = d.data();
        const plotIndex = Number(data.plotIndex ?? d.id);
        const ownerUid = String(data.ownerUid || '');
        if (!Number.isInteger(plotIndex) || plotIndex < 0 || !ownerUid) continue;
        claims.push({ plotIndex, ownerUid });
      }
      onClaims(claims);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, path);
    },
  );
}

export async function claimPlotInFirestore(plotIndex: number): Promise<boolean> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user) return false;
  const safePlot = Math.max(0, Math.min(10000, Math.floor(plotIndex)));
  const path = `plotClaims/${safePlot}`;
  void claimPlotInRtdb(safePlot, user.uid);
  try {
    return await runTransaction(db, async (tx) => {
      const ref = doc(db, 'plotClaims', String(safePlot));
      const snap = await tx.get(ref);
      if (snap.exists()) {
        return snap.data().ownerUid === user.uid;
      }
      tx.set(ref, {
        plotIndex: safePlot,
        ownerUid: user.uid,
        updatedAt: Date.now(),
      });
      takenPlotsCache = null;
      return true;
    });
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, path);
    return true;
  }
}

export interface FirestoreMarketplaceDoc {
  id: string;
  sellerUid: string;
  sellerName: string;
  carId: string;
  instanceId: string;
  slot: number;
  price: number;
  status: 'active' | 'sold' | 'cancelled';
  buyerUid: string;
  listedAt: number;
  updatedAt: number;
  color?: string;
  custom?: CarCustomization;
}

export function buildMarketplaceDocId(sellerUid: string, instanceId: string): string {
  return `${sanitizeSafeId(sellerUid, 48)}_${sanitizeSafeId(instanceId, 64)}`;
}

export async function syncMyMarketplaceListingsToFirestore(
  sellerUid: string,
  listings: MarketplaceListing[],
): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== sellerUid) return;

  const activeByDocId = new Map<string, MarketplaceListing>();
  for (const m of listings.slice(0, MARKETPLACE_SLOTS)) {
    activeByDocId.set(buildMarketplaceDocId(user.uid, m.instanceId), m);
  }

  const buildDocPayload = (docId: string, m: MarketplaceListing) => ({
    id: docId,
    sellerUid: user.uid,
    sellerName: sanitizeDisplayName(m.sellerName),
    carId: String(m.carId).slice(0, 64),
    instanceId: sanitizeSafeId(m.instanceId, 64),
    slot: Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(m.slot))),
    price: Math.max(1, Number(m.price) || 1),
    status: 'active' as const,
    buyerUid: '',
    listedAt: Math.max(0, Math.floor(Number(m.listedAt) || Date.now())),
    updatedAt: Date.now(),
    ...(m.color ? { color: String(m.color).slice(0, 16) } : {}),
    ...(sanitizeCustom(m.custom) ? { custom: sanitizeCustom(m.custom) } : {}),
  });

  const existingIds = new Set<string>();
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'marketplaceListings'), where('sellerUid', '==', user.uid), limit(50)),
    );
    for (const d of existingSnap.docs) {
      existingIds.add(d.id);
      const data = d.data() as Partial<FirestoreMarketplaceDoc>;
      if (data.status === 'sold') {
        // Never overwrite or delete sold docs here — let seller reconciliation settle payment & clean up
        continue;
      }
      const active = activeByDocId.get(d.id);
      if (!active) {
        if (data.status === 'active') {
          try {
            await updateDoc(d.ref, {
              status: 'cancelled',
              price: Math.max(1, Number(data.price) || 1),
              updatedAt: Date.now(),
            });
          } catch (error) {
            logFirestoreWarning(error, OperationType.UPDATE, `marketplaceListings/${d.id}`);
          }
        }
        continue;
      }

      const desiredPrice = Math.max(1, Number(active.price) || 1);
      const desiredSlot = Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(active.slot)));
      if (data.status !== 'active' || Number(data.slot) !== desiredSlot) {
        try {
          await deleteDoc(d.ref);
          await setDoc(d.ref, buildDocPayload(d.id, active));
        } catch (error) {
          logFirestoreWarning(error, OperationType.WRITE, `marketplaceListings/${d.id}`);
        }
      } else if (Number(data.price) !== desiredPrice) {
        try {
          await updateDoc(d.ref, {
            status: 'active',
            price: desiredPrice,
            updatedAt: Date.now(),
          });
        } catch (error) {
          logFirestoreWarning(error, OperationType.UPDATE, `marketplaceListings/${d.id}`);
        }
      }
    }
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, 'marketplaceListings');
  }

  for (const [docId, m] of activeByDocId.entries()) {
    if (existingIds.has(docId)) continue;
    const ref = doc(db, 'marketplaceListings', docId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, buildDocPayload(docId, m));
      } else {
        const data = snap.data() as Partial<FirestoreMarketplaceDoc>;
        if (data.status === 'sold') {
          continue;
        }
        if (data.sellerUid === user.uid) {
          const desiredPrice = Math.max(1, Number(m.price) || 1);
          const desiredSlot = Math.max(0, Math.min(MARKETPLACE_SLOTS - 1, Math.floor(m.slot)));
          if (data.status !== 'active' || Number(data.slot) !== desiredSlot) {
            await deleteDoc(ref);
            await setDoc(ref, buildDocPayload(docId, m));
          } else if (Number(data.price) !== desiredPrice) {
            await updateDoc(ref, { status: 'active', price: desiredPrice, updatedAt: Date.now() });
          }
        }
      }
    } catch (error) {
      logFirestoreWarning(error, OperationType.WRITE, `marketplaceListings/${docId}`);
    }
  }
}

export async function buyListingTransactionInFirestore(
  instanceOrListingId: string,
  sellerUid?: string,
): Promise<{ ok: boolean; doc?: FirestoreMarketplaceDoc; reason?: string }> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user) return { ok: false, reason: 'Unauthenticated' };
  const candidateIds: string[] = [];
  if (sellerUid) {
    candidateIds.push(buildMarketplaceDocId(sellerUid, instanceOrListingId));
  }
  const legacyId = sanitizeSafeId(instanceOrListingId, 64);
  if (!candidateIds.includes(legacyId)) {
    candidateIds.push(legacyId);
  }

  for (const docId of candidateIds) {
    const path = `marketplaceListings/${docId}`;
    try {
      const result = await runTransaction(db, async (tx) => {
        const ref = doc(db, 'marketplaceListings', docId);
        const snap = await tx.get(ref);
        if (!snap.exists()) return { ok: false, reason: 'Listing not found', notFound: true as const };
        const data = snap.data() as FirestoreMarketplaceDoc;
        if (data.sellerUid === user.uid) return { ok: false, reason: 'Cannot buy own listing' };
        if (data.status !== 'active') return { ok: false, reason: 'Already sold' };
        tx.update(ref, {
          status: 'sold',
          buyerUid: user.uid,
          updatedAt: Date.now(),
        });
        return { ok: true, doc: data };
      });
      if ((result as { notFound?: boolean }).notFound && docId !== candidateIds[candidateIds.length - 1]) {
        continue;
      }
      return { ok: result.ok, doc: result.doc, reason: result.reason };
    } catch (error) {
      logFirestoreWarning(error, OperationType.WRITE, path);
      return { ok: false, reason: 'Transaction conflict' };
    }
  }
  return { ok: false, reason: 'Listing not found' };
}

export function subscribeSoldMarketplaceListingsForSeller(
  sellerUid: string,
  onSoldDocs: (docs: FirestoreMarketplaceDoc[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !sellerUid || user.uid !== sellerUid) return () => {};
  const path = 'marketplaceListings';
  const q = query(collection(db, path), where('sellerUid', '==', sellerUid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const sold: FirestoreMarketplaceDoc[] = [];
      for (const d of snap.docs) {
        const data = d.data() as FirestoreMarketplaceDoc;
        if (data.status === 'sold' && data.buyerUid) {
          sold.push({ ...data, id: data.id || d.id });
        }
      }
      if (sold.length > 0) {
        onSoldDocs(sold);
      }
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, path);
    },
  );
}

export async function deleteMarketplaceListingDocInFirestore(docId: string): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || !docId) return;
  const cleanId = sanitizeSafeId(docId, 128);
  const path = `marketplaceListings/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'marketplaceListings', cleanId));
  } catch (error) {
    logFirestoreWarning(error, OperationType.DELETE, path);
  }
}

const TX_KIND_TO_TYPE: Record<TransactionRecord['kind'], string> = {
  car_buy: 'car:buy',
  car_sell: 'car:sell',
  car_level_upgrade: 'car:upgradeLevel',
  car_tune: 'car:customize',
  showroom_upgrade: 'showroom:upgrade',
  property_buy: 'property:buy',
  market_buy: 'market:buy',
  market_sell: 'market:sell',
  land_buy: 'land:buy',
  land_build: 'land:build',
};

export async function recordTransactionInFirestore(tx: TransactionRecord): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== tx.uid) return;
  const txId = sanitizeSafeId(tx.id, 64);
  const path = `showrooms/${tx.uid}/transactions/${txId}`;
  try {
    await setDoc(doc(db, 'showrooms', tx.uid, 'transactions', txId), {
      id: txId,
      uid: user.uid,
      type: TX_KIND_TO_TYPE[tx.kind] || 'car:buy',
      amount: Math.max(0, Math.min(1000000000000000000.0, Number(tx.amount) || 0)),
      balanceAfter: Math.max(0, Math.min(1000000000000000000.0, Number(tx.balanceAfter) || 0)),
      ...(tx.itemId ? { itemId: String(tx.itemId).slice(0, 64) } : {}),
      ...(tx.itemName ? { itemName: String(tx.itemName).slice(0, 80) } : {}),
      timestamp: Math.max(0, Math.floor(Number(tx.timestamp) || Date.now())),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreWarning(error, OperationType.CREATE, path);
  }
}

const sentLobbyMessageKeys = new Set<string>();
const sentDirectMessageKeys = new Set<string>();

function rememberSentKey(set: Set<string>, key: string): boolean {
  if (set.has(key)) return false;
  if (set.size > 300) set.clear();
  set.add(key);
  return true;
}

export async function sendChatToFirestore(lobbyId: string, msg: ChatMessage): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== msg.uid) return;
  const safeLobbyId = sanitizeSafeId(lobbyId, 64);
  const safeMsgId = sanitizeSafeId(msg.id, 64);
  const cleanText = String(msg.text || '').trim().slice(0, 200);
  if (!cleanText) return;
  const dedupeKey = `${safeLobbyId}:${safeMsgId}`;
  if (!rememberSentKey(sentLobbyMessageKeys, dedupeKey)) return;
  const path = `lobbies/${safeLobbyId}/messages/${safeMsgId}`;
  try {
    await setDoc(doc(db, 'lobbies', safeLobbyId, 'messages', safeMsgId), {
      id: safeMsgId,
      lobbyId: safeLobbyId,
      uid: user.uid,
      name: sanitizeDisplayName(msg.name),
      color: sanitizeHexColor(msg.color),
      text: cleanText,
      timestamp: Math.max(0, Math.floor(Number(msg.timestamp) || Date.now())),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreWarning(error, OperationType.CREATE, path);
  }
}

export function subscribeLobbyChatFromFirestore(
  lobbyId: string,
  onMessages: (messages: ChatMessage[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !lobbyId) return () => {};
  const safeLobbyId = sanitizeSafeId(lobbyId, 64);
  const path = `lobbies/${safeLobbyId}/messages`;
  const q = query(collection(db, 'lobbies', safeLobbyId, 'messages'), orderBy('timestamp', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items: ChatMessage[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            uid: String(data.uid || ''),
            name: sanitizeDisplayName(data.name),
            color: sanitizeHexColor(data.color),
            text: String(data.text || '').slice(0, 200),
            timestamp: Math.max(0, Number(data.timestamp) || 0),
          };
        })
        .reverse();
      onMessages(items);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, path);
    },
  );
}

export async function sendDirectMessageToFirestore(msg: DirectMessage): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== msg.fromUid) return;
  const safeToUid = sanitizeSafeId(msg.toUid, 128);
  if (!safeToUid || safeToUid === user.uid) return;
  const convId = getConversationId(user.uid, safeToUid);
  const safeMsgId = sanitizeSafeId(msg.id, 64);
  const cleanText = String(msg.text || '').trim().slice(0, 200);
  if (!cleanText) return;
  const dedupeKey = `${convId}:${safeMsgId}`;
  if (!rememberSentKey(sentDirectMessageKeys, dedupeKey)) return;
  const path = `conversations/${convId}/messages/${safeMsgId}`;
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', safeMsgId), {
      id: safeMsgId,
      conversationId: convId,
      fromUid: user.uid,
      toUid: safeToUid,
      senderName: sanitizeDisplayName(msg.senderName),
      senderColor: sanitizeHexColor(msg.senderColor),
      text: cleanText,
      timestamp: Math.max(0, Math.floor(Number(msg.timestamp) || Date.now())),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreWarning(error, OperationType.CREATE, path);
  }
}

export function subscribeDirectConversationFromFirestore(
  selfUid: string,
  peerUid: string,
  onMessages: (messages: DirectMessage[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !selfUid || !peerUid || user.uid !== selfUid || selfUid === peerUid) return () => {};
  const convId = getConversationId(selfUid, peerUid);
  const path = `conversations/${convId}/messages`;
  const q = query(collection(db, 'conversations', convId, 'messages'), orderBy('timestamp', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const items: DirectMessage[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            conversationId: String(data.conversationId || convId),
            fromUid: String(data.fromUid || ''),
            toUid: String(data.toUid || ''),
            senderName: sanitizeDisplayName(data.senderName),
            senderColor: sanitizeHexColor(data.senderColor),
            text: String(data.text || '').slice(0, 200),
            timestamp: Math.max(0, Number(data.timestamp) || 0),
          };
        })
        .reverse();
      onMessages(items);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, path);
    },
  );
}

function mapDocToPublicShowroom(id: string, data: Record<string, unknown>): PublicShowroomSummary {
  return deduplicatePublicShowroomSummary({
    ownerUid: String(data.ownerUid || id),
    ownerName: String(data.ownerName || 'Tycoon'),
    avatarColor: String(data.avatarColor || '#38bdf8'),
    level: Number(data.level || 1),
    playerLevel: Number(data.playerLevel || 1),
    lightsLevel: Number(data.lightsLevel || 0),
    expansionLevel: Number(data.expansionLevel || 0),
    hasLift: Boolean(data.hasLift),
    plotIndex: Number(data.plotIndex || 0),
    incomePerSec: Number(data.incomePerSec || 0),
    money: Number(data.money || 0),
    placedCars: Array.isArray(data.placedCars) ? (data.placedCars as PublicShowroomSummary['placedCars']) : [],
    marketListings: Array.isArray(data.marketListings)
      ? (data.marketListings as PublicShowroomSummary['marketListings'])
      : [],
    ownedProperties: Array.isArray(data.ownedProperties) ? (data.ownedProperties as string[]) : [],
    ownedPlots: Array.isArray(data.ownedPlots) ? (data.ownedPlots as ExtraShowroomPlot[]) : [],
    updatedAt: extractMillis(data.updatedAt),
  });
}

export function subscribeAllShowroomsFromFirestore(
  onShowrooms: (summaries: PublicShowroomSummary[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user) return () => {};
  const path = 'showrooms';
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const summaries = snap.docs.map((d) => mapDocToPublicShowroom(d.id, d.data()));
      onShowrooms(summaries);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, path);
    },
  );
}

export async function fetchAllShowroomsOnce(): Promise<PublicShowroomSummary[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = 'showrooms';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToPublicShowroom(d.id, d.data()));
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, path);
    return [];
  }
}

export async function fetchShowroomSummariesFromFirestore(): Promise<PublicShowroomSummary[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = 'showrooms';
  try {
    const q = query(collection(db, path), orderBy('money', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToPublicShowroom(d.id, d.data()));
  } catch (error) {
    logFirestoreWarning(error, OperationType.LIST, path);
    return [];
  }
}

export async function sendFriendRequestInFirestore(
  fromUser: { uid: string; name: string; avatarColor: string },
  toUser: { uid: string; name: string; avatarColor: string },
): Promise<{ ok: boolean; error?: string }> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== fromUser.uid) {
    return { ok: false, error: 'Sign in with a valid account first.' };
  }
  const safeFrom = sanitizeSafeId(fromUser.uid, 128);
  const safeTo = sanitizeSafeId(toUser.uid, 128);
  if (!safeTo || safeTo === safeFrom) return { ok: false, error: 'Invalid player.' };
  const requestId = `${safeFrom}__${safeTo}`;
  const reverseRequestId = `${safeTo}__${safeFrom}`;
  const pairId = getConversationId(safeFrom, safeTo);
  const path = `friendRequests/${requestId}`;
  try {
    const [friendSnap, reverseSnap, snap] = await Promise.all([
      getDoc(doc(db, 'friendships', pairId)).catch(() => null),
      getDoc(doc(db, 'friendRequests', reverseRequestId)).catch(() => null),
      getDoc(doc(db, 'friendRequests', requestId)),
    ]);
    if (friendSnap && friendSnap.exists()) {
      return { ok: false, error: 'Already friends!' };
    }
    if (reverseSnap && reverseSnap.exists() && (reverseSnap.data() as Record<string, unknown>).status === 'pending') {
      return { ok: false, error: `${sanitizeDisplayName(toUser.name)} already sent you a friend request — check your Requests tab!` };
    }
    const ref = doc(db, 'friendRequests', requestId);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: requestId,
        fromUid: safeFrom,
        fromName: sanitizeDisplayName(fromUser.name),
        fromColor: sanitizeHexColor(fromUser.avatarColor),
        toUid: safeTo,
        toName: sanitizeDisplayName(toUser.name),
        toColor: sanitizeHexColor(toUser.avatarColor),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() as Record<string, unknown>;
      if (existing.status === 'pending') {
        return { ok: false, error: 'Friend request already sent!' };
      } else if (existing.status === 'rejected') {
        await updateDoc(ref, {
          status: 'pending',
          fromName: sanitizeDisplayName(fromUser.name),
          fromColor: sanitizeHexColor(fromUser.avatarColor),
          updatedAt: serverTimestamp(),
        });
      } else {
        // Stale accepted request left over from a prior removed friendship — recreate cleanly as pending
        await deleteDoc(ref).catch(() => {});
        await setDoc(ref, {
          id: requestId,
          fromUid: safeFrom,
          fromName: sanitizeDisplayName(fromUser.name),
          fromColor: sanitizeHexColor(fromUser.avatarColor),
          toUid: safeTo,
          toName: sanitizeDisplayName(toUser.name),
          toColor: sanitizeHexColor(toUser.avatarColor),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    return { ok: true };
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, path);
    return { ok: false, error: 'Could not send friend request.' };
  }
}

export async function respondFriendRequestInFirestore(params: {
  fromUid: string;
  fromName: string;
  fromColor: string;
  toUid: string;
  toName: string;
  toColor: string;
  accept: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== params.toUid) {
    return { ok: false, error: 'Unauthenticated.' };
  }
  const safeFrom = sanitizeSafeId(params.fromUid, 128);
  const safeTo = sanitizeSafeId(params.toUid, 128);
  if (!safeFrom || safeFrom === safeTo) return { ok: false, error: 'Invalid request.' };
  const requestId = `${safeFrom}__${safeTo}`;
  const pairId = getConversationId(safeFrom, safeTo);
  const [userA, userB] = safeFrom <= safeTo ? [safeFrom, safeTo] : [safeTo, safeFrom];
  const aIsFrom = userA === safeFrom;

  const runRespondTx = async () => {
    let missing = false;
    await runTransaction(db, async (tx) => {
      const reqRef = doc(db, 'friendRequests', requestId);
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        missing = true;
        return;
      }
      const friendRef = doc(db, 'friendships', pairId);
      const friendSnap = params.accept ? await tx.get(friendRef) : null;

      const reqData = reqSnap.data() as Record<string, unknown>;
      const reqStatus = reqData.status;
      const resolvedFromName =
        params.fromName && params.fromName !== 'Tycoon'
          ? params.fromName
          : typeof reqData.fromName === 'string' && reqData.fromName
            ? reqData.fromName
            : params.fromName;
      const resolvedFromColor =
        params.fromColor || (typeof reqData.fromColor === 'string' ? reqData.fromColor : '#38bdf8');

      if (reqStatus === 'pending') {
        tx.update(reqRef, {
          status: params.accept ? 'accepted' : 'rejected',
          updatedAt: serverTimestamp(),
        });
      }

      if (params.accept && friendSnap && !friendSnap.exists() && (reqStatus === 'pending' || reqStatus === 'accepted')) {
        const userAName = sanitizeDisplayName(aIsFrom ? resolvedFromName : params.toName);
        const userAColor = sanitizeHexColor(aIsFrom ? resolvedFromColor : params.toColor);
        const userBName = sanitizeDisplayName(aIsFrom ? params.toName : resolvedFromName);
        const userBColor = sanitizeHexColor(aIsFrom ? params.toColor : resolvedFromColor);
        tx.set(friendRef, {
          id: pairId,
          uids: [userA, userB],
          userA,
          userAName,
          userAColor,
          userB,
          userBName,
          userBColor,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    return missing;
  };

  try {
    const missing = await runRespondTx();
    if (missing) {
      // Brief retry in case WebSocket alert arrived before Firestore write settled
      await new Promise((r) => setTimeout(r, 400));
      await runRespondTx();
    }
    return { ok: true };
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, `friendRequests/${requestId}`);
    return { ok: false, error: 'Could not update friend request.' };
  }
}

export async function removeFriendshipInFirestore(selfUid: string, peerUid: string): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== selfUid) return;
  const safeSelf = sanitizeSafeId(selfUid, 128);
  const safePeer = sanitizeSafeId(peerUid, 128);
  if (!safeSelf || !safePeer || safeSelf === safePeer) return;
  const pairId = getConversationId(safeSelf, safePeer);
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
  } catch (error) {
    logFirestoreWarning(error, OperationType.DELETE, `friendships/${pairId}`);
  }
  for (const reqId of [`${safeSelf}__${safePeer}`, `${safePeer}__${safeSelf}`]) {
    try {
      const ref = doc(db, 'friendRequests', reqId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await deleteDoc(ref);
      }
    } catch {
      // Ignore missing or already-deleted request docs
    }
  }
}

export function subscribeIncomingFriendRequestsFromFirestore(
  selfUid: string,
  onRequests: (requests: FriendRequest[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !selfUid || user.uid !== selfUid) return () => {};
  const q = query(collection(db, 'friendRequests'), where('toUid', '==', selfUid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: FriendRequest[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        if (data.status !== 'pending') continue;
        list.push({
          fromUid: String(data.fromUid || ''),
          fromName: sanitizeDisplayName(typeof data.fromName === 'string' ? data.fromName : undefined),
          fromColor: sanitizeHexColor(typeof data.fromColor === 'string' ? data.fromColor : undefined),
          sentAt: extractMillis(data.updatedAt) || extractMillis(data.createdAt) || Date.now(),
        });
      }
      list.sort((a, b) => b.sentAt - a.sentAt);
      onRequests(list);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, 'friendRequests');
    },
  );
}

export function subscribeOutgoingFriendRequestsFromFirestore(
  selfUid: string,
  onRequests: (requests: OutgoingFriendRequest[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !selfUid || user.uid !== selfUid) return () => {};
  const q = query(collection(db, 'friendRequests'), where('fromUid', '==', selfUid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: OutgoingFriendRequest[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const status = data.status;
        if (status !== 'pending' && status !== 'accepted' && status !== 'rejected') continue;
        list.push({
          toUid: String(data.toUid || ''),
          toName: sanitizeDisplayName(typeof data.toName === 'string' ? data.toName : undefined),
          toColor: sanitizeHexColor(typeof data.toColor === 'string' ? data.toColor : undefined),
          status,
          sentAt: extractMillis(data.updatedAt) || extractMillis(data.createdAt) || Date.now(),
        });
      }
      onRequests(list);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, 'friendRequests');
    },
  );
}

export function subscribeFriendshipsFromFirestore(
  selfUid: string,
  onFriendships: (friends: FriendEntry[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !selfUid || user.uid !== selfUid) return () => {};
  const q = query(collection(db, 'friendships'), where('uids', 'array-contains', selfUid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: FriendEntry[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const userA = String(data.userA || '');
        const userB = String(data.userB || '');
        if (!userA || !userB) continue;
        const peerIsB = userA === selfUid;
        const peerUid = peerIsB ? userB : userA;
        const peerName = sanitizeDisplayName(
          typeof (peerIsB ? data.userBName : data.userAName) === 'string'
            ? String(peerIsB ? data.userBName : data.userAName)
            : undefined,
        );
        const peerColor = sanitizeHexColor(
          typeof (peerIsB ? data.userBColor : data.userAColor) === 'string'
            ? String(peerIsB ? data.userBColor : data.userAColor)
            : undefined,
        );
        list.push({
          uid: peerUid,
          name: peerName,
          avatarColor: peerColor,
          online: false,
        });
      }
      onFriendships(list);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, 'friendships');
    },
  );
}

export async function upsertVoiceSessionInFirestore(params: {
  uid: string;
  name: string;
  avatarColor: string;
  channel: VoiceChannelMode;
  lobbyId: string;
  muted: boolean;
  speaking: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== params.uid) return;
  const path = `voiceSessions/${user.uid}`;
  try {
    await setDoc(doc(db, 'voiceSessions', user.uid), {
      uid: user.uid,
      name: sanitizeDisplayName(params.name),
      avatarColor: sanitizeHexColor(params.avatarColor),
      channel: params.channel,
      lobbyId: sanitizeSafeId(params.lobbyId || 'city-alpha', 64),
      muted: Boolean(params.muted),
      speaking: Boolean(params.speaking),
      active: params.channel !== 'none',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreWarning(error, OperationType.WRITE, path);
  }
}

export function subscribeVoiceSessionsFromFirestore(
  onSessions: (sessions: VoicePeerInfo[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user) return () => {};
  const q = query(collection(db, 'voiceSessions'), orderBy('updatedAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const alignedNow = getAlignedServerNowMs();
      const sessions: VoicePeerInfo[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        if (data.active !== true) continue;
        if (data.channel !== 'friends' && data.channel !== 'world') continue;
        const ts = extractMillis(data.updatedAt) || (d.metadata.hasPendingWrites ? alignedNow : 0);
        if (ts > 0 && alignedNow - ts > FIRESTORE_PRESENCE_TTL_MS) continue;
        sessions.push({
          uid: String(data.uid || d.id),
          name: sanitizeDisplayName(typeof data.name === 'string' ? data.name : undefined),
          avatarColor: sanitizeHexColor(typeof data.avatarColor === 'string' ? data.avatarColor : undefined),
          channel: data.channel,
          muted: Boolean(data.muted),
          speaking: Boolean(data.speaking),
          lobbyId: typeof data.lobbyId === 'string' ? data.lobbyId : undefined,
        });
      }
      onSessions(sessions);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, 'voiceSessions');
    },
  );
}

export async function sendVoiceSignalToFirestore(params: {
  id: string;
  fromUid: string;
  toUid: string;
  channel: 'friends' | 'world';
  kind: VoiceSignalKind;
  payload: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user || user.uid !== params.fromUid) return;
  const safeId = sanitizeSafeId(params.id, 128);
  const safeTo = sanitizeSafeId(params.toUid, 128);
  if (!safeTo || safeTo === user.uid) return;
  const path = `voiceSignals/${safeId}`;
  try {
    await setDoc(doc(db, 'voiceSignals', safeId), {
      id: safeId,
      fromUid: user.uid,
      toUid: safeTo,
      channel: params.channel,
      kind: params.kind,
      payload: String(params.payload || '').slice(0, 16384),
      timestamp: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    logFirestoreWarning(error, OperationType.CREATE, path);
  }
}

export interface FirestoreVoiceSignal {
  id: string;
  fromUid: string;
  toUid: string;
  channel: 'friends' | 'world';
  kind: VoiceSignalKind;
  payload: string;
  timestamp: number;
}

export function subscribeVoiceSignalsFromFirestore(
  selfUid: string,
  onSignals: (signals: FirestoreVoiceSignal[]) => void,
): () => void {
  const user = auth.currentUser;
  if (!user || !selfUid || user.uid !== selfUid) return () => {};
  const q = query(collection(db, 'voiceSignals'), where('toUid', '==', selfUid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const signals: FirestoreVoiceSignal[] = [];
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const channel = data.channel;
        const kind = data.kind;
        if (channel !== 'friends' && channel !== 'world') continue;
        if (kind !== 'offer' && kind !== 'answer' && kind !== 'ice' && kind !== 'bye') continue;
        const ts = Math.max(0, Number(data.timestamp) || 0);
        if (ts > 0 && now - ts > 45_000) {
          deleteDoc(d.ref).catch(() => {});
          continue;
        }
        signals.push({
          id: String(data.id || d.id),
          fromUid: String(data.fromUid || ''),
          toUid: String(data.toUid || ''),
          channel,
          kind,
          payload: String(data.payload || ''),
          timestamp: ts,
        });
      }
      signals.sort((a, b) => a.timestamp - b.timestamp);
      onSignals(signals);
    },
    (error) => {
      logFirestoreWarning(error, OperationType.LIST, 'voiceSignals');
    },
  );
}

export async function deleteVoiceSignalInFirestore(signalId: string): Promise<void> {
  const user = auth.currentUser;
  if (!canAccountWriteToFirestore(user) || !user) return;
  const safeId = sanitizeSafeId(signalId, 128);
  try {
    await deleteDoc(doc(db, 'voiceSignals', safeId));
  } catch {
    // Ignore already consumed signals
  }
}

