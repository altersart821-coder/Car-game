import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  ArrowUp,
  ArrowUpCircle,
  Building2,
  Hand,
  Home,
  MapPin,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Navigation,
  PackageCheck,
  Pencil,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  User as UserIcon,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import { CarUpgradeModal } from './components/CarUpgradeModal.tsx';
import { ChatHudDrawer, type ChatPeerOption } from './components/ChatHudDrawer.tsx';
import { DealershipModal } from './components/DealershipModal.tsx';
import { DrivingControls } from './components/DrivingControls.tsx';
import { InGameKeyboard } from './components/InGameKeyboard.tsx';
import { LandPlotsModal } from './components/LandPlotsModal.tsx';
import { MarketplaceModal } from './components/MarketplaceModal.tsx';
import { Minimap } from './components/Minimap.tsx';
import { ModalCloseButton } from './components/ModalCloseButton.tsx';
import { ProfileModal } from './components/ProfileModal.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { ShowroomModal } from './components/ShowroomModal.tsx';
import { ShowroomUpgradeModal } from './components/ShowroomUpgradeModal.tsx';
import { SocialPanel, type SocialTabMode } from './components/SocialPanel.tsx';
import { TouchJoystick } from './components/TouchJoystick.tsx';
import { TuningModal } from './components/TuningModal.tsx';
import { VoiceChatPanel } from './components/VoiceChatPanel.tsx';
import {
  CityEngine,
  type ActiveZoneInfo,
  type EngineTelemetry,
  type ProximityInfo,
  type TimePreset,
} from './game/CityEngine.ts';
import { sfx } from './game/sound.ts';
import {
  auth,
  isEmbeddedIframe,
  logOut,
  resolveGoogleRedirectResult,
  signInWithGoogle,
  testConnection,
  type AppAuthUser,
} from './lib/firebase.ts';
import { resolveApiUrl, resolveWsUrl } from './lib/runtimeEndpoints.ts';
import {
  buyListingTransactionInFirestore,
  claimPlotInFirestore,
  deleteMarketplaceListingDocInFirestore,
  deleteVoiceSignalInFirestore,
  ensureUserProfile,
  fetchAllShowroomsOnce,
  fetchOnlineLobbyPresenceOnce,
  fetchTakenPlotIndicesFromFirestore,
  FIRESTORE_PRESENCE_TTL_MS,
  getAlignedServerNowMs,
  loadShowroomFromFirestoreWithStatus,
  loadUserSettingsFromFirestore,
  recordTransactionInFirestore,
  removeFriendshipInFirestore,
  respondFriendRequestInFirestore,
  sanitizeUserSettingsForFirestore,
  saveShowroomToFirestore,
  saveUserSettingsToFirestore,
  sendChatToFirestore,
  sendDirectMessageToFirestore,
  sendFriendRequestInFirestore,
  sendVoiceSignalToFirestore,
  setFallbackServerClockOffset,
  setPresenceInFirestore,
  subscribeAllShowroomsFromFirestore,
  subscribeDirectConversationFromFirestore,
  subscribeFriendshipsFromFirestore,
  subscribeIncomingFriendRequestsFromFirestore,
  subscribeLobbyChatFromFirestore,
  subscribeLobbyPresenceFromFirestore,
  subscribeOutgoingFriendRequestsFromFirestore,
  subscribePlotClaimsFromFirestore,
  subscribeSoldMarketplaceListingsForSeller,
  subscribeVoiceSessionsFromFirestore,
  subscribeVoiceSignalsFromFirestore,
  syncMyMarketplaceListingsToFirestore,
  upsertVoiceSessionInFirestore,
  type FirestoreMarketplaceDoc,
  type LoadShowroomResult,
  type PlotClaimRecord,
} from './lib/firestoreSync.ts';
import {
  buyListingTransactionInRtdb,
  clearRtdbLiveSessionImmediate,
  deleteRtdbSoldListingDoc,
  fetchRtdbLobbyPresenceOnce,
  fetchRtdbLobbyShowroomsOnce,
  getRtdbAlignedNowMs,
  pushRtdbLiveShowroom,
  pushRtdbPresence,
  registerRtdbLiveSession,
  removeFriendshipInRtdb,
  respondFriendRequestInRtdb,
  saveShowroomToRtdbBackup,
  sendChatToRtdb,
  sendFriendRequestInRtdb,
  subscribeRtdbFriendships,
  subscribeRtdbIncomingFriendRequests,
  subscribeRtdbLobbyChat,
  subscribeRtdbLobbyPresence,
  subscribeRtdbLobbyShowrooms,
  subscribeRtdbOutgoingFriendRequests,
  subscribeRtdbSoldListingsForSeller,
  syncMyMarketplaceListingsToRtdb,
  type RtdbMarketplaceDoc,
  type RtdbPresenceRecord,
} from './lib/rtdbSync.ts';
import { VoiceChatManager } from './lib/voiceManager.ts';
import { CAR_BY_ID, CAR_CATALOG } from './shared/carCatalog.ts';
import { formatShowroomFloorLabel, getElevatorFloorOptions, getPlot } from './shared/cityLayout.ts';
import { LAND_PLOT_BY_INDEX, PURCHASABLE_LAND_PLOTS, PROPERTY_BY_ID } from './shared/properties.ts';
import { fetchUserIdTokenWithRetry } from './shared/authToken.ts';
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
  evaluateAchievements,
  getFloorCarsAndEarnings,
  getShowroomProgressScore,
  isPeerEligibleForVoiceChannel,
  mergeLobbyPresences,
  mergePublicShowrooms,
} from './shared/showroomLogic.ts';
import {
  DEFAULT_PLAYER_SETTINGS,
  formatMoney,
  getCarLevel,
  getConversationId,
  getEffectiveCarIncome,
  getSlotsPerFloorForLevel,
  GLOBAL_RESTOCK_INTERVAL_MS,
  MARKETPLACE_MIN_CAR_LEVEL,
  STARTING_MONEY,
  type ChatMessage,
  type DirectMessage,
  type FriendEntry,
  type FriendRequest,
  type GraphicsQuality,
  type LeaderboardEntry,
  type LobbyInfo,
  type MarketplaceListing,
  type OutgoingFriendRequest,
  type PlayerPresence,
  type PlayerSettings,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
  type StockItem,
  type VoiceChannelMode,
  type VoicePeerInfo,
  type WeatherMode,
  type WsClientMessage,
  type WsServerMessage,
} from './shared/types.ts';

type ActiveModalType =
  | 'none'
  | 'dealership'
  | 'showroom'
  | 'showroomUpgrade'
  | 'carUpgrade'
  | 'marketplace'
  | 'landPlots'
  | 'tuning'
  | 'profile'
  | 'settings'
  | SocialTabMode;

function toSelfPublicSummary(s: ShowroomSnapshot): PublicShowroomSummary {
  return deduplicatePublicShowroomSummary({
    ownerUid: s.ownerUid,
    ownerName: s.ownerName,
    avatarColor: s.avatarColor,
    level: s.level,
    playerLevel: s.playerLevel || 1,
    lightsLevel: s.lightsLevel || 0,
    expansionLevel: s.expansionLevel || 0,
    hasLift: Boolean(s.hasLift),
    plotIndex: s.plotIndex,
    incomePerSec: s.incomePerSec,
    money: s.money,
    placedCars: s.placedCars,
    marketListings: s.marketListings || [],
    ownedProperties: s.ownedProperties,
    ownedPlots: s.ownedPlots || [],
    updatedAt: s.updatedAt || Date.now(),
  });
}

const PLAYER_SETTINGS_STORAGE_KEY = 'apex_player_settings_v1';

