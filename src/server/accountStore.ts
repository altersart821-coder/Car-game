import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { allocatePermanentPlotIndex } from '../shared/cityLayout.ts';
import {
  DEFAULT_PLAYER_SETTINGS,
  STARTING_MONEY,
  type ChatMessage,
  type DirectMessage,
  type GraphicsQuality,
  type PlayerSettings,
  type ShowroomSnapshot,
  type StockItem,
  type TransactionRecord,
  type WeatherMode,
} from '../shared/types.ts';
import {
  deduplicateShowroomVehicles,
  getShowroomProgressScore,
  normalizeShowroomProgression,
} from '../shared/showroomLogic.ts';
import {
  createAuthCodeError,
  deriveDefaultDisplayName,
  isValidEmailAddress,
  normalizeAuthEmail,
} from '../shared/authLogic.ts';

export interface StoredAccount {
  uid: string;
  email: string | null;
  displayName: string;
  avatarColor: string;
  authProvider: 'password' | 'google' | 'firebase';
  createdAt: number;
  updatedAt: number;
  lastLoginAt: number;
}

export interface ServerSessionClaims {
  uid: string;
  email: string;
  name: string;
  provider: 'password';
  iat: number;
  exp: number;
}

interface AccountRow {
  uid: string;
  email: string | null;
  email_lower: string | null;
  display_name: string;
  avatar_color: string;
  auth_provider: 'password' | 'google' | 'firebase';
  password_salt: string | null;
  password_hash: string | null;
  created_at: number;
  updated_at: number;
  last_login_at: number;
}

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

const GRAPHICS_VALUES = new Set<GraphicsQuality>(['auto', 'low', 'medium', 'high']);
const TIME_VALUES = new Set<PlayerSettings['timePreset']>(['cycle', 'dawn', 'noon', 'sunset', 'night']);
const WEATHER_VALUES = new Set<WeatherMode | 'auto'>(['auto', 'clear', 'overcast', 'rain', 'sunset']);

export function pickAccountAvatarColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

export function sanitizePlayerSettings(raw: unknown): PlayerSettings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const graphics =
    typeof input.graphics === 'string' && GRAPHICS_VALUES.has(input.graphics as GraphicsQuality)
      ? (input.graphics as GraphicsQuality)
      : DEFAULT_PLAYER_SETTINGS.graphics;
  const timePreset =
    typeof input.timePreset === 'string' && TIME_VALUES.has(input.timePreset as PlayerSettings['timePreset'])
      ? (input.timePreset as PlayerSettings['timePreset'])
      : DEFAULT_PLAYER_SETTINGS.timePreset;
  const weatherSetting =
    typeof input.weatherSetting === 'string' && WEATHER_VALUES.has(input.weatherSetting as WeatherMode | 'auto')
      ? (input.weatherSetting as WeatherMode | 'auto')
      : DEFAULT_PLAYER_SETTINGS.weatherSetting;
  const rawSens = Number(input.cameraSensitivity);
  const cameraSensitivity = Number.isFinite(rawSens)
    ? Math.max(0.3, Math.min(3.0, Math.round(rawSens * 10) / 10))
    : DEFAULT_PLAYER_SETTINGS.cameraSensitivity;
  const rawOrbit = Number(input.autoOrbitSpeed);
  const autoOrbitSpeed = Number.isFinite(rawOrbit)
    ? Math.max(0, Math.min(3.5, Math.round(rawOrbit * 10) / 10))
    : DEFAULT_PLAYER_SETTINGS.autoOrbitSpeed;
  return {
    muted: Boolean(input.muted),
    graphics,
    timePreset,
    weatherSetting,
    cameraSensitivity,
    autoOrbitSpeed,
  };
}

export async function hashPasswordScrypt(
  password: string,
  saltHex = crypto.randomBytes(16).toString('hex'),
): Promise<{ salt: string; hash: string }> {
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, saltHex, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return { salt: saltHex, hash: derived.toString('hex') };
}

