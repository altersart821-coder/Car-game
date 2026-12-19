import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { startServer } from './server';
import { AccountStore, resolveDbPathForStateFile } from './src/server/accountStore';
import {
  DEFAULT_PLAYER_SETTINGS,
  STARTING_MONEY,
  type PlayerSettings,
  type ShowroomSnapshot,
  type TransactionRecord,
  type WsClientMessage,
  type WsServerMessage,
} from './src/shared/types';

class AccountTestWsClient {
  public readonly ws: WebSocket;
  public readonly queue: WsServerMessage[] = [];
  private waiters: Array<{
    predicate: (msg: WsServerMessage) => boolean;
    resolve: (msg: WsServerMessage) => void;
    timer: NodeJS.Timeout;
  }> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (raw) => {
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(String(raw)) as WsServerMessage;
      } catch {
        return;
      }
      for (let i = 0; i < this.waiters.length; i++) {
        const w = this.waiters[i];
        if (w.predicate(msg)) {
          clearTimeout(w.timer);
          this.waiters.splice(i, 1);
          w.resolve(msg);
          return;
        }
      }
      this.queue.push(msg);
    });
  }

  public async waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = (err: Error) => {
        cleanup();
        reject(err);
      };
      const cleanup = () => {
        this.ws.off('open', onOpen);
        this.ws.off('error', onError);
      };
      this.ws.on('open', onOpen);
      this.ws.on('error', onError);
    });
  }

  public send(msg: WsClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  public waitFor<T extends WsServerMessage = WsServerMessage>(
    predicate: (msg: WsServerMessage) => msg is T,
    label = 'message',
    timeoutMs = 5000,
  ): Promise<T> {
    const idx = this.queue.findIndex(predicate);
    if (idx !== -1) {
      const [found] = this.queue.splice(idx, 1);
      return Promise.resolve(found as T);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = this.waiters.findIndex((w) => w.timer === timer);
        if (wIdx !== -1) this.waiters.splice(wIdx, 1);
        const queuedTypes = this.queue.map((m) => m.type).join(', ') || 'none';
        reject(new Error(`Timed out waiting for [${label}] after ${timeoutMs}ms (queued: ${queuedTypes})`));
      }, timeoutMs);
      this.waiters.push({
        predicate,
        resolve: resolve as (msg: WsServerMessage) => void,
        timer,
      });
    });
  }

  public async close(): Promise<void> {
    if (this.ws.readyState === WebSocket.CLOSED) return;
    if (this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.once('error', () => {});
      this.ws.terminate();
      return;
    }
    await new Promise<void>((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

async function postAuthEmail(
  baseUrl: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}/api/auth/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

test('auto registration, scrypt password hashing, permanent restoration across restarts, settings, and transactions', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-acct-persist-'));
  const stateFile = path.join(tempDir, 'world-state.json');

  let srv = await startServer({ port: 0, stateFile, enableVite: false });
  let baseUrl = `http://127.0.0.1:${srv.port}`;
  let wsUrl = `ws://127.0.0.1:${srv.port}/ws`;

  try {
    // 1. Existing login with allowCreate: false before account exists returns 404 without creating anything
    const missingRes = await postAuthEmail(baseUrl, {
      email: 'Racer.One@Example.COM',
      password: 'StrongPassword123!',
      allowCreate: false,
    });
    assert.equal(missingRes.status, 404);
    assert.equal(missingRes.body.code, 'auth/user-not-found');

    // 2. Automatic new account registration creates permanent unique usr_* UID, salted scrypt hash, and plot
    const regRes = await postAuthEmail(baseUrl, {
      email: 'Racer.One@Example.COM',
      password: 'StrongPassword123!',
      displayName: 'RacerOne',
      allowCreate: true,
    });
    assert.equal(regRes.status, 200);
    assert.equal(regRes.body.ok, true);
    assert.equal(regRes.body.isNewAccount, true);
    const uid1 = String(regRes.body.uid);
    const token1 = String(regRes.body.token);
    assert.match(uid1, /^usr_[a-f0-9]{32}$/);
    assert.ok(token1.startsWith('amc1.'));

    // Verify password is scrypt hashed (never stored in plaintext) directly in SQLite
    const db = new DatabaseSync(resolveDbPathForStateFile(stateFile), { readOnly: true });
    try {
      const row = db
        .prepare('SELECT uid, email, email_lower, password_salt, password_hash FROM accounts WHERE uid = ?')
        .get(uid1) as {
          uid: string;
          email: string;
          email_lower: string;
          password_salt: string;
          password_hash: string;
        };
      assert.equal(row.uid, uid1);
      assert.equal(row.email_lower, 'racer.one@example.com');
      assert.ok(row.password_salt.length >= 16);
      assert.ok(row.password_hash.length === 128);
      assert.notEqual(row.password_hash, 'StrongPassword123!');
    } finally {
      db.close();
    }

    // 3. Second distinct account gets a separate plot index and unique UID
    const regRes2 = await postAuthEmail(baseUrl, {
      email: 'racer.two@example.com',
      password: 'AnotherPassword123!',
      displayName: 'RacerTwo',
      allowCreate: true,
    });
    assert.equal(regRes2.status, 200);
    const uid2 = String(regRes2.body.uid);
    const token2 = String(regRes2.body.token);
    assert.notEqual(uid1, uid2);

    // 4. Verify session endpoint restores identity from bearer token
    const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert.equal(sessionRes.status, 200);
    const sessionJson = (await sessionRes.json()) as { ok: boolean; uid: string; displayName: string };
    assert.equal(sessionJson.ok, true);
    assert.equal(sessionJson.uid, uid1);
    assert.equal(sessionJson.displayName, 'RacerOne');

    // 5. Connect WS for Account 1, forge a fake savedSnapshot (server MUST ignore it for amc1.* tokens!),
    //    earn/spend money, place car, upgrade showroom, update settings
    const c1 = new AccountTestWsClient(wsUrl);
    await c1.waitOpen();
    const forgedSnapshot = {
      ownerUid: uid1,
      ownerName: 'Hacker',
      avatarColor: '#ffffff',
      money: 999999999,
      incomePerSec: 99999,
      level: 10,
      plotIndex: 99,
      placedCars: [],
      garage: [],
      ownedProperties: [],
      activeCarInstanceId: null,
      friends: [],
      friendRequests: [],
    } as unknown as ShowroomSnapshot;

    c1.send({
      type: 'auth',
      token: token1,
      lobbyId: 'city-alpha',
      savedSnapshot: forgedSnapshot,
      savedSnapshotStatus: 'found',
    });
    const init1 = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'init1',
    );
    assert.equal(init1.self.ownerUid, uid1);
    assert.equal(init1.self.money, STARTING_MONEY, 'Server must ignore client-forged savedSnapshot for amc1.* tokens');
    assert.notEqual(init1.self.plotIndex, 99);
    assert.deepEqual(init1.settings, DEFAULT_PLAYER_SETTINGS);
    const originalPlot = init1.self.plotIndex;

    // Account 2 connects and confirms different plot
    const c2 = new AccountTestWsClient(wsUrl);
    await c2.waitOpen();
    c2.send({ type: 'auth', token: token2, lobbyId: 'city-alpha' });
    const init2 = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'init2',
    );
    assert.notEqual(init2.self.plotIndex, originalPlot);

    // Account 1 buys a car, places it, stores/customizes or upgrades showroom, and saves PlayerSettings
    c1.send({ type: 'car:buy', carId: 't1-kei-micro', clientTxId: 'acct1-buy-car' });
    const bought1 = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'bought1',
    );
    assert.ok(bought1.self.money < STARTING_MONEY);
    const carInstanceId = bought1.self.carriedCar!.instanceId;

    c1.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.placedCars.length === 1,
      'placed1',
    );

    c1.send({ type: 'car:upgradeLevel', instanceId: carInstanceId, levels: 2, clientTxId: 'acct1-upgrade-car' });
    const carUpgraded = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && (m.self.placedCars[0]?.custom?.carLevel || 1) === 3,
      'carUpgraded',
    );
    const savedMoney = carUpgraded.self.money;

    const customSettings: PlayerSettings = {
      muted: true,
      graphics: 'high',
      timePreset: 'night',
      weatherSetting: 'rain',
      cameraSensitivity: 2.2,
      autoOrbitSpeed: 1.5,
    };
    c1.send({ type: 'settings:update', settings: customSettings });
    await new Promise((r) => setTimeout(r, 80));

    // Check transaction isolation: Player 1 sees car_buy + showroom_upgrade; Player 2 only sees their own (empty)
    const txRes1 = await fetch(`${baseUrl}/api/account/transactions`, {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert.equal(txRes1.status, 200);
    const txBody1 = (await txRes1.json()) as { uid: string; transactions: TransactionRecord[] };
    assert.equal(txBody1.uid, uid1);
    assert.equal(txBody1.transactions.length, 2);

    const txRes2 = await fetch(`${baseUrl}/api/account/transactions`, {
      headers: { Authorization: `Bearer ${token2}` },
    });
    assert.equal(txRes2.status, 200);
    const txBody2 = (await txRes2.json()) as { uid: string; transactions: TransactionRecord[] };
    assert.equal(txBody2.uid, uid2);
    assert.equal(txBody2.transactions.length, 0, 'Player 2 must never see Player 1 transactions');

    await Promise.all([c1.close(), c2.close()]);

    // 6. FULL SERVER RESTART -> verify all progress, upgrades, plot, cars, money, and settings restore identically
    await srv.close();
    srv = await startServer({ port: 0, stateFile, enableVite: false });
    baseUrl = `http://127.0.0.1:${srv.port}`;
    wsUrl = `ws://127.0.0.1:${srv.port}/ws`;

    // Case-insensitive existing email login recognizes same UID (no duplicate account created!)
    const relogin = await postAuthEmail(baseUrl, {
      email: 'racer.one@example.com',
      password: 'StrongPassword123!',
      allowCreate: true,
    });
    assert.equal(relogin.status, 200);
    assert.equal(relogin.body.uid, uid1);
    assert.equal(relogin.body.isNewAccount, false);
    const freshToken1 = String(relogin.body.token);

    const c1AfterRestart = new AccountTestWsClient(wsUrl);
    await c1AfterRestart.waitOpen();
    c1AfterRestart.send({ type: 'auth', token: freshToken1, lobbyId: 'city-alpha' });
    const restoredInit = await c1AfterRestart.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'restoredInit',
    );
    assert.equal(restoredInit.self.ownerUid, uid1);
    assert.equal(restoredInit.self.plotIndex, originalPlot);
    assert.equal(restoredInit.self.placedCars[0]?.custom?.carLevel, 3);
    assert.ok(restoredInit.self.money >= savedMoney);
    assert.equal(restoredInit.self.placedCars.length, 1);
    assert.equal(restoredInit.self.placedCars[0]?.instanceId, carInstanceId);
    assert.deepEqual(restoredInit.settings, customSettings);

    const txAfterRestart = await fetch(`${baseUrl}/api/account/transactions`, {
      headers: { Authorization: `Bearer ${freshToken1}` },
    });
    const txAfterBody = (await txAfterRestart.json()) as { transactions: TransactionRecord[] };
    assert.equal(txAfterBody.transactions.length, 2);

    await c1AfterRestart.close();
  } finally {
    await srv.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('auth validation, rate limiting, provider collision protection, legacy import, and concurrent WS login lock', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-acct-sec-'));
  const stateFile = path.join(tempDir, 'world-state.json');

  // Seed legacy world-state.json before boot to verify existing accounts are NEVER reset or deleted
  fs.writeFileSync(
    stateFile,
    JSON.stringify({
      showrooms: {
        'legacy-uid-99': {
          ownerUid: 'legacy-uid-99',
          ownerName: 'LegacyBoss',
          avatarColor: '#10b981',
          money: 75000,
          incomePerSec: 120,
          level: 3,
          lightsLevel: 2,
          expansionLevel: 1,
          hasLift: true,
          plotIndex: 4,
          placedCars: [{ instanceId: 'leg-car-1', carId: 't1-kei-micro', floor: 1, slot: 0 }],
          garage: [],
          ownedProperties: [],
          ownedPlots: [],
          activeCarInstanceId: 'leg-car-1',
          friends: [],
          unlockedCars: ['t1-kei-micro'],
          playerLevel: 5,
          playerXp: 450,
          achievements: ['first_ride'],
          updatedAt: Date.now() - 10_000,
        },
      },
      stock: {},
    }),
  );

  // Also test Google account registration via custom verifier for provider collision check
  const srv = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      if (token.startsWith('amc1.')) {
        // Let default test double verify amc1 via /api/auth/session path? No, custom verifier overrides verifyToken,
        // so pass google token here, and decode amc1 payload for WS concurrent lock check
        throw new Error('use standard path');
      }
      if (token === 'google-tok-1') {
        return { uid: 'google-uid-1', name: 'Google Driver', email: 'gdriver@gmail.com', provider: 'google' };
      }
      if (token === 'concurrent-tok-1') {
        return { uid: 'concurrent-uid-1', name: 'ConcurrentDriver', email: 'conc@example.com', provider: 'password' };
      }
      throw new Error('Invalid token');
    },
  });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const wsUrl = `ws://127.0.0.1:${srv.port}/ws`;

  try {
    // 1. Legacy account must exist intact in SQLite immediately on startup
    const db = new DatabaseSync(resolveDbPathForStateFile(stateFile), { readOnly: true });
    try {
      const legacyRow = db
        .prepare('SELECT uid, plot_index, money, level FROM showrooms WHERE uid = ?')
        .get('legacy-uid-99') as { uid: string; plot_index: number; money: number; level: number } | undefined;
      assert.ok(legacyRow, 'Existing world-state.json player must be preserved cleanly in SQLite');
      assert.equal(legacyRow!.plot_index, 4);
      assert.equal(legacyRow!.money, 75000);
      assert.equal(legacyRow!.level, 3);
    } finally {
      db.close();
    }

    // 2. Register a Google account by connecting via WS once, then block password overwrite on that email
    const gWs = new AccountTestWsClient(wsUrl);
    await gWs.waitOpen();
    gWs.send({ type: 'auth', token: 'google-tok-1', lobbyId: 'city-alpha' });
    const gInit = await gWs.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'googleInit',
    );
    assert.notEqual(gInit.self.plotIndex, 4, 'Must not collide with offline legacy plot 4');
    await gWs.close();

    const collisionRes = await postAuthEmail(baseUrl, {
      email: 'gdriver@gmail.com',
      password: 'Password123!',
      allowCreate: true,
    });
    assert.equal(collisionRes.status, 409);
    assert.equal(collisionRes.body.code, 'auth/wrong-provider');

    // 3. Input validation (400) and brute-force rate limit (429 after 10 wrong-password attempts)
    const badEmailRes = await postAuthEmail(baseUrl, { email: 'not-an-email', password: 'Password123!' });
    assert.equal(badEmailRes.status, 400);
    assert.equal(badEmailRes.body.code, 'auth/invalid-email');

    const shortPwRes = await postAuthEmail(baseUrl, { email: 'victim@example.com', password: '123' });
    assert.equal(shortPwRes.status, 400);
    assert.equal(shortPwRes.body.code, 'auth/weak-password');

    const createVictim = await postAuthEmail(baseUrl, {
      email: 'victim@example.com',
      password: 'CorrectPassword1!',
      allowCreate: true,
    });
    assert.equal(createVictim.status, 200);

    for (let i = 0; i < 10; i++) {
      const wrong = await postAuthEmail(baseUrl, {
        email: 'victim@example.com',
        password: `WrongPass${i}!`,
        allowCreate: false,
      });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.body.code, 'auth/wrong-password');
    }
    const rateLimited = await postAuthEmail(baseUrl, {
      email: 'victim@example.com',
      password: 'CorrectPassword1!',
      allowCreate: false,
    });
    assert.equal(rateLimited.status, 429);
    assert.equal(rateLimited.body.code, 'auth/too-many-requests');

    // 4. Simultaneous concurrent WS auth handshakes for the same UID serialize safely under per-UID lock
    const sim1 = new AccountTestWsClient(wsUrl);
    const sim2 = new AccountTestWsClient(wsUrl);
    await Promise.all([sim1.waitOpen(), sim2.waitOpen()]);
    sim1.send({ type: 'auth', token: 'concurrent-tok-1', lobbyId: 'city-alpha' });
    sim2.send({ type: 'auth', token: 'concurrent-tok-1', lobbyId: 'city-alpha' });

    const sim2Init = await sim2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'sim2Init',
    );
    assert.equal(sim2Init.self.ownerUid, 'concurrent-uid-1');
    assert.equal(sim2Init.players.filter((p) => p.uid === 'concurrent-uid-1').length, 1);

    await Promise.allSettled([sim1.close(), sim2.close()]);
  } finally {
    await srv.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('AccountStore recovers automatically from malformed WAL/SHM sidecars and corrupted database files', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-acct-recover-'));
  const dbPath = path.join(tempDir, 'accounts.db');
  try {
    // 1. Seed a committed account and close cleanly
    const s1 = new AccountStore(dbPath);
    const { account } = await s1.authenticateOrRegisterEmail({
      email: 'keeper@example.com',
      password: 'KeeperPassword1!',
      displayName: 'KeeperOne',
      allowCreate: true,
    });
    s1.close();

    // 2. Write garbage into -wal and -shm sidecars (simulates unclean shutdown corruption)
    fs.writeFileSync(`${dbPath}-wal`, Buffer.alloc(4096, 0xab));
    fs.writeFileSync(`${dbPath}-shm`, Buffer.alloc(4096, 0xcd));

    const s2 = new AccountStore(dbPath);
    const recovered = s2.getAccountByUid(account.uid);
    assert.ok(recovered, 'Committed account must survive WAL/SHM corruption recovery');
    assert.equal(recovered?.displayName, 'KeeperOne');
    s2.close();

    // 3. Write garbage over the main .db file itself -> cleanly recreates DB without crashing
    fs.writeFileSync(dbPath, Buffer.from('corrupt-sqlite-header-data'));
    const s3 = new AccountStore(dbPath);
    const fresh = await s3.authenticateOrRegisterEmail({
      email: 'fresh@example.com',
      password: 'FreshPassword1!',
      displayName: 'FreshTwo',
      allowCreate: true,
    });
    assert.equal(s3.getAccountByUid(fresh.account.uid)?.displayName, 'FreshTwo');
    s3.close();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