function readStoredNumber(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function readStoredPlayerSettings(): PlayerSettings {
  try {
    const raw = localStorage.getItem(PLAYER_SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerSettings>;
      return sanitizeUserSettingsForFirestore(parsed);
    }
  } catch {
    // ignore storage errors
  }
  return sanitizeUserSettingsForFirestore({
    ...DEFAULT_PLAYER_SETTINGS,
    cameraSensitivity: readStoredNumber('apex_cam_sens_v2', DEFAULT_PLAYER_SETTINGS.cameraSensitivity),
    autoOrbitSpeed: readStoredNumber('apex_cam_orbit_v3', DEFAULT_PLAYER_SETTINGS.autoOrbitSpeed),
  });
}

function makeClientTxId(): string {
  return `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function withTimeoutFallback<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      () => {
        window.clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<CityEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const lastFirestoreSaveRef = useRef(0);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<AppAuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [needsNewTabForAuth, setNeedsNewTabForAuth] = useState(false);
  const [enterTimedOut, setEnterTimedOut] = useState(false);
  const [wsRetryNonce, setWsRetryNonce] = useState(0);
  const [fsResyncNonce, setFsResyncNonce] = useState(0);
  const [isRefreshingSync, setIsRefreshingSync] = useState(false);

  const [worldReady, setWorldReady] = useState(false);
  const [currentLobbyId, setCurrentLobbyId] = useState('city-alpha');
  const [lobbies, setLobbies] = useState<LobbyInfo[]>([]);
  const [self, setSelf] = useState<ShowroomSnapshot | null>(null);
  const [friendsStatus, setFriendsStatus] = useState<FriendEntry[]>([]);
  const [stockByCarId, setStockByCarId] = useState<Record<string, StockItem>>({});
  const [nextGlobalRestockAt, setNextGlobalRestockAt] = useState(() => Date.now() + GLOBAL_RESTOCK_INTERVAL_MS);
  const [serverClockOffset, setServerClockOffset] = useState(0);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [zone, setZone] = useState<ActiveZoneInfo>({ kind: 'city', localFloor: 1 });
  const [proximity, setProximity] = useState<ProximityInfo>({
    nearCar: null,
    nearEmptySlot: null,
    nearOutdoorPodium: null,
    nearPlayer: null,
  });
  const [telemetry, setTelemetry] = useState<EngineTelemetry>({
    speedKmh: 0,
    nitro: 100,
    isDriving: false,
    activeCarName: 'Compact Hatch',
    fps: 60,
    x: 0,
    z: 12,
    rotY: 0,
    hourOfDay: 12.6,
    weather: 'clear',
    radarPlayers: [],
  });

  const [activeModal, setActiveModal] = useState<ActiveModalType>('none');
  const [managePlotIndex, setManagePlotIndex] = useState<number | null>(null);
  const [showroomInitialSlot, setShowroomInitialSlot] = useState<{ floor: number; slot: number } | null>(null);
  const [upgradeFocusInstanceId, setUpgradeFocusInstanceId] = useState<string | null>(null);
  const [tuningFocusInstanceId, setTuningFocusInstanceId] = useState<string | null>(null);
  const [pricingPanelState, setPricingPanelState] = useState<{
    mode: 'select' | 'setPrice';
    slot: number;
    instanceId: string;
  } | null>(null);
  const [pricingAskPrice, setPricingAskPrice] = useState<string>('1000');
  const [insufficientMoneyAlert, setInsufficientMoneyAlert] = useState(false);
  const [allShowrooms, setAllShowrooms] = useState<PublicShowroomSummary[]>([]);
  const [fsPlotClaims, setFsPlotClaims] = useState<PlotClaimRecord[]>([]);
  const [fsShowroomsSnapshot, setFsShowroomsSnapshot] = useState<PublicShowroomSummary[]>([]);
  const [livePeers, setLivePeers] = useState<{ uid: string; name: string; avatarColor: string }[]>([]);
  const [fsIncomingRequests, setFsIncomingRequests] = useState<FriendRequest[]>([]);
  const [fsOutgoingRequests, setFsOutgoingRequests] = useState<OutgoingFriendRequest[]>([]);
  const [fsFriendships, setFsFriendships] = useState<FriendEntry[]>([]);
  const [plotSelectorOpen, setPlotSelectorOpen] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [voiceChannel, setVoiceChannel] = useState<VoiceChannelMode>('none');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceLocalSpeaking, setVoiceLocalSpeaking] = useState(false);
  const [voiceMicError, setVoiceMicError] = useState<string | null>(null);
  const [wsVoicePeers, setWsVoicePeers] = useState<VoicePeerInfo[]>([]);
  const [fsVoiceSessions, setFsVoiceSessions] = useState<VoicePeerInfo[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => {
    if (activeModal !== 'none' || chatOpen || voiceMenuOpen) {
      setPlotSelectorOpen(false);
    }
  }, [activeModal, chatOpen, voiceMenuOpen]);
  const [chatDraft, setChatDraft] = useState('');
  const [customKeyboardOpen, setCustomKeyboardOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [activeChatPeerUid, setActiveChatPeerUid] = useState<string | null>(null);
  const [dmThreadsByPeer, setDmThreadsByPeer] = useState<Record<string, DirectMessage[]>>({});
  const [unreadDmByPeer, setUnreadDmByPeer] = useState<Record<string, number>>({});
  const [dealershipError, setDealershipError] = useState<string | null>(null);
  const [marketplaceTarget, setMarketplaceTarget] = useState<PublicShowroomSummary | null>(null);
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [initialSettings] = useState<PlayerSettings>(() => readStoredPlayerSettings());
  const [muted, setMuted] = useState(initialSettings.muted);
  const [graphics, setGraphics] = useState<GraphicsQuality>(initialSettings.graphics);
  const [timePreset, setTimePreset] = useState<TimePreset>(initialSettings.timePreset);
  const [weatherSetting, setWeatherSetting] = useState<WeatherMode | 'auto'>(initialSettings.weatherSetting);
  const [cameraSensitivity, setCameraSensitivity] = useState(initialSettings.cameraSensitivity);
  const [autoOrbitSpeed, setAutoOrbitSpeed] = useState(initialSettings.autoOrbitSpeed);
  const [viewport, setViewport] = useState(() =>
    typeof window !== 'undefined' ? { w: window.innerWidth, h: window.innerHeight } : { w: 1280, h: 720 },
  );
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined'
      ? Boolean(document.fullscreenElement || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement)
      : false,
  );
  const [forceLandscape, setForceLandscape] = useState(false);
  const [isCoarsePointer] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)').matches : false,
  );
  const [isAutostartSandbox] = useState(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('autostart') === '1'
      : false,
  );

  const isPortrait = viewport.h > viewport.w;
  const landscapeRotated = isPortrait && forceLandscape;
  const logicalW = landscapeRotated ? viewport.h : viewport.w;
  const logicalH = landscapeRotated ? viewport.w : viewport.h;
  const compactBar = logicalH <= 520 || logicalW < 760;
  const hasTouchInput =
    isCoarsePointer || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0);
  const showTouchControls = hasTouchInput || logicalW < 1024 || logicalH < 600;
  const preferInGameKeyboard = showTouchControls || customKeyboardOpen;

  const selfRef = useRef<ShowroomSnapshot | null>(null);
  const stockRef = useRef<Record<string, StockItem>>({});
  const chatOpenRef = useRef(false);
  const activeModalRef = useRef<ActiveModalType>('none');
  const currentLobbyIdRef = useRef(currentLobbyId);
  const activeChatPeerUidRef = useRef<string | null>(activeChatPeerUid);
  const lastLobbyForChatRef = useRef<string | null>(null);
  const lastSyncedPlotRef = useRef<{ lobbyId: string; plotIndex: number } | null>(null);
  const wsShowroomsRef = useRef<Map<string, PublicShowroomSummary>>(new Map());
  const wsShowroomSeenAtRef = useRef<Map<string, number>>(new Map());
  const fsShowroomsRef = useRef<Map<string, PublicShowroomSummary>>(new Map());
  const rtdbShowroomsRef = useRef<Map<string, PublicShowroomSummary>>(new Map());
  const wsPresencesRef = useRef<Map<string, PlayerPresence>>(new Map());
  const fsPresencesRef = useRef<Map<string, PlayerPresence & { updatedAt: number; plotIndex: number }>>(new Map());
  const rtdbPresencesRef = useRef<Map<string, RtdbPresenceRecord>>(new Map());
  const lastWsMoveAtRef = useRef<Map<string, number>>(new Map());
  const recentlyLeftWsAtRef = useRef<Map<string, number>>(new Map());
  const wsConnectedRef = useRef<boolean>(false);
  const disconnectTokenRef = useRef<string | null>(null);
  const lastMarketListingsKeyRef = useRef<string>('');
  const lastTelemetryPushAtRef = useRef<number>(0);
  const livePeersKeyRef = useRef<string>('');
  const livePeersCountRef = useRef<number>(0);
  const livePeerUidsRef = useRef<Set<string>>(new Set());
  const seenIncomingChatIdsRef = useRef<Set<string>>(new Set());
  const seenIncomingDmIdsRef = useRef<Set<string>>(new Set());
  const sessionStartMsRef = useRef<number>(Date.now());
  const presenceFlushTimerRef = useRef<number | null>(null);
  const rtdbFlushTimerRef = useRef<number | null>(null);
  const plotReassignAttemptsRef = useRef<number>(0);
  const rejectedRequestUntilRef = useRef<Map<string, number>>(new Map());
  const lastPresencePushRef = useRef<{
    at: number;
    x: number;
    y: number;
    z: number;
    rotY: number;
    anim: string;
    driving: boolean;
    airborne: boolean;
    carriedCarId: string | null;
  }>({
    at: 0,
    x: Number.NaN,
    y: Number.NaN,
    z: Number.NaN,
    rotY: Number.NaN,
    anim: 'idle',
    driving: false,
    airborne: false,
    carriedCarId: null,
  });
  const lastRtdbPushRef = useRef<{
    at: number;
    x: number;
    y: number;
    z: number;
    rotY: number;
    anim: string;
    driving: boolean;
    airborne: boolean;
    carriedCarId: string | null;
  }>({
    at: 0,
    x: Number.NaN,
    y: Number.NaN,
    z: Number.NaN,
    rotY: Number.NaN,
    anim: 'idle',
    driving: false,
    airborne: false,
    carriedCarId: null,
  });
  const insufficientTimerRef = useRef<number | null>(null);
  const marketBuyLockRef = useRef<{ key: string; at: number } | null>(null);
  const pendingMarketFallbackRef = useRef<{
    sellerUid: string;
    instanceId: string;
    price: number;
    listing?: MarketplaceListing;
  } | null>(null);
  const pendingSoldDocsRef = useRef<Map<string, FirestoreMarketplaceDoc | RtdbMarketplaceDoc>>(new Map());
  const sentSoldReconcileIdsRef = useRef<Set<string>>(new Set());
  const initialCloudLoadErrorRef = useRef<boolean>(false);
  const pendingLandBuyRef = useRef<Set<number>>(new Set());
  const voiceManagerRef = useRef<VoiceChatManager | null>(null);
  const voiceChannelRef = useRef<VoiceChannelMode>('none');
  const voiceMutedRef = useRef<boolean>(false);
  const seenVoiceSignalIdsRef = useRef<Set<string>>(new Set());
  const userRef = useRef<AppAuthUser | null>(null);
  const lastServerSettingsSigRef = useRef<string>('');
  const prevFsFriendUidsRef = useRef<Set<string>>(new Set());
  const rtdbFriendshipUidsRef = useRef<Set<string>>(new Set());
  const removedFriendUidsRef = useRef<Set<string>>(new Set());

  const reconcileSoldListingDocs = useCallback(() => {
    const snap = selfRef.current;
    if (!snap) return;
    const activeListings = snap.marketListings || [];
    for (const [docId, soldDoc] of pendingSoldDocsRef.current.entries()) {
      const stillListed = activeListings.some((m) => m.instanceId === soldDoc.instanceId);
      if (!stillListed) {
        pendingSoldDocsRef.current.delete(docId);
        sentSoldReconcileIdsRef.current.delete(docId);
        deleteMarketplaceListingDocInFirestore(docId).catch(() => {});
        deleteRtdbSoldListingDoc(snap.ownerUid, docId, soldDoc.instanceId).catch(() => {});
        continue;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN && !sentSoldReconcileIdsRef.current.has(docId)) {
        sentSoldReconcileIdsRef.current.add(docId);
        wsRef.current.send(
          JSON.stringify({
            type: 'market:reconcileSold',
            instanceId: soldDoc.instanceId,
            price: soldDoc.price,
            buyerUid: soldDoc.buyerUid || '',
            clientTxId: `sold-${soldDoc.id}`,
          } satisfies WsClientMessage),
        );
      }
    }
  }, []);
  userRef.current = user;
  selfRef.current = self;
  stockRef.current = stockByCarId;
  chatOpenRef.current = chatOpen;
  activeModalRef.current = activeModal;
  currentLobbyIdRef.current = currentLobbyId;
  activeChatPeerUidRef.current = activeChatPeerUid;
  voiceChannelRef.current = voiceChannel;
  voiceMutedRef.current = voiceMuted;

  const applyPlayerSettings = useCallback((nextRaw: PlayerSettings, markAsSynced = false) => {
    const clean = sanitizeUserSettingsForFirestore(nextRaw);
    if (markAsSynced) {
      lastServerSettingsSigRef.current = JSON.stringify(clean);
    }
    sfx.muted = clean.muted;
    setMuted(clean.muted);
    setGraphics(clean.graphics);
    setTimePreset(clean.timePreset);
    setWeatherSetting(clean.weatherSetting);
    setCameraSensitivity(clean.cameraSensitivity);
    setAutoOrbitSpeed(clean.autoOrbitSpeed);
    const engine = engineRef.current;
    if (engine) {
      engine.setGraphicsQuality(clean.graphics);
      engine.setTimePreset(clean.timePreset);
      engine.setWeatherSetting(clean.weatherSetting);
      engine.setCameraSensitivity(clean.cameraSensitivity);
      engine.setAutoOrbitSpeed(clean.autoOrbitSpeed);
    }
    try {
      localStorage.setItem(PLAYER_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
      localStorage.setItem('apex_cam_sens_v2', String(clean.cameraSensitivity));
      localStorage.setItem('apex_cam_orbit_v3', String(clean.autoOrbitSpeed));
    } catch {
      // ignore storage failures
    }
  }, []);

  const showToast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ text, kind });
  }, []);

  const triggerNotEnoughMoney = useCallback(() => {
    sfx.playError();
    setInsufficientMoneyAlert(true);
    if (insufficientTimerRef.current !== null) {
      window.clearTimeout(insufficientTimerRef.current);
    }
    insufficientTimerRef.current = window.setTimeout(() => {
      setInsufficientMoneyAlert(false);
      insufficientTimerRef.current = null;
    }, 1050);
  }, []);

  const getCombinedCloudPresences = useCallback(() => {
    const byUid = new Map<string, PlayerPresence & { updatedAt: number; plotIndex: number; online?: boolean }>();
    for (const p of fsPresencesRef.current.values()) {
      if (!p?.uid) continue;
      byUid.set(p.uid, p);
    }
    for (const p of rtdbPresencesRef.current.values()) {
      if (!p?.uid) continue;
      const prev = byUid.get(p.uid);
      if (!prev || (Number(p.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        byUid.set(p.uid, p);
      }
    }
    return Array.from(byUid.values());
  }, []);

  const getCombinedCloudShowrooms = useCallback(() => {
    const byUid = new Map<string, PublicShowroomSummary>();
    for (const sr of fsShowroomsRef.current.values()) {
      if (!sr?.ownerUid) continue;
      byUid.set(sr.ownerUid, sr);
    }
    for (const sr of rtdbShowroomsRef.current.values()) {
      if (!sr?.ownerUid) continue;
      const prev = byUid.get(sr.ownerUid);
      if (!prev || (Number(sr.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
        byUid.set(sr.ownerUid, sr);
      }
    }
    return Array.from(byUid.values());
  }, []);

  const updateLivePeersState = useCallback((presences: PlayerPresence[]) => {
    const selfUid = selfRef.current?.ownerUid || '';
    const unique = new Map<string, { uid: string; name: string; avatarColor: string }>();
    for (const p of presences) {
      if (!p?.uid || p.uid === selfUid) continue;
      unique.set(p.uid, {
        uid: p.uid,
        name: p.name || 'Driver',
        avatarColor: p.color || '#38bdf8',
      });
    }
    const sorted = Array.from(unique.values()).sort((a, b) => a.uid.localeCompare(b.uid));
    livePeersCountRef.current = sorted.length;
    livePeerUidsRef.current = new Set(unique.keys());
    const nextKey = sorted.map((p) => `${p.uid}:${p.name}:${p.avatarColor}`).join('|');
    if (nextKey !== livePeersKeyRef.current) {
      livePeersKeyRef.current = nextKey;
      setLivePeers(sorted);
    }
  }, []);

  const mergeAndSyncShowrooms = useCallback(() => {
    const selfUid = selfRef.current?.ownerUid || '';
    const selfSummary = selfRef.current ? toSelfPublicSummary(selfRef.current) : null;
    const onlinePresences = mergeLobbyPresences(
      selfUid,
      getCombinedCloudPresences(),
      wsPresencesRef.current.values(),
      lastWsMoveAtRef.current,
      Math.max(getAlignedServerNowMs(), getRtdbAlignedNowMs()),
      FIRESTORE_PRESENCE_TTL_MS,
      recentlyLeftWsAtRef.current,
    );
    updateLivePeersState(onlinePresences);
    const activeOnlineUids = new Set<string>(onlinePresences.map((p) => p.uid));
    if (selfUid) activeOnlineUids.add(selfUid);

    const liveWsUids = wsConnectedRef.current ? new Set<string>(wsPresencesRef.current.keys()) : undefined;
    const merged = mergePublicShowrooms(
      getCombinedCloudShowrooms(),
      wsShowroomsRef.current.values(),
      selfSummary,
      activeOnlineUids,
      wsShowroomSeenAtRef.current,
      Date.now(),
      liveWsUids,
    );
    const byUid = new Map<string, PublicShowroomSummary>();
    for (const s of merged) byUid.set(s.ownerUid, s);

    setAllShowrooms(merged);
    engineRef.current?.syncShowrooms(merged);
    setZone((prev) => {
      if ((prev.kind === 'showroom' || prev.kind === 'marketplace') && prev.showroom?.ownerUid) {
        const fresh = byUid.get(prev.showroom.ownerUid);
        if (fresh) return { ...prev, showroom: fresh };
        return { kind: 'city', localFloor: 1 };
      }
      return prev;
    });
    setMarketplaceTarget((prev) => {
      if (!prev) return null;
      return byUid.get(prev.ownerUid) || null;
    });
  }, [updateLivePeersState, getCombinedCloudPresences, getCombinedCloudShowrooms]);

  const syncMergedRemotePlayers = useCallback(() => {
    const engine = engineRef.current;
    const selfUid = selfRef.current?.ownerUid || '';
    const merged = mergeLobbyPresences(
      selfUid,
      getCombinedCloudPresences(),
      wsPresencesRef.current.values(),
      lastWsMoveAtRef.current,
      Math.max(getAlignedServerNowMs(), getRtdbAlignedNowMs()),
      FIRESTORE_PRESENCE_TTL_MS,
      recentlyLeftWsAtRef.current,
    );
    updateLivePeersState(merged);
    engine?.syncRemotePlayers(merged);
  }, [updateLivePeersState, getCombinedCloudPresences]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const applySandboxAction = useCallback(
    (msg: WsClientMessage) => {
      const curSelf = selfRef.current;
      if (!curSelf) return;
      const nextSelf: ShowroomSnapshot = {
        ...curSelf,
        placedCars: curSelf.placedCars.map((c) => ({ ...c })),
        garage: curSelf.garage.map((g) => ({ ...g })),
        marketListings: (curSelf.marketListings || []).map((m) => ({ ...m })),
        ownedProperties: [...curSelf.ownedProperties],
        ownedPlots: (curSelf.ownedPlots || []).map((p) => ({ ...p, placedCars: [...(p.placedCars || [])] })),
        friends: [...curSelf.friends],
        friendRequests: [...curSelf.friendRequests],
        unlockedCars: [...(curSelf.unlockedCars || [])],
        achievements: [...(curSelf.achievements || [])],
        playerLevel: curSelf.playerLevel || 1,
        playerXp: curSelf.playerXp || 0,
      };
      const nextStock: Record<string, StockItem> = { ...stockRef.current };

      const commit = (notice?: string) => {
        nextSelf.incomePerSec = calcTotalIncomePerSec(nextSelf);
        nextSelf.updatedAt = Date.now();
        selfRef.current = nextSelf;
        setDealershipError(null);
        setSelf(nextSelf);
        setStockByCarId(nextStock);
        const pub = toSelfPublicSummary(nextSelf);
        wsShowroomsRef.current.set(nextSelf.ownerUid, pub);
        mergeAndSyncShowrooms();
        engineRef.current?.updateSelfSnapshot(nextSelf);
        if (notice) showToast(notice, 'ok');
      };

      const fail = (err: string, code?: string) => {
        if (code === 'NOT_ENOUGH_MONEY') {
          triggerNotEnoughMoney();
          return;
        }
        sfx.playError();
        setDealershipError(err);
        showToast(err, 'err');
      };

      switch (msg.type) {
        case 'car:buy': {
          const item = nextStock[msg.carId] ? { ...nextStock[msg.carId] } : undefined;
          const res = applyBuyCar(nextSelf, item, msg.carId, `car-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
          if (!res.ok) return fail(res.error || 'Could not buy car.', res.code);
          if (item) nextStock[msg.carId] = item;
          commit(res.notice);
          break;
        }
        case 'car:placeCarried': {
          const res = applyPlaceCarriedCar(nextSelf, msg.floor, msg.slot, msg.plotIndex);
          if (!res.ok) return fail(res.error || 'Could not place car.');
          commit(res.notice);
          break;
        }
        case 'car:storeCarried': {
          if (!nextSelf.carriedCar) return fail('You are not carrying a car.');
          nextSelf.garage.push(nextSelf.carriedCar);
          nextSelf.carriedCar = null;
          commit('Stored car in garage.');
          break;
        }
        case 'car:pickupPlaced': {
          if (nextSelf.carriedCar) return fail('Place your carried car first.');
          let picked = null as typeof nextSelf.placedCars[number] | null;
          const idx = nextSelf.placedCars.findIndex((c) => c.instanceId === msg.instanceId);
          if (idx >= 0) {
            picked = nextSelf.placedCars.splice(idx, 1)[0];
          } else {
            for (const bp of nextSelf.ownedPlots || []) {
              const bIdx = bp.placedCars.findIndex((c) => c.instanceId === msg.instanceId);
              if (bIdx >= 0) {
                picked = bp.placedCars.splice(bIdx, 1)[0];
                break;
              }
            }
          }
          if (!picked) return fail('Car not found.');
          nextSelf.carriedCar = {
            instanceId: picked.instanceId,
            carId: picked.carId,
            color: picked.color,
            custom: picked.custom,
          };
          commit('Picked up miniature car.');
          break;
        }
        case 'car:place': {
          const gIdx = nextSelf.garage.findIndex((g) => g.instanceId === msg.instanceId);
          if (gIdx < 0) return fail('Garage car not found.');
          const branch =
            msg.plotIndex !== undefined && msg.plotIndex !== nextSelf.plotIndex
              ? (nextSelf.ownedPlots || []).find((p) => p.plotIndex === msg.plotIndex && p.built)
              : undefined;
          const targetLv = branch ? branch.level : nextSelf.level;
          const targetExp = branch ? branch.expansionLevel || 0 : nextSelf.expansionLevel || 0;
          const targetList = branch ? branch.placedCars : nextSelf.placedCars;
          const maxSlots = getSlotsPerFloorForLevel(targetLv, targetExp);
          if (msg.floor < 1 || msg.floor > targetLv || msg.slot < 0 || msg.slot >= maxSlots) {
            return fail('Invalid floor or podium slot.');
          }
          if (targetList.some((c) => c.floor === msg.floor && c.slot === msg.slot)) {
            return fail('Podium already occupied.');
          }
          const [car] = nextSelf.garage.splice(gIdx, 1);
          targetList.push({ ...car, floor: msg.floor, slot: msg.slot });
          commit('Placed car on showroom podium.');
          break;
        }
        case 'car:moveSlot': {
          const branch =
            msg.plotIndex !== undefined && msg.plotIndex !== nextSelf.plotIndex
              ? (nextSelf.ownedPlots || []).find((p) => p.plotIndex === msg.plotIndex && p.built)
              : undefined;
          const targetList = branch ? branch.placedCars : nextSelf.placedCars;
          const src = targetList.find((c) => c.instanceId === msg.instanceId);
          if (!src) return fail('Car not found.');
          const occupant = targetList.find((c) => c.floor === msg.toFloor && c.slot === msg.toSlot);
          const oldF = src.floor;
          const oldS = src.slot;
          src.floor = msg.toFloor;
          src.slot = msg.toSlot;
          if (occupant) {
            occupant.floor = oldF;
            occupant.slot = oldS;
          }
          commit('Moved showroom car.');
          break;
        }
        case 'car:unplace': {
          const branch =
            msg.plotIndex !== undefined && msg.plotIndex !== nextSelf.plotIndex
              ? (nextSelf.ownedPlots || []).find((p) => p.plotIndex === msg.plotIndex && p.built)
              : undefined;
          const targetList = branch ? branch.placedCars : nextSelf.placedCars;
          const idx = targetList.findIndex((c) => c.instanceId === msg.instanceId);
          if (idx < 0) return fail('Car not found.');
          const [removed] = targetList.splice(idx, 1);
          nextSelf.garage.push({
            instanceId: removed.instanceId,
            carId: removed.carId,
            color: removed.color,
            custom: removed.custom,
          });
          commit('Moved car to garage.');
          break;
        }
        case 'car:sell': {
          const res = applySellCar(nextSelf, msg.instanceId);
          if (!res.ok) return fail(res.error || 'Car not found.');
          commit(res.notice);
          break;
        }
        case 'car:selectActive': {
          nextSelf.activeCarInstanceId = msg.instanceId;
          commit();
          break;
        }
        case 'car:customize': {
          const res = applyCarCustomize(nextSelf, msg.instanceId, msg.custom);
          if (!res.ok) return fail(res.error || 'Could not customize car.');
          commit(res.notice);
          break;
        }
        case 'car:upgradeLevel': {
          const res = applyCarLevelUpgrade(nextSelf, msg.instanceId, msg.levels);
          if (!res.ok) return fail(res.error || 'Could not upgrade car.');
          commit(res.notice);
          break;
        }
        case 'market:list': {
          const res = applyListCarOnOutdoorPodium(nextSelf, msg.instanceId, msg.slot, msg.price);
          if (!res.ok) return fail(res.error || 'Could not list car.', res.code);
          nextSelf.updatedAt = Date.now();
          commit(res.notice);
          break;
        }
        case 'market:pickup': {
          const res = applyPickupOutdoorPodiumCar(nextSelf, msg.instanceId);
          if (!res.ok) return fail(res.error || 'Could not pick up podium car.', res.code);
          nextSelf.updatedAt = Date.now();
          commit(res.notice);
          break;
        }
        case 'market:updatePrice': {
          const res = applyUpdateOutdoorPodiumPrice(nextSelf, msg.instanceId, msg.price);
          if (!res.ok) return fail(res.error || 'Could not update price.', res.code);
          nextSelf.updatedAt = Date.now();
          commit(res.notice);
          break;
        }
        case 'market:unlist': {
          const occupiedSlots = new Set(nextSelf.placedCars.map((c) => `${c.floor}:${c.slot}`));
          const maxSlots = getSlotsPerFloorForLevel(nextSelf.level, nextSelf.expansionLevel || 0);
          let freeSlot: { floor: number; slot: number } | null = null;
          for (let f = 1; f <= nextSelf.level && !freeSlot; f++) {
            for (let s = 0; s < maxSlots; s++) {
              if (!occupiedSlots.has(`${f}:${s}`)) {
                freeSlot = { floor: f, slot: s };
                break;
              }
            }
          }
          const res = applyUnlistOutdoorPodiumCar(nextSelf, msg.instanceId, freeSlot);
          if (!res.ok) return fail(res.error || 'Listing not found.');
          nextSelf.updatedAt = Date.now();
          commit(res.notice);
          break;
        }
        case 'market:buy': {
          const sellerSummary = wsShowroomsRef.current.get(msg.sellerUid) || fsShowroomsRef.current.get(msg.sellerUid);
          if (!sellerSummary) return fail('Seller showroom not found.');
          const sellerSnap: ShowroomSnapshot = {
            ownerUid: sellerSummary.ownerUid,
            ownerName: sellerSummary.ownerName,
            avatarColor: sellerSummary.avatarColor,
            money: sellerSummary.money,
            incomePerSec: sellerSummary.incomePerSec,
            level: sellerSummary.level,
            plotIndex: sellerSummary.plotIndex,
            placedCars: [...sellerSummary.placedCars],
            garage: [],
            marketListings: [...(sellerSummary.marketListings || [])],
            ownedProperties: [...sellerSummary.ownedProperties],
            ownedPlots: [...(sellerSummary.ownedPlots || [])],
            friends: [],
            friendRequests: [],
          };
          const res = applyMarketBuy(nextSelf, sellerSnap, msg.instanceId);
          if (!res.ok) return fail(res.error || 'Could not buy car.', res.code);
          wsShowroomsRef.current.set(sellerSnap.ownerUid, toSelfPublicSummary(sellerSnap));
          commit(res.notice);
          break;
        }
        case 'land:buy': {
          const taken: number[] = Array.isArray(msg.takenPlots) ? [...msg.takenPlots] : [];
          for (const sr of wsShowroomsRef.current.values()) {
            if (sr.ownerUid === nextSelf.ownerUid) continue;
            taken.push(sr.plotIndex);
            for (const bp of sr.ownedPlots || []) taken.push(bp.plotIndex);
          }
          const res = applyBuyLandPlot(nextSelf, msg.plotIndex, taken);
          if (!res.ok) return fail(res.error || 'Could not buy land plot.', res.code);
          commit(res.notice);
          break;
        }
        case 'land:build': {
          const res = applyBuildLandShowroom(nextSelf, msg.plotIndex);
          if (!res.ok) return fail(res.error || 'Could not build showroom.', res.code);
          commit(res.notice);
          break;
        }
        case 'showroom:upgrade': {
          const res = applyShowroomUpgrade(nextSelf, msg.kind || 'floor', msg.plotIndex);
          if (!res.ok) return fail(res.error || 'Could not upgrade showroom.');
          commit(res.notice);
          break;
        }
        case 'property:buy': {
          const prop = PROPERTY_BY_ID[msg.propertyId];
          if (!prop) return fail('Unknown property.');
          if (nextSelf.ownedProperties.includes(prop.id)) return fail('Already owned.');
          if (nextSelf.money < prop.price) return fail('NOT ENOUGH MONEY', 'NOT_ENOUGH_MONEY');
          nextSelf.money = Math.round((nextSelf.money - prop.price) * 100) / 100;
          nextSelf.ownedProperties.push(prop.id);
          awardPlayerXp(nextSelf, 70);
          evaluateAchievements(nextSelf);
          commit(`Purchased ${prop.name}!`);
          break;
        }
        case 'chat:send': {
          const cleanText = msg.text.replace(/\s+/g, ' ').trim().slice(0, 200);
          if (!cleanText) return;
          const localMsg: ChatMessage = {
            id: msg.clientMsgId || `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            uid: nextSelf.ownerUid,
            name: nextSelf.ownerName,
            color: nextSelf.avatarColor,
            text: cleanText,
            timestamp: Date.now(),
          };
          setChat((prev) => (prev.some((m) => m.id === localMsg.id) ? prev : [...prev.slice(-49), localMsg]));
          engineRef.current?.showPlayerChatBubble(nextSelf.ownerUid, cleanText, 5000);
          break;
        }
        case 'dm:send': {
          const cleanText = msg.text.replace(/\s+/g, ' ').trim().slice(0, 200);
          if (!cleanText || !msg.toUid) return;
          const localDm: DirectMessage = {
            id: msg.clientMsgId || `dm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            conversationId: getConversationId(nextSelf.ownerUid, msg.toUid),
            fromUid: nextSelf.ownerUid,
            toUid: msg.toUid,
            senderName: nextSelf.ownerName,
            senderColor: nextSelf.avatarColor,
            text: cleanText,
            timestamp: Date.now(),
          };
          setDmThreadsByPeer((prev) => ({
            ...prev,
            [msg.toUid]: (prev[msg.toUid] || []).some((m) => m.id === localDm.id)
              ? prev[msg.toUid] || []
              : [...(prev[msg.toUid] || []).slice(-79), localDm],
          }));
          break;
        }
        case 'progress:reset': {
          if (!msg.confirm) return;
          applyResetProgress(nextSelf);
          commit('Your progress has been reset.');
          break;
        }
        case 'friend:request': {
          if (!msg.targetUid || msg.targetUid === nextSelf.ownerUid) return;
          if (nextSelf.friends.includes(msg.targetUid)) {
            return fail('Already friends!');
          }
          if (nextSelf.friendRequests.some((r) => r.fromUid === msg.targetUid)) {
            return fail('They already sent you a friend request — check your Requests tab!');
          }
          let alreadySent = false;
          setFsOutgoingRequests((prev) => {
            if (prev.some((o) => o.toUid === msg.targetUid && o.status === 'pending')) {
              alreadySent = true;
              return prev;
            }
            const peer = wsPresencesRef.current.get(msg.targetUid);
            return [
              ...prev.filter((o) => o.toUid !== msg.targetUid),
              {
                toUid: msg.targetUid,
                toName: peer?.name || 'Driver',
                toColor: peer?.color || '#38bdf8',
                status: 'pending',
                sentAt: Date.now(),
              },
            ];
          });
          if (alreadySent) {
            return fail('Friend request already sent!');
          }
          showToast('Friend request sent.', 'ok');
          break;
        }
        case 'friend:respond': {
          const req = nextSelf.friendRequests.find((r) => r.fromUid === msg.fromUid);
          nextSelf.friendRequests = nextSelf.friendRequests.filter((r) => r.fromUid !== msg.fromUid);
          if (msg.accept && msg.fromUid && msg.fromUid !== nextSelf.ownerUid) {
            if (!nextSelf.friends.includes(msg.fromUid)) {
              nextSelf.friends.push(msg.fromUid);
            }
            if (req) {
              setFsFriendships((prev) =>
                prev.some((f) => f.uid === msg.fromUid)
                  ? prev
                  : [
                      ...prev,
                      {
                        uid: msg.fromUid,
                        name: req.fromName,
                        avatarColor: req.fromColor,
                        online: false,
                      },
                    ],
              );
            }
            commit('Friend added!');
          } else {
            commit('Friend request rejected.');
          }
          break;
        }
        case 'friend:remove': {
          nextSelf.friends = nextSelf.friends.filter((id) => id !== msg.targetUid);
          setFsFriendships((prev) => prev.filter((f) => f.uid !== msg.targetUid));
          commit('Friend removed.');
          break;
        }
        case 'voice:join': {
          setVoiceChannel(msg.channel);
          setVoiceMuted(Boolean(msg.muted));
          break;
        }
        case 'voice:leave': {
          setVoiceChannel('none');
          setVoiceLocalSpeaking(false);
          break;
        }
        case 'voice:mute': {
          setVoiceMuted(Boolean(msg.muted));
          if (msg.muted) setVoiceLocalSpeaking(false);
          break;
        }
      }
    },
    [showToast, triggerNotEnoughMoney, mergeAndSyncShowrooms],
  );

  const sendWs = useCallback(
    (msg: WsClientMessage) => {
      if (isAutostartSandbox) {
        applySandboxAction(msg);
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    },
    [isAutostartSandbox, applySandboxAction],
  );

  const sendWsRef = useRef(sendWs);
  sendWsRef.current = sendWs;

  // Initialize Three.js CityEngine strictly ONCE inside isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const engine = new CityEngine(mount, {
      onMoveEmit: (pos) => {
        sendWsRef.current({ type: 'player:move', ...pos });
        const snap = selfRef.current;
        if (snap && !isAutostartSandbox) {
          const now = Date.now();
          const drivingBool = Boolean(pos.driving);
          const airborneBool = Boolean(pos.airborne);
          const carriedCarId = pos.carriedCar?.carId || null;
          const lastPush = lastPresencePushRef.current;
          const pushFirestorePresence = (ts: number) => {
            lastPresencePushRef.current = {
              at: ts,
              x: pos.x,
              y: pos.y,
              z: pos.z,
              rotY: pos.rotY,
              anim: pos.anim,
              driving: drivingBool,
              airborne: airborneBool,
              carriedCarId,
            };
            setPresenceInFirestore({
              uid: snap.ownerUid,
              name: snap.ownerName,
              avatarColor: snap.avatarColor,
              online: true,
              lobbyId: currentLobbyIdRef.current,
              plotIndex: snap.plotIndex,
              updatedAt: ts,
              x: pos.x,
              y: pos.y,
              z: pos.z,
              rotY: pos.rotY,
              anim: pos.anim,
              floor: pos.floor,
              airborne: airborneBool,
              driving: pos.driving ?? null,
              carriedCar: pos.carriedCar ?? null,
            }).catch(() => {});
          };

          if (presenceFlushTimerRef.current !== null) {
            window.clearTimeout(presenceFlushTimerRef.current);
            presenceFlushTimerRef.current = null;
          }
          let rotDiff = Number.isFinite(lastPush.rotY)
            ? Math.abs(((pos.rotY - lastPush.rotY + Math.PI) % (Math.PI * 2)) - Math.PI)
            : Number.POSITIVE_INFINITY;
          if (rotDiff > Math.PI) rotDiff = Math.PI * 2 - rotDiff;
          const movedSinceLastPush =
            !Number.isFinite(lastPush.x) ||
            Math.hypot(pos.x - lastPush.x, pos.y - lastPush.y, pos.z - lastPush.z) >= 0.08 ||
            rotDiff >= 0.05;
          const stateChanged =
            lastPush.driving !== drivingBool ||
            lastPush.airborne !== airborneBool ||
            lastPush.carriedCarId !== carriedCarId ||
            (lastPush.anim !== pos.anim && movedSinceLastPush);
          const minIntervalMs = livePeersCountRef.current > 0 ? 200 : 1200;
          if (stateChanged || (movedSinceLastPush && now - lastPush.at >= minIntervalMs)) {
            pushFirestorePresence(now);
          } else if (movedSinceLastPush || lastPush.anim !== pos.anim) {
            presenceFlushTimerRef.current = window.setTimeout(() => {
              presenceFlushTimerRef.current = null;
              const latestSnap = selfRef.current;
              const dbg = engineRef.current?.getDebugState();
              if (!latestSnap || !dbg) return;
              const flushNow = Date.now();
              const flushAirborne = dbg.jumpOffsetY > 0.05;
              const flushCarried = latestSnap.carriedCar?.carId || null;
              lastPresencePushRef.current = {
                at: flushNow,
                x: dbg.x,
                y: dbg.y,
                z: dbg.z,
                rotY: dbg.rotY,
                anim: dbg.anim,
                driving: dbg.isDriving,
                airborne: flushAirborne,
                carriedCarId: flushCarried,
              };
              setPresenceInFirestore({
                uid: latestSnap.ownerUid,
                name: latestSnap.ownerName,
                avatarColor: latestSnap.avatarColor,
                online: true,
                lobbyId: currentLobbyIdRef.current,
                plotIndex: latestSnap.plotIndex,
                updatedAt: flushNow,
                x: dbg.x,
                y: dbg.y,
                z: dbg.z,
                rotY: dbg.rotY,
                anim: dbg.anim,
                floor: dbg.localFloor,
                airborne: flushAirborne,
                driving: dbg.drivingSync,
                carriedCar: latestSnap.carriedCar
                  ? {
                      carId: latestSnap.carriedCar.carId,
                      color:
                        latestSnap.carriedCar.color ||
                        CAR_BY_ID[latestSnap.carriedCar.carId]?.primaryColor ||
                        '#38bdf8',
                    }
                  : null,
              }).catch(() => {});
            }, 150);
          }

          // Smooth high-frequency Firebase RTDB live movement & rotation sync
          const lastRtdb = lastRtdbPushRef.current;
          let rtdbRotDiff = Number.isFinite(lastRtdb.rotY)
            ? Math.abs(((pos.rotY - lastRtdb.rotY + Math.PI) % (Math.PI * 2)) - Math.PI)
            : Number.POSITIVE_INFINITY;
          if (rtdbRotDiff > Math.PI) rtdbRotDiff = Math.PI * 2 - rtdbRotDiff;
          const rtdbMoved =
            !Number.isFinite(lastRtdb.x) ||
            Math.hypot(pos.x - lastRtdb.x, pos.y - lastRtdb.y, pos.z - lastRtdb.z) >= 0.03 ||
            rtdbRotDiff >= 0.03;
          const rtdbStateChanged =
            lastRtdb.driving !== drivingBool ||
            lastRtdb.airborne !== airborneBool ||
            lastRtdb.carriedCarId !== carriedCarId ||
            lastRtdb.anim !== pos.anim;
          if (rtdbFlushTimerRef.current !== null) {
            window.clearTimeout(rtdbFlushTimerRef.current);
            rtdbFlushTimerRef.current = null;
          }
          const rtdbIntervalMs = livePeersCountRef.current > 0 ? 65 : 180;
          if (rtdbStateChanged || (rtdbMoved && now - lastRtdb.at >= rtdbIntervalMs)) {
            lastRtdbPushRef.current = {
              at: now,
              x: pos.x,
              y: pos.y,
              z: pos.z,
              rotY: pos.rotY,
              anim: pos.anim,
              driving: drivingBool,
              airborne: airborneBool,
              carriedCarId,
            };
            void pushRtdbPresence({
              uid: snap.ownerUid,
              name: snap.ownerName,
              avatarColor: snap.avatarColor,
              online: true,
              lobbyId: currentLobbyIdRef.current,
              plotIndex: snap.plotIndex,
              x: pos.x,
              y: pos.y,
              z: pos.z,
              rotY: pos.rotY,
              anim: pos.anim,
              floor: pos.floor,
              airborne: airborneBool,
              driving: pos.driving ?? null,
              carriedCar: pos.carriedCar ?? null,
            });
          } else if (rtdbMoved) {
            rtdbFlushTimerRef.current = window.setTimeout(() => {
              rtdbFlushTimerRef.current = null;
              const latestSnap = selfRef.current;
              const dbg = engineRef.current?.getDebugState();
              if (!latestSnap || !dbg) return;
              const flushNow = Date.now();
              const flushAirborne = dbg.jumpOffsetY > 0.05;
              const flushCarried = latestSnap.carriedCar?.carId || null;
              lastRtdbPushRef.current = {
                at: flushNow,
                x: dbg.x,
                y: dbg.y,
                z: dbg.z,
                rotY: dbg.rotY,
                anim: dbg.anim,
                driving: dbg.isDriving,
                airborne: flushAirborne,
                carriedCarId: flushCarried,
              };
              void pushRtdbPresence({
                uid: latestSnap.ownerUid,
                name: latestSnap.ownerName,
                avatarColor: latestSnap.avatarColor,
                online: true,
                lobbyId: currentLobbyIdRef.current,
                plotIndex: latestSnap.plotIndex,
                x: dbg.x,
                y: dbg.y,
                z: dbg.z,
                rotY: dbg.rotY,
                anim: dbg.anim,
                floor: dbg.localFloor,
                airborne: flushAirborne,
                driving: dbg.drivingSync,
                carriedCar: latestSnap.carriedCar
                  ? {
                      carId: latestSnap.carriedCar.carId,
                      color:
                        latestSnap.carriedCar.color ||
                        CAR_BY_ID[latestSnap.carriedCar.carId]?.primaryColor ||
                        '#38bdf8',
                    }
                  : null,
              });
            }, 85);
          }
        }
      },
      onZoneChange: (nextZone) => {
        setZone(nextZone);
      },
      onProximityChange: (nextProx) => {
        setProximity(nextProx);
      },
      onTelemetry: (nextTel) => {
        const now = Date.now();
        setTelemetry((prev) => {
          const changed =
            Math.abs(prev.x - nextTel.x) >= 0.2 ||
            Math.abs(prev.z - nextTel.z) >= 0.2 ||
            Math.abs(prev.rotY - nextTel.rotY) >= 0.06 ||
            prev.speedKmh !== nextTel.speedKmh ||
            prev.nitro !== nextTel.nitro ||
            prev.isDriving !== nextTel.isDriving ||
            prev.fps !== nextTel.fps ||
            prev.weather !== nextTel.weather ||
            prev.activeCarName !== nextTel.activeCarName ||
            prev.radarPlayers.length !== nextTel.radarPlayers.length;
          if (!changed && now - lastTelemetryPushAtRef.current < 1000) {
            return prev;
          }
          lastTelemetryPushAtRef.current = now;
          return nextTel;
        });
      },
    });
    const curSettings = readStoredPlayerSettings();
    sfx.muted = curSettings.muted;
    engine.setGraphicsQuality(curSettings.graphics);
    engine.setTimePreset(curSettings.timePreset);
    engine.setWeatherSetting(curSettings.weatherSetting);
    engine.setCameraSensitivity(curSettings.cameraSensitivity);
    engine.setAutoOrbitSpeed(curSettings.autoOrbitSpeed);
    engineRef.current = engine;
    (window as unknown as { __GAME_ENGINE__?: CityEngine }).__GAME_ENGINE__ = engine;
    return () => {
      if (presenceFlushTimerRef.current !== null) {
        window.clearTimeout(presenceFlushTimerRef.current);
        presenceFlushTimerRef.current = null;
      }
      engine.dispose();
      engineRef.current = null;
      delete (window as unknown as { __GAME_ENGINE__?: CityEngine }).__GAME_ENGINE__;
    };
  }, [isAutostartSandbox]);

  // Clear stuck keyboard/pointer inputs whenever opening any modal
  useEffect(() => {
    if (activeModal !== 'none') {
      engineRef.current?.clearInputs();
    }
  }, [activeModal]);

  // Keep engine settings & persistent account settings synced when adjusted
  useEffect(() => {
    const clean = sanitizeUserSettingsForFirestore({
      muted,
      graphics,
      timePreset,
      weatherSetting,
      cameraSensitivity,
      autoOrbitSpeed,
    });
    sfx.muted = clean.muted;
    engineRef.current?.setCameraSensitivity(clean.cameraSensitivity);
    engineRef.current?.setAutoOrbitSpeed(clean.autoOrbitSpeed);
    try {
      localStorage.setItem(PLAYER_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
      localStorage.setItem('apex_cam_sens_v2', String(clean.cameraSensitivity));
      localStorage.setItem('apex_cam_orbit_v3', String(clean.autoOrbitSpeed));
    } catch {
      // Ignore storage failures
    }

    if (isAutostartSandbox || !worldReady) return;
    const sig = JSON.stringify(clean);
    if (sig === lastServerSettingsSigRef.current) return;

    const timer = window.setTimeout(() => {
      lastServerSettingsSigRef.current = sig;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'settings:update', settings: clean } satisfies WsClientMessage));
      }
      const curUser = userRef.current;
      if (curUser && !curUser.isServerAccount) {
        saveUserSettingsToFirestore(curUser.uid, clean).catch(() => {});
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    muted,
    graphics,
    timePreset,
    weatherSetting,
    cameraSensitivity,
    autoOrbitSpeed,
    isAutostartSandbox,
    worldReady,
  ]);

  // Track viewport size, visualViewport, fullscreen state, and sync 90deg horizontal fallback sizing
  useEffect(() => {
    let fsTimer: number | null = null;
    const syncViewport = () => {
      const vv = window.visualViewport;
      const w = Math.round(vv?.width ?? window.innerWidth);
      const h = Math.round(vv?.height ?? window.innerHeight);
      setViewport({ w: Math.max(240, w), h: Math.max(240, h) });
    };
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      const fsActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(fsActive);
      syncViewport();
      if (fsTimer !== null) window.clearTimeout(fsTimer);
      fsTimer = window.setTimeout(syncViewport, 140);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      if (fsTimer !== null) window.clearTimeout(fsTimer);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setRotatedLandscape(landscapeRotated);
    engine.resizeViewport(logicalW, logicalH);
  }, [landscapeRotated, logicalW, logicalH]);

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    const activeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (activeFs) {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        // Ignore exit failure
      }
      try {
        screen.orientation?.unlock?.();
      } catch {
        // Ignore unlock failure
      }
      return;
    }

    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    } catch {
      // Fullscreen may be unavailable in some embedded frames
    }

    let locked = false;
    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (orient?.lock) {
        await orient.lock('landscape');
        locked = true;
      }
    } catch {
      locked = false;
    }

    window.setTimeout(() => {
      if (window.innerHeight > window.innerWidth && (!locked || window.innerHeight > window.innerWidth)) {
        setForceLandscape(true);
      }
    }, 160);
  }, []);

  // Sync key state telemetry attributes on body for verification without visible debug UI
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const dbg = engineRef.current?.getDebugState();
    document.body.dataset.state = isAutostartSandbox || (user && worldReady) ? 'playing' : 'title';
    document.body.dataset.x = (dbg?.x ?? telemetry.x).toFixed(3);
    document.body.dataset.z = (dbg?.z ?? telemetry.z).toFixed(3);
    document.body.dataset.floor = String(dbg?.localFloor ?? zone.localFloor ?? 1);
    document.body.dataset.camYaw = (dbg?.camYaw ?? 0).toFixed(4);
    document.body.dataset.jumpOffsetY = (dbg?.jumpOffsetY ?? 0).toFixed(3);
    document.body.dataset.onLift = String(Boolean(dbg?.onLift));
    document.body.dataset.landscapeRotated = String(landscapeRotated);
    document.body.dataset.chatBubble = dbg?.activeChatBubble || '';
    document.body.dataset.remoteCount = String(dbg?.remoteCount ?? 0);
    document.body.dataset.showroomCount = String(dbg?.showroomCount ?? 0);
    if (self) {
      document.body.dataset.plotIndex = String(self.plotIndex);
      document.body.dataset.money = String(self.money);
      document.body.dataset.level = String(self.level);
      document.body.dataset.lightsLevel = String(self.lightsLevel || 0);
      document.body.dataset.expansionLevel = String(self.expansionLevel || 0);
      document.body.dataset.hasLift = String(Boolean(self.hasLift));
    }
  }, [isAutostartSandbox, user, worldReady, telemetry, zone.localFloor, self, landscapeRotated]);

  // ?autostart=1 local sandbox entry (skips Auth/WS while keeping full real Auth/WS for normal gameplay)
  useEffect(() => {
    if (!isAutostartSandbox) return;
    const params = new URLSearchParams(window.location.search);
    const cashParam = parseFloat(params.get('cash') || '3000');
    const startCash = Number.isFinite(cashParam) && cashParam >= 0 ? cashParam : 3000;

    const sandboxSelf: ShowroomSnapshot = {
      ownerUid: 'sandbox-player',
      ownerName: 'Apex Driver',
      avatarColor: '#22d3ee',
      money: startCash,
      incomePerSec: 0,
      level: 1,
      lightsLevel: 0,
      expansionLevel: 0,
      hasLift: false,
      plotIndex: 0,
      placedCars: [],
      garage: [
        { instanceId: 'sb-self-1', carId: 't1-corsa-rs', custom: { carLevel: 1 } },
      ],
      carriedCar: null,
      marketListings: [],
      ownedProperties: [],
      ownedPlots: [],
      activeCarInstanceId: null,
      friends: [],
      friendRequests: [],
      unlockedCars: ['t1-corsa-rs'],
      playerLevel: 1,
      playerXp: 65,
      achievements: ['first_ride'],
    };

    const stockMap: Record<string, StockItem> = {};
    for (const c of CAR_CATALOG) {
      stockMap[c.id] = {
        carId: c.id,
        stock: c.maxStock,
        maxStock: c.maxStock,
        nextRestockAt: null,
      };
    }

    setAuthReady(true);
    setStockByCarId(stockMap);
    selfRef.current = sandboxSelf;
    setSelf(sandboxSelf);
    setWorldReady(true);

    const engine = engineRef.current;
    const selfPub = toSelfPublicSummary(sandboxSelf);
    wsShowroomsRef.current.clear();
    wsPresencesRef.current.clear();
    wsShowroomsRef.current.set(sandboxSelf.ownerUid, selfPub);
    if (engine) {
      mergeAndSyncShowrooms();
      engine.enterWorld(sandboxSelf, []);
    }

    const incomeTimer = window.setInterval(() => {
      setSelf((prev) => {
        if (!prev || prev.incomePerSec <= 0) return prev;
        return {
          ...prev,
          money: Math.round((prev.money + prev.incomePerSec) * 100) / 100,
        };
      });
    }, 1000);

    return () => window.clearInterval(incomeTimer);
  }, [isAutostartSandbox, mergeAndSyncShowrooms]);

  // Auth initialization (Direct Google Sign-In via Firebase Auth)
  useEffect(() => {
    if (isAutostartSandbox) return;
    let cancelled = false;
    testConnection();
    const authGuardTimer = window.setTimeout(() => {
      if (!cancelled) setAuthReady(true);
    }, 4000);

    const calibrateClock = () => {
      fetch(resolveApiUrl('/api/health'))
        .then((r) => (r.ok ? r.json() : null))
        .then((info) => {
          if (info && typeof info.serverTime === 'number') {
            const offset = info.serverTime - Date.now();
            setServerClockOffset(offset);
            setFallbackServerClockOffset(offset);
          }
        })
        .catch(() => {});
    };

    resolveGoogleRedirectResult()
      .then((cred) => {
        if (cancelled) return;
        if (cred?.user) {
          setUser(cred.user);
          setAuthReady(true);
          setAuthError(null);
          setNeedsNewTabForAuth(false);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAuthReady(true);
      });

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (cancelled) return;
      window.clearTimeout(authGuardTimer);
      if (fbUser) {
        setUser((prev) => {
          if (prev && prev.uid === fbUser.uid && !prev.isServerAccount) return prev;
          return fbUser;
        });
        setAuthReady(true);
        setAuthError(null);
        setSigningIn(false);
        setNeedsNewTabForAuth(false);
        setEnterTimedOut(false);
        fbUser.getIdToken(false).catch(() => {});
        calibrateClock();
        ensureUserProfile(fbUser).catch((err) => {
          console.warn('User profile sync warning:', err);
        });
        return;
      }

      setUser(null);
      setAuthReady(true);
      wsConnectedRef.current = false;
      selfRef.current = null;
      setWorldReady(false);
      setSelf(null);
      setEnterTimedOut(false);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(authGuardTimer);
      unsub();
    };
  }, [isAutostartSandbox]);

  // WebSocket Multiplayer Connection with automatic reconnect & real-time presence
  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user) return;
    let closedByEffect = false;
    let reconnectTimer: number | null = null;
    let backoffMs = 1000;
    let enteredInThisConn = false;
    let forceRefreshNextToken = false;
    let authFailures = 0;
    let reconnectAttempts = 0;
    let isServerFullError = false;
    let isCloudLoadError = false;

    setEnterTimedOut(false);
    let enterWatchTimer: number | null = window.setTimeout(() => {
      if (!closedByEffect && !enteredInThisConn) {
        setEnterTimedOut(true);
      }
    }, 22000);

    const mergeDms = (peerUid: string, incoming: DirectMessage[]) => {
      setDmThreadsByPeer((prev) => {
        const merged = new Map<string, DirectMessage>();
        for (const m of prev[peerUid] || []) merged.set(m.id, m);
        for (const m of incoming) merged.set(m.id, m);
        const sorted = Array.from(merged.values())
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(-80);
        return { ...prev, [peerUid]: sorted };
      });
    };

    const connect = async () => {
      if (closedByEffect) return;
      isCloudLoadError = false;
      const shouldForceRefresh = forceRefreshNextToken;
      forceRefreshNextToken = false;
      const isServerAcct = Boolean(user.isServerAccount);

      // Start token fetch and (for Firebase users) cloud showroom lookup in parallel with the WebSocket handshake
      const tokenPromise = fetchUserIdTokenWithRetry(user, {
        forceRefresh: shouldForceRefresh,
        timeoutMs: 12_000,
        getCurrentUser: () => (isServerAcct ? user : auth.currentUser ?? user),
        isCancelled: () => closedByEffect,
      });
      // Prevent unhandled rejection if the WebSocket closes before onopen awaits tokenPromise
      tokenPromise.catch(() => {});
      const savedLoadPromise: Promise<LoadShowroomResult> = isServerAcct
        ? Promise.resolve({ status: 'not_found', snapshot: null })
        : withTimeoutFallback(
            loadShowroomFromFirestoreWithStatus(user.uid, user),
            10_000,
            {
              status: 'error',
              snapshot: null,
              error: 'Timed out loading saved cloud showroom.',
            },
          );

      const ws = new WebSocket(resolveWsUrl());
      wsRef.current = ws;

      ws.onopen = async () => {
        backoffMs = 1000;
        try {
          const [token, savedLoad] = await Promise.all([
            tokenPromise,
            savedLoadPromise,
          ]);
          if (closedByEffect || ws.readyState !== WebSocket.OPEN) return;
          initialCloudLoadErrorRef.current = savedLoad.status === 'error';
          if (savedLoad.status === 'error') {
            console.warn('Cloud showroom load check fell back to server check:', savedLoad.error);
          }
          // Query globally taken plots from Firestore on Firebase logins so no two players share a plot across servers
          const takenPlots = isServerAcct
            ? ([] as number[])
            : await withTimeoutFallback(
                fetchTakenPlotIndicesFromFirestore(user.uid, currentLobbyIdRef.current).catch(() => []),
                2500,
                [] as number[],
              );
          if (closedByEffect || ws.readyState !== WebSocket.OPEN) return;
          ws.send(
            JSON.stringify({
              type: 'auth',
              token,
              displayName: user.displayName || undefined,
              lobbyId: currentLobbyIdRef.current,
              savedSnapshot: savedLoad.snapshot,
              savedSnapshotStatus: savedLoad.status,
              takenPlots,
            } satisfies WsClientMessage),
          );
        } catch (err) {
          if (closedByEffect) return;
          console.warn('Sign-in token fetch timed out or failed, retrying silently:', err);
          forceRefreshNextToken = true;
          try {
            ws.close();
          } catch {
            // ignore close error
          }
        }
      };

      ws.onmessage = (event) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as WsServerMessage;
        } catch {
          return;
        }

        const engine = engineRef.current;
        switch (msg.type) {
          case 'world:init': {
            wsConnectedRef.current = true;
            disconnectTokenRef.current = msg.disconnectToken || null;
            enteredInThisConn = true;
            authFailures = 0;
            reconnectAttempts = 0;
            isServerFullError = false;
            isCloudLoadError = false;
            if (enterWatchTimer !== null) {
              window.clearTimeout(enterWatchTimer);
              enterWatchTimer = null;
            }
            setAuthError(null);
            setEnterTimedOut(false);

            if (msg.settings) {
              applyPlayerSettings(msg.settings, true);
            }
            if (!isServerAcct) {
              loadUserSettingsFromFirestore(msg.self.ownerUid)
                .then((fsSettings) => {
                  if (!fsSettings || closedByEffect) return;
                  const serverDefaultSig = JSON.stringify(DEFAULT_PLAYER_SETTINGS);
                  const msgSig = msg.settings ? JSON.stringify(sanitizeUserSettingsForFirestore(msg.settings)) : serverDefaultSig;
                  if (msgSig === serverDefaultSig && JSON.stringify(fsSettings) !== serverDefaultSig) {
                    applyPlayerSettings(fsSettings, true);
                    if (ws.readyState === WebSocket.OPEN) {
                      ws.send(JSON.stringify({ type: 'settings:update', settings: fsSettings } satisfies WsClientMessage));
                    }
                  }
                })
                .catch(() => {});
            }

            const lobbyChanged =
              lastLobbyForChatRef.current !== null && lastLobbyForChatRef.current !== msg.lobbyId;
            lastLobbyForChatRef.current = msg.lobbyId;

            selfRef.current = msg.self;
            setCurrentLobbyId(msg.lobbyId);
            setLobbies(msg.lobbies);
            setSelf(msg.self);
            setFriendsStatus(msg.friendsStatus);
            const stockObj: Record<string, StockItem> = {};
            for (const item of msg.stock) stockObj[item.carId] = item;
            setStockByCarId(stockObj);
            setNextGlobalRestockAt(msg.nextGlobalRestockAt);
            setServerClockOffset(msg.serverTime - Date.now());
            setFallbackServerClockOffset(msg.serverTime - Date.now());

            if (lobbyChanged) {
              setChat(msg.chat);
            } else {
              setChat((prev) => {
                const merged = new Map<string, ChatMessage>();
                for (const m of prev) merged.set(m.id, m);
                for (const m of msg.chat) merged.set(m.id, m);
                return Array.from(merged.values())
                  .sort((a, b) => a.timestamp - b.timestamp)
                  .slice(-50);
              });
            }
            for (const m of msg.chat) {
              seenIncomingChatIdsRef.current.add(m.id);
            }

            setLeaderboard(msg.leaderboard);
            setWorldReady(true);

            const initNow = Date.now();
            const alignedNow = getAlignedServerNowMs();
            wsShowroomsRef.current.clear();
            wsShowroomSeenAtRef.current.clear();
            for (const sr of msg.showrooms) {
              wsShowroomsRef.current.set(sr.ownerUid, sr);
              wsShowroomSeenAtRef.current.set(sr.ownerUid, initNow);
            }
            wsPresencesRef.current.clear();
            for (const p of msg.players) {
              recentlyLeftWsAtRef.current.delete(p.uid);
              wsPresencesRef.current.set(p.uid, p);
              lastWsMoveAtRef.current.set(p.uid, alignedNow);
            }

            const alreadyInSameLobby = Boolean(engine && engine.isInWorld() && !lobbyChanged);
            if (engine) {
              if (!alreadyInSameLobby) {
                engine.enterWorld(msg.self, msg.players);
              } else {
                engine.updateSelfSnapshot(msg.self);
              }
              mergeAndSyncShowrooms();
              syncMergedRemotePlayers();
              if (alreadyInSameLobby) {
                engine.emitPresenceNow();
              }
            }
            lastFirestoreSaveRef.current = Date.now();
            plotReassignAttemptsRef.current = 0;
            sentSoldReconcileIdsRef.current.clear();
            reconcileSoldListingDocs();
            if (!isServerAcct) {
              const initListingsKey = JSON.stringify(msg.self.marketListings || []);
              if (initListingsKey !== lastMarketListingsKeyRef.current) {
                lastMarketListingsKeyRef.current = initListingsKey;
                syncMyMarketplaceListingsToFirestore(msg.self.ownerUid, msg.self.marketListings || []).catch(() => {});
              }
              const selfIsStarter =
                getShowroomProgressScore(msg.self) === 0 &&
                msg.self.money <= STARTING_MONEY &&
                (msg.self.friends?.length || 0) === 0;
              if (initialCloudLoadErrorRef.current && selfIsStarter) {
                window.setTimeout(async () => {
                  if (closedByEffect || !userRef.current) return;
                  const retryCloud = await loadShowroomFromFirestoreWithStatus(msg.self.ownerUid, userRef.current).catch(
                    () => ({ status: 'error' as const, snapshot: null }),
                  );
                  if (closedByEffect) return;
                  if (retryCloud.status === 'found' && retryCloud.snapshot) {
                    const cloudHasRealProgress =
                      getShowroomProgressScore(retryCloud.snapshot) > 0 ||
                      retryCloud.snapshot.money > STARTING_MONEY ||
                      (retryCloud.snapshot.friends?.length || 0) > 0;
                    if (cloudHasRealProgress && ws.readyState === WebSocket.OPEN) {
                      initialCloudLoadErrorRef.current = false;
                      const tok = await fetchUserIdTokenWithRetry(userRef.current, {
                        forceRefresh: false,
                        timeoutMs: 8000,
                      }).catch(() => '');
                      if (tok && ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'cloud:hydrate', token: tok } satisfies WsClientMessage));
                      }
                      return;
                    }
                  }
                  if (retryCloud.status === 'not_found') {
                    initialCloudLoadErrorRef.current = false;
                    if (selfRef.current) {
                      saveShowroomToFirestore(selfRef.current).catch(() => {});
                    }
                  }
                }, 1200);
              } else {
                initialCloudLoadErrorRef.current = false;
                saveShowroomToFirestore(msg.self).catch(() => {});
              }
              claimPlotInFirestore(msg.self.plotIndex)
                .then(async (claimed) => {
                  if (!claimed && ws.readyState === WebSocket.OPEN && plotReassignAttemptsRef.current < 4) {
                    plotReassignAttemptsRef.current += 1;
                    const fetched = await fetchTakenPlotIndicesFromFirestore(
                      msg.self.ownerUid,
                      currentLobbyIdRef.current,
                    ).catch(() => []);
                    const takenPlots = Array.from(new Set([...fetched, msg.self.plotIndex]));
                    if (ws.readyState === WebSocket.OPEN) {
                      ws.send(JSON.stringify({ type: 'plot:reassign', takenPlots } satisfies WsClientMessage));
                    }
                  }
                })
                .catch(() => {});
            }

            const selfPresence = msg.players.find((p) => p.uid === msg.self.ownerUid);
            const liveDbg = alreadyInSameLobby ? engine?.getDebugState() : null;
            lastSyncedPlotRef.current = { lobbyId: msg.lobbyId, plotIndex: msg.self.plotIndex };
            lastPresencePushRef.current = {
              at: Date.now(),
              x: liveDbg ? liveDbg.x : (selfPresence?.x ?? 0),
              y: liveDbg ? liveDbg.y : (selfPresence?.y ?? 0),
              z: liveDbg ? liveDbg.z : (selfPresence?.z ?? 12),
              rotY: liveDbg ? liveDbg.rotY : (selfPresence?.rotY ?? Math.PI),
              anim: liveDbg?.anim || selfPresence?.anim || 'idle',
              driving: Boolean(liveDbg ? liveDbg.isDriving : selfPresence?.driving),
              airborne: Boolean(liveDbg ? liveDbg.jumpOffsetY > 0.05 : selfPresence?.airborne),
              carriedCarId: msg.self.carriedCar?.carId || selfPresence?.carriedCar?.carId || null,
            };
            const selfPosX = liveDbg ? liveDbg.x : (selfPresence?.x ?? 0);
            const selfPosY = liveDbg ? liveDbg.y : (selfPresence?.y ?? 0);
            const selfPosZ = liveDbg ? liveDbg.z : (selfPresence?.z ?? 12);
            const selfRotY = liveDbg ? liveDbg.rotY : (selfPresence?.rotY ?? Math.PI);
            const selfAnim = liveDbg?.anim || selfPresence?.anim || 'idle';
            const selfFloor = liveDbg ? liveDbg.localFloor : (selfPresence?.floor ?? 1);
            const selfAirborne = Boolean(liveDbg ? liveDbg.jumpOffsetY > 0.05 : selfPresence?.airborne);
            const selfDriving = liveDbg ? liveDbg.drivingSync : (selfPresence?.driving ?? null);

            lastRtdbPushRef.current = {
              at: Date.now(),
              x: selfPosX,
              y: selfPosY,
              z: selfPosZ,
              rotY: selfRotY,
              anim: selfAnim,
              driving: Boolean(selfDriving),
              airborne: selfAirborne,
              carriedCarId: msg.self.carriedCar?.carId || selfPresence?.carriedCar?.carId || null,
            };
            void pushRtdbPresence({
              uid: msg.self.ownerUid,
              name: msg.self.ownerName,
              avatarColor: msg.self.avatarColor,
              online: true,
              lobbyId: msg.lobbyId,
              plotIndex: msg.self.plotIndex,
              x: selfPosX,
              y: selfPosY,
              z: selfPosZ,
              rotY: selfRotY,
              anim: selfAnim,
              floor: selfFloor,
              airborne: selfAirborne,
              driving: selfDriving,
              carriedCar: selfPresence?.carriedCar ?? null,
            });
            void pushRtdbLiveShowroom(msg.lobbyId, toSelfPublicSummary(msg.self));

            if (!isServerAcct) {
              setPresenceInFirestore({
                uid: msg.self.ownerUid,
                name: msg.self.ownerName,
                avatarColor: msg.self.avatarColor,
                online: true,
                lobbyId: msg.lobbyId,
                plotIndex: msg.self.plotIndex,
                updatedAt: Date.now(),
                x: selfPosX,
                y: selfPosY,
                z: selfPosZ,
                rotY: selfRotY,
                anim: selfAnim,
                floor: selfFloor,
                airborne: selfAirborne,
                driving: selfDriving,
                carriedCar: selfPresence?.carriedCar ?? null,
              }).catch(() => {});
            }

            if (activeChatPeerUidRef.current && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'dm:history', peerUid: activeChatPeerUidRef.current }));
            }
            if (voiceChannelRef.current !== 'none' && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'voice:join',
                  channel: voiceChannelRef.current,
                  muted: voiceMutedRef.current,
                } satisfies WsClientMessage),
              );
            }
            break;
          }
          case 'world:resynced': {
            wsConnectedRef.current = true;
            const resyncNow = Date.now();
            setServerClockOffset(msg.serverTime - resyncNow);
            setFallbackServerClockOffset(msg.serverTime - resyncNow);
            const alignedNow = getAlignedServerNowMs();

            if (msg.settings) {
              applyPlayerSettings(msg.settings, true);
            }
            selfRef.current = msg.self;
            setLobbies(msg.lobbies);
            setSelf(msg.self);
            setFriendsStatus(msg.friendsStatus);
            const stockObj: Record<string, StockItem> = {};
            for (const item of msg.stock) stockObj[item.carId] = item;
            setStockByCarId(stockObj);
            setNextGlobalRestockAt(msg.nextGlobalRestockAt);
            setLeaderboard(msg.leaderboard);
            setChat((prev) => {
              const merged = new Map<string, ChatMessage>();
              for (const m of prev) merged.set(m.id, m);
              for (const m of msg.chat) merged.set(m.id, m);
              return Array.from(merged.values())
                .sort((a, b) => a.timestamp - b.timestamp)
                .slice(-50);
            });

            wsShowroomsRef.current.clear();
            wsShowroomSeenAtRef.current.clear();
            for (const sr of msg.showrooms) {
              wsShowroomsRef.current.set(sr.ownerUid, sr);
              wsShowroomSeenAtRef.current.set(sr.ownerUid, resyncNow);
            }
            wsPresencesRef.current.clear();
            for (const p of msg.players) {
              recentlyLeftWsAtRef.current.delete(p.uid);
              wsPresencesRef.current.set(p.uid, p);
              lastWsMoveAtRef.current.set(p.uid, alignedNow);
            }

            if (engine) {
              engine.updateSelfSnapshot(msg.self);
              const selfUid = msg.self.ownerUid;
              const onlinePresences = mergeLobbyPresences(
                selfUid,
                getCombinedCloudPresences(),
                wsPresencesRef.current.values(),
                lastWsMoveAtRef.current,
                Math.max(alignedNow, getRtdbAlignedNowMs()),
                FIRESTORE_PRESENCE_TTL_MS,
                recentlyLeftWsAtRef.current,
              );
              const activeOnlineUids = new Set<string>(onlinePresences.map((p) => p.uid));
              activeOnlineUids.add(selfUid);
              const liveWsUids = wsConnectedRef.current ? new Set<string>(wsPresencesRef.current.keys()) : undefined;
              const mergedShowrooms = mergePublicShowrooms(
                getCombinedCloudShowrooms(),
                wsShowroomsRef.current.values(),
                toSelfPublicSummary(msg.self),
                activeOnlineUids,
                wsShowroomSeenAtRef.current,
                resyncNow,
                liveWsUids,
              );
              engine.dedupeAndResync(mergedShowrooms, onlinePresences);
            }
            mergeAndSyncShowrooms();
            syncMergedRemotePlayers();
            reconcileSoldListingDocs();
            break;
          }
          case 'auth:error':
            if (msg.code === 'SERVER_FULL' || msg.message.includes('SERVER FULL')) {
              isServerFullError = true;
              setAuthError(msg.message);
              setEnterTimedOut(true);
              break;
            }
            if (msg.code === 'CLOUD_LOAD') {
              forceRefreshNextToken = true;
              break;
            }
            authFailures += 1;
            forceRefreshNextToken = true;
            if (authFailures >= 3) {
              setEnterTimedOut(true);
            }
            break;
          case 'lobbies:updated':
            setLobbies(msg.lobbies);
            break;
          case 'friends:updated':
            setFriendsStatus(msg.friendsStatus);
            break;
          case 'player:joined':
            recentlyLeftWsAtRef.current.delete(msg.player.uid);
            wsPresencesRef.current.set(msg.player.uid, msg.player);
            lastWsMoveAtRef.current.set(msg.player.uid, getAlignedServerNowMs());
            engine?.addOrUpdateRemotePlayer(msg.player, { isJoinEvent: true });
            syncMergedRemotePlayers();
            mergeAndSyncShowrooms();
            break;
          case 'player:moved': {
            const wasUnknownPeer =
              !wsPresencesRef.current.has(msg.player.uid) || !livePeerUidsRef.current.has(msg.player.uid);
            recentlyLeftWsAtRef.current.delete(msg.player.uid);
            wsPresencesRef.current.set(msg.player.uid, msg.player);
            lastWsMoveAtRef.current.set(msg.player.uid, getAlignedServerNowMs());
            engine?.addOrUpdateRemotePlayer(msg.player);
            if (wasUnknownPeer) {
              syncMergedRemotePlayers();
              mergeAndSyncShowrooms();
            }
            break;
          }
          case 'player:left':
            wsPresencesRef.current.delete(msg.uid);
            wsShowroomsRef.current.delete(msg.uid);
            wsShowroomSeenAtRef.current.delete(msg.uid);
            fsPresencesRef.current.delete(msg.uid);
            fsShowroomsRef.current.delete(msg.uid);
            rtdbPresencesRef.current.delete(msg.uid);
            rtdbShowroomsRef.current.delete(msg.uid);
            lastWsMoveAtRef.current.delete(msg.uid);
            recentlyLeftWsAtRef.current.set(msg.uid, Math.max(getAlignedServerNowMs(), getRtdbAlignedNowMs()));
            engine?.removeRemotePlayer(msg.uid);
            engine?.removeShowroom(msg.uid);
            if (msg.name) {
              showToast(`${msg.name} left the city`, 'ok');
            }
            syncMergedRemotePlayers();
            mergeAndSyncShowrooms();
            break;
          case 'self:updated': {
            const prevSnap = selfRef.current;
            const mergedFriendIds = Array.from(
              new Set([
                ...(msg.self.friends || []).filter((id) => !removedFriendUidsRef.current.has(id)),
                ...rtdbFriendshipUidsRef.current,
              ]),
            );
            const sameFriends =
              mergedFriendIds.length === (msg.self.friends || []).length &&
              mergedFriendIds.every((id, idx) => id === (msg.self.friends || [])[idx]);
            const syncedSelf = sameFriends ? msg.self : { ...msg.self, friends: mergedFriendIds };

            selfRef.current = syncedSelf;
            setDealershipError(null);
            setSelf(syncedSelf);
            if ((syncedSelf.friends || []).length > 0) {
              const friendSet = new Set(syncedSelf.friends);
              setFsOutgoingRequests((prev) =>
                prev.some((o) => friendSet.has(o.toUid))
                  ? prev.filter((o) => !friendSet.has(o.toUid))
                  : prev,
              );
            }
            engine?.updateSelfSnapshot(syncedSelf);
            wsShowroomsRef.current.set(
              syncedSelf.ownerUid,
              toSelfPublicSummary({ ...syncedSelf, updatedAt: syncedSelf.updatedAt || Date.now() }),
            );
            wsShowroomSeenAtRef.current.set(syncedSelf.ownerUid, Date.now());
            mergeAndSyncShowrooms();
            const plotChanged =
              !lastSyncedPlotRef.current || lastSyncedPlotRef.current.plotIndex !== syncedSelf.plotIndex;
            const carriedChanged =
              (prevSnap?.carriedCar?.instanceId || '') !== (syncedSelf.carriedCar?.instanceId || '');
            if (plotChanged) {
              lastSyncedPlotRef.current = {
                lobbyId: currentLobbyIdRef.current,
                plotIndex: syncedSelf.plotIndex,
              };
              claimPlotInFirestore(syncedSelf.plotIndex)
                .then(async (claimed) => {
                  if (!claimed && ws.readyState === WebSocket.OPEN && plotReassignAttemptsRef.current < 4) {
                    plotReassignAttemptsRef.current += 1;
                    const fetched = await fetchTakenPlotIndicesFromFirestore(
                      syncedSelf.ownerUid,
                      currentLobbyIdRef.current,
                    ).catch(() => []);
                    const takenPlots = Array.from(new Set([...fetched, syncedSelf.plotIndex]));
                    if (ws.readyState === WebSocket.OPEN) {
                      ws.send(JSON.stringify({ type: 'plot:reassign', takenPlots } satisfies WsClientMessage));
                    }
                  }
                })
                .catch(() => {});
            }
            if (plotChanged || carriedChanged) {
              const dbg = engine?.getDebugState();
              setPresenceInFirestore({
                uid: syncedSelf.ownerUid,
                name: syncedSelf.ownerName,
                avatarColor: syncedSelf.avatarColor,
                online: true,
                lobbyId: currentLobbyIdRef.current,
                plotIndex: syncedSelf.plotIndex,
                updatedAt: Date.now(),
                ...(dbg
                  ? {
                      x: dbg.x,
                      y: dbg.y,
                      z: dbg.z,
                      rotY: dbg.rotY,
                      anim: dbg.anim,
                      floor: dbg.localFloor,
                      airborne: dbg.jumpOffsetY > 0.05,
                      driving: dbg.drivingSync,
                    }
                  : {}),
                carriedCar: syncedSelf.carriedCar
                  ? {
                      carId: syncedSelf.carriedCar.carId,
                      color:
                        syncedSelf.carriedCar.color ||
                        CAR_BY_ID[syncedSelf.carriedCar.carId]?.primaryColor ||
                        '#38bdf8',
                    }
                  : null,
              }).catch(() => {});
            }
            if (msg.notice) {
              showToast(msg.notice, 'ok');
            }
            if (msg.tx) {
              recordTransactionInFirestore(msg.tx).catch(() => {});
              if (msg.tx.kind === 'land_buy') {
                const idxNum = parseInt(String(msg.tx.itemId || '').replace(/[^0-9]/g, ''), 10);
                if (Number.isFinite(idxNum) && idxNum >= 1000) {
                  claimPlotInFirestore(idxNum)
                    .then((claimed) => {
                      if (!claimed && ws.readyState === WebSocket.OPEN) {
                        ws.send(
                          JSON.stringify({
                            type: 'land:rollbackConflict',
                            plotIndex: idxNum,
                            clientTxId: makeClientTxId(),
                          } satisfies WsClientMessage),
                        );
                        showToast('That plot was just claimed by another player — refunded.', 'err');
                      }
                    })
                    .catch(() => {});
                }
              }
            }
            const listingsKey = JSON.stringify(syncedSelf.marketListings || []);
            if (listingsKey !== lastMarketListingsKeyRef.current) {
              lastMarketListingsKeyRef.current = listingsKey;
              syncMyMarketplaceListingsToRtdb(
                syncedSelf.ownerUid,
                syncedSelf.ownerName,
                syncedSelf.marketListings || [],
              ).catch(() => {});
              syncMyMarketplaceListingsToFirestore(syncedSelf.ownerUid, syncedSelf.marketListings || []).catch(() => {});
            }
            reconcileSoldListingDocs();
            lastFirestoreSaveRef.current = Date.now();
            const isExplicitReset = Boolean(msg.notice && msg.notice.toLowerCase().includes('reset'));
            void pushRtdbLiveShowroom(currentLobbyIdRef.current, toSelfPublicSummary(syncedSelf));
            saveShowroomToRtdbBackup(
              syncedSelf,
              isExplicitReset ? { allowEmptyOverwrite: true } : undefined,
            ).catch(() => {});
            saveShowroomToFirestore(syncedSelf, isExplicitReset ? { allowEmptyOverwrite: true } : undefined).catch(
              () => {},
            );
            break;
          }
          case 'economy:tick':
            setSelf((prev) => {
              if (!prev) return prev;
              const updated = { ...prev, money: msg.money, incomePerSec: msg.incomePerSec };
              selfRef.current = updated;
              const now = Date.now();
              if (
                msg.incomePerSec > 0 &&
                !userRef.current?.isServerAccount &&
                now - lastFirestoreSaveRef.current > 5_000
              ) {
                lastFirestoreSaveRef.current = now;
                saveShowroomToFirestore(updated).catch(() => {});
              }
              return updated;
            });
            break;
          case 'showroom:updated':
            wsShowroomsRef.current.set(msg.showroom.ownerUid, msg.showroom);
            wsShowroomSeenAtRef.current.set(msg.showroom.ownerUid, Date.now());
            mergeAndSyncShowrooms();
            break;
          case 'showroom:removed':
            wsShowroomsRef.current.delete(msg.uid);
            wsShowroomSeenAtRef.current.delete(msg.uid);
            fsShowroomsRef.current.delete(msg.uid);
            rtdbShowroomsRef.current.delete(msg.uid);
            mergeAndSyncShowrooms();
            setZone((prev) => {
              if (prev.showroom?.ownerUid === msg.uid) {
                return { kind: 'city', localFloor: 1 };
              }
              return prev;
            });
            setMarketplaceTarget((prev) => {
              if (prev && prev.ownerUid === msg.uid) {
                if (activeModalRef.current === 'marketplace') {
                  setActiveModal('none');
                  showToast('That player went offline.', 'err');
                }
                return null;
              }
              return prev;
            });
            break;
          case 'stock:updated':
            setStockByCarId((prev) => {
              const next = { ...prev };
              for (const item of msg.items) next[item.carId] = item;
              return next;
            });
            setNextGlobalRestockAt(msg.nextGlobalRestockAt);
            setServerClockOffset(msg.serverTime - Date.now());
            setFallbackServerClockOffset(msg.serverTime - Date.now());
            break;
          case 'chat:message':
            setChat((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev.slice(-49), msg.message];
            });
            engine?.showPlayerChatBubble(msg.message.uid, msg.message.text, 5000);
            if (!seenIncomingChatIdsRef.current.has(msg.message.id)) {
              if (seenIncomingChatIdsRef.current.size > 400) seenIncomingChatIdsRef.current.clear();
              seenIncomingChatIdsRef.current.add(msg.message.id);
              if (
                msg.message.uid !== selfRef.current?.ownerUid &&
                ((!chatOpenRef.current && activeModalRef.current !== 'chat') ||
                  activeChatPeerUidRef.current !== null)
              ) {
                setUnreadChat((n) => Math.min(99, n + 1));
              }
            }
            break;
          case 'dm:history':
            mergeDms(msg.peerUid, msg.messages);
            break;
          case 'dm:message': {
            const selfUid = selfRef.current?.ownerUid;
            const dm = msg.message;
            const peerUid = dm.fromUid === selfUid ? dm.toUid : dm.fromUid;
            if (!peerUid) break;
            mergeDms(peerUid, [dm]);
            if (dm.fromUid !== selfUid && !seenIncomingDmIdsRef.current.has(dm.id)) {
              if (seenIncomingDmIdsRef.current.size > 400) seenIncomingDmIdsRef.current.clear();
              seenIncomingDmIdsRef.current.add(dm.id);
              const viewingThisThread =
                (chatOpenRef.current || activeModalRef.current === 'chat') &&
                activeChatPeerUidRef.current === peerUid;
              if (!viewingThisThread) {
                setUnreadDmByPeer((prev) => ({
                  ...prev,
                  [peerUid]: Math.min(99, (prev[peerUid] || 0) + 1),
                }));
                showToast(`Message from ${dm.senderName}`, 'ok');
              }
            }
            break;
          }
          case 'leaderboard:updated':
            setLeaderboard(msg.leaderboard);
            break;
          case 'voice:state':
            setWsVoicePeers(msg.peers);
            break;
          case 'voice:signal':
            voiceManagerRef.current
              ?.handleSignal({
                fromUid: msg.fromUid,
                channel: msg.channel,
                kind: msg.kind,
                payload: msg.payload,
              })
              .catch(() => {});
            break;
          case 'action:error': {
            const pendingFallback = pendingMarketFallbackRef.current;
            const errLower = (msg.message || '').toLowerCase();
            if (
              pendingFallback &&
              (errLower.includes('offline') ||
                errLower.includes('not found') ||
                errLower.includes('already sold') ||
                errLower.includes('removed'))
            ) {
              pendingMarketFallbackRef.current = null;
              void (async () => {
                try {
                  const buyerSnap = selfRef.current;
                  if (!buyerSnap) return;
                  let txRes = await buyListingTransactionInRtdb({
                    instanceId: pendingFallback.instanceId,
                    sellerUid: pendingFallback.sellerUid,
                    buyerUid: buyerSnap.ownerUid,
                    buyerName: buyerSnap.ownerName,
                    lobbyId: currentLobbyIdRef.current,
                    fallbackListing: pendingFallback.listing,
                  });
                  if (!txRes.ok || !txRes.doc) {
                    const fsRes = await buyListingTransactionInFirestore(
                      pendingFallback.instanceId,
                      pendingFallback.sellerUid,
                    );
                    if (fsRes.ok && fsRes.doc) {
                      txRes = {
                        ok: true,
                        doc: {
                          ...fsRes.doc,
                          status: fsRes.doc.status === 'sold' ? 'sold' : 'active',
                          sellerUid: fsRes.doc.sellerUid,
                          sellerName: fsRes.doc.sellerName,
                          instanceId: fsRes.doc.instanceId || pendingFallback.instanceId,
                          carId: fsRes.doc.carId,
                          price: Number(fsRes.doc.price) || pendingFallback.price,
                          color: fsRes.doc.color,
                          custom: fsRes.doc.custom,
                        },
                      };
                    }
                  }
                  if (!txRes.ok || !txRes.doc) {
                    sfx.playError();
                    showToast(txRes.reason || 'That car has already been sold or removed.', 'err');
                    return;
                  }
                  const finalPrice = Number(txRes.doc.price);
                  const buyerMoney = Number(selfRef.current?.money ?? 0);
                  if (!Number.isFinite(finalPrice) || finalPrice <= 0 || buyerMoney + 1e-6 < finalPrice) {
                    triggerNotEnoughMoney();
                    return;
                  }
                  sfx.playBuy();
                  sendWsRef.current({
                    type: 'market:claimExternalBuy',
                    sellerUid: txRes.doc.sellerUid,
                    sellerName: txRes.doc.sellerName,
                    instanceId: txRes.doc.instanceId || pendingFallback.instanceId,
                    carId: txRes.doc.carId,
                    price: finalPrice,
                    color: txRes.doc.color,
                    custom: txRes.doc.custom,
                    clientTxId: makeClientTxId(),
                  });
                } finally {
                  marketBuyLockRef.current = null;
                }
              })();
              break;
            }
            pendingMarketFallbackRef.current = null;
            marketBuyLockRef.current = null;
            if (msg.code === 'NOT_ENOUGH_MONEY' || msg.message.toUpperCase() === 'NOT ENOUGH MONEY') {
              triggerNotEnoughMoney();
            } else {
              sfx.playError();
              setDealershipError(msg.message);
              showToast(msg.message, 'err');
            }
            break;
          }
        }
      };

      ws.onerror = () => {
        if (!closedByEffect && !enteredInThisConn) {
          setEnterTimedOut(true);
        }
      };

      ws.onclose = () => {
        wsConnectedRef.current = false;
        if (closedByEffect) return;
        if (!enteredInThisConn && isCloudLoadError) {
          isCloudLoadError = false;
        }
        if (!enteredInThisConn && isServerFullError) {
          reconnectTimer = window.setTimeout(connect, 10_000);
          return;
        }
        reconnectAttempts += 1;
        if (!enteredInThisConn && reconnectAttempts >= 3) {
          setEnterTimedOut(true);
        }
        reconnectTimer = window.setTimeout(connect, backoffMs);
        backoffMs = Math.min(8000, backoffMs * 1.5);
      };
    };

    const handlePageHide = () => {
      wsConnectedRef.current = false;
      const snap = selfRef.current;
      const uidForBeacon = snap?.ownerUid || user?.uid;
      if (uidForBeacon && disconnectTokenRef.current) {
        const offlinePayload = JSON.stringify({ uid: uidForBeacon, token: disconnectTokenRef.current });
        try {
          if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
            navigator.sendBeacon(resolveApiUrl('/api/offline'), offlinePayload);
          }
          if (typeof fetch !== 'undefined') {
            fetch(resolveApiUrl('/api/offline'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: offlinePayload,
              keepalive: true,
            }).catch(() => {});
          }
        } catch {
          // ignore beacon error
        }
      }
      if (uidForBeacon) {
        clearRtdbLiveSessionImmediate(currentLobbyIdRef.current, uidForBeacon);
      }
      if (snap) {
        saveShowroomToRtdbBackup(snap).catch(() => {});
        saveShowroomToFirestore(snap).catch(() => {});
        setPresenceInFirestore({
          uid: snap.ownerUid,
          name: snap.ownerName,
          avatarColor: snap.avatarColor,
          online: false,
          lobbyId: currentLobbyIdRef.current,
          plotIndex: snap.plotIndex,
          updatedAt: Date.now(),
        }).catch(() => {});
        if (voiceChannelRef.current !== 'none') {
          upsertVoiceSessionInFirestore({
            uid: snap.ownerUid,
            name: snap.ownerName,
            avatarColor: snap.avatarColor,
            channel: 'none',
            lobbyId: currentLobbyIdRef.current,
            muted: true,
            speaking: false,
          }).catch(() => {});
        }
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.close(1000, 'pagehide');
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        const snap = selfRef.current;
        if (snap) {
          saveShowroomToFirestore(snap).catch(() => {});
        }
        return;
      }
      if (document.visibilityState !== 'visible') return;
      const snap = selfRef.current;
      const engine = engineRef.current;
      if (snap && engine) {
        const dbg = engine.getDebugState();
        const now = Date.now();
        lastPresencePushRef.current = {
          at: now,
          x: dbg.x,
          y: dbg.y,
          z: dbg.z,
          rotY: dbg.rotY,
          anim: dbg.anim,
          driving: dbg.isDriving,
          airborne: dbg.jumpOffsetY > 0.05,
          carriedCarId: snap.carriedCar?.carId || null,
        };
        setPresenceInFirestore({
          uid: snap.ownerUid,
          name: snap.ownerName,
          avatarColor: snap.avatarColor,
          online: true,
          lobbyId: currentLobbyIdRef.current,
          plotIndex: snap.plotIndex,
          updatedAt: now,
          x: dbg.x,
          y: dbg.y,
          z: dbg.z,
          rotY: dbg.rotY,
          anim: dbg.anim,
          floor: dbg.localFloor,
          airborne: dbg.jumpOffsetY > 0.05,
          driving: dbg.drivingSync,
          carriedCar: snap.carriedCar
            ? {
                carId: snap.carriedCar.carId,
                color: snap.carriedCar.color || CAR_BY_ID[snap.carriedCar.carId]?.primaryColor || '#38bdf8',
              }
            : null,
        }).catch(() => {});
      }
      if (
        !wsRef.current ||
        wsRef.current.readyState === WebSocket.CLOSED ||
        wsRef.current.readyState === WebSocket.CLOSING
      ) {
        setWsRetryNonce((n) => n + 1);
      }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    connect();

    return () => {
      closedByEffect = true;
      wsConnectedRef.current = false;
      if (enterWatchTimer !== null) window.clearTimeout(enterWatchTimer);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [isAutostartSandbox, authReady, user, wsRetryNonce, showToast, triggerNotEnoughMoney, mergeAndSyncShowrooms, syncMergedRemotePlayers, applyPlayerSettings]);

  // Safety sync: ensure CityEngine enters world whenever worldReady + self become ready
  useEffect(() => {
    if (isAutostartSandbox || !worldReady || !self) return;
    const engine = engineRef.current;
    if (engine && !engine.isInWorld()) {
      engine.enterWorld(self, Array.from(wsPresencesRef.current.values()));
      mergeAndSyncShowrooms();
      syncMergedRemotePlayers();
    }
  }, [isAutostartSandbox, worldReady, self, mergeAndSyncShowrooms, syncMergedRemotePlayers]);

  // Real-time Firestore showrooms & player presence sync + idle keep-alive heartbeat
  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user || !worldReady) return;
    fsPresencesRef.current.clear();
    const isServerAcct = Boolean(user.isServerAccount);
    const unsubShowrooms = isServerAcct
      ? () => {}
      : subscribeAllShowroomsFromFirestore((summaries) => {
          fsShowroomsRef.current.clear();
          for (const s of summaries) {
            fsShowroomsRef.current.set(s.ownerUid, s);
          }
          setFsShowroomsSnapshot(summaries);
          mergeAndSyncShowrooms();
        });
    const unsubPlotClaims = isServerAcct
      ? () => {}
      : subscribePlotClaimsFromFirestore((claims) => {
          setFsPlotClaims(claims);
        });
    const unsubSoldListings = isServerAcct
      ? () => {}
      : subscribeSoldMarketplaceListingsForSeller(user.uid, (soldDocs) => {
          for (const soldDoc of soldDocs) {
            pendingSoldDocsRef.current.set(soldDoc.id, soldDoc);
          }
          reconcileSoldListingDocs();
        });
    const unsubPresence = isServerAcct
      ? () => {}
      : subscribeLobbyPresenceFromFirestore(currentLobbyId, (players) => {
          fsPresencesRef.current.clear();
          for (const p of players) {
            fsPresencesRef.current.set(p.uid, p);
          }
          syncMergedRemotePlayers();
          mergeAndSyncShowrooms();
        });
    const heartbeat = window.setInterval(() => {
      const snap = selfRef.current;
      const engine = engineRef.current;
      if (!snap || !engine) return;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' } satisfies WsClientMessage));
      }
      if (!isServerAcct) {
        const now = Date.now();
        const pushInterval = wsConnectedRef.current ? 18_000 : 8_000;
        if (now - lastPresencePushRef.current.at >= pushInterval) {
          const dbg = engine.getDebugState();
          const airborne = dbg.jumpOffsetY > 0.05;
          lastPresencePushRef.current = {
            at: now,
            x: dbg.x,
            y: dbg.y,
            z: dbg.z,
            rotY: dbg.rotY,
            anim: dbg.anim,
            driving: dbg.isDriving,
            airborne,
            carriedCarId: snap.carriedCar?.carId || null,
          };
          setPresenceInFirestore({
            uid: snap.ownerUid,
            name: snap.ownerName,
            avatarColor: snap.avatarColor,
            online: true,
            lobbyId: currentLobbyIdRef.current,
            plotIndex: snap.plotIndex,
            updatedAt: now,
            x: dbg.x,
            y: dbg.y,
            z: dbg.z,
            rotY: dbg.rotY,
            anim: dbg.anim,
            floor: dbg.localFloor,
            airborne,
            driving: dbg.drivingSync,
            carriedCar: snap.carriedCar
              ? {
                  carId: snap.carriedCar.carId,
                  color: snap.carriedCar.color || CAR_BY_ID[snap.carriedCar.carId]?.primaryColor || '#38bdf8',
                }
              : null,
          }).catch(() => {});
        }
      }
      syncMergedRemotePlayers();
      mergeAndSyncShowrooms();
    }, 2500);
    return () => {
      window.clearInterval(heartbeat);
      unsubShowrooms();
      unsubPlotClaims();
      unsubSoldListings();
      unsubPresence();
    };
  }, [isAutostartSandbox, authReady, user, worldReady, currentLobbyId, fsResyncNonce, mergeAndSyncShowrooms, syncMergedRemotePlayers]);

  // Real-time Firebase RTDB presence (.onDisconnect() automatic cleanup) & live showrooms/plots sync
  useEffect(() => {
    const activeUid = self?.ownerUid || user?.uid;
    if (isAutostartSandbox || !authReady || !user || !worldReady || !activeUid) return;
    rtdbPresencesRef.current.clear();
    rtdbShowroomsRef.current.clear();

    const buildCurrentPresenceInput = () => {
      const snap = selfRef.current;
      if (!snap) return null;
      const dbg = engineRef.current?.getDebugState();
      return {
        uid: snap.ownerUid,
        name: snap.ownerName,
        avatarColor: snap.avatarColor,
        online: true,
        lobbyId: currentLobbyId,
        plotIndex: snap.plotIndex,
        x: dbg ? dbg.x : 0,
        y: dbg ? dbg.y : 0,
        z: dbg ? dbg.z : 12,
        rotY: dbg ? dbg.rotY : Math.PI,
        anim: dbg ? dbg.anim : ('idle' as const),
        floor: dbg ? dbg.localFloor : 1,
        airborne: Boolean(dbg && dbg.jumpOffsetY > 0.05),
        driving: dbg ? dbg.drivingSync : null,
        carriedCar: snap.carriedCar
          ? {
              carId: snap.carriedCar.carId,
              color: snap.carriedCar.color || CAR_BY_ID[snap.carriedCar.carId]?.primaryColor || '#38bdf8',
            }
          : null,
      };
    };

    const buildCurrentLiveShowroom = () => {
      const snap = selfRef.current;
      return snap ? toSelfPublicSummary(snap) : null;
    };

    const unregisterSession = registerRtdbLiveSession({
      uid: activeUid,
      lobbyId: currentLobbyId,
      getPresence: buildCurrentPresenceInput,
      getLiveShowroomSummary: buildCurrentLiveShowroom,
    });

    const unsubRtdbPresence = subscribeRtdbLobbyPresence(currentLobbyId, (players) => {
      rtdbPresencesRef.current.clear();
      for (const p of players) {
        rtdbPresencesRef.current.set(p.uid, p);
      }
      syncMergedRemotePlayers();
      mergeAndSyncShowrooms();
    });

    const unsubRtdbShowrooms = subscribeRtdbLobbyShowrooms(currentLobbyId, (showrooms) => {
      rtdbShowroomsRef.current.clear();
      for (const s of showrooms) {
        rtdbShowroomsRef.current.set(s.ownerUid, s);
      }
      mergeAndSyncShowrooms();
    });

    const unsubRtdbSoldListings = subscribeRtdbSoldListingsForSeller(activeUid, (soldDocs) => {
      for (const soldDoc of soldDocs) {
        pendingSoldDocsRef.current.set(soldDoc.id, soldDoc);
      }
      reconcileSoldListingDocs();
    });

    const keepaliveTimer = window.setInterval(() => {
      const now = Date.now();
      if (now - lastRtdbPushRef.current.at >= 10_000) {
        const p = buildCurrentPresenceInput();
        if (p) {
          lastRtdbPushRef.current = {
            at: now,
            x: p.x ?? 0,
            y: p.y ?? 0,
            z: p.z ?? 12,
            rotY: p.rotY ?? Math.PI,
            anim: p.anim ?? 'idle',
            driving: Boolean(p.driving),
            airborne: Boolean(p.airborne),
            carriedCarId: p.carriedCar?.carId || null,
          };
          void pushRtdbPresence(p);
        }
        const s = buildCurrentLiveShowroom();
        if (s) {
          void pushRtdbLiveShowroom(currentLobbyId, s);
        }
      }
    }, 5_000);

    return () => {
      window.clearInterval(keepaliveTimer);
      if (rtdbFlushTimerRef.current !== null) {
        window.clearTimeout(rtdbFlushTimerRef.current);
        rtdbFlushTimerRef.current = null;
      }
      unsubRtdbPresence();
      unsubRtdbShowrooms();
      unsubRtdbSoldListings();
      unregisterSession();
      rtdbPresencesRef.current.clear();
      rtdbShowroomsRef.current.clear();
    };
  }, [isAutostartSandbox, authReady, user, worldReady, self?.ownerUid, currentLobbyId, fsResyncNonce, mergeAndSyncShowrooms, syncMergedRemotePlayers, reconcileSoldListingDocs]);

  const externalPlotOwners = useMemo(() => {
    const selfUid = self?.ownerUid || '';
    const nameByUid = new Map<string, string>();
    for (const sr of fsShowroomsSnapshot) {
      if (sr.ownerUid) nameByUid.set(sr.ownerUid, sr.ownerName);
    }
    for (const sr of allShowrooms) {
      if (sr.ownerUid) nameByUid.set(sr.ownerUid, sr.ownerName);
    }
    const owners: Record<number, { ownerUid: string; ownerName: string }> = {};
    for (const claim of fsPlotClaims) {
      if (!claim.ownerUid || claim.ownerUid === selfUid) continue;
      owners[claim.plotIndex] = {
        ownerUid: claim.ownerUid,
        ownerName: nameByUid.get(claim.ownerUid) || 'Tycoon',
      };
    }
    for (const sr of [...fsShowroomsSnapshot, ...allShowrooms]) {
      if (!sr.ownerUid || sr.ownerUid === selfUid) continue;
      owners[sr.plotIndex] = { ownerUid: sr.ownerUid, ownerName: sr.ownerName };
      for (const bp of sr.ownedPlots || []) {
        owners[bp.plotIndex] = { ownerUid: sr.ownerUid, ownerName: sr.ownerName };
      }
    }
    return owners;
  }, [fsPlotClaims, fsShowroomsSnapshot, allShowrooms, self?.ownerUid]);

  useEffect(() => {
    engineRef.current?.setExternalPlotOwners(externalPlotOwners);
  }, [externalPlotOwners]);

  // Real-time Firebase RTDB (+ Firestore backup) lobby chat subscription & overhead bubbles
  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user || !worldReady || !currentLobbyId) return;
    let initialRtdb = true;
    let initialFs = true;

    const handleIncomingMessages = (messages: ChatMessage[], isInitialBatch: boolean) => {
      if (messages.length > 0) {
        setChat((prev) => {
          const merged = new Map<string, ChatMessage>();
          for (const m of prev) merged.set(m.id, m);
          for (const m of messages) merged.set(m.id, m);
          return Array.from(merged.values())
            .sort((a, b) => a.timestamp - b.timestamp)
            .slice(-50);
        });
      }
      const now = Date.now();
      for (const m of messages) {
        if (seenIncomingChatIdsRef.current.has(m.id)) continue;
        if (seenIncomingChatIdsRef.current.size > 400) seenIncomingChatIdsRef.current.clear();
        seenIncomingChatIdsRef.current.add(m.id);
        const isFreshOnAttach =
          now - Number(m.timestamp || 0) <= 4500 && Number(m.timestamp || 0) >= sessionStartMsRef.current - 3000;
        if (!isInitialBatch || isFreshOnAttach) {
          if (m.uid !== selfRef.current?.ownerUid) {
            engineRef.current?.showPlayerChatBubble(m.uid, m.text, 5000);
            if (
              (!chatOpenRef.current && activeModalRef.current !== 'chat') ||
              activeChatPeerUidRef.current !== null
            ) {
              setUnreadChat((n) => Math.min(99, n + 1));
            }
          }
        }
      }
    };

    const unsubRtdbChat = subscribeRtdbLobbyChat(currentLobbyId, (messages) => {
      const wasInitial = initialRtdb;
      initialRtdb = false;
      handleIncomingMessages(messages, wasInitial);
    });
    const unsubFsChat = subscribeLobbyChatFromFirestore(currentLobbyId, (messages) => {
      const wasInitial = initialFs;
      initialFs = false;
      handleIncomingMessages(messages, wasInitial);
    });

    return () => {
      unsubRtdbChat();
      unsubFsChat();
    };
  }, [isAutostartSandbox, authReady, user, worldReady, currentLobbyId, fsResyncNonce]);

  // Clear unread count & fetch WS DM history whenever opening a conversation
  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user || !worldReady || !activeChatPeerUid) return;
    const viewingChat = chatOpen || activeModal === 'chat';
    if (!viewingChat) return;

    setUnreadDmByPeer((prev) => {
      if (!prev[activeChatPeerUid]) return prev;
      const copy = { ...prev };
      delete copy[activeChatPeerUid];
      return copy;
    });

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'dm:history', peerUid: activeChatPeerUid } satisfies WsClientMessage));
    }
  }, [isAutostartSandbox, authReady, user, worldReady, activeChatPeerUid, chatOpen, activeModal]);

  // Real-time Firebase RTDB (+ Firestore backup) Friends & Requests subscriptions (permanent across Google accounts)
  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user || !worldReady) return;
    prevFsFriendUidsRef.current = new Set();

    let rtdbIncoming: FriendRequest[] = [];
    let fsIncoming: FriendRequest[] = [];
    let rtdbOutgoing: OutgoingFriendRequest[] = [];
    let fsOutgoing: OutgoingFriendRequest[] = [];
    let rtdbFriends: FriendEntry[] = [];
    let fsFriends: FriendEntry[] = [];
    let rtdbIncomingInitialized = false;
    const seenIncomingFromUids = new Set<string>();

    const syncIncoming = () => {
      const nowMs = Date.now();
      const byFromUid = new Map<string, FriendRequest>();
      for (const r of [...fsIncoming, ...rtdbIncoming]) {
        if (!r?.fromUid || r.fromUid === user.uid) continue;
        const blockedUntil = rejectedRequestUntilRef.current.get(r.fromUid) || 0;
        if (blockedUntil > nowMs && r.sentAt <= blockedUntil - 2000) continue;
        byFromUid.set(r.fromUid, r);
      }
      setFsIncomingRequests(Array.from(byFromUid.values()).sort((a, b) => b.sentAt - a.sentAt));
    };

    const syncOutgoing = () => {
      const byToUid = new Map<string, OutgoingFriendRequest>();
      for (const r of [...fsOutgoing, ...rtdbOutgoing]) {
        if (!r?.toUid || r.toUid === user.uid) continue;
        byToUid.set(r.toUid, r);
      }
      setFsOutgoingRequests(Array.from(byToUid.values()));
    };

    const syncFriendships = (isRtdbEvent: boolean) => {
      const byUid = new Map<string, FriendEntry>();
      for (const f of [...fsFriends, ...rtdbFriends]) {
        if (!f?.uid || f.uid === user.uid) continue;
        byUid.set(f.uid, f);
      }
      const friendsList = Array.from(byUid.values());
      const nextUidSet = new Set(friendsList.map((f) => f.uid));

      if (isRtdbEvent) {
        const nextRtdbSet = new Set(rtdbFriends.map((f) => f.uid));
        for (const uid of nextRtdbSet) {
          removedFriendUidsRef.current.delete(uid);
        }
        for (const prevUid of rtdbFriendshipUidsRef.current) {
          if (!nextRtdbSet.has(prevUid)) {
            removedFriendUidsRef.current.add(prevUid);
          }
        }
        rtdbFriendshipUidsRef.current = nextRtdbSet;
      }

      const removedUids: string[] = [];
      for (const prevUid of prevFsFriendUidsRef.current) {
        if (!nextUidSet.has(prevUid)) removedUids.push(prevUid);
      }
      prevFsFriendUidsRef.current = nextUidSet;
      setFsFriendships(friendsList);

      // Keep self.friends synchronized and permanently backed up when friendships are accepted or removed
      setSelf((prev) => {
        if (!prev) return prev;
        const filtered = prev.friends.filter(
          (id) => !removedUids.includes(id) && !removedFriendUidsRef.current.has(id),
        );
        const merged = Array.from(new Set([...filtered, ...friendsList.map((f) => f.uid)]));
        const same =
          merged.length === prev.friends.length && merged.every((id, idx) => id === prev.friends[idx]);
        if (same) return prev;
        const updated = { ...prev, friends: merged };
        selfRef.current = updated;
        saveShowroomToRtdbBackup(updated).catch(() => {});
        return updated;
      });
    };

    const unsubRtdbIncoming = subscribeRtdbIncomingFriendRequests(user.uid, (reqs) => {
      if (!rtdbIncomingInitialized) {
        rtdbIncomingInitialized = true;
        for (const r of reqs) seenIncomingFromUids.add(r.fromUid);
      } else {
        for (const r of reqs) {
          if (!seenIncomingFromUids.has(r.fromUid)) {
            seenIncomingFromUids.add(r.fromUid);
            showToast(`${r.fromName} sent you a friend request!`, 'ok');
          }
        }
      }
      rtdbIncoming = reqs;
      syncIncoming();
    });
    const unsubFsIncoming = subscribeIncomingFriendRequestsFromFirestore(user.uid, (reqs) => {
      fsIncoming = reqs;
      syncIncoming();
    });

    const unsubRtdbOutgoing = subscribeRtdbOutgoingFriendRequests(user.uid, (reqs) => {
      rtdbOutgoing = reqs;
      syncOutgoing();
    });
    const unsubFsOutgoing = subscribeOutgoingFriendRequestsFromFirestore(user.uid, (reqs) => {
      fsOutgoing = reqs;
      syncOutgoing();
    });

    const unsubRtdbFriendships = subscribeRtdbFriendships(user.uid, (list) => {
      rtdbFriends = list;
      syncFriendships(true);
    });
    const unsubFsFriendships = subscribeFriendshipsFromFirestore(user.uid, (list) => {
      fsFriends = list;
      syncFriendships(false);
    });

    return () => {
      unsubRtdbIncoming();
      unsubFsIncoming();
      unsubRtdbOutgoing();
      unsubFsOutgoing();
      unsubRtdbFriendships();
      unsubFsFriendships();
    };
  }, [isAutostartSandbox, authReady, user, worldReady, fsResyncNonce, showToast]);

  // Real-time WebRTC VoiceChatManager initialization + Firestore voice session/signal sync
  useEffect(() => {
    const manager = new VoiceChatManager({
      onSendSignal: (sig) => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'voice:signal',
              toUid: sig.toUid,
              channel: sig.channel,
              kind: sig.kind,
              payload: sig.payload,
            } satisfies WsClientMessage),
          );
        }
        const selfUid = selfRef.current?.ownerUid;
        if (!isAutostartSandbox && selfUid) {
          const signalId = `vs-${selfUid.slice(0, 12)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
          sendVoiceSignalToFirestore({
            id: signalId,
            fromUid: selfUid,
            toUid: sig.toUid,
            channel: sig.channel,
            kind: sig.kind,
            payload: sig.payload,
          }).catch(() => {});
        }
      },
      onLocalSpeakingChange: (speaking) => {
        setVoiceLocalSpeaking(speaking);
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'voice:speaking', speaking } satisfies WsClientMessage));
        }
        const snap = selfRef.current;
        if (!isAutostartSandbox && snap && voiceChannelRef.current !== 'none') {
          upsertVoiceSessionInFirestore({
            uid: snap.ownerUid,
            name: snap.ownerName,
            avatarColor: snap.avatarColor,
            channel: voiceChannelRef.current,
            lobbyId: currentLobbyIdRef.current,
            muted: voiceMutedRef.current,
            speaking,
          }).catch(() => {});
        }
      },
      onMicErrorChange: (err) => {
        setVoiceMicError(err);
      },
    });
    voiceManagerRef.current = manager;
    return () => {
      manager.destroy();
      voiceManagerRef.current = null;
    };
  }, [isAutostartSandbox]);

  useEffect(() => {
    if (self?.ownerUid) {
      voiceManagerRef.current?.setSelfUid(self.ownerUid);
    }
  }, [self?.ownerUid]);

  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user || !worldReady) return;
    const unsubSessions = subscribeVoiceSessionsFromFirestore((sessions) => {
      setFsVoiceSessions(sessions);
    });
    const unsubSignals = subscribeVoiceSignalsFromFirestore(user.uid, (signals) => {
      for (const sig of signals) {
        if (seenVoiceSignalIdsRef.current.has(sig.id)) continue;
        if (seenVoiceSignalIdsRef.current.size > 500) seenVoiceSignalIdsRef.current.clear();
        seenVoiceSignalIdsRef.current.add(sig.id);
        voiceManagerRef.current
          ?.handleSignal({
            fromUid: sig.fromUid,
            channel: sig.channel,
            kind: sig.kind,
            payload: sig.payload,
          })
          .catch(() => {});
        deleteVoiceSignalInFirestore(sig.id).catch(() => {});
      }
    });
    return () => {
      unsubSessions();
      unsubSignals();
    };
  }, [isAutostartSandbox, authReady, user, worldReady, fsResyncNonce]);

  useEffect(() => {
    if (telemetry.isDriving || (!chatOpen && activeModal !== 'chat')) {
      setCustomKeyboardOpen(false);
    }
  }, [telemetry.isDriving, chatOpen, activeModal]);

  const handleSelectChatPeer = useCallback((peerUid: string | null) => {
    setActiveChatPeerUid(peerUid);
    if (peerUid === null) {
      setUnreadChat(0);
    } else {
      setUnreadDmByPeer((prev) => {
        if (!prev[peerUid]) return prev;
        const copy = { ...prev };
        delete copy[peerUid];
        return copy;
      });
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'dm:history', peerUid } satisfies WsClientMessage));
      }
    }
  }, []);

  const handleSendChat = useCallback(
    (text: string) => {
      const clean = text.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!clean) return;
      const clientMsgId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (isAutostartSandbox) {
        sendWs({ type: 'chat:send', text: clean, clientMsgId });
        return;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({ type: 'chat:send', text: clean, clientMsgId });
      }
      if (user && selfRef.current) {
        const snap = selfRef.current;
        const localMsg: ChatMessage = {
          id: clientMsgId,
          uid: snap.ownerUid,
          name: snap.ownerName,
          color: snap.avatarColor,
          text: clean,
          timestamp: Date.now(),
        };
        seenIncomingChatIdsRef.current.add(localMsg.id);
        setChat((prev) => (prev.some((m) => m.id === localMsg.id) ? prev : [...prev.slice(-49), localMsg]));
        engineRef.current?.showPlayerChatBubble(snap.ownerUid, clean, 5000);
        sendChatToRtdb(currentLobbyId, localMsg).catch(() => {});
        sendChatToFirestore(currentLobbyId, localMsg).catch(() => {});
      }
    },
    [sendWs, isAutostartSandbox, user, currentLobbyId],
  );

  const handleSendDm = useCallback(
    (toUid: string, text: string) => {
      const clean = text.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!clean || !toUid) return;
      const clientMsgId = `dm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (isAutostartSandbox) {
        sendWs({ type: 'dm:send', toUid, text: clean, clientMsgId });
        return;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendWs({ type: 'dm:send', toUid, text: clean, clientMsgId });
      }
      if (user && selfRef.current) {
        const snap = selfRef.current;
        const localDm: DirectMessage = {
          id: clientMsgId,
          conversationId: getConversationId(snap.ownerUid, toUid),
          fromUid: snap.ownerUid,
          toUid,
          senderName: snap.ownerName,
          senderColor: snap.avatarColor,
          text: clean,
          timestamp: Date.now(),
        };
        setDmThreadsByPeer((prev) => ({
          ...prev,
          [toUid]: (prev[toUid] || []).some((m) => m.id === localDm.id)
            ? prev[toUid] || []
            : [...(prev[toUid] || []).slice(-79), localDm],
        }));
        sendDirectMessageToFirestore(localDm).catch(() => {});
      }
    },
    [sendWs, isAutostartSandbox, user],
  );

  // Keyboard shortcuts ('E' interact, 'F' enter/exit car, 'Escape' close modal)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Escape' && activeModal !== 'none') {
        setActiveModal('none');
        return;
      }
      if (!worldReady || activeModal !== 'none') return;

      if (e.code === 'KeyF') {
        engineRef.current?.toggleDrive();
        return;
      }
      if (e.code === 'KeyE') {
        if (zone.kind === 'dealership') {
          setDealershipError(null);
          setActiveModal('dealership');
        } else if (zone.kind === 'tuning') {
          setActiveModal('tuning');
        } else if (zone.kind === 'marketplace' && zone.showroom) {
          setMarketplaceTarget(zone.showroom);
          setActiveModal('marketplace');
        } else if (zone.kind === 'showroom' && zone.isOwnShowroom) {
          setActiveModal('showroom');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, worldReady, zone]);

  const handleSignIn = async () => {
    if (signingIn) return;
    setAuthError(null);
    setNeedsNewTabForAuth(false);
    setSigningIn(true);
    const timeoutId = window.setTimeout(() => {
      setSigningIn(false);
    }, 25000);
    try {
      const cred = await signInWithGoogle();
      if (cred?.user) {
        setUser((prev) => (prev?.uid === cred.user.uid ? prev : cred.user));
        setAuthReady(true);
        setAuthError(null);
        setNeedsNewTabForAuth(false);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        isEmbeddedIframe() &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/web-storage-unsupported')
      ) {
        setNeedsNewTabForAuth(true);
      } else {
        console.warn('Google sign-in retryable warning:', code || err);
      }
    } finally {
      window.clearTimeout(timeoutId);
      setSigningIn(false);
    }
  };

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    setEnterTimedOut(false);
    wsConnectedRef.current = false;
    voiceManagerRef.current?.leaveChannel();
    setVoiceChannel('none');
    setVoiceMenuOpen(false);
    setVoiceLocalSpeaking(false);
    setVoiceMicError(null);
    const snap = selfRef.current;
    if (snap?.ownerUid && disconnectTokenRef.current && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      try {
        navigator.sendBeacon(
          resolveApiUrl('/api/offline'),
          JSON.stringify({ uid: snap.ownerUid, token: disconnectTokenRef.current }),
        );
      } catch {
        // ignore beacon error
      }
    }
    if (snap?.ownerUid) {
      clearRtdbLiveSessionImmediate(currentLobbyIdRef.current, snap.ownerUid);
      await saveShowroomToRtdbBackup(snap).catch(() => {});
    }
    if (snap && !userRef.current?.isServerAccount) {
      await upsertVoiceSessionInFirestore({
        uid: snap.ownerUid,
        name: snap.ownerName,
        avatarColor: snap.avatarColor,
        channel: 'none',
        lobbyId: currentLobbyIdRef.current,
        muted: true,
        speaking: false,
      }).catch(() => {});
      await saveShowroomToFirestore(snap).catch(() => {});
      await setPresenceInFirestore({
        uid: snap.ownerUid,
        name: snap.ownerName,
        avatarColor: snap.avatarColor,
        online: false,
        lobbyId: currentLobbyIdRef.current,
        plotIndex: snap.plotIndex,
        updatedAt: Date.now(),
      }).catch(() => {});
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.close(1000, 'signout');
    }
    await logOut();
    setUser(null);
    selfRef.current = null;
    setWorldReady(false);
    setSelf(null);
    setActiveModal('none');
  }, []);

  const handleManualRefresh = useCallback(async () => {
    if (isRefreshingSync) return;
    setIsRefreshingSync(true);
    try {
      recentlyLeftWsAtRef.current.clear();
      const engine = engineRef.current;
      const snap = selfRef.current;

      if (!isAutostartSandbox) {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'world:resync' } satisfies WsClientMessage));
        } else {
          setWsRetryNonce((n) => n + 1);
        }
        setFsResyncNonce((n) => n + 1);

        if (snap && engine) {
          const dbg = engine.getDebugState();
          engine.emitPresenceNow();
          setPresenceInFirestore({
            uid: snap.ownerUid,
            name: snap.ownerName,
            avatarColor: snap.avatarColor,
            online: true,
            lobbyId: currentLobbyIdRef.current,
            plotIndex: snap.plotIndex,
            updatedAt: Date.now(),
            x: dbg.x,
            y: dbg.y,
            z: dbg.z,
            rotY: dbg.rotY,
            anim: dbg.anim,
            floor: dbg.localFloor,
            airborne: dbg.jumpOffsetY > 0.05,
            driving: dbg.drivingSync,
            carriedCar: snap.carriedCar
              ? {
                  carId: snap.carriedCar.carId,
                  color: snap.carriedCar.color || CAR_BY_ID[snap.carriedCar.carId]?.primaryColor || '#38bdf8',
                }
              : null,
          }).catch(() => {});
        }

        const [freshPresences, freshShowrooms, freshRtdbPresences, freshRtdbShowrooms] = await Promise.all([
          fetchOnlineLobbyPresenceOnce(currentLobbyIdRef.current).catch(() => []),
          fetchAllShowroomsOnce().catch(() => []),
          fetchRtdbLobbyPresenceOnce(currentLobbyIdRef.current).catch(() => []),
          fetchRtdbLobbyShowroomsOnce(currentLobbyIdRef.current).catch(() => []),
        ]);
        if (freshPresences.length > 0) {
          fsPresencesRef.current.clear();
          for (const p of freshPresences) {
            fsPresencesRef.current.set(p.uid, p);
          }
        }
        if (freshShowrooms.length > 0) {
          fsShowroomsRef.current.clear();
          for (const s of freshShowrooms) {
            fsShowroomsRef.current.set(s.ownerUid, s);
          }
        }
        rtdbPresencesRef.current.clear();
        for (const p of freshRtdbPresences) {
          rtdbPresencesRef.current.set(p.uid, p);
        }
        rtdbShowroomsRef.current.clear();
        for (const s of freshRtdbShowrooms) {
          rtdbShowroomsRef.current.set(s.ownerUid, s);
        }
      }

      if (engine && snap) {
        const selfUid = snap.ownerUid;
        const onlinePresences = mergeLobbyPresences(
          selfUid,
          getCombinedCloudPresences(),
          wsPresencesRef.current.values(),
          lastWsMoveAtRef.current,
          Math.max(getAlignedServerNowMs(), getRtdbAlignedNowMs()),
          FIRESTORE_PRESENCE_TTL_MS,
          recentlyLeftWsAtRef.current,
        );
        const activeOnlineUids = new Set<string>(onlinePresences.map((p) => p.uid));
        activeOnlineUids.add(selfUid);
        const liveWsUids = wsConnectedRef.current ? new Set<string>(wsPresencesRef.current.keys()) : undefined;
        const mergedShowrooms = mergePublicShowrooms(
          getCombinedCloudShowrooms(),
          wsShowroomsRef.current.values(),
          toSelfPublicSummary(snap),
          activeOnlineUids,
          wsShowroomSeenAtRef.current,
          Date.now(),
          liveWsUids,
        );
        engine.dedupeAndResync(mergedShowrooms, onlinePresences);
      }
      mergeAndSyncShowrooms();
      syncMergedRemotePlayers();
      showToast('Multiplayer world synced', 'ok');
    } finally {
      window.setTimeout(() => setIsRefreshingSync(false), 450);
    }
  }, [isRefreshingSync, isAutostartSandbox, getCombinedCloudPresences, getCombinedCloudShowrooms, mergeAndSyncShowrooms, syncMergedRemotePlayers, showToast]);

  const getCarThumbnail = useCallback((carId: string) => {
    return engineRef.current?.getCarThumbnail(carId) || '';
  }, []);

  const handleDriveCar = useCallback(
    (instanceId: string) => {
      sendWs({ type: 'car:selectActive', instanceId });
      engineRef.current?.enterDriving();
    },
    [sendWs],
  );

  const attemptBuyMarketListing = useCallback(
    async (sellerUid: string, instanceId: string, price: number, listingObj?: MarketplaceListing) => {
      const snap = selfRef.current;
      if (!snap) return;
      if (snap.ownerUid === sellerUid) {
        showToast('Cannot buy your own listing.', 'err');
        return;
      }
      const buyerBalance = Number(snap.money);
      const askPrice = Number(price);
      if (!Number.isFinite(askPrice) || askPrice <= 0) {
        sfx.playError();
        showToast('Invalid listing price.', 'err');
        return;
      }
      if (!Number.isFinite(buyerBalance) || buyerBalance + 1e-6 < askPrice) {
        triggerNotEnoughMoney();
        return;
      }
      const key = `${sellerUid}:${instanceId}`;
      const now = Date.now();
      if (marketBuyLockRef.current && marketBuyLockRef.current.key === key && now - marketBuyLockRef.current.at < 2000) {
        return;
      }
      marketBuyLockRef.current = { key, at: now };

      const resolvedListing =
        listingObj ||
        allShowrooms.find((s) => s.ownerUid === sellerUid)?.marketListings?.find((m) => m.instanceId === instanceId);

      const sellerIsOnSameServer =
        isAutostartSandbox || (wsRef.current?.readyState === WebSocket.OPEN && wsPresencesRef.current.has(sellerUid));
      if (sellerIsOnSameServer) {
        pendingMarketFallbackRef.current = {
          sellerUid,
          instanceId,
          price: askPrice,
          listing: resolvedListing,
        };
        sfx.playBuy();
        sendWs({ type: 'market:buy', sellerUid, instanceId, clientTxId: makeClientTxId() });
        return;
      }
      pendingMarketFallbackRef.current = null;

      try {
        let txRes = await buyListingTransactionInRtdb({
          instanceId,
          sellerUid,
          buyerUid: snap.ownerUid,
          buyerName: snap.ownerName,
          lobbyId: currentLobbyIdRef.current,
          fallbackListing: resolvedListing,
        });
        if (!txRes.ok || !txRes.doc) {
          const fsRes = await buyListingTransactionInFirestore(instanceId, sellerUid);
          if (fsRes.ok && fsRes.doc) {
            txRes = {
              ok: true,
              doc: {
                ...fsRes.doc,
                status: fsRes.doc.status === 'sold' ? 'sold' : 'active',
                sellerUid: fsRes.doc.sellerUid,
                sellerName: fsRes.doc.sellerName,
                instanceId: fsRes.doc.instanceId || instanceId,
                carId: fsRes.doc.carId,
                price: Number(fsRes.doc.price) || askPrice,
                color: fsRes.doc.color,
                custom: fsRes.doc.custom,
              },
            };
          }
        }
        if (!txRes.ok || !txRes.doc) {
          sfx.playError();
          showToast(txRes.reason || 'That car has already been sold or removed.', 'err');
          return;
        }
        const finalPrice = Number(txRes.doc.price);
        const latestBuyerMoney = Number(selfRef.current?.money ?? 0);
        if (!Number.isFinite(finalPrice) || finalPrice <= 0 || latestBuyerMoney + 1e-6 < finalPrice) {
          triggerNotEnoughMoney();
          return;
        }
        sfx.playBuy();
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          sendWs({
            type: 'market:claimExternalBuy',
            sellerUid: txRes.doc.sellerUid,
            sellerName: txRes.doc.sellerName,
            instanceId: txRes.doc.instanceId || instanceId,
            carId: txRes.doc.carId,
            price: finalPrice,
            color: txRes.doc.color,
            custom: txRes.doc.custom,
            clientTxId: makeClientTxId(),
          });
        } else {
          // Offline-WS cloud fallback: update buyer state & save directly to RTDB
          const currentBuyer = selfRef.current;
          if (currentBuyer) {
            const nextBuyer: ShowroomSnapshot = {
              ...currentBuyer,
              money: Math.max(0, Math.round((latestBuyerMoney - finalPrice) * 100) / 100),
              garage: [
                ...currentBuyer.garage,
                {
                  instanceId: txRes.doc.instanceId || instanceId,
                  carId: txRes.doc.carId,
                  color: txRes.doc.color,
                  custom: txRes.doc.custom || { carLevel: 1 },
                },
              ],
              unlockedCars: Array.from(new Set([...(currentBuyer.unlockedCars || []), txRes.doc.carId])),
              updatedAt: Date.now(),
            };
            selfRef.current = nextBuyer;
            setSelf(nextBuyer);
            engineRef.current?.updateSelfSnapshot(nextBuyer);
            void pushRtdbLiveShowroom(currentLobbyIdRef.current, toSelfPublicSummary(nextBuyer));
            saveShowroomToRtdbBackup(nextBuyer).catch(() => {});
            const boughtModel = CAR_BY_ID[txRes.doc.carId];
            showToast(
              `Bought ${boughtModel ? `${boughtModel.brand} ${boughtModel.name}` : 'Vehicle'}! Added to your Garage.`,
              'ok',
            );
          }
        }
      } finally {
        marketBuyLockRef.current = null;
      }
    },
    [allShowrooms, isAutostartSandbox, sendWs, showToast, triggerNotEnoughMoney],
  );

  const ownedMarketplaceCars = useMemo(() => {
    if (!self) return [];
    const list: {
      instanceId: string;
      carId: string;
      carLevel: number;
      incomePerSec: number;
      label: string;
      defaultPrice: number;
    }[] = [];
    const pushItem = (instanceId: string, carId: string, custom: ShowroomSnapshot['placedCars'][number]['custom'], loc: string) => {
      const lv = getCarLevel(custom);
      if (lv < MARKETPLACE_MIN_CAR_LEVEL) return;
      const m = CAR_BY_ID[carId];
      const inc = m ? getEffectiveCarIncome(m.incomePerSec, custom) : 0;
      list.push({
        instanceId,
        carId,
        carLevel: lv,
        incomePerSec: inc,
        label: `${m ? `${m.brand} ${m.name}` : carId} · Lv ${lv} · +${formatMoney(inc)}/s (${loc})`,
        defaultPrice: m ? Math.max(50, Math.round(m.price * 2)) : 1000,
      });
    };
    if (self.carriedCar) {
      pushItem(self.carriedCar.instanceId, self.carriedCar.carId, self.carriedCar.custom, 'In Hand');
    }
    for (const c of self.placedCars) {
      pushItem(c.instanceId, c.carId, c.custom, `F${c.floor}`);
    }
    for (const g of self.garage) {
      pushItem(g.instanceId, g.carId, g.custom, 'Garage');
    }
    for (const bp of self.ownedPlots || []) {
      for (const c of bp.placedCars || []) {
        pushItem(c.instanceId, c.carId, c.custom, `Branch F${c.floor}`);
      }
    }
    return list;
  }, [self]);

  const openPodiumSelectPanel = useCallback(
    (slot: number) => {
      const first = ownedMarketplaceCars[0];
      setPricingPanelState({
        mode: 'select',
        slot,
        instanceId: first?.instanceId || '',
      });
      setPricingAskPrice(String(first?.defaultPrice ?? 1000));
    },
    [ownedMarketplaceCars],
  );

  const openPodiumPriceEditor = useCallback(
    (slot: number, instanceId: string, initialPrice: number) => {
      setPricingPanelState({
        mode: 'setPrice',
        slot,
        instanceId,
      });
      setPricingAskPrice(String(Math.max(1, initialPrice)));
    },
    [],
  );

  const placeCarOnPodiumAndOpenPricePanel = useCallback(
    (slot: number, instanceId: string, carId: string) => {
      const model = CAR_BY_ID[carId];
      const suggestedPrice = model ? Math.max(50, Math.round(model.price * 2)) : 1000;
      sfx.playPlace();
      sendWs({
        type: 'market:list',
        instanceId,
        slot,
        price: suggestedPrice,
      });
      openPodiumPriceEditor(slot, instanceId, suggestedPrice);
    },
    [sendWs, openPodiumPriceEditor],
  );

  const chatPeers = useMemo<ChatPeerOption[]>(() => {
    const selfUid = self?.ownerUid || '';
    const map = new Map<string, ChatPeerOption>();
    const liveUidSet = new Set(livePeers.map((p) => p.uid));

    for (const p of livePeers) {
      if (!p.uid || p.uid === selfUid) continue;
      map.set(p.uid, {
        uid: p.uid,
        name: p.name,
        avatarColor: p.avatarColor,
        online: true,
        unreadCount: unreadDmByPeer[p.uid] || 0,
      });
    }

    for (const entry of leaderboard) {
      if (!entry.uid || entry.uid === selfUid || !entry.online) continue;
      const existing = map.get(entry.uid);
      map.set(entry.uid, {
        uid: entry.uid,
        name: entry.name || existing?.name || 'Driver',
        avatarColor: entry.avatarColor || existing?.avatarColor || '#38bdf8',
        online: true,
        unreadCount: unreadDmByPeer[entry.uid] || 0,
      });
    }

    for (const sr of allShowrooms) {
      if (!sr.ownerUid || sr.ownerUid === selfUid) continue;
      const isLive = liveUidSet.has(sr.ownerUid);
      if (!isLive && !(unreadDmByPeer[sr.ownerUid] > 0)) continue;
      const existing = map.get(sr.ownerUid);
      map.set(sr.ownerUid, {
        uid: sr.ownerUid,
        name: sr.ownerName || existing?.name || 'Driver',
        avatarColor: sr.avatarColor || existing?.avatarColor || '#38bdf8',
        online: Boolean(existing?.online || isLive),
        unreadCount: unreadDmByPeer[sr.ownerUid] || 0,
      });
    }

    for (const f of friendsStatus) {
      if (!f.uid || f.uid === selfUid) continue;
      if (!f.online && !(unreadDmByPeer[f.uid] > 0)) continue;
      const existing = map.get(f.uid);
      map.set(f.uid, {
        uid: f.uid,
        name: f.name || existing?.name || 'Driver',
        avatarColor: f.avatarColor || existing?.avatarColor || '#38bdf8',
        online: Boolean(f.online || existing?.online),
        unreadCount: unreadDmByPeer[f.uid] || 0,
      });
    }

    for (const [peerUid, msgs] of Object.entries(dmThreadsByPeer)) {
      if (!peerUid || peerUid === selfUid || map.has(peerUid)) continue;
      if (!(unreadDmByPeer[peerUid] > 0) && activeChatPeerUid !== peerUid) continue;
      const sample = msgs.find((m) => m.fromUid === peerUid);
      map.set(peerUid, {
        uid: peerUid,
        name: sample?.senderName || 'Player',
        avatarColor: sample?.senderColor || '#38bdf8',
        online: liveUidSet.has(peerUid),
        unreadCount: unreadDmByPeer[peerUid] || 0,
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [self?.ownerUid, livePeers, leaderboard, allShowrooms, friendsStatus, dmThreadsByPeer, unreadDmByPeer, activeChatPeerUid]);

  const totalUnreadDmCount = useMemo(
    () => Object.values(unreadDmByPeer).reduce((acc, n) => acc + n, 0),
    [unreadDmByPeer],
  );
  const totalUnreadChat = Math.min(99, unreadChat + totalUnreadDmCount);

  const mergedFriends = useMemo(() => {
    const set = new Set<string>(self?.friends || []);
    for (const f of fsFriendships) {
      if (f.uid && f.uid !== self?.ownerUid) set.add(f.uid);
    }
    return Array.from(set);
  }, [self?.friends, self?.ownerUid, fsFriendships]);

  const mergedFriendRequests = useMemo(() => {
    const nowMs = Date.now();
    const friendSet = new Set(mergedFriends);
    const byFromUid = new Map<string, FriendRequest>();
    for (const req of self?.friendRequests || []) {
      if (!req?.fromUid || friendSet.has(req.fromUid) || req.fromUid === self?.ownerUid) continue;
      if ((rejectedRequestUntilRef.current.get(req.fromUid) || 0) > nowMs) continue;
      byFromUid.set(req.fromUid, req);
    }
    for (const req of fsIncomingRequests) {
      if (!req?.fromUid || friendSet.has(req.fromUid) || req.fromUid === self?.ownerUid) continue;
      if ((rejectedRequestUntilRef.current.get(req.fromUid) || 0) > nowMs) continue;
      byFromUid.set(req.fromUid, req);
    }
    return Array.from(byFromUid.values()).sort((a, b) => b.sentAt - a.sentAt);
  }, [self?.friendRequests, self?.ownerUid, fsIncomingRequests, mergedFriends]);

  const mergedFriendsStatus = useMemo<FriendEntry[]>(() => {
    const selfUid = self?.ownerUid || '';
    const liveByUid = new Map(livePeers.map((p) => [p.uid, p]));
    const wsStatusByUid = new Map(friendsStatus.map((f) => [f.uid, f]));
    const fsByUid = new Map(fsFriendships.map((f) => [f.uid, f]));
    const srByUid = new Map(allShowrooms.map((s) => [s.ownerUid, s]));
    const lbByUid = new Map(leaderboard.map((l) => [l.uid, l]));
    const lobbyName = lobbies.find((l) => l.id === currentLobbyId)?.name || 'City';

    return mergedFriends
      .filter((uid) => uid && uid !== selfUid)
      .map((uid) => {
        const wsEntry = wsStatusByUid.get(uid);
        const fsEntry = fsByUid.get(uid);
        const live = liveByUid.get(uid);
        const sr = srByUid.get(uid);
        const lb = lbByUid.get(uid);
        const online = Boolean(wsEntry?.online || live || lb?.online);
        return {
          uid,
          name: live?.name || wsEntry?.name || fsEntry?.name || sr?.ownerName || lb?.name || 'Tycoon',
          avatarColor:
            live?.avatarColor || wsEntry?.avatarColor || fsEntry?.avatarColor || sr?.avatarColor || lb?.avatarColor || '#38bdf8',
          online,
          lobbyId: wsEntry?.lobbyId || lb?.lobbyId || (live ? currentLobbyId : undefined),
          lobbyName: wsEntry?.lobbyName || (online ? lobbyName : undefined),
        };
      })
      .sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [
    self?.ownerUid,
    mergedFriends,
    friendsStatus,
    fsFriendships,
    livePeers,
    allShowrooms,
    leaderboard,
    lobbies,
    currentLobbyId,
  ]);

  const friendPeers = useMemo<ChatPeerOption[]>(() => {
    return mergedFriendsStatus
      .map((f) => ({
        uid: f.uid,
        name: f.name,
        avatarColor: f.avatarColor,
        online: f.online,
        unreadCount: unreadDmByPeer[f.uid] || 0,
      }))
      .sort((a, b) => {
        if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [mergedFriendsStatus, unreadDmByPeer]);

  const dmSubscriptionPeerKey = useMemo(() => {
    const selfUid = self?.ownerUid || user?.uid || '';
    if (!worldReady || !selfUid) return '';
    // Strictly preserve priority order: active chat peer -> online lobby peers -> online friends -> rest
    const ordered: string[] = [];
    const seen = new Set<string>();
    const pushUid = (uid: string | null | undefined) => {
      if (!uid || uid === selfUid || seen.has(uid)) return;
      seen.add(uid);
      ordered.push(uid);
    };
    pushUid(activeChatPeerUid);
    for (const p of livePeers) pushUid(p.uid);
    for (const f of mergedFriendsStatus) {
      if (f.online) pushUid(f.uid);
    }
    for (const f of mergedFriendsStatus) pushUid(f.uid);
    return ordered.slice(0, 60).sort().join(',');
  }, [worldReady, self?.ownerUid, user?.uid, activeChatPeerUid, livePeers, mergedFriendsStatus]);

  // Real-time Firestore 1-on-1 DM listeners stay active even when chat drawer is closed
  useEffect(() => {
    if (isAutostartSandbox || !authReady || !user || !worldReady || !dmSubscriptionPeerKey) return;
    const peerUids = dmSubscriptionPeerKey.split(',').filter(Boolean);
    const unsubs = peerUids.map((peerUid) => {
      let initialLoad = true;
      return subscribeDirectConversationFromFirestore(user.uid, peerUid, (messages) => {
        setDmThreadsByPeer((prev) => {
          const merged = new Map<string, DirectMessage>();
          for (const m of prev[peerUid] || []) merged.set(m.id, m);
          for (const m of messages) merged.set(m.id, m);
          return {
            ...prev,
            [peerUid]: Array.from(merged.values())
              .sort((a, b) => a.timestamp - b.timestamp)
              .slice(-80),
          };
        });
        const now = Date.now();
        const isFirstAttach = initialLoad;
        initialLoad = false;
        for (const m of messages) {
          if (m.fromUid === user.uid || seenIncomingDmIdsRef.current.has(m.id)) continue;
          if (seenIncomingDmIdsRef.current.size > 400) seenIncomingDmIdsRef.current.clear();
          seenIncomingDmIdsRef.current.add(m.id);
          const isRecentSinceSession =
            m.timestamp >= sessionStartMsRef.current - 3000 && Math.abs(now - m.timestamp) < 60_000;
          if ((!isFirstAttach && Math.abs(now - m.timestamp) < 60_000) || isRecentSinceSession) {
            const viewingThisThread =
              (chatOpenRef.current || activeModalRef.current === 'chat') &&
              activeChatPeerUidRef.current === peerUid;
            if (!viewingThisThread) {
              setUnreadDmByPeer((prev) => ({
                ...prev,
                [peerUid]: Math.min(99, (prev[peerUid] || 0) + 1),
              }));
              showToast(`Message from ${m.senderName}`, 'ok');
            }
          }
        }
      });
    });
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [isAutostartSandbox, authReady, user, worldReady, dmSubscriptionPeerKey, fsResyncNonce, showToast]);

  const handleSendFriendRequest = useCallback(
    (targetUid: string, targetMeta?: { name: string; avatarColor: string }) => {
      const snap = selfRef.current;
      if (!snap || !targetUid || targetUid === snap.ownerUid) return;
      if (mergedFriends.includes(targetUid)) {
        showToast('Already friends!', 'ok');
        return;
      }
      if (mergedFriendRequests.some((r) => r.fromUid === targetUid)) {
        showToast('They already sent you a friend request — check your Requests tab!', 'ok');
        return;
      }
      if (fsOutgoingRequests.some((o) => o.toUid === targetUid && o.status === 'pending')) {
        showToast('Friend request already sent!', 'ok');
        return;
      }
      const peer = livePeers.find((p) => p.uid === targetUid);
      const sr = allShowrooms.find((s) => s.ownerUid === targetUid);
      const lb = leaderboard.find((l) => l.uid === targetUid);
      const targetName = targetMeta?.name || peer?.name || sr?.ownerName || lb?.name || 'Tycoon';
      const targetColor = targetMeta?.avatarColor || peer?.avatarColor || sr?.avatarColor || lb?.avatarColor || '#38bdf8';

      setFsOutgoingRequests((prev) => [
        ...prev.filter((o) => o.toUid !== targetUid),
        {
          toUid: targetUid,
          toName: targetName,
          toColor: targetColor,
          status: 'pending',
          sentAt: Date.now(),
        },
      ]);

      sendWs({ type: 'friend:request', targetUid });
      if (!isAutostartSandbox) {
        sendFriendRequestInRtdb(
          { uid: snap.ownerUid, name: snap.ownerName, avatarColor: snap.avatarColor },
          {
            uid: targetUid,
            name: targetName,
            avatarColor: targetColor,
          },
        ).then((res) => {
          if (!res.ok && res.error) {
            if (!res.error.toLowerCase().includes('already sent')) {
              setFsOutgoingRequests((prev) => prev.filter((o) => o.toUid !== targetUid));
            }
            showToast(res.error, 'err');
          } else {
            showToast(`Friend request sent to ${targetName}!`, 'ok');
          }
        });
        sendFriendRequestInFirestore(
          { uid: snap.ownerUid, name: snap.ownerName, avatarColor: snap.avatarColor },
          {
            uid: targetUid,
            name: targetName,
            avatarColor: targetColor,
          },
        ).catch(() => {});
      }
    },
    [mergedFriends, mergedFriendRequests, fsOutgoingRequests, sendWs, isAutostartSandbox, livePeers, allShowrooms, leaderboard, showToast],
  );

  const handleRespondFriendRequest = useCallback(
    (fromUid: string, accept: boolean) => {
      const snap = selfRef.current;
      if (!snap || !fromUid || fromUid === snap.ownerUid) return;
      const req = mergedFriendRequests.find((r) => r.fromUid === fromUid);

      if (!accept) {
        rejectedRequestUntilRef.current.set(fromUid, Date.now() + 3000);
      } else {
        rejectedRequestUntilRef.current.delete(fromUid);
        removedFriendUidsRef.current.delete(fromUid);
        rtdbFriendshipUidsRef.current.add(fromUid);
      }

      setFsIncomingRequests((prev) => prev.filter((r) => r.fromUid !== fromUid));
      if (accept) {
        setFsFriendships((prev) => {
          if (prev.some((f) => f.uid === fromUid)) return prev;
          return [
            ...prev,
            {
              uid: fromUid,
              name: req?.fromName || 'Tycoon',
              avatarColor: req?.fromColor || '#38bdf8',
              online: livePeers.some((p) => p.uid === fromUid),
            },
          ];
        });
      }
      setSelf((prev) => {
        if (!prev) return prev;
        const nextRequests = (prev.friendRequests || []).filter((r) => r.fromUid !== fromUid);
        const nextFriends = accept
          ? Array.from(new Set([...(prev.friends || []), fromUid]))
          : prev.friends || [];
        const updated = {
          ...prev,
          friendRequests: nextRequests,
          friends: nextFriends,
        };
        selfRef.current = updated;
        if (!isAutostartSandbox) {
          saveShowroomToRtdbBackup(updated).catch(() => {});
          saveShowroomToFirestore(updated).catch(() => {});
        }
        return updated;
      });

      sendWs({ type: 'friend:respond', fromUid, accept });
      if (!isAutostartSandbox) {
        respondFriendRequestInRtdb({
          fromUid,
          fromName: req?.fromName || 'Tycoon',
          fromColor: req?.fromColor || '#38bdf8',
          toUid: snap.ownerUid,
          toName: snap.ownerName,
          toColor: snap.avatarColor,
          accept,
        }).then((res) => {
          if (!res.ok && res.error) {
            showToast(res.error, 'err');
          } else {
            showToast(accept ? `${req?.fromName || 'Player'} added to Friends!` : 'Friend request rejected.', 'ok');
          }
        });
        respondFriendRequestInFirestore({
          fromUid,
          fromName: req?.fromName || 'Tycoon',
          fromColor: req?.fromColor || '#38bdf8',
          toUid: snap.ownerUid,
          toName: snap.ownerName,
          toColor: snap.avatarColor,
          accept,
        }).catch(() => {});
      } else {
        showToast(accept ? `${req?.fromName || 'Player'} added to Friends!` : 'Friend request rejected.', 'ok');
      }
    },
    [mergedFriendRequests, livePeers, sendWs, isAutostartSandbox, showToast],
  );

  const handleRemoveFriend = useCallback(
    (targetUid: string) => {
      const snap = selfRef.current;
      if (!snap || !targetUid) return;
      removedFriendUidsRef.current.add(targetUid);
      rtdbFriendshipUidsRef.current.delete(targetUid);
      setFsFriendships((prev) => prev.filter((f) => f.uid !== targetUid));
      setSelf((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          friends: (prev.friends || []).filter((id) => id !== targetUid),
        };
        selfRef.current = updated;
        if (!isAutostartSandbox) {
          saveShowroomToRtdbBackup(updated).catch(() => {});
          saveShowroomToFirestore(updated).catch(() => {});
        }
        return updated;
      });
      sendWs({ type: 'friend:remove', targetUid });
      if (!isAutostartSandbox) {
        removeFriendshipInRtdb(snap.ownerUid, targetUid).catch(() => {});
        removeFriendshipInFirestore(snap.ownerUid, targetUid).catch(() => {});
      }
      showToast('Friend removed.', 'ok');
    },
    [sendWs, isAutostartSandbox, showToast],
  );

  const visibleVoicePeers = useMemo<VoicePeerInfo[]>(() => {
    const selfUid = self?.ownerUid || '';
    if (!selfUid || voiceChannel === 'none') return [];
    const byUid = new Map<string, VoicePeerInfo>();
    for (const p of fsVoiceSessions) {
      if (p.uid && p.uid !== selfUid) byUid.set(p.uid, p);
    }
    for (const p of wsVoicePeers) {
      if (p.uid && p.uid !== selfUid) byUid.set(p.uid, p);
    }
    return Array.from(byUid.values()).filter((p) =>
      isPeerEligibleForVoiceChannel({
        channel: voiceChannel,
        selfUid,
        peerUid: p.uid,
        peerChannel: p.channel,
        selfFriends: mergedFriends,
      }),
    );
  }, [self?.ownerUid, voiceChannel, fsVoiceSessions, wsVoicePeers, mergedFriends]);

  useEffect(() => {
    const manager = voiceManagerRef.current;
    if (!manager) return;
    if (voiceChannel === 'none') {
      manager.syncPeers([], 'none');
      return;
    }
    manager.syncPeers(
      visibleVoicePeers.map((p) => p.uid),
      voiceChannel,
    );
  }, [visibleVoicePeers, voiceChannel]);

  const handleJoinVoiceChannel = useCallback(
    async (targetChannel: 'friends' | 'world') => {
      const snap = selfRef.current;
      const manager = voiceManagerRef.current;
      if (!snap || !manager) return;
      manager.setSelfUid(snap.ownerUid);
      setVoiceChannel(targetChannel);
      const micRes = await manager.joinChannel(targetChannel, voiceMutedRef.current);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'voice:join',
            channel: targetChannel,
            muted: voiceMutedRef.current,
          } satisfies WsClientMessage),
        );
      } else if (isAutostartSandbox) {
        sendWs({ type: 'voice:join', channel: targetChannel, muted: voiceMutedRef.current });
      }
      if (!isAutostartSandbox) {
        upsertVoiceSessionInFirestore({
          uid: snap.ownerUid,
          name: snap.ownerName,
          avatarColor: snap.avatarColor,
          channel: targetChannel,
          lobbyId: currentLobbyIdRef.current,
          muted: voiceMutedRef.current,
          speaking: false,
        }).catch(() => {});
      }
      if (micRes.error) {
        showToast(micRes.error, 'err');
      } else {
        showToast(
          targetChannel === 'friends' ? 'Joined Friends Voice Chat' : 'Joined All / World Voice Chat',
          'ok',
        );
      }
    },
    [isAutostartSandbox, sendWs, showToast],
  );

  const handleLeaveVoiceChannel = useCallback(() => {
    voiceManagerRef.current?.leaveChannel();
    setVoiceChannel('none');
    setVoiceLocalSpeaking(false);
    setVoiceMicError(null);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'voice:leave' } satisfies WsClientMessage));
    } else if (isAutostartSandbox) {
      sendWs({ type: 'voice:leave' });
    }
    const snap = selfRef.current;
    if (!isAutostartSandbox && snap) {
      upsertVoiceSessionInFirestore({
        uid: snap.ownerUid,
        name: snap.ownerName,
        avatarColor: snap.avatarColor,
        channel: 'none',
        lobbyId: currentLobbyIdRef.current,
        muted: true,
        speaking: false,
      }).catch(() => {});
    }
    showToast('Left voice chat', 'ok');
  }, [isAutostartSandbox, sendWs, showToast]);

  const handleToggleVoiceMute = useCallback(() => {
    const nextMuted = !voiceMutedRef.current;
    setVoiceMuted(nextMuted);
    voiceManagerRef.current?.setMuted(nextMuted);
    if (nextMuted) setVoiceLocalSpeaking(false);
    if (voiceChannelRef.current === 'none') return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'voice:mute', muted: nextMuted } satisfies WsClientMessage));
    } else if (isAutostartSandbox) {
      sendWs({ type: 'voice:mute', muted: nextMuted });
    }
    const snap = selfRef.current;
    if (!isAutostartSandbox && snap) {
      upsertVoiceSessionInFirestore({
        uid: snap.ownerUid,
        name: snap.ownerName,
        avatarColor: snap.avatarColor,
        channel: voiceChannelRef.current,
        lobbyId: currentLobbyIdRef.current,
        muted: nextMuted,
        speaking: false,
      }).catch(() => {});
    }
  }, [isAutostartSandbox, sendWs]);

  const isSocialModal =
    activeModal === 'leaderboard' ||
    activeModal === 'chat' ||
    activeModal === 'lobbies' ||
    activeModal === 'friends';

  const hasEnteredGame = Boolean((user || isAutostartSandbox) && worldReady && self);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#090d14]">
      <div
        style={
          landscapeRotated
            ? {
                width: `${logicalW}px`,
                height: `${logicalH}px`,
                position: 'fixed',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%) rotate(90deg)',
                overflow: 'hidden',
              }
            : undefined
        }
        className={landscapeRotated ? 'bg-[#090d14]' : 'relative w-full h-full overflow-hidden bg-[#090d14]'}
      >
        {/* Isolated Three.js Canvas Mount */}
        <div ref={canvasMountRef} className="fixed inset-0 w-full h-full touch-none select-none" />

        {/* Title / Sign-In Screen */}
        {!hasEnteredGame && (
          <div className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-none">
            <div className="fixed top-3 right-3 z-40 flex items-center gap-1.5 pointer-events-auto">
              {isPortrait && (
                <button
                  type="button"
                  data-testid="hud-landscape"
                  onClick={() => setForceLandscape((v) => !v)}
                  className="px-2.5 py-2 rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-cyan-400/60 text-cyan-300 font-black text-[11px] uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 shrink-0" />
                  <span>{landscapeRotated ? 'PORTRAIT' : 'HORIZONTAL'}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="hud-fullscreen"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                className="px-2.5 py-2 rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-slate-600/80 text-white font-black text-[11px] uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 shrink-0" /> : <Maximize2 className="w-3.5 h-3.5 shrink-0" />}
                <span>{isFullscreen ? 'EXIT FULL' : 'FULLSCREEN'}</span>
              </button>
            </div>
            <div className="max-w-lg w-full max-h-[calc(100dvh-1rem)] overflow-y-auto bg-[#090d16]/95 border border-slate-700/80 rounded-2xl p-5 sm:p-7 [@media(max-height:500px)]:p-3.5 shadow-2xl pointer-events-auto space-y-4 [@media(max-height:500px)]:space-y-2.5">
            <div className="space-y-2 [@media(max-height:500px)]:space-y-1">
              <div className="flex items-center gap-3">
                <svg width="40" height="40" viewBox="0 0 42 42" fill="none" aria-hidden="true" className="shrink-0 [@media(max-height:500px)]:w-8 [@media(max-height:500px)]:h-8">
                  <rect x="2" y="2" width="38" height="38" rx="9" fill="#0f172a" stroke="#22d3ee" strokeWidth="2.5" />
                  <path d="M9 27L15 15H27L33 27H28.5L26 22H16L13.5 27H9Z" fill="#22d3ee" />
                  <path d="M17.5 19H24.5L23 16H19L17.5 19Z" fill="#090d16" />
                  <circle cx="14" cy="29.5" r="2.5" fill="#fbbf24" />
                  <circle cx="28" cy="29.5" r="2.5" fill="#fbbf24" />
                </svg>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-400">
                    Open-World Multiplayer City · 60 FPS
                  </div>
                  <h1 className="text-2xl sm:text-3xl [@media(max-height:500px)]:text-xl font-black tracking-tight text-white">
                    APEX MOTORS CITY
                  </h1>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed [@media(max-height:500px)]:hidden">
                Explore a sunlit 3D multiplayer city, buy luxury cars at the dealership, place them inside your
                expanding showroom, and walk up to any car to upgrade or pick it up.
              </p>
            </div>

            {authError && (
              <div
                data-testid="auth-error-banner"
                className="p-3 rounded-lg bg-rose-950/70 border border-rose-700 text-xs text-rose-200"
              >
                {authError}
              </div>
            )}

            {!authReady ? (
              <div className="py-2 text-center text-sm text-slate-300 font-semibold">
                Initializing session...
              </div>
            ) : !user ? (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="signin-google-btn"
                  disabled={signingIn}
                  onClick={handleSignIn}
                  className="w-full py-3.5 px-5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-extrabold text-sm tracking-wide transition-colors cursor-pointer"
                >
                  {signingIn ? 'Signing in with Google...' : 'Continue with Google to Enter City'}
                </button>
                <div className="text-[11px] text-slate-400 text-center">
                  Existing Google accounts automatically load all saved plots, builds, cars, and balance
                </div>
                {needsNewTabForAuth && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="signin-newtab-link"
                    className="block w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-cyan-500/60 text-cyan-200 text-center font-bold text-xs tracking-wide transition-colors"
                  >
                    Open Game in New Tab to Sign In with Google
                  </a>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="py-1 text-center space-y-1">
                  <div className="text-sm text-cyan-300 font-semibold">
                    Loading open-world city & syncing your showroom...
                  </div>
                  <div data-testid="signed-in-identity" className="text-[11px] text-slate-300 font-semibold">
                    Signed in as {user.displayName || 'Driver'}
                  </div>
                  {user.email && (
                    <div data-testid="signed-in-email" className="text-[11px] text-cyan-200/90">
                      {user.email}
                    </div>
                  )}
                </div>
                {(enterTimedOut || authError) && (
                  <button
                    type="button"
                    data-testid="retry-enter-btn"
                    onClick={() => {
                      setAuthError(null);
                      setEnterTimedOut(false);
                      if (user && !user.isServerAccount && typeof user.getIdToken === 'function') {
                        user.getIdToken(true).catch(() => {});
                      }
                      setWsRetryNonce((n) => n + 1);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs uppercase tracking-wider transition-colors cursor-pointer"
                  >
                    Retry Entering City
                  </button>
                )}
                <button
                  type="button"
                  data-testid="entry-signout-btn"
                  onClick={handleSignOut}
                  className="w-full py-2 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs tracking-wide transition-colors cursor-pointer"
                >
                  Sign Out / Switch Account
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-400 text-center">
              WASD Walk · Space Jump · F Drive · Drag to Rotate Camera
            </div>
          </div>
        </div>
      )}

      {/* Minimalist Landscape HUD: GPS + Top Action Buttons + Jump/Lift/Zone Controls */}
      {hasEnteredGame && self && (
        <div
          className={`fixed inset-0 z-20 pointer-events-none flex flex-col justify-between ${
            compactBar ? 'p-1.5' : 'p-2.5 sm:p-3.5'
          }`}
        >
          {/* Top Bar: GPS/Navigation Display + Cash & Income */}
          <div className="flex items-start justify-between gap-1.5 sm:gap-2 min-w-0">
            <div className="flex items-start gap-1.5 sm:gap-2 shrink-0">
              <Minimap
                compact={compactBar}
                playerX={telemetry.x}
                playerZ={telemetry.z}
                radarPlayers={telemetry.radarPlayers}
                showrooms={allShowrooms}
                selfSnapshot={self}
                externalPlotOwners={externalPlotOwners}
                onFastTravel={(x, z, label) => {
                  engineRef.current?.teleportTo(x, z);
                  showToast(`Arrived at ${label}`, 'ok');
                }}
                onOpenSettings={() => setActiveModal('settings')}
                onOpenSocial={(tab) => setActiveModal(tab)}
                onOpenTuning={() => setActiveModal('tuning')}
                onOpenLandPlots={() => setActiveModal('landPlots')}
                onEnterDriving={() => engineRef.current?.enterDriving()}
                onSignOut={handleSignOut}
              />

              <div
                className={`pointer-events-auto flex items-center bg-[#090d16]/90 border border-slate-700/85 rounded-xl shadow-lg ${
                  compactBar ? 'gap-1.5 px-2 py-1' : 'gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-1.5'
                }`}
              >
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">Cash</div>
                  <div
                    data-testid="hud-cash"
                    className={`font-black text-amber-300 tabular-nums leading-tight ${
                      compactBar ? 'text-xs' : 'text-sm sm:text-base'
                    }`}
                  >
                    {formatMoney(self.money, false)}
                  </div>
                </div>
                <div className="w-px h-5 bg-slate-800" />
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-400">Income</div>
                  <div
                    className={`font-extrabold text-emerald-400 tabular-nums leading-tight ${
                      compactBar ? 'text-[11px]' : 'text-xs sm:text-sm'
                    }`}
                  >
                    +{formatMoney(self.incomePerSec)}/s
                  </div>
                </div>
                {!compactBar && (
                  <>
                    <div className="w-px h-6 bg-slate-800 hidden sm:block" />
                    <div className="hidden sm:block">
                      <div className="text-[9px] uppercase tracking-wider text-slate-400">Showroom</div>
                      <div className="text-xs font-extrabold text-cyan-300 leading-tight">LVL {self.level}</div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Top-Right Main Action Buttons */}
            <div className="relative pointer-events-auto flex flex-wrap items-center justify-end gap-1 xl:gap-1.5 ml-auto min-w-0">
              <button
                type="button"
                data-testid="hud-refresh"
                onClick={handleManualRefresh}
                aria-label="Refresh multiplayer sync"
                title="Reconnect & refresh online players and showrooms (keeps all progress)"
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-emerald-400/60 text-emerald-300 font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRefreshingSync ? 'animate-spin' : ''}`} />
                <span>{compactBar ? 'SYNC' : 'REFRESH'}</span>
              </button>

              <button
                type="button"
                data-testid="hud-profile"
                onClick={() => setActiveModal('profile')}
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-amber-400/60 text-amber-300 font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
                title={user?.email ? `Profile (${user.email})` : 'Driver Profile & Collection'}
              >
                <UserIcon className="w-3.5 h-3.5 shrink-0" />
                <span>LV {self.playerLevel || 1}</span>
              </button>

              <button
                type="button"
                data-testid="hud-home"
                onClick={() => {
                  const extraPlots = self.ownedPlots || [];
                  if (extraPlots.length === 0) {
                    setPlotSelectorOpen(false);
                    engineRef.current?.teleportToShowroom(self.plotIndex, 1);
                    showToast('Teleported to your Showroom', 'ok');
                  } else {
                    setVoiceMenuOpen(false);
                    setPlotSelectorOpen((open) => !open);
                  }
                }}
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl border font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0 ${
                  plotSelectorOpen && (self.ownedPlots || []).length > 0
                    ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                    : 'bg-[#090d16]/92 hover:bg-slate-800 border-cyan-400/60 text-cyan-300'
                }`}
              >
                <Home className="w-3.5 h-3.5 shrink-0" />
                <span>HOME</span>
              </button>

              <button
                type="button"
                data-testid="hud-buy"
                onClick={() => {
                  setDealershipError(null);
                  setActiveModal('dealership');
                }}
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span>BUY</span>
              </button>

              <button
                type="button"
                data-testid="hud-land-plots"
                onClick={() => setActiveModal('landPlots')}
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-emerald-400/65 text-emerald-300 font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>PLOTS</span>
              </button>

              <button
                type="button"
                data-testid="hud-showroom-upgrade"
                onClick={() => {
                  setManagePlotIndex(
                    zone.kind === 'showroom' && zone.isOwnShowroom && zone.plotIndex !== undefined
                      ? zone.plotIndex
                      : self.plotIndex,
                  );
                  setActiveModal('showroomUpgrade');
                }}
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
              >
                <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{compactBar ? 'UPGRADE' : 'SHOWROOM UPGRADE'}</span>
              </button>

              <button
                type="button"
                data-testid="hud-friends"
                onClick={() => setActiveModal('friends')}
                aria-label="Open Friends & Requests"
                title="Friends & Friend Requests"
                className={`relative ${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl border font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0 ${
                  activeModal === 'friends'
                    ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                    : 'bg-[#090d16]/92 hover:bg-slate-800 border-cyan-400/60 text-cyan-200'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>FRIENDS</span>
                {mergedFriendRequests.length > 0 && (
                  <span
                    data-testid="hud-friends-badge"
                    className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none"
                  >
                    {mergedFriendRequests.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="hud-voice-mic"
                onClick={() => setVoiceMenuOpen((v) => !v)}
                aria-label="Voice Chat"
                title={
                  voiceChannel === 'friends'
                    ? 'Voice Chat: Friends Only'
                    : voiceChannel === 'world'
                      ? 'Voice Chat: All / World'
                      : 'Open Voice Chat Options'
                }
                className={`relative ${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl border font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0 ${
                  voiceChannel !== 'none'
                    ? voiceMuted
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-emerald-500 border-emerald-300 text-slate-950'
                    : voiceMenuOpen
                      ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                      : 'bg-[#090d16]/92 hover:bg-slate-800 border-slate-600/80 text-white'
                }`}
              >
                {voiceChannel !== 'none' && voiceMuted ? (
                  <MicOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                )}
                {!compactBar && <span>MIC</span>}
                {voiceChannel !== 'none' && (
                  <span
                    className={`px-1 rounded text-[9px] font-black leading-tight ${
                      voiceMuted ? 'bg-amber-400 text-slate-950' : 'bg-slate-950/80 text-emerald-300'
                    }`}
                  >
                    {voiceChannel === 'friends' ? 'FR' : 'ALL'}
                  </span>
                )}
              </button>

              <button
                type="button"
                data-testid="hud-chat"
                onClick={() => {
                  setChatOpen((open) => {
                    const next = !open;
                    if (next && activeChatPeerUid === null) setUnreadChat(0);
                    return next;
                  });
                }}
                className={`relative ${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl border font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0 ${
                  chatOpen
                    ? 'bg-cyan-500 border-cyan-300 text-slate-950'
                    : 'bg-[#090d16]/92 hover:bg-slate-800 border-slate-600/80 text-white'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>CHAT</span>
                {totalUnreadChat > 0 && !chatOpen && (
                  <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
                    {totalUnreadChat}
                  </span>
                )}
              </button>

              {isPortrait && (
                <button
                  type="button"
                  data-testid="hud-landscape"
                  onClick={() => setForceLandscape((v) => !v)}
                  className={`${
                    compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                  } rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-cyan-400/60 text-cyan-300 font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
                  title="Switch Horizontal / Vertical View"
                >
                  <RotateCw className="w-3.5 h-3.5 shrink-0" />
                  <span>{landscapeRotated ? 'UPRIGHT' : 'HORIZ'}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="hud-fullscreen"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen & Landscape Mode'}
                className={`${
                  compactBar ? 'px-2 py-1 text-[10px]' : 'px-2 xl:px-2.5 py-1.5 text-[11px]'
                } rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-slate-500/80 text-white font-black uppercase tracking-wider flex items-center gap-1 shadow-lg cursor-pointer shrink-0`}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{isFullscreen ? 'EXIT' : 'FULL'}</span>
              </button>

              {plotSelectorOpen && (self.ownedPlots || []).length > 0 && (() => {
                const primaryPlot = getPlot(self.plotIndex);
                const ownedExtras = self.ownedPlots || [];
                return (
                  <div
                    data-testid="plot-selection-panel"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute right-0 top-full mt-1.5 z-40 rounded-2xl bg-[#090d16]/95 border border-cyan-400/70 shadow-2xl overflow-y-auto ${
                      compactBar ? 'w-56 max-h-[44vh] p-2 space-y-1' : 'w-64 sm:w-72 max-h-[60vh] p-2.5 space-y-1.5'
                    }`}
                  >
                    <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-800">
                      <span className="text-[11px] font-black uppercase tracking-wider text-cyan-300">
                        Select Owned Plot ({1 + ownedExtras.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setPlotSelectorOpen(false)}
                        className="text-[10px] font-bold text-slate-400 hover:text-white cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <button
                      type="button"
                      data-testid="plot-select-btn-1"
                      onClick={() => {
                        setPlotSelectorOpen(false);
                        engineRef.current?.teleportToShowroom(self.plotIndex, 1);
                        showToast('Teleported to Plot 1 (Main Showroom)', 'ok');
                      }}
                      className="w-full px-2.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-cyan-500/45 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-white truncate">
                          Plot 1 · Main Showroom
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {primaryPlot.label} · Lv {self.level} · {self.placedCars.length} Cars
                        </div>
                      </div>
                      <Navigation className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    </button>
                    {ownedExtras.map((bp, idx) => {
                      const def = LAND_PLOT_BY_INDEX[bp.plotIndex];
                      const label = def ? `${def.name} (${def.district})` : `Plot #${bp.plotIndex}`;
                      const plotNum = idx + 2;
                      return (
                        <button
                          key={bp.plotIndex}
                          type="button"
                          data-testid={`plot-select-btn-${plotNum}`}
                          onClick={() => {
                            setPlotSelectorOpen(false);
                            if (bp.built) {
                              engineRef.current?.teleportToShowroom(bp.plotIndex, 1);
                            } else if (def) {
                              engineRef.current?.teleportTo(def.x, def.z + 10);
                            } else {
                              const p = getPlot(bp.plotIndex);
                              engineRef.current?.teleportTo(p.x, p.z + 10);
                            }
                            showToast(`Arrived at Plot ${plotNum}${def ? ` (${def.name})` : ''}`, 'ok');
                          }}
                          className="w-full px-2.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-emerald-500/45 flex items-center justify-between gap-2 text-left cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-white truncate">
                              Plot {plotNum} · {def ? def.name : 'Extra Plot'}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {bp.built ? `${label} · Lv ${bp.level} · ${bp.placedCars.length} Cars` : `${label} · Owned Land`}
                            </div>
                          </div>
                          <Navigation className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              {voiceMenuOpen && (
                <div className="absolute right-0 top-full mt-2 z-40">
                  <VoiceChatPanel
                    channel={voiceChannel}
                    muted={voiceMuted}
                    localSpeaking={voiceLocalSpeaking}
                    micError={voiceMicError}
                    selfUid={self.ownerUid}
                    selfName={self.ownerName}
                    selfColor={self.avatarColor}
                    peers={visibleVoicePeers}
                    friendsCount={mergedFriends.length}
                    compact={compactBar}
                    onSelectChannel={handleJoinVoiceChannel}
                    onToggleMute={handleToggleVoiceMute}
                    onLeaveVoice={handleLeaveVoiceChannel}
                    onRetryMic={() => {
                      voiceManagerRef.current?.retryMicrophone();
                    }}
                    onClose={() => setVoiceMenuOpen(false)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Razor-Sharp Top Alerts & Interior Showroom Earnings Banner */}
          {insufficientMoneyAlert && (
            <div className="pointer-events-none fixed top-14 sm:top-16 inset-x-0 z-50 flex justify-center px-3">
              <div
                data-testid="not-enough-money-alert"
                className="px-5 py-2.5 rounded-xl bg-red-600 border-2 border-red-300 text-white font-black text-sm sm:text-base tracking-wider uppercase shadow-2xl"
              >
                NOT ENOUGH MONEY
              </div>
            </div>
          )}

          {!insufficientMoneyAlert && zone.kind === 'showroom' && zone.showroom && (() => {
            const srForFloor =
              zone.plotIndex !== undefined && zone.plotIndex !== zone.showroom.plotIndex
                ? (zone.showroom.ownedPlots || []).find((p) => p.plotIndex === zone.plotIndex)?.placedCars || []
                : zone.showroom.placedCars || [];
            const floorStats = getFloorCarsAndEarnings(srForFloor, zone.localFloor);
            const floorLbl = formatShowroomFloorLabel(zone.localFloor);
            return (
              <div className="pointer-events-none shrink-0 z-20 flex justify-center pt-1 px-2">
                <div
                  data-testid="showroom-earnings-hud"
                  className="px-3.5 sm:px-4 py-1.5 rounded-xl bg-[#060a13]/95 border border-emerald-400/80 shadow-xl flex flex-wrap items-center justify-center gap-2 sm:gap-3"
                >
                  <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-slate-200">
                    {zone.isOwnShowroom ? 'Your Showroom' : `${zone.showroom.ownerName}'s Showroom`} · Floor {floorLbl}
                  </span>
                  <span className="w-px h-4 bg-slate-700" />
                  <span className="text-[11px] sm:text-xs font-black text-cyan-300 tabular-nums antialiased">
                    {floorStats.count} Car{floorStats.count === 1 ? '' : 's'} · +{formatMoney(floorStats.incomePerSec)}/s
                  </span>
                  <span className="w-px h-4 bg-slate-700" />
                  <span className="text-xs sm:text-sm font-black text-emerald-400 tabular-nums antialiased">
                    TOTAL +{formatMoney(zone.showroom.incomePerSec)}/s
                  </span>
                </div>
              </div>
            );
          })()}

          {/* Middle HUD Area: Floating Live Chat Drawer (left) & Centered Toast */}
          <div
            className={`relative flex-1 min-h-0 flex items-end justify-start py-1.5 ${
              customKeyboardOpen && chatOpen ? 'pb-[68px] sm:pb-[156px]' : ''
            }`}
          >
            {chatOpen && !telemetry.isDriving && (
              <ChatHudDrawer
                selfUid={self.ownerUid}
                messages={chat}
                peers={chatPeers}
                friendPeers={friendPeers}
                activePeerUid={activeChatPeerUid}
                dmMessages={activeChatPeerUid ? dmThreadsByPeer[activeChatPeerUid] || [] : []}
                unreadCity={unreadChat}
                draft={chatDraft}
                onDraftChange={setChatDraft}
                customKeyboardOpen={customKeyboardOpen}
                suppressNativeKeyboard={preferInGameKeyboard}
                onOpenCustomKeyboard={() => setCustomKeyboardOpen(true)}
                onToggleCustomKeyboard={() => setCustomKeyboardOpen((v) => !v)}
                compact={compactBar}
                onSelectChannel={handleSelectChatPeer}
                onSendChat={handleSendChat}
                onSendDm={handleSendDm}
                onClose={() => {
                  setCustomKeyboardOpen(false);
                  setChatOpen(false);
                }}
              />
            )}

            {toast && (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center">
                <div
                  className={`px-4 py-2 rounded-xl border text-xs sm:text-sm font-bold shadow-lg ${
                    toast.kind === 'err'
                      ? 'bg-rose-950/95 border-rose-500/70 text-rose-100'
                      : 'bg-[#090d16]/95 border-emerald-500/70 text-emerald-300'
                  }`}
                >
                  {toast.text}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Controls: Driving Controls OR TouchJoystick + Contextual Zone/Car/Lift + Jump */}
          {telemetry.isDriving ? (
            <DrivingControls
              speedKmh={telemetry.speedKmh}
              nitro={telemetry.nitro}
              carName={telemetry.activeCarName}
              onDriveInput={(patch) => engineRef.current?.setDriveInput(patch)}
              onHorn={() => sfx.playHorn()}
              onExitCar={() => engineRef.current?.exitDriving(true)}
            />
          ) : (
            <div className="flex flex-col gap-1.5 sm:gap-2 pb-1.5 sm:pb-3 min-w-0 w-full">
              {/* Contextual Proximity & Zone Cards (stacked cleanly above TouchJoystick & Jump so narrow viewports never clip) */}
              <div className="pointer-events-none flex flex-wrap items-end justify-end gap-1.5 sm:gap-2 w-full max-w-full">
                {!self.carriedCar && proximity.nearCar && (
                  <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUpgradeFocusInstanceId(proximity.nearCar!.instanceId);
                        setActiveModal('carUpgrade');
                      }}
                      className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      UPGRADE CAR
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        sfx.playPlace();
                        sendWs({ type: 'car:pickupPlaced', instanceId: proximity.nearCar!.instanceId });
                      }}
                      className="px-3 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                    >
                      <Hand className="w-4 h-4" />
                      PICK UP CAR
                    </button>
                  </div>
                )}

                {self.carriedCar && proximity.nearEmptySlot && (
                  <button
                    type="button"
                    data-testid="hud-place-car"
                    onClick={() => {
                      sfx.playPlace();
                      sendWs({
                        type: 'car:placeCarried',
                        floor: proximity.nearEmptySlot!.floor,
                        slot: proximity.nearEmptySlot!.slot,
                        plotIndex: proximity.nearEmptySlot!.plotIndex,
                      });
                    }}
                    className="pointer-events-auto px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <PackageCheck className="w-4 h-4" />
                    PLACE CAR (F{formatShowroomFloorLabel(proximity.nearEmptySlot.floor)} · P{proximity.nearEmptySlot.slot + 1})
                  </button>
                )}

                {!self.carriedCar && proximity.nearEmptySlot && zone.isOwnShowroom && self.garage.length > 0 && (
                  <button
                    type="button"
                    data-testid="hud-place-from-garage"
                    onClick={() => {
                      const target = proximity.nearEmptySlot!;
                      setManagePlotIndex(target.plotIndex);
                      setShowroomInitialSlot({ floor: target.floor, slot: target.slot });
                      setActiveModal('showroom');
                    }}
                    className="pointer-events-auto px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <PackageCheck className="w-4 h-4" />
                    PLACE CAR ON FLOOR {formatShowroomFloorLabel(proximity.nearEmptySlot.floor)} · P{proximity.nearEmptySlot.slot + 1}
                  </button>
                )}

                {proximity.nearOutdoorPodium && proximity.nearOutdoorPodium.isOwn && !proximity.nearOutdoorPodium.listing && (
                  self.carriedCar ? (
                    getCarLevel(self.carriedCar.custom) >= MARKETPLACE_MIN_CAR_LEVEL ? (
                      <button
                        type="button"
                        data-testid="hud-podium-list"
                        onClick={() =>
                          placeCarOnPodiumAndOpenPricePanel(
                            proximity.nearOutdoorPodium!.slot,
                            self.carriedCar!.instanceId,
                            self.carriedCar!.carId,
                          )
                        }
                        className="pointer-events-auto px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                      >
                        <Tag className="w-4 h-4" />
                        PLACE LV {getCarLevel(self.carriedCar.custom)} CAR ON PODIUM #{proximity.nearOutdoorPodium.slot + 1}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="hud-podium-list-locked"
                        onClick={() => openPodiumSelectPanel(proximity.nearOutdoorPodium!.slot)}
                        className="pointer-events-auto px-3 py-2 rounded-xl bg-[#090d16]/95 hover:bg-slate-800 border border-amber-400/70 text-amber-200 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                      >
                        <Tag className="w-4 h-4 text-amber-400" />
                        PODIUM #{proximity.nearOutdoorPodium.slot + 1} NEEDS LV {MARKETPLACE_MIN_CAR_LEVEL}+ (CARRIED LV {getCarLevel(self.carriedCar.custom)})
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      data-testid="hud-podium-list"
                      onClick={() => openPodiumSelectPanel(proximity.nearOutdoorPodium!.slot)}
                      className="pointer-events-auto px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                    >
                      <Tag className="w-4 h-4" />
                      PLACE LV {MARKETPLACE_MIN_CAR_LEVEL} CAR (PODIUM #{proximity.nearOutdoorPodium.slot + 1})
                    </button>
                  )
                )}

                {proximity.nearOutdoorPodium && proximity.nearOutdoorPodium.isOwn && proximity.nearOutdoorPodium.listing && (() => {
                  const lst = proximity.nearOutdoorPodium.listing!;
                  const carModel = CAR_BY_ID[lst.carId];
                  const carLv = getCarLevel(lst.custom);
                  const effIncome = carModel ? getEffectiveCarIncome(carModel.incomePerSec, lst.custom) : 0;
                  return (
                    <div
                      data-testid="hud-walkup-owner-card"
                      className="pointer-events-auto max-w-full px-3 py-2 rounded-xl bg-[#090d16]/95 border border-emerald-400/80 shadow-2xl flex flex-wrap items-center gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 truncate">
                          Owner: {proximity.nearOutdoorPodium.ownerName} · Podium #{proximity.nearOutdoorPodium.slot + 1} · Lv {carLv}
                        </div>
                        <div className="text-xs font-extrabold text-white truncate">
                          {carModel ? `${carModel.brand} ${carModel.name}` : lst.carId}
                        </div>
                        <div className="text-xs font-black text-amber-300 tabular-nums flex items-center gap-2">
                          <span>{formatMoney(lst.price, false)}</span>
                          <span className="text-[11px] font-bold text-emerald-400">+{formatMoney(effIncome)}/s</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid="hud-podium-pickup"
                          disabled={Boolean(self.carriedCar)}
                          onClick={() => {
                            sfx.playPlace();
                            sendWs({ type: 'market:pickup', instanceId: lst.instanceId });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:bg-slate-800 disabled:text-slate-500 active:scale-95 text-slate-950 font-black text-[11px] uppercase flex items-center gap-1 cursor-pointer"
                        >
                          <Hand className="w-3.5 h-3.5" />
                          PICK UP
                        </button>
                        <button
                          type="button"
                          data-testid="hud-podium-edit-price"
                          onClick={() => openPodiumPriceEditor(proximity.nearOutdoorPodium!.slot, lst.instanceId, lst.price)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 active:scale-95 text-slate-950 font-black text-[11px] uppercase flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          PRICE
                        </button>
                        <button
                          type="button"
                          data-testid="hud-podium-unlist"
                          onClick={() => {
                            sendWs({ type: 'market:unlist', instanceId: lst.instanceId });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-950/90 hover:bg-rose-900 border border-rose-500/70 text-rose-100 font-black text-[11px] uppercase cursor-pointer"
                        >
                          REMOVE
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {proximity.nearOutdoorPodium && !proximity.nearOutdoorPodium.isOwn && proximity.nearOutdoorPodium.listing && (() => {
                  const lst = proximity.nearOutdoorPodium.listing!;
                  const carModel = CAR_BY_ID[lst.carId];
                  const effIncome = carModel ? getEffectiveCarIncome(carModel.incomePerSec, lst.custom) : 0;
                  return (
                    <div
                      data-testid="hud-walkup-buy-card"
                      className="pointer-events-auto max-w-full px-3 py-2 rounded-xl bg-[#090d16]/95 border border-emerald-400/80 shadow-2xl flex items-center gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 truncate">
                          Owner: {lst.sellerName || proximity.nearOutdoorPodium.ownerName} · Lv {getCarLevel(lst.custom)}
                        </div>
                        <div className="text-xs font-extrabold text-white truncate">
                          {carModel ? `${carModel.brand} ${carModel.name}` : lst.carId}
                        </div>
                        <div className="text-xs font-black text-amber-300 tabular-nums flex items-center gap-2">
                          <span>{formatMoney(lst.price, false)}</span>
                          <span className="text-[11px] font-bold text-emerald-400">+{formatMoney(effIncome)}/s</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="hud-walkup-buy-btn"
                        onClick={() => attemptBuyMarketListing(lst.sellerUid, lst.instanceId, lst.price, lst)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer shrink-0"
                      >
                        BUY
                      </button>
                    </div>
                  );
                })()}

                {proximity.nearPlayer && (
                  <div
                    data-testid="hud-near-player-card"
                    className="pointer-events-auto max-w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#090d16]/95 border border-cyan-400/75 shadow-2xl flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: proximity.nearPlayer.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                          Online Player · {Math.round(proximity.nearPlayer.distance)}m
                        </div>
                        <div className="text-xs font-extrabold text-white truncate max-w-[125px] sm:max-w-[155px]">
                          {proximity.nearPlayer.name}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="hud-near-player-chat"
                        onClick={() => {
                          handleSelectChatPeer(proximity.nearPlayer!.uid);
                          setChatOpen(true);
                        }}
                        className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 active:scale-95 text-slate-950 font-black text-[11px] uppercase flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        CHAT
                      </button>
                      {!mergedFriends.includes(proximity.nearPlayer.uid) && (
                        fsOutgoingRequests.some((o) => o.toUid === proximity.nearPlayer!.uid && o.status === 'pending') ? (
                          <span
                            data-testid="hud-near-player-friend-pending"
                            className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-slate-400 font-black text-[11px] uppercase flex items-center gap-1"
                          >
                            PENDING
                          </span>
                        ) : (
                          <button
                            type="button"
                            data-testid="hud-near-player-friend"
                            onClick={() =>
                              handleSendFriendRequest(proximity.nearPlayer!.uid, {
                                name: proximity.nearPlayer!.name,
                                avatarColor: proximity.nearPlayer!.color,
                              })
                            }
                            className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-black text-[11px] uppercase flex items-center gap-1 cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
                            ADD
                          </button>
                        )
                      )}
                      {proximity.nearPlayer.plotIndex !== null && (
                        <button
                          type="button"
                          data-testid="hud-near-player-visit"
                          onClick={() => engineRef.current?.teleportToShowroom(proximity.nearPlayer!.plotIndex!)}
                          className="px-2 sm:px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-[11px] uppercase flex items-center gap-1 cursor-pointer"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          VISIT
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {zone.kind === 'dealership' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDealershipError(null);
                      setActiveModal('dealership');
                    }}
                    className="pointer-events-auto px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    OPEN DEALERSHIP
                  </button>
                )}

                {zone.kind === 'showroom' && zone.isOwnShowroom && (
                  <button
                    type="button"
                    data-testid="hud-manage-showroom"
                    onClick={() => {
                      setManagePlotIndex(zone.plotIndex ?? self.plotIndex);
                      setActiveModal('showroom');
                    }}
                    className="pointer-events-auto px-3 py-2 rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-cyan-400/70 text-cyan-300 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <Building2 className="w-4 h-4" />
                    MANAGE SHOWROOM
                  </button>
                )}

                {zone.kind === 'showroom' && !zone.isOwnShowroom && zone.showroom && (
                  <div
                    data-testid="hud-visitor-protected"
                    className="pointer-events-auto max-w-full px-3 py-2 rounded-xl bg-[#090d16]/92 border border-amber-400/50 text-amber-200 font-bold text-xs flex items-center gap-1.5 shadow-lg"
                  >
                    <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{zone.showroom.ownerName}&apos;s Showroom · Owner Protected</span>
                  </div>
                )}

                {zone.kind === 'tuning' && (
                  <button
                    type="button"
                    onClick={() => setActiveModal('tuning')}
                    className="pointer-events-auto px-3 py-2 rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-amber-400/70 text-amber-300 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <Wrench className="w-4 h-4" />
                    APEX CUSTOMS
                  </button>
                )}

                {zone.kind === 'marketplace' && zone.showroom && !proximity.nearOutdoorPodium && (
                  <button
                    type="button"
                    onClick={() => {
                      setMarketplaceTarget(zone.showroom!);
                      setActiveModal('marketplace');
                    }}
                    className="pointer-events-auto px-3 py-2 rounded-xl bg-[#090d16]/92 hover:bg-slate-800 border border-emerald-400/70 text-emerald-300 font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    <Store className="w-4 h-4" />
                    MARKETPLACE
                  </button>
                )}
              </div>

              {/* Bottom Control Strip: TouchJoystick on Left + Lift & Jump on Right */}
              <div className="flex items-end justify-between gap-2 min-w-0 w-full">
                {showTouchControls ? (
                  <TouchJoystick
                    rotatedLandscape={landscapeRotated}
                    compact={compactBar}
                    onChange={(x, y, sprint) => {
                      engineRef.current?.setJoystick(x, y, sprint);
                    }}
                  />
                ) : (
                  <div />
                )}

                <div className="pointer-events-auto flex items-center justify-end gap-1.5 sm:gap-2 ml-auto mb-2 sm:mb-3 shrink-0">
                  {zone.onLift && (zone.hasLift || (zone.maxFloor || 1) > 1) && (() => {
                    const floorOptions = getElevatorFloorOptions(zone.maxFloor || 1);
                    return (
                      <div
                        data-testid="elevator-floor-panel"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        className="px-2.5 py-2 rounded-2xl bg-[#070b14]/96 border border-amber-400/85 shadow-2xl flex flex-col gap-1.5"
                      >
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-300 text-center">
                          Elevator · Floor {formatShowroomFloorLabel(zone.localFloor)}
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-[235px] sm:max-w-[290px]">
                          {floorOptions.map((opt) => {
                            const active = opt.floor === zone.localFloor;
                            return (
                              <button
                                key={opt.floor}
                                type="button"
                                data-testid={`elevator-floor-btn-${opt.label}`}
                                aria-label={opt.title}
                                onClick={() => engineRef.current?.rideLiftToFloor(opt.floor)}
                                className={`min-w-[36px] h-9 px-2.5 rounded-xl font-black text-xs uppercase transition-all cursor-pointer active:scale-95 border ${
                                  active
                                    ? 'bg-emerald-400 border-emerald-200 text-slate-950 shadow-md'
                                    : 'bg-amber-400 hover:bg-amber-300 border-amber-200/70 text-slate-950'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  <button
                    type="button"
                    data-testid="hud-jump"
                    aria-label="Jump"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      engineRef.current?.jump();
                    }}
                    onClick={() => engineRef.current?.jump()}
                    className={`${
                      compactBar ? 'h-12 w-14 text-[11px]' : 'h-14 w-16 sm:h-15 sm:w-20 text-xs'
                    } rounded-2xl bg-cyan-400 hover:bg-cyan-300 active:scale-95 text-slate-950 font-black uppercase tracking-wider flex flex-col items-center justify-center shadow-lg border-2 border-white/60 cursor-pointer shrink-0`}
                  >
                    <ArrowUp className="w-5 h-5" />
                    <span>JUMP</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Level 70 Car Podium Selector & Auto-Opened Price-Setting Panel */}
      {pricingPanelState !== null && self && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 pointer-events-auto"
          onClick={() => setPricingPanelState(null)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            data-testid="podium-pricing-panel"
            className="w-full max-w-md bg-[#0b101b] border border-emerald-500/60 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-extrabold text-white">
                  {pricingPanelState.mode === 'setPrice'
                    ? `Set Selling Price · Podium #${pricingPanelState.slot + 1}`
                    : `Place Level ${MARKETPLACE_MIN_CAR_LEVEL}+ Car · Podium #${pricingPanelState.slot + 1}`}
                </h3>
              </div>
              <ModalCloseButton onClose={() => setPricingPanelState(null)} label="Close Pricing Panel" />
            </div>

            {pricingPanelState.mode === 'select' ? (
              ownedMarketplaceCars.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#090d16] border border-slate-800 space-y-3 text-xs text-slate-300">
                  <p>
                    Only cars at <span className="text-emerald-300 font-bold">Level {MARKETPLACE_MIN_CAR_LEVEL}+</span> can be placed on the special outdoor podiums. Upgrade a car to Level {MARKETPLACE_MIN_CAR_LEVEL} first!
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPricingPanelState(null);
                      setActiveModal('carUpgrade');
                    }}
                    className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Open Car Upgrades
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                      Select Level {MARKETPLACE_MIN_CAR_LEVEL}+ Car
                    </label>
                    <select
                      value={pricingPanelState.instanceId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setPricingPanelState((prev) => (prev ? { ...prev, instanceId: nextId } : prev));
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-[#090d16] border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-400"
                    >
                      {ownedMarketplaceCars.map((c) => (
                        <option key={c.instanceId} value={c.instanceId}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    data-testid="podium-place-car-btn"
                    disabled={!pricingPanelState.instanceId}
                    onClick={() => {
                      const chosen = ownedMarketplaceCars.find((c) => c.instanceId === pricingPanelState.instanceId);
                      if (!chosen) return;
                      placeCarOnPodiumAndOpenPricePanel(
                        pricingPanelState.slot,
                        chosen.instanceId,
                        chosen.carId,
                      );
                    }}
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Place Car on Podium #{pricingPanelState.slot + 1}
                  </button>
                </div>
              )
            ) : (
              (() => {
                const placedListing = (self.marketListings || []).find(
                  (m) => m.instanceId === pricingPanelState.instanceId,
                );
                const model = placedListing ? CAR_BY_ID[placedListing.carId] : null;
                const effIncome = model && placedListing ? getEffectiveCarIncome(model.incomePerSec, placedListing.custom) : 0;
                return (
                  <div className="space-y-3">
                    {model && placedListing && (
                      <div className="p-3 rounded-xl bg-[#090d16] border border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-extrabold text-white">
                            {model.brand} {model.name} · Lv {getCarLevel(placedListing.custom)}
                          </div>
                          <div className="text-[11px] text-cyan-300">Owner: {self.ownerName}</div>
                        </div>
                        <div className="text-right font-bold text-emerald-400 tabular-nums">
                          +{formatMoney(effIncome)}/s
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                        Enter Desired Selling Price ($)
                      </label>
                      <input
                        data-testid="podium-price-input"
                        type="number"
                        min={1}
                        step="any"
                        autoFocus
                        value={pricingAskPrice}
                        onChange={(e) => setPricingAskPrice(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="w-full px-3 py-2.5 rounded-xl bg-[#090d16] border border-slate-700 text-sm text-amber-300 font-black focus:outline-none focus:border-emerald-400"
                      />
                    </div>

                    <button
                      type="button"
                      data-testid="podium-confirm-publish"
                      disabled={!pricingPanelState.instanceId || !(Number(pricingAskPrice) >= 1)}
                      onClick={() => {
                        const priceVal = Number(pricingAskPrice);
                        if (!pricingPanelState.instanceId || !Number.isFinite(priceVal) || priceVal < 1) return;
                        sfx.playPlace();
                        sendWs({
                          type: 'market:updatePrice',
                          instanceId: pricingPanelState.instanceId,
                          price: priceVal,
                        });
                        setPricingPanelState(null);
                      }}
                      className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
                    >
                      Save Selling Price
                    </button>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {activeModal === 'landPlots' && self && (
        <LandPlotsModal
          self={self}
          allShowrooms={allShowrooms}
          externalPlotOwners={externalPlotOwners}
          onBuyLand={async (plotIndex) => {
            const def = PURCHASABLE_LAND_PLOTS.find((p) => p.plotIndex === plotIndex);
            if (def && self.money < def.price) {
              triggerNotEnoughMoney();
              return;
            }
            if (externalPlotOwners[plotIndex] && externalPlotOwners[plotIndex].ownerUid !== self.ownerUid) {
              sfx.playError();
              showToast(`That land plot is already owned by ${externalPlotOwners[plotIndex].ownerName}.`, 'err');
              return;
            }
            if (pendingLandBuyRef.current.has(plotIndex)) return;
            pendingLandBuyRef.current.add(plotIndex);
            try {
              const cloudTaken = isAutostartSandbox
                ? []
                : await withTimeoutFallback(
                    fetchTakenPlotIndicesFromFirestore(self.ownerUid, currentLobbyIdRef.current).catch(() => []),
                    1800,
                    [] as number[],
                  );
              const takenPlots = Array.from(
                new Set([
                  ...cloudTaken,
                  ...Object.entries(externalPlotOwners)
                    .filter(([, info]) => info.ownerUid !== self.ownerUid)
                    .map(([k]) => Number(k)),
                ]),
              );
              if (takenPlots.includes(plotIndex)) {
                sfx.playError();
                showToast('That land plot is already owned by another player.', 'err');
                return;
              }
              sfx.playBuy();
              sendWs({ type: 'land:buy', plotIndex, takenPlots, clientTxId: makeClientTxId() });
            } finally {
              pendingLandBuyRef.current.delete(plotIndex);
            }
          }}
          onBuildShowroom={(plotIndex) => {
            const def = PURCHASABLE_LAND_PLOTS.find((p) => p.plotIndex === plotIndex);
            if (def && self.money < def.buildCost) {
              triggerNotEnoughMoney();
              return;
            }
            sfx.playUpgrade();
            sendWs({ type: 'land:build', plotIndex, clientTxId: makeClientTxId() });
          }}
          onVisitPlot={(x, z, label, built, plotIndex) => {
            if (built && plotIndex !== undefined) {
              engineRef.current?.teleportToShowroom(plotIndex, 1);
            } else {
              engineRef.current?.teleportTo(x, z);
            }
            showToast(`Arrived at ${label}`, 'ok');
          }}
          onManageBranch={(plotIndex) => {
            setManagePlotIndex(plotIndex);
            setActiveModal('showroom');
          }}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'dealership' && self && (
        <DealershipModal
          money={self.money}
          carriedCar={self.carriedCar ?? null}
          unlockedCars={self.unlockedCars || []}
          stockByCarId={stockByCarId}
          nextGlobalRestockAt={nextGlobalRestockAt}
          serverClockOffset={serverClockOffset}
          errorMessage={dealershipError}
          getCarThumbnail={getCarThumbnail}
          onBuyCar={(carId) => {
            setDealershipError(null);
            const car = CAR_BY_ID[carId];
            if (self.carriedCar) {
              const msg = 'Place your carried miniature car in your showroom before buying another!';
              sfx.playError();
              setDealershipError(msg);
              showToast(msg, 'err');
              return;
            }
            if (car && self.money < car.price) {
              const msg = `Not enough money! Need ${formatMoney(car.price)} for ${car.brand} ${car.name}.`;
              triggerNotEnoughMoney();
              setDealershipError(msg);
              return;
            }
            sfx.playBuy();
            sendWs({ type: 'car:buy', carId, clientTxId: makeClientTxId() });
          }}
          onGoToShowroom={() => {
            setActiveModal('none');
            engineRef.current?.teleportToShowroom(self.plotIndex, 1);
          }}
          onClose={() => {
            setDealershipError(null);
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'showroom' && self && (
        <ShowroomModal
          self={self}
          activePlotIndex={managePlotIndex ?? self.plotIndex}
          initialFloor={zone.localFloor}
          initialPickingSlot={showroomInitialSlot}
          getCarThumbnail={getCarThumbnail}
          onOpenShowroomUpgrades={() => {
            setShowroomInitialSlot(null);
            setActiveModal('showroomUpgrade');
          }}
          onPlaceCarriedCar={(floor, slot) => {
            sfx.playPlace();
            sendWs({ type: 'car:placeCarried', floor, slot, plotIndex: managePlotIndex ?? self.plotIndex });
          }}
          onStoreCarriedCar={() => {
            sfx.playPlace();
            sendWs({ type: 'car:storeCarried' });
          }}
          onPlaceCar={(instanceId, floor, slot) => {
            sfx.playPlace();
            sendWs({ type: 'car:place', instanceId, floor, slot, plotIndex: managePlotIndex ?? self.plotIndex });
          }}
          onMoveSlot={(instanceId, toFloor, toSlot) => {
            sfx.playPlace();
            sendWs({ type: 'car:moveSlot', instanceId, toFloor, toSlot, plotIndex: managePlotIndex ?? self.plotIndex });
          }}
          onUnplaceCar={(instanceId) => {
            sendWs({ type: 'car:unplace', instanceId, plotIndex: managePlotIndex ?? self.plotIndex });
          }}
          onSellCar={(instanceId) => {
            sfx.playSell();
            sendWs({ type: 'car:sell', instanceId, clientTxId: makeClientTxId() });
          }}
          onDriveCar={handleDriveCar}
          onOpenCarUpgrades={() => {
            setShowroomInitialSlot(null);
            setUpgradeFocusInstanceId(null);
            setActiveModal('carUpgrade');
          }}
          onOpenMarketplace={() => {
            setShowroomInitialSlot(null);
            setMarketplaceTarget(toSelfPublicSummary(self));
            setActiveModal('marketplace');
          }}
          onGoToFloor={(floor) => {
            engineRef.current?.teleportToShowroom(managePlotIndex ?? self.plotIndex, floor);
          }}
          onClose={() => {
            setShowroomInitialSlot(null);
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'showroomUpgrade' && self && (
        <ShowroomUpgradeModal
          self={self}
          activePlotIndex={managePlotIndex ?? self.plotIndex}
          onUpgrade={(kind) => {
            sfx.playUpgrade();
            sendWs({
              type: 'showroom:upgrade',
              kind,
              plotIndex: managePlotIndex ?? self.plotIndex,
              clientTxId: makeClientTxId(),
            });
          }}
          onOpenFloorManager={() => setActiveModal('showroom')}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'carUpgrade' && self && (
        <CarUpgradeModal
          self={self}
          focusInstanceId={upgradeFocusInstanceId}
          getCarThumbnail={getCarThumbnail}
          onUpgradeCar={(instanceId, levels) => {
            sfx.playUpgrade();
            sendWs({ type: 'car:upgradeLevel', instanceId, levels, clientTxId: makeClientTxId() });
          }}
          onDriveCar={handleDriveCar}
          onOpenTuning={(instanceId) => {
            setTuningFocusInstanceId(instanceId);
            setActiveModal('tuning');
          }}
          onOpenMarketplace={() => {
            setMarketplaceTarget(toSelfPublicSummary(self));
            setActiveModal('marketplace');
          }}
          onClose={() => {
            setUpgradeFocusInstanceId(null);
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'marketplace' && self && (() => {
        const liveMarketplaceTarget = marketplaceTarget
          ? allShowrooms.find((s) => s.ownerUid === marketplaceTarget.ownerUid) || marketplaceTarget
          : toSelfPublicSummary(self);
        return (
        <MarketplaceModal
          self={self}
          targetShowroom={liveMarketplaceTarget}
          getCarThumbnail={getCarThumbnail}
          onListCar={(instanceId, slot, price) => {
            sfx.playPlace();
            sendWs({ type: 'market:list', instanceId, slot, price });
          }}
          onPickupCar={(instanceId) => {
            sfx.playPlace();
            sendWs({ type: 'market:pickup', instanceId });
          }}
          onUpdatePrice={(instanceId, price) => {
            sfx.playPlace();
            sendWs({ type: 'market:updatePrice', instanceId, price });
          }}
          onUnlistCar={(instanceId) => {
            sendWs({ type: 'market:unlist', instanceId });
          }}
          onBuyListedCar={(sellerUid, instanceId) => {
            const target =
              (liveMarketplaceTarget.ownerUid === sellerUid ? liveMarketplaceTarget : null) ||
              allShowrooms.find((s) => s.ownerUid === sellerUid);
            const listing = target?.marketListings?.find((m) => m.instanceId === instanceId);
            attemptBuyMarketListing(sellerUid, instanceId, listing?.price ?? 0, listing);
          }}
          onClose={() => setActiveModal('none')}
        />
        );
      })()}

      {activeModal === 'tuning' && self && (
        <TuningModal
          self={self}
          focusInstanceId={tuningFocusInstanceId}
          getCarThumbnail={getCarThumbnail}
          onCustomize={(instanceId, custom) => {
            sfx.playUpgrade();
            sendWs({ type: 'car:customize', instanceId, custom, clientTxId: makeClientTxId() });
          }}
          onSelectActiveAndDrive={handleDriveCar}
          onOpenCarUpgrades={(instanceId) => {
            setUpgradeFocusInstanceId(instanceId);
            setActiveModal('carUpgrade');
          }}
          onClose={() => {
            setTuningFocusInstanceId(null);
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          graphics={graphics}
          timePreset={timePreset}
          weather={weatherSetting}
          cameraSensitivity={cameraSensitivity}
          autoOrbitSpeed={autoOrbitSpeed}
          muted={muted}
          fps={telemetry.fps}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onChangeGraphics={(q) => {
            setGraphics(q);
            engineRef.current?.setGraphicsQuality(q);
          }}
          onChangeTime={(t) => {
            setTimePreset(t);
            engineRef.current?.setTimePreset(t);
          }}
          onChangeWeather={(w) => {
            setWeatherSetting(w);
            engineRef.current?.setWeatherSetting(w);
          }}
          onChangeCameraSensitivity={(v) => setCameraSensitivity(v)}
          onChangeAutoOrbitSpeed={(v) => setAutoOrbitSpeed(v)}
          onToggleMute={() => {
            const next = !muted;
            sfx.muted = next;
            setMuted(next);
          }}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'profile' && self && (
        <ProfileModal
          self={self}
          userEmail={user?.email || null}
          isSandbox={isAutostartSandbox}
          getCarThumbnail={getCarThumbnail}
          onResetProgress={() => {
            sendWs({ type: 'progress:reset', confirm: true });
          }}
          onSignOut={handleSignOut}
          onClose={() => setActiveModal('none')}
        />
      )}

      {isSocialModal && self && (
        <SocialPanel
          mode={activeModal as SocialTabMode}
          selfUid={self.ownerUid}
          currentLobbyId={currentLobbyId}
          lobbies={lobbies}
          friends={mergedFriends}
          friendRequests={mergedFriendRequests}
          outgoingRequests={fsOutgoingRequests}
          friendsStatus={mergedFriendsStatus}
          onlinePlayers={livePeers}
          leaderboard={leaderboard}
          chat={chat}
          chatPeers={chatPeers}
          friendPeers={friendPeers}
          activeChatPeerUid={activeChatPeerUid}
          dmMessages={activeChatPeerUid ? dmThreadsByPeer[activeChatPeerUid] || [] : []}
          unreadCityChat={unreadChat}
          chatDraft={chatDraft}
          onChatDraftChange={setChatDraft}
          customKeyboardOpen={customKeyboardOpen}
          suppressNativeKeyboard={preferInGameKeyboard}
          onOpenCustomKeyboard={() => setCustomKeyboardOpen(true)}
          onToggleCustomKeyboard={() => setCustomKeyboardOpen((v) => !v)}
          onSwitchMode={(m) => {
            if (m === 'chat' && activeChatPeerUid === null) setUnreadChat(0);
            if (m !== 'chat') setCustomKeyboardOpen(false);
            setActiveModal(m);
          }}
          onSelectChatPeer={handleSelectChatPeer}
          onJoinLobby={(lobbyId) => sendWs({ type: 'lobby:join', lobbyId })}
          onCreateLobby={(name) => sendWs({ type: 'lobby:create', name })}
          onSendFriendRequest={handleSendFriendRequest}
          onRespondFriendRequest={handleRespondFriendRequest}
          onRemoveFriend={handleRemoveFriend}
          onVisitShowroom={(plotIndex) => engineRef.current?.teleportToShowroom(plotIndex, 1)}
          onSendChat={handleSendChat}
          onSendDm={handleSendDm}
          onClose={() => {
            setCustomKeyboardOpen(false);
            setActiveModal('none');
          }}
        />
      )}

      {customKeyboardOpen && hasEnteredGame && !telemetry.isDriving && (chatOpen || activeModal === 'chat') && (
        <InGameKeyboard
          visible={true}
          value={chatDraft}
          maxLength={200}
          compact={compactBar}
          targetLabel={
            activeChatPeerUid
              ? `DM ${friendPeers.find((f) => f.uid === activeChatPeerUid)?.name || chatPeers.find((p) => p.uid === activeChatPeerUid)?.name || 'Friend'}`
              : 'City Chat'
          }
          onChange={setChatDraft}
          onSubmit={() => {
            const clean = chatDraft.trim();
            if (!clean) return;
            if (activeChatPeerUid) {
              handleSendDm(activeChatPeerUid, clean);
            } else {
              handleSendChat(clean);
            }
            setChatDraft('');
          }}
          onClose={() => setCustomKeyboardOpen(false)}
        />
      )}
      </div>
    </div>
  );
}
