import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  inMemoryPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { getDatabase, type Database } from 'firebase/database';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  createAuthCodeError,
  extractAuthErrorCode,
  isValidEmailAddress,
  normalizeAuthEmail,
} from '../shared/authLogic.ts';
import { resolveApiUrl } from './runtimeEndpoints.ts';

export interface AppAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified?: boolean;
  providerData?: ReadonlyArray<{ providerId?: string | null } | null>;
  isServerAccount?: boolean;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
}

const SERVER_AUTH_STORAGE_KEY = 'apex_server_auth_token_v1';

function readStoredServerAuthToken(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SERVER_AUTH_STORAGE_KEY);
    return raw && raw.startsWith('amc1.') ? raw : null;
  } catch {
    return null;
  }
}

function saveStoredServerAuthToken(token: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SERVER_AUTH_STORAGE_KEY, token);
    }
  } catch {
    // Ignore storage errors
  }
}

function clearStoredServerAuthToken(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SERVER_AUTH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function createServerAppAuthUser(params: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  token: string;
}): AppAuthUser {
  return {
    uid: params.uid,
    email: params.email ?? null,
    displayName: params.displayName ?? null,
    isServerAccount: true,
    getIdToken: async () => params.token,
  };
}

export async function restoreServerAuthSession(): Promise<AppAuthUser | null> {
  const token = readStoredServerAuthToken();
  if (!token) return null;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(resolveApiUrl('/api/auth/session'), {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredServerAuthToken();
        return null;
      }
      if (!res.ok) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return null;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        uid?: string;
        email?: string | null;
        displayName?: string | null;
      };
      if (!data?.ok || !data.uid) {
        clearStoredServerAuthToken();
        return null;
      }
      return createServerAppAuthUser({
        uid: data.uid,
        email: data.email ?? null,
        displayName: data.displayName ?? null,
        token,
      });
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return null;
    }
  }
  return null;
}

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

const configuredDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID =
  configuredDbId && configuredDbId !== '(default)' ? configuredDbId : '(default)';
export const RTDB_BASE_URL =
  (firebaseConfig as { databaseURL?: string }).databaseURL ||
  `https://${firebaseConfig.projectId}-default-rtdb.firebaseio.com`;

function createFirestoreDb(): Firestore {
  try {
    return configuredDbId && configuredDbId !== '(default)'
      ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, configuredDbId)
      : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch {
    return configuredDbId && configuredDbId !== '(default)'
      ? getFirestore(app, configuredDbId)
      : getFirestore(app);
  }
}

export const db = createFirestoreDb();
export const rtdb: Database = getDatabase(app, RTDB_BASE_URL);

export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.top !== window.self;
  } catch {
    return true;
  }
}

export async function resolveGoogleRedirectResult(): Promise<UserCredential | null> {
  try {
    const cred = await getRedirectResult(auth);
    if (cred?.user) {
      clearStoredServerAuthToken();
    }
    return cred;
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code !== 'auth/no-auth-event' && code !== 'auth/web-storage-unsupported') {
      console.warn('Google redirect check warning:', code || error);
    }
    return null;
  }
}

export async function signInWithGoogle(): Promise<UserCredential | null> {
  clearStoredServerAuthToken();
  try {
    return await signInWithPopup(auth, googleAuthProvider);
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    // In strict/incognito frames where IndexedDB/localStorage persistence fails, retry with in-memory persistence
    if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') {
      try {
        await setPersistence(auth, inMemoryPersistence);
        return await signInWithPopup(auth, googleAuthProvider);
      } catch (retryErr) {
        const retryCode = (retryErr as { code?: string })?.code || '';
        if (retryCode === 'auth/popup-closed-by-user' || retryCode === 'auth/cancelled-popup-request') {
          return null;
        }
        if (!isEmbeddedIframe() && (retryCode === 'auth/popup-blocked' || retryCode === 'auth/operation-not-supported-in-this-environment')) {
          await signInWithRedirect(auth, googleAuthProvider).catch(() => null);
          return null;
        }
        throw retryErr;
      }
    }
    // In top-level windows where popups are blocked, seamlessly fall back to redirect flow
    if (code === 'auth/popup-blocked' && !isEmbeddedIframe()) {
      await signInWithRedirect(auth, googleAuthProvider).catch(() => null);
      return null;
    }
    throw error;
  }
}

interface ServerEmailAuthResponse {
  ok?: boolean;
  code?: string;
  message?: string;
  uid?: string;
  email?: string | null;
  displayName?: string | null;
  token?: string;
  isNewAccount?: boolean;
}