export async function verifyPasswordScrypt(
  password: string,
  saltHex: string,
  expectedHashHex: string,
): Promise<boolean> {
  if (!saltHex || !expectedHashHex) return false;
  try {
    const { hash } = await hashPasswordScrypt(password, saltHex);
    const actualBuf = Buffer.from(hash, 'hex');
    const expectedBuf = Buffer.from(expectedHashHex, 'hex');
    if (actualBuf.length !== expectedBuf.length || actualBuf.length === 0) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

const SESSION_PREFIX = 'amc1.';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function resolveDbPathForStateFile(stateFile: string): string {
  const resolved = path.resolve(stateFile);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved, path.extname(resolved));
  if (base === 'world-state') {
    return path.join(dir, 'accounts.db');
  }
  return path.join(dir, `${base}.db`);
}

export class AccountStore {
  public readonly dbPath: string;
  private db: DatabaseSync;
  private hmacSecret: string;

  constructor(dbPath: string) {
    this.dbPath = path.resolve(dbPath);
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    this.db = this.openDatabaseWithRecovery();
    this.hmacSecret = this.loadOrInitHmacSecret();
  }

  private isCorruptionError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: string; errcode?: number; message?: string };
    const msg = String(e.message || '').toLowerCase();
    return (
      e.errcode === 11 ||
      e.errcode === 26 ||
      msg.includes('malformed') ||
      msg.includes('not a database') ||
      msg.includes('disk image')
    );
  }

  private initSchema(db: DatabaseSync): void {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS accounts (
        uid TEXT PRIMARY KEY,
        email TEXT,
        email_lower TEXT UNIQUE,
        display_name TEXT NOT NULL,
        avatar_color TEXT NOT NULL,
        auth_provider TEXT NOT NULL DEFAULT 'password',
        password_salt TEXT,
        password_hash TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_login_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS showrooms (
        uid TEXT PRIMARY KEY,
        owner_name TEXT NOT NULL,
        plot_index INTEGER NOT NULL,
        money REAL NOT NULL,
        level INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (uid) REFERENCES accounts(uid) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS player_settings (
        uid TEXT PRIMARY KEY,
        settings_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (uid) REFERENCES accounts(uid) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        uid TEXT NOT NULL,
        kind TEXT NOT NULL,
        item_id TEXT NOT NULL,
        item_name TEXT NOT NULL,
        amount REAL NOT NULL,
        balance_after REAL NOT NULL,
        timestamp INTEGER NOT NULL,
        FOREIGN KEY (uid) REFERENCES accounts(uid) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_transactions_uid_ts
        ON transactions(uid, timestamp DESC);

      CREATE TABLE IF NOT EXISTS world_meta (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  private verifyQuickCheck(db: DatabaseSync): void {
    const rows = db.prepare('PRAGMA quick_check').all() as Array<{ quick_check?: string }>;
    if (!rows.length || rows[0]?.quick_check !== 'ok') {
      throw Object.assign(new Error('database disk image is malformed'), { errcode: 11 });
    }
  }

  private openDatabaseWithRecovery(): DatabaseSync {
    const walPath = `${this.dbPath}-wal`;
    const shmPath = `${this.dbPath}-shm`;

    // Attempt 1: normal open + schema + quick_check
    let db1: DatabaseSync | null = null;
    try {
      db1 = new DatabaseSync(this.dbPath);
      this.initSchema(db1);
      this.verifyQuickCheck(db1);
      return db1;
    } catch (err) {
      try {
        db1?.close();
      } catch {
        // ignore close error
      }
      if (!this.isCorruptionError(err)) throw err;
      console.warn(`SQLite corruption detected in ${this.dbPath}; attempting recovery...`);
    }

    // Attempt 2: preserve committed main .db file and discard corrupted -wal/-shm sidecars
    const stamp = Date.now();
    let db2: DatabaseSync | null = null;
    try {
      if (fs.existsSync(walPath)) fs.rmSync(walPath, { force: true });
      if (fs.existsSync(shmPath)) fs.rmSync(shmPath, { force: true });
      db2 = new DatabaseSync(this.dbPath);
      this.initSchema(db2);
      this.verifyQuickCheck(db2);
      console.warn(`Recovered ${this.dbPath} cleanly after clearing corrupted WAL/SHM sidecars.`);
      return db2;
    } catch (err) {
      try {
        db2?.close();
      } catch {
        // ignore close error
      }
      if (!this.isCorruptionError(err)) throw err;
    }

    // Attempt 3: quarantine corrupted .db and recreate a fresh database cleanly
    for (const f of [this.dbPath, walPath, shmPath]) {
      try {
        if (fs.existsSync(f)) {
          fs.renameSync(f, `${f}.corrupt-${stamp}`);
        }
      } catch {
        try {
          fs.rmSync(f, { force: true });
        } catch {
          // ignore
        }
      }
    }
    const freshDb = new DatabaseSync(this.dbPath);
    this.initSchema(freshDb);
    console.warn(`Recreated clean AccountStore database at ${this.dbPath}.`);
    return freshDb;
  }

  private loadOrInitHmacSecret(): string {
    const envSecret = (process.env.APEX_AUTH_SECRET || process.env.SESSION_SECRET || '').trim();
    if (envSecret.length >= 16) {
      return envSecret;
    }
    const existing = this.db
      .prepare('SELECT value_json FROM world_meta WHERE key = ?')
      .get('auth_hmac_secret') as { value_json?: string } | undefined;
    if (existing?.value_json) {
      try {
        const parsed = JSON.parse(existing.value_json);
        if (typeof parsed === 'string' && parsed.length >= 32) {
          return parsed;
        }
      } catch {
        // Regenerate if malformed
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    this.db
      .prepare(
        'INSERT INTO world_meta (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING',
      )
      .run('auth_hmac_secret', JSON.stringify(generated), Date.now());
    const stored = this.db
      .prepare('SELECT value_json FROM world_meta WHERE key = ?')
      .get('auth_hmac_secret') as { value_json?: string } | undefined;
    if (stored?.value_json) {
      try {
        const parsed = JSON.parse(stored.value_json);
        if (typeof parsed === 'string' && parsed.length >= 32) return parsed;
      } catch {
        // Fallback below
      }
    }
    return generated;
  }

  public isServerSessionToken(token: string): boolean {
    return typeof token === 'string' && token.startsWith(SESSION_PREFIX);
  }

  public signServerSessionToken(account: {
    uid: string;
    email: string;
    displayName: string;
  }): string {
    const now = Date.now();
    const payload: ServerSessionClaims = {
      uid: account.uid,
      email: account.email,
      name: account.displayName,
      provider: 'password',
      iat: now,
      exp: now + SESSION_TTL_MS,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.hmacSecret)
      .update(payloadB64)
      .digest('base64url');
    return `${SESSION_PREFIX}${payloadB64}.${sig}`;
  }

  public verifyServerSessionToken(token: string): ServerSessionClaims {
    if (!this.isServerSessionToken(token)) {
      throw createAuthCodeError('auth/invalid-credential', 'Invalid session token format.');
    }
    const rest = token.slice(SESSION_PREFIX.length);
    const dotIdx = rest.indexOf('.');
    if (dotIdx <= 0) {
      throw createAuthCodeError('auth/invalid-credential', 'Malformed session token.');
    }
    const payloadB64 = rest.slice(0, dotIdx);
    const sigB64 = rest.slice(dotIdx + 1);
    const expectedSigB64 = crypto
      .createHmac('sha256', this.hmacSecret)
      .update(payloadB64)
      .digest('base64url');
    const actualBuf = Buffer.from(sigB64, 'utf-8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf-8');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      throw createAuthCodeError('auth/invalid-credential', 'Invalid session token signature.');
    }
    let claims: ServerSessionClaims;
    try {
      claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as ServerSessionClaims;
    } catch {
      throw createAuthCodeError('auth/invalid-credential', 'Corrupted session token payload.');
    }
    if (!claims?.uid || !claims.exp || Date.now() > claims.exp) {
      throw createAuthCodeError('auth/invalid-credential', 'Session expired. Please sign in again.');
    }
    const account = this.getAccountByUid(claims.uid);
    if (!account) {
      throw createAuthCodeError('auth/user-not-found', 'Account no longer exists.');
    }
    return {
      ...claims,
      email: account.email || claims.email,
      name: account.displayName || claims.name,
    };
  }

  private mapAccountRow(row: AccountRow): StoredAccount {
    return {
      uid: row.uid,
      email: row.email,
      displayName: row.display_name,
      avatarColor: row.avatar_color,
      authProvider: row.auth_provider,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastLoginAt: row.last_login_at,
    };
  }

  public getAccountByUid(uid: string): StoredAccount | null {
    if (!uid) return null;
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE uid = ?')
      .get(uid) as AccountRow | undefined;
    return row ? this.mapAccountRow(row) : null;
  }

  public getAccountByEmail(email: string): StoredAccount | null {
    const emailLower = normalizeAuthEmail(email).toLowerCase();
    if (!emailLower) return null;
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE email_lower = ?')
      .get(emailLower) as AccountRow | undefined;
    return row ? this.mapAccountRow(row) : null;
  }

  public getAllReservedPlotIndices(excludeUid?: string): number[] {
    const used = new Set<number>();
    const rows = this.db
      .prepare('SELECT uid, plot_index, snapshot_json FROM showrooms')
      .all() as Array<{ uid: string; plot_index: number; snapshot_json: string }>;
    for (const row of rows) {
      if (excludeUid && row.uid === excludeUid) continue;
      if (Number.isInteger(row.plot_index) && row.plot_index >= 0) {
        used.add(row.plot_index);
      }
      try {
        const parsed = JSON.parse(row.snapshot_json) as Partial<ShowroomSnapshot>;
        if (Array.isArray(parsed.ownedPlots)) {
          for (const extra of parsed.ownedPlots) {
            if (extra && Number.isInteger(extra.plotIndex) && extra.plotIndex >= 0) {
              used.add(extra.plotIndex);
            }
          }
        }
      } catch {
        // Ignore malformed historical snapshot JSON
      }
    }
    return Array.from(used);
  }

  public async authenticateOrRegisterEmail(params: {
    email: string;
    password: string;
    displayName?: string;
    allowCreate?: boolean;
    extraTakenPlots?: number[];
    legacyFirebaseUser?: { uid: string; email?: string; name?: string };
  }): Promise<{ account: StoredAccount; token: string; isNewAccount: boolean }> {
    const cleanEmail = normalizeAuthEmail(params.email);
    const emailLower = cleanEmail.toLowerCase();
    const password = String(params.password || '');

    if (!isValidEmailAddress(cleanEmail)) {
      throw createAuthCodeError('auth/invalid-email', 'Please enter a valid email address.');
    }
    if (password.length < 6 || password.length > 128) {
      throw createAuthCodeError(
        'auth/weak-password',
        'Password must be between 6 and 128 characters.',
      );
    }

    const existingRow = this.db
      .prepare('SELECT * FROM accounts WHERE email_lower = ?')
      .get(emailLower) as AccountRow | undefined;

    if (existingRow) {
      if (existingRow.auth_provider === 'google' && !existingRow.password_hash) {
        throw createAuthCodeError(
          'auth/wrong-provider',
          'This email is registered with Google Sign-In. Please click "Sign Up / Sign In with Google" below so your existing progress is preserved.',
        );
      }
      if (!existingRow.password_hash || !existingRow.password_salt) {
        if (params.legacyFirebaseUser && params.legacyFirebaseUser.uid === existingRow.uid) {
          const { salt, hash } = await hashPasswordScrypt(password);
          const now = Date.now();
          this.db
            .prepare(
              'UPDATE accounts SET password_salt = ?, password_hash = ?, updated_at = ?, last_login_at = ? WHERE uid = ?',
            )
            .run(salt, hash, now, now, existingRow.uid);
          const updated = this.getAccountByUid(existingRow.uid)!;
          return {
            account: updated,
            token: this.signServerSessionToken({
              uid: updated.uid,
              email: updated.email || cleanEmail,
              displayName: updated.displayName,
            }),
            isNewAccount: false,
          };
        }
        throw createAuthCodeError(
          'auth/wrong-password',
          'Incorrect password for this account. Please try again.',
        );
      }

      const valid = await verifyPasswordScrypt(
        password,
        existingRow.password_salt,
        existingRow.password_hash,
      );
      if (!valid) {
        throw createAuthCodeError(
          'auth/wrong-password',
          'Incorrect password for this account. Please try again.',
        );
      }

      const now = Date.now();
      this.db
        .prepare('UPDATE accounts SET last_login_at = ? WHERE uid = ?')
        .run(now, existingRow.uid);
      const account = this.getAccountByUid(existingRow.uid)!;
      return {
        account,
        token: this.signServerSessionToken({
          uid: account.uid,
          email: account.email || cleanEmail,
          displayName: account.displayName,
        }),
        isNewAccount: false,
      };
    }

    if (params.allowCreate === false) {
      throw createAuthCodeError('auth/user-not-found', 'Account not found.');
    }

    const { salt, hash } = await hashPasswordScrypt(password);
    const now = Date.now();
    const resolvedUid =
      params.legacyFirebaseUser?.uid && /^[a-zA-Z0-9_-]{1,128}$/.test(params.legacyFirebaseUser.uid)
        ? params.legacyFirebaseUser.uid
        : `usr_${crypto.randomUUID().replace(/-/g, '')}`;
    const chosenName = deriveDefaultDisplayName(
      cleanEmail,
      params.displayName || params.legacyFirebaseUser?.name,
    );
    const avatarColor = pickAccountAvatarColor(resolvedUid);

    let created = false;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const raceExisting = this.db
        .prepare('SELECT * FROM accounts WHERE email_lower = ?')
        .get(emailLower) as AccountRow | undefined;

      if (raceExisting) {
        this.db.exec('ROLLBACK');
        const matches =
          raceExisting.password_salt &&
          raceExisting.password_hash &&
          (await verifyPasswordScrypt(
            password,
            raceExisting.password_salt,
            raceExisting.password_hash,
          ));
        if (!matches) {
          throw createAuthCodeError(
            'auth/wrong-password',
            'Incorrect password for this registered email.',
          );
        }
        const acct = this.mapAccountRow(raceExisting);
        return {
          account: acct,
          token: this.signServerSessionToken({
            uid: acct.uid,
            email: acct.email || cleanEmail,
            displayName: acct.displayName,
          }),
          isNewAccount: false,
        };
      }

      const byUid = this.db
        .prepare('SELECT * FROM accounts WHERE uid = ?')
        .get(resolvedUid) as AccountRow | undefined;

      if (byUid) {
        this.db
          .prepare(
            `UPDATE accounts
               SET email = COALESCE(email, ?),
                   email_lower = COALESCE(email_lower, ?),
                   password_salt = COALESCE(password_salt, ?),
                   password_hash = COALESCE(password_hash, ?),
                   updated_at = ?,
                   last_login_at = ?
             WHERE uid = ?`,
          )
          .run(cleanEmail, emailLower, salt, hash, now, now, resolvedUid);
      } else {
        this.db
          .prepare(
            `INSERT INTO accounts
               (uid, email, email_lower, display_name, avatar_color, auth_provider, password_salt, password_hash, created_at, updated_at, last_login_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            resolvedUid,
            cleanEmail,
            emailLower,
            chosenName,
            avatarColor,
            params.legacyFirebaseUser ? 'firebase' : 'password',
            salt,
            hash,
            now,
            now,
            now,
          );
        created = true;
      }

      const existingSr = this.db
        .prepare('SELECT uid FROM showrooms WHERE uid = ?')
        .get(resolvedUid) as { uid: string } | undefined;

      if (!existingSr) {
        const reserved = Array.from(
          new Set([
            ...this.getAllReservedPlotIndices(resolvedUid),
            ...(Array.isArray(params.extraTakenPlots) ? params.extraTakenPlots : []),
          ]),
        );
        const plotIndex = allocatePermanentPlotIndex(undefined, reserved);
        const initialSnapshot: ShowroomSnapshot = normalizeShowroomProgression({
          ownerUid: resolvedUid,
          ownerName: chosenName,
          avatarColor,
          money: STARTING_MONEY,
          incomePerSec: 0,
          level: 1,
          lightsLevel: 0,
          expansionLevel: 0,
          hasLift: false,
          plotIndex,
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
          updatedAt: now,
        });
        this.db
          .prepare(
            `INSERT INTO showrooms (uid, owner_name, plot_index, money, level, snapshot_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            resolvedUid,
            initialSnapshot.ownerName,
            initialSnapshot.plotIndex,
            initialSnapshot.money,
            initialSnapshot.level,
            JSON.stringify(initialSnapshot),
            now,
          );
      }

      const existingSettings = this.db
        .prepare('SELECT uid FROM player_settings WHERE uid = ?')
        .get(resolvedUid) as { uid: string } | undefined;
      if (!existingSettings) {
        this.db
          .prepare(
            'INSERT INTO player_settings (uid, settings_json, updated_at) VALUES (?, ?, ?)',
          )
          .run(resolvedUid, JSON.stringify(DEFAULT_PLAYER_SETTINGS), now);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback if already rolled back
      }
      throw err;
    }

    const finalAccount = this.getAccountByUid(resolvedUid)!;
    return {
      account: finalAccount,
      token: this.signServerSessionToken({
        uid: finalAccount.uid,
        email: finalAccount.email || cleanEmail,
        displayName: finalAccount.displayName,
      }),
      isNewAccount: created && !params.legacyFirebaseUser,
    };
  }

  public upsertExternalAccount(params: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    avatarColor?: string;
    provider?: 'google' | 'firebase';
  }): StoredAccount {
    const cleanUid = String(params.uid || '').trim().slice(0, 128);
    if (!cleanUid) throw new Error('Account UID required.');
    const now = Date.now();
    const cleanEmail = params.email ? normalizeAuthEmail(params.email) : null;
    const emailLower = cleanEmail ? cleanEmail.toLowerCase() : null;
    const cleanName = deriveDefaultDisplayName(cleanEmail || '', params.displayName || undefined);
    const avatarColor =
      params.avatarColor && /^#[0-9a-fA-F]{6}$/.test(params.avatarColor)
        ? params.avatarColor
        : pickAccountAvatarColor(cleanUid);
    const provider = params.provider || 'firebase';

    const existing = this.db
      .prepare('SELECT * FROM accounts WHERE uid = ?')
      .get(cleanUid) as AccountRow | undefined;

    if (!existing) {
      // Avoid unique email_lower violation if another row unexpectedly claimed it
      let safeEmail = cleanEmail;
      let safeEmailLower = emailLower;
      if (safeEmailLower) {
        const collision = this.db
          .prepare('SELECT uid FROM accounts WHERE email_lower = ?')
          .get(safeEmailLower) as { uid: string } | undefined;
        if (collision && collision.uid !== cleanUid) {
          safeEmail = null;
          safeEmailLower = null;
        }
      }
      this.db
        .prepare(
          `INSERT INTO accounts
             (uid, email, email_lower, display_name, avatar_color, auth_provider, created_at, updated_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(cleanUid, safeEmail, safeEmailLower, cleanName, avatarColor, provider, now, now, now);
    } else {
      let nextEmail = existing.email;
      let nextEmailLower = existing.email_lower;
      if (emailLower && emailLower !== existing.email_lower) {
        const collision = this.db
          .prepare('SELECT uid FROM accounts WHERE email_lower = ?')
          .get(emailLower) as { uid: string } | undefined;
        if (!collision || collision.uid === cleanUid) {
          nextEmail = cleanEmail;
          nextEmailLower = emailLower;
        }
      }
      const nextName =
        params.displayName && params.displayName.trim()
          ? params.displayName.trim().replace(/\s+/g, ' ').slice(0, 24)
          : existing.display_name;
      const nextProvider =
        existing.auth_provider === 'password' ? 'password' : provider;
      this.db
        .prepare(
          `UPDATE accounts
             SET email = ?, email_lower = ?, display_name = ?, auth_provider = ?, updated_at = ?, last_login_at = ?
           WHERE uid = ?`,
        )
        .run(nextEmail, nextEmailLower, nextName, nextProvider, now, now, cleanUid);
    }
    return this.getAccountByUid(cleanUid)!;
  }

  public saveShowroom(sr: ShowroomSnapshot): void {
    const uid = String(sr.ownerUid || '').trim();
    if (!uid) return;
    if (!this.getAccountByUid(uid)) {
      this.upsertExternalAccount({
        uid,
        displayName: sr.ownerName,
        avatarColor: sr.avatarColor,
        provider: 'firebase',
      });
    }
    const now = Math.max(Date.now(), Number(sr.updatedAt) || 0);
    const clone: ShowroomSnapshot = { ...sr, updatedAt: now };
    deduplicateShowroomVehicles(clone);
    normalizeShowroomProgression(clone);
    this.db
      .prepare(
        `INSERT INTO showrooms (uid, owner_name, plot_index, money, level, snapshot_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           owner_name = excluded.owner_name,
           plot_index = excluded.plot_index,
           money = excluded.money,
           level = excluded.level,
           snapshot_json = excluded.snapshot_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        uid,
        clone.ownerName,
        Math.max(0, Math.floor(clone.plotIndex || 0)),
        Number.isFinite(clone.money) ? clone.money : 0,
        Math.max(1, Math.floor(clone.level || 1)),
        JSON.stringify(clone),
        now,
      );
  }

  public saveManyShowrooms(list: Iterable<ShowroomSnapshot>): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const sr of list) {
        this.saveShowroom(sr);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  public loadShowroom(uid: string): ShowroomSnapshot | null {
    const row = this.db
      .prepare('SELECT snapshot_json FROM showrooms WHERE uid = ?')
      .get(uid) as { snapshot_json?: string } | undefined;
    if (!row?.snapshot_json) return null;
    try {
      return JSON.parse(row.snapshot_json) as ShowroomSnapshot;
    } catch {
      return null;
    }
  }

  public loadAllShowrooms(): ShowroomSnapshot[] {
    const rows = this.db
      .prepare('SELECT snapshot_json FROM showrooms ORDER BY updated_at ASC')
      .all() as Array<{ snapshot_json: string }>;
    const out: ShowroomSnapshot[] = [];
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.snapshot_json) as ShowroomSnapshot;
        if (parsed?.ownerUid) out.push(parsed);
      } catch {
        // Skip corrupted row
      }
    }
    return out;
  }

  public loadPlayerSettings(uid: string): PlayerSettings {
    const row = this.db
      .prepare('SELECT settings_json FROM player_settings WHERE uid = ?')
      .get(uid) as { settings_json?: string } | undefined;
    if (!row?.settings_json) return { ...DEFAULT_PLAYER_SETTINGS };
    try {
      return sanitizePlayerSettings(JSON.parse(row.settings_json));
    } catch {
      return { ...DEFAULT_PLAYER_SETTINGS };
    }
  }

  public savePlayerSettings(uid: string, settings: unknown): PlayerSettings {
    const clean = sanitizePlayerSettings(settings);
    if (!uid) return clean;
    if (!this.getAccountByUid(uid)) {
      this.upsertExternalAccount({ uid, provider: 'firebase' });
    }
    this.db
      .prepare(
        `INSERT INTO player_settings (uid, settings_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           settings_json = excluded.settings_json,
           updated_at = excluded.updated_at`,
      )
      .run(uid, JSON.stringify(clean), Date.now());
    return clean;
  }

  public recordTransaction(tx: TransactionRecord): void {
    if (!tx?.id || !tx.uid) return;
    if (!this.getAccountByUid(tx.uid)) {
      this.upsertExternalAccount({ uid: tx.uid, provider: 'firebase' });
    }
    this.db
      .prepare(
        `INSERT OR IGNORE INTO transactions
           (id, uid, kind, item_id, item_name, amount, balance_after, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        String(tx.id).slice(0, 64),
        String(tx.uid).slice(0, 128),
        String(tx.kind).slice(0, 32),
        String(tx.itemId || '').slice(0, 64),
        String(tx.itemName || '').slice(0, 80),
        Number.isFinite(tx.amount) ? tx.amount : 0,
        Number.isFinite(tx.balanceAfter) ? tx.balanceAfter : 0,
        Math.max(0, Math.floor(Number(tx.timestamp) || Date.now())),
      );
  }

  public getTransactionsByUid(uid: string, limitCount = 50): TransactionRecord[] {
    const lim = Math.max(1, Math.min(200, Math.floor(limitCount)));
    const rows = this.db
      .prepare(
        `SELECT id, uid, kind, item_id, item_name, amount, balance_after, timestamp
           FROM transactions
          WHERE uid = ?
          ORDER BY timestamp DESC
          LIMIT ?`,
      )
      .all(uid, lim) as Array<{
      id: string;
      uid: string;
      kind: TransactionRecord['kind'];
      item_id: string;
      item_name: string;
      amount: number;
      balance_after: number;
      timestamp: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      uid: r.uid,
      kind: r.kind,
      itemId: r.item_id,
      itemName: r.item_name,
      amount: r.amount,
      balanceAfter: r.balance_after,
      timestamp: r.timestamp,
    }));
  }

  public saveWorldMeta(meta: {
    stock: Record<string, StockItem>;
    lobbyChats: Record<string, ChatMessage[]>;
    dmsByPair: Record<string, DirectMessage[]>;
    nextGlobalRestockAt: number;
  }): void {
    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const stmt = this.db.prepare(
        `INSERT INTO world_meta (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      );
      stmt.run('stock', JSON.stringify(meta.stock), now);
      stmt.run('lobbyChats', JSON.stringify(meta.lobbyChats), now);
      stmt.run('dmsByPair', JSON.stringify(meta.dmsByPair), now);
      stmt.run('nextGlobalRestockAt', JSON.stringify(meta.nextGlobalRestockAt), now);
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  public loadWorldMeta(): {
    stock?: Record<string, StockItem>;
    lobbyChats?: Record<string, ChatMessage[]>;
    dmsByPair?: Record<string, DirectMessage[]>;
    nextGlobalRestockAt?: number;
  } {
    const rows = this.db
      .prepare('SELECT key, value_json FROM world_meta WHERE key IN (?, ?, ?, ?)')
      .all('stock', 'lobbyChats', 'dmsByPair', 'nextGlobalRestockAt') as Array<{
      key: string;
      value_json: string;
    }>;
    const result: {
      stock?: Record<string, StockItem>;
      lobbyChats?: Record<string, ChatMessage[]>;
      dmsByPair?: Record<string, DirectMessage[]>;
      nextGlobalRestockAt?: number;
    } = {};
    for (const row of rows) {
      try {
        const val = JSON.parse(row.value_json);
        if (row.key === 'stock') result.stock = val;
        if (row.key === 'lobbyChats') result.lobbyChats = val;
        if (row.key === 'dmsByPair') result.dmsByPair = val;
        if (row.key === 'nextGlobalRestockAt' && typeof val === 'number') {
          result.nextGlobalRestockAt = val;
        }
      } catch {
        // Ignore malformed meta entry
      }
    }
    return result;
  }

  public importLegacySnapshotIfNewer(sr: ShowroomSnapshot): void {
    const existing = this.loadShowroom(sr.ownerUid);
    if (!existing) {
      this.saveShowroom(sr);
      return;
    }
    const existingScore = getShowroomProgressScore(existing);
    const incomingScore = getShowroomProgressScore(sr);
    const existingTs = Number(existing.updatedAt) || 0;
    const incomingTs = Number(sr.updatedAt) || 0;
    if (incomingScore > existingScore || (incomingScore === existingScore && incomingTs > existingTs)) {
      this.saveShowroom(sr);
    }
  }

  public close(): void {
    try {
      this.db.close();
    } catch {
      // Ignore already-closed database
    }
  }
}
