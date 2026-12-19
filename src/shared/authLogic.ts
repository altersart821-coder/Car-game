export interface AuthErrorLike {
  code?: string;
  message?: string;
}

export interface AccountIdentityLike {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  emailVerified?: boolean;
  providerData?: ReadonlyArray<{ providerId?: string | null } | null>;
}

export interface EmailAuthDeps<TCredential extends { user: TUser }, TUser extends AccountIdentityLike> {
  signInWithPassword: (email: string, password: string) => Promise<TCredential>;
  createAccountWithPassword: (email: string, password: string) => Promise<TCredential>;
  updateDisplayName?: (user: TUser, displayName: string) => Promise<void>;
  refreshToken?: (user: TUser) => Promise<unknown>;
}

export interface EmailAuthResolution<TCredential extends { user: TUser }, TUser extends AccountIdentityLike> {
  credential: TCredential;
  user: TUser;
  isNewAccount: boolean;
}

export function normalizeAuthEmail(email: string): string {
  return String(email || '').trim();
}

export function isValidEmailAddress(email: string): boolean {
  const clean = normalizeAuthEmail(email);
  return clean.length >= 3 && clean.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function deriveDefaultDisplayName(email: string, providedName?: string): string {
  const manual = String(providedName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 24);
  if (manual.length >= 1) return manual;
  const localPart = normalizeAuthEmail(email).split('@')[0] || '';
  const cleaned = localPart
    .replace(/[^a-zA-Z0-9 _.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 1 ? cleaned : 'Tycoon';
}

export function canAccountWriteToFirestore(user: AccountIdentityLike | null | undefined): boolean {
  if (!user || !user.uid) return false;
  if (user.emailVerified === true) return true;
  if (Array.isArray(user.providerData)) {
    return user.providerData.some((p) => p?.providerId === 'password');
  }
  return false;
}

export function extractAuthErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as AuthErrorLike).code;
  if (typeof code === 'string' && code) return code;
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('PASSWORD_LOGIN_DISABLED')) return 'auth/operation-not-allowed';
  return '';
}

export function createAuthCodeError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

/**
 * Unified account detection for Email + Password:
 * 1. Tries signing in to an existing registered account.
 * 2. Only creates a brand-new account when Firebase signals the email does not exist.
 * 3. If creation reveals `auth/email-already-in-use`, surfaces an incorrect-password
 *    error and NEVER duplicates or overwrites existing account progress.
 */
export async function resolveEmailAccountAccess<
  TCredential extends { user: TUser },
  TUser extends AccountIdentityLike,
>(
  deps: EmailAuthDeps<TCredential, TUser>,
  params: { email: string; password: string; displayName?: string },
): Promise<EmailAuthResolution<TCredential, TUser>> {
  const cleanEmail = normalizeAuthEmail(params.email);
  const password = String(params.password || '');

  if (!isValidEmailAddress(cleanEmail)) {
    throw createAuthCodeError('auth/invalid-email', 'Please enter a valid email address.');
  }
  if (password.length < 6) {
    throw createAuthCodeError('auth/weak-password', 'Password must be at least 6 characters.');
  }

  try {
    const credential = await deps.signInWithPassword(cleanEmail, password);
    return {
      credential,
      user: credential.user,
      isNewAccount: false,
    };
  } catch (signInErr) {
    const code = extractAuthErrorCode(signInErr);
    if (code === 'auth/wrong-password') {
      throw createAuthCodeError('auth/wrong-password', 'Incorrect password for this account. Please try again.');
    }
    if (code !== 'auth/user-not-found' && code !== 'auth/invalid-credential') {
      throw signInErr;
    }

    try {
      const credential = await deps.createAccountWithPassword(cleanEmail, password);
      const nextName = deriveDefaultDisplayName(cleanEmail, params.displayName);
      if (deps.updateDisplayName && (!credential.user.displayName || params.displayName?.trim())) {
        await deps.updateDisplayName(credential.user, nextName).catch(() => {});
      }
      if (deps.refreshToken) {
        await deps.refreshToken(credential.user).catch(() => {});
      }
      return {
        credential,
        user: credential.user,
        isNewAccount: true,
      };
    } catch (createErr) {
      const createCode = extractAuthErrorCode(createErr);
      if (createCode === 'auth/email-already-in-use') {
        throw createAuthCodeError(
          'auth/wrong-password',
          'Incorrect password for this registered email. If you created this account with Google, click Sign In with Google below.',
        );
      }
      throw createErr;
    }
  }
}

export interface FirestoreRestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string | number;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

export function decodeFirestoreRestValue(value: FirestoreRestValue | unknown): unknown {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as FirestoreRestValue;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) {
    const n = Number(v.integerValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('doubleValue' in v) {
    const n = Number(v.doubleValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('timestampValue' in v) {
    const ms = Date.parse(String(v.timestampValue || ''));
    return Number.isFinite(ms) ? ms : 0;
  }
  if ('arrayValue' in v) {
    const list = Array.isArray(v.arrayValue?.values) ? v.arrayValue!.values! : [];
    return list.map((item) => decodeFirestoreRestValue(item));
  }
  if ('mapValue' in v) {
    return decodeFirestoreRestFields(v.mapValue?.fields);
  }
  return undefined;
}

export function decodeFirestoreRestFields(
  fields: Record<string, FirestoreRestValue> | undefined | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [key, val] of Object.entries(fields)) {
    const decoded = decodeFirestoreRestValue(val);
    if (decoded !== undefined) {
      out[key] = decoded;
    }
  }
  return out;
}