async function callServerEmailAuth(payload: {
  email: string;
  password: string;
  displayName?: string;
  allowCreate: boolean;
  firebaseIdToken?: string;
}): Promise<{ status: number; data: ServerEmailAuthResponse }> {
  let res: Response;
  try {
    res = await fetch(resolveApiUrl('/api/auth/email'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw createAuthCodeError(
      'auth/network-request-failed',
      'Network error while contacting the account server. Check your connection and try again.',
    );
  }
  const data = (await res.json().catch(() => ({}))) as ServerEmailAuthResponse;
  return { status: res.status, data };
}

export async function signInOrRegisterWithEmail(
  email: string,
  password: string,
  displayName?: string,
): Promise<{ user: AppAuthUser; isNewAccount: boolean }> {
  const cleanEmail = normalizeAuthEmail(email);
  const rawPassword = String(password || '');

  if (!isValidEmailAddress(cleanEmail)) {
    throw createAuthCodeError('auth/invalid-email', 'Please enter a valid email address.');
  }
  if (rawPassword.length < 6) {
    throw createAuthCodeError('auth/weak-password', 'Password must be at least 6 characters.');
  }

  // 1. Check permanent SQLite account store first (never duplicates existing accounts)
  const existingAttempt = await callServerEmailAuth({
    email: cleanEmail,
    password: rawPassword,
    displayName,
    allowCreate: false,
  });

  if (existingAttempt.status >= 200 && existingAttempt.status < 300 && existingAttempt.data.ok && existingAttempt.data.token && existingAttempt.data.uid) {
    saveStoredServerAuthToken(existingAttempt.data.token);
    return {
      user: createServerAppAuthUser({
        uid: existingAttempt.data.uid,
        email: existingAttempt.data.email ?? cleanEmail,
        displayName: existingAttempt.data.displayName ?? displayName ?? null,
        token: existingAttempt.data.token,
      }),
      isNewAccount: false,
    };
  }

  if (existingAttempt.status !== 404) {
    throw createAuthCodeError(
      existingAttempt.data.code || 'auth/internal-error',
      existingAttempt.data.message || 'Sign-in failed. Please try again.',
    );
  }

  // 2. If not yet in SQLite, check if a legacy Firebase Email/Password account exists to preserve its original UID & progress
  let legacyFirebaseToken: string | undefined;
  let legacyDisplayName: string | undefined;
  try {
    const fbCred = await signInWithEmailAndPassword(auth, cleanEmail, rawPassword);
    legacyFirebaseToken = await fbCred.user.getIdToken(true);
    legacyDisplayName = fbCred.user.displayName || undefined;
    await signOut(auth).catch(() => {});
  } catch (fbErr) {
    const fbCode = extractAuthErrorCode(fbErr);
    if (
      fbCode === 'auth/wrong-password' ||
      fbCode === 'auth/too-many-requests' ||
      fbCode === 'auth/user-disabled'
    ) {
      throw fbErr;
    }
    // Otherwise Firebase Email/Password is disabled or no legacy user exists -> create permanent server account below
  }

  // 3. Create permanent server account (or migrate verified legacy Firebase Email user)
  const createAttempt = await callServerEmailAuth({
    email: cleanEmail,
    password: rawPassword,
    displayName: displayName || legacyDisplayName,
    allowCreate: true,
    firebaseIdToken: legacyFirebaseToken,
  });

  if (createAttempt.status >= 200 && createAttempt.status < 300 && createAttempt.data.ok && createAttempt.data.token && createAttempt.data.uid) {
    saveStoredServerAuthToken(createAttempt.data.token);
    return {
      user: createServerAppAuthUser({
        uid: createAttempt.data.uid,
        email: createAttempt.data.email ?? cleanEmail,
        displayName: createAttempt.data.displayName ?? displayName ?? legacyDisplayName ?? null,
        token: createAttempt.data.token,
      }),
      isNewAccount: Boolean(createAttempt.data.isNewAccount),
    };
  }

  throw createAuthCodeError(
    createAttempt.data.code || 'auth/internal-error',
    createAttempt.data.message || 'Could not sign in or register account. Please try again.',
  );
}

export async function logOut(): Promise<void> {
  clearStoredServerAuthToken();
  await signOut(auth);
}

export function formatFirebaseAuthError(error: unknown): string {
  const code = extractAuthErrorCode(error);
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'auth/wrong-provider') {
    return (
      message ||
      'This email is registered with Google Sign-In. Please use the Sign In with Google button below.'
    );
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters long.';
  }
  if (code === 'auth/wrong-password') {
    return message && !message.startsWith('Firebase:')
      ? message
      : 'Incorrect password for this account. Please try again.';
  }
  if (code === 'auth/invalid-credential') {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists, and the password did not match. Enter your password or sign in with Google.';
  }
  if (code === 'auth/user-disabled') {
    return 'This account has been disabled. Contact support if this is unexpected.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many failed sign-in attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is unavailable right now. Please try again or use Google Sign-In below.';
  }
  if (code === 'auth/popup-blocked') {
    return isEmbeddedIframe()
      ? 'Sign-in popup was blocked inside the preview frame. Allow popups or open the game in a new tab to sign up.'
      : 'Popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled. Click the button below to try again.';
  }
  if (code === 'auth/web-storage-unsupported' || code === 'auth/operation-not-supported-in-this-environment') {
    return isEmbeddedIframe()
      ? 'Browser storage is restricted in this embedded frame. Open the game in a new tab to complete sign-up.'
      : 'Browser storage or cookies appear disabled. Enable cookies/site data for this site and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting the account server. Check your connection and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${window.location.hostname}" is not authorized in Firebase Authentication settings (${firebaseConfig.projectId}).`;
  }
  return message || 'Sign-in failed. Please try again.';
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionCheckPromise: Promise<boolean> | null = null;

export function testConnection(): Promise<boolean> {
  if (connectionCheckPromise) return connectionCheckPromise;
  connectionCheckPromise = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return true;
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      const msg = error instanceof Error ? error.message : String(error);
      // Permission denied means Firestore responded online and enforced security rules.
      if (code === 'permission-denied') {
        return true;
      }
      if (code === 'unavailable' || msg.includes('the client is offline')) {
        console.warn(
          `Firestore (${firebaseConfig.projectId}) is offline or Cloud Firestore API / (default) database is not yet enabled; continuing with server multiplayer sync.`,
        );
        return false;
      }
      return false;
    }
  })();
  return connectionCheckPromise;
}
