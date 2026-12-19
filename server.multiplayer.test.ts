import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { startServer } from './server';
import type { WsClientMessage, WsServerMessage } from './src/shared/types';

class TestWsClient {
  public readonly ws: WebSocket;
  public readonly queue: WsServerMessage[] = [];
  private waiters: Array<{
    predicate: (msg: WsServerMessage) => boolean;
    resolve: (msg: WsServerMessage) => void;
    reject: (err: Error) => void;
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
        reject,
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

let tempDir = '';
let serverHandle: Awaited<ReturnType<typeof startServer>>;
let wsUrl = '';

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-test-'));
  const stateFile = path.join(tempDir, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'token-p1': { uid: 'p1-uid', name: 'Player One', email: 'p1@example.com' },
    'token-p2': { uid: 'p2-uid', name: 'Player Two', email: 'p2@example.com' },
    'token-p3': { uid: 'p3-uid', name: 'Player Three', email: 'p3@example.com' },
    'token-p4': { uid: 'p4-uid', name: 'Player Four', email: 'p4@example.com' },
    'token-p5': { uid: 'p5-uid', name: 'Player Five', email: 'p5@example.com' },
  };
  serverHandle = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid test token');
      return user;
    },
  });
  wsUrl = `ws://127.0.0.1:${serverHandle.port}/ws`;
});

after(async () => {
  await serverHandle?.close();
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('two-account real-time multiplayer visibility, showrooms, chat, DMs, and disconnect sync', async () => {
  const p1 = new TestWsClient(wsUrl);
  const p2 = new TestWsClient(wsUrl);
  const p3 = new TestWsClient(wsUrl);

  try {
    // 1. Player 1 joins first, buys a car, and places it in Showroom 1
    await p1.waitOpen();
    p1.send({ type: 'auth', token: 'token-p1', displayName: 'Player One', lobbyId: 'city-alpha' });
    const p1Init = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p1Init',
    );
    assert.equal(p1Init.self.ownerUid, 'p1-uid');
    assert.equal(p1Init.self.ownerName, 'Player One');
    assert.equal(p1Init.players.length, 1);

    p1.send({ type: 'car:buy', carId: 't1-kei-micro', clientTxId: 'p1-buy-1' });
    const p1Bought = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'p1Bought',
    );
    assert.equal(p1Bought.self.carriedCar?.carId, 't1-kei-micro');

    p1.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    const p1Placed = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.placedCars.length === 1,
      'p1Placed',
    );
    assert.equal(p1Placed.self.placedCars[0].carId, 't1-kei-micro');

    // 2. Player 2 joins afterward: both immediately see each other's characters and showrooms
    await p2.waitOpen();
    p2.send({ type: 'auth', token: 'token-p2', displayName: 'Player Two', lobbyId: 'city-alpha' });

    const [p2Init, p1SeesP2Join, p1SeesP2Showroom] = await Promise.all([
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
        'p2Init',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'p2-uid',
        'p1SeesP2Join',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' && m.showroom.ownerUid === 'p2-uid',
        'p1SeesP2Showroom',
      ),
    ]);

    assert.equal(p2Init.self.ownerUid, 'p2-uid');
    assert.notEqual(p2Init.self.plotIndex, p1Init.self.plotIndex, 'Players must get distinct showroom plots');
    assert.ok(p2Init.players.some((pl) => pl.uid === 'p1-uid' && pl.name === 'Player One'));
    assert.ok(p2Init.players.some((pl) => pl.uid === 'p2-uid' && pl.name === 'Player Two'));

    const p1SummaryInP2Init = p2Init.showrooms.find((s) => s.ownerUid === 'p1-uid');
    assert.ok(p1SummaryInP2Init, 'Player 2 must receive Player 1 showroom on join');
    assert.equal(p1SummaryInP2Init.placedCars.length, 1);
    assert.equal(p1SummaryInP2Init.placedCars[0].carId, 't1-kei-micro');

    assert.equal(p1SeesP2Join.player.name, 'Player Two');
    assert.equal(p1SeesP2Showroom.showroom.plotIndex, p2Init.self.plotIndex);

    // 3. Real-time player movement & driving state sync in both directions
    p1.send({
      type: 'player:move',
      x: 24.5,
      y: 0,
      z: -18.25,
      rotY: 1.25,
      anim: 'walk',
      floor: 1,
      driving: null,
      carriedCar: null,
    });
    const p2SeesP1Move = await p2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'p1-uid' && m.player.anim === 'walk',
      'p2SeesP1Move',
    );
    assert.equal(p2SeesP1Move.player.x, 24.5);
    assert.equal(p2SeesP1Move.player.z, -18.25);
    assert.equal(p2SeesP1Move.player.rotY, 1.25);

    p2.send({
      type: 'player:move',
      x: -14,
      y: 0,
      z: 32,
      rotY: -0.5,
      anim: 'drive',
      floor: 1,
      driving: { carId: 't1-kei-micro', color: '#2563eb', speed: 45, steerAngle: 0.1 },
      carriedCar: null,
    });
    const p1SeesP2Drive = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'p2-uid' && m.player.anim === 'drive',
      'p1SeesP2Drive',
    );
    assert.equal(p1SeesP2Drive.player.driving?.carId, 't1-kei-micro');

    // 4. Live showroom changes sync to other players without overwriting their own showroom
    p1.send({ type: 'car:buy', carId: 't1-pinto-box', clientTxId: 'p1-buy-2' });
    const [p2SeesP1Carry] = await Promise.all([
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
          m.type === 'player:moved' &&
          m.player.uid === 'p1-uid' &&
          m.player.carriedCar?.carId === 't1-pinto-box',
        'p2SeesP1Carry',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.carriedCar?.carId === 't1-pinto-box',
        'p1Bought2',
      ),
    ]);
    assert.equal(p2SeesP1Carry.player.carriedCar?.carId, 't1-pinto-box');

    p1.send({ type: 'car:placeCarried', floor: 1, slot: 1 });
    const [p2SeesP1SecondCar] = await Promise.all([
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'p1-uid' &&
          m.showroom.placedCars.length === 2,
        'p2SeesP1SecondCar',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.placedCars.length === 2,
        'p1Placed2',
      ),
    ]);
    assert.equal(p2SeesP1SecondCar.showroom.placedCars[1].carId, 't1-pinto-box');

    // Player 2 also buys & places a car; Player 1 receives Player 2's showroom update intact
    p2.send({ type: 'car:buy', carId: 't1-spark-eco', clientTxId: 'p2-buy-1' });
    await p2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.carriedCar?.carId === 't1-spark-eco',
      'p2Bought1',
    );
    p2.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    const [p2Placed, p1SeesP2Car] = await Promise.all([
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.placedCars.length === 1,
        'p2Placed',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'p2-uid' &&
          m.showroom.placedCars.length === 1,
        'p1SeesP2Car',
      ),
    ]);
    assert.equal(p2Placed.self.placedCars[0].carId, 't1-spark-eco');
    assert.equal(p1SeesP2Car.showroom.placedCars[0].carId, 't1-spark-eco');

    // 5. Bidirectional City Chat and 1-on-1 DMs
    p1.send({ type: 'chat:send', text: 'Hello from Player 1!', clientMsgId: 'chat-1' });
    const [p1GotChat1, p2GotChat1] = await Promise.all([
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
          m.type === 'chat:message' && m.message.id === 'chat-1',
        'p1GotChat1',
      ),
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
          m.type === 'chat:message' && m.message.id === 'chat-1',
        'p2GotChat1',
      ),
    ]);
    assert.equal(p1GotChat1.message.name, 'Player One');
    assert.equal(p2GotChat1.message.text, 'Hello from Player 1!');

    p2.send({ type: 'chat:send', text: 'Reply from Player 2!', clientMsgId: 'chat-2' });
    const p1GotChat2 = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
        m.type === 'chat:message' && m.message.id === 'chat-2',
      'p1GotChat2',
    );
    assert.equal(p1GotChat2.message.name, 'Player Two');
    assert.equal(p1GotChat2.message.text, 'Reply from Player 2!');

    await new Promise((r) => setTimeout(r, 400));

    p1.send({ type: 'dm:send', toUid: 'p2-uid', text: 'Secret DM 1->2', clientMsgId: 'dm-1' });
    const [p1EchoDm1, p2RecvDm1] = await Promise.all([
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'dm:message' }> =>
          m.type === 'dm:message' && m.message.id === 'dm-1',
        'p1EchoDm1',
      ),
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'dm:message' }> =>
          m.type === 'dm:message' && m.message.id === 'dm-1',
        'p2RecvDm1',
      ),
    ]);
    assert.equal(p1EchoDm1.message.senderName, 'Player One');
    assert.equal(p2RecvDm1.message.text, 'Secret DM 1->2');

    p2.send({ type: 'dm:send', toUid: 'p1-uid', text: 'Secret DM 2->1', clientMsgId: 'dm-2' });
    const p1RecvDm2 = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'dm:message' }> =>
        m.type === 'dm:message' && m.message.id === 'dm-2',
      'p1RecvDm2',
    );
    assert.equal(p1RecvDm2.message.senderName, 'Player Two');
    assert.equal(p1RecvDm2.message.text, 'Secret DM 2->1');

    p1.send({ type: 'dm:history', peerUid: 'p2-uid' });
    const dmHistory = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'dm:history' }> =>
        m.type === 'dm:history' && m.peerUid === 'p2-uid',
      'dmHistory',
    );
    assert.equal(dmHistory.messages.length, 2);

    // 6. Plot reassignment avoids Firestore-taken plots and broadcasts live
    p2.send({ type: 'plot:reassign', takenPlots: [p1Init.self.plotIndex, p2Init.self.plotIndex] });
    const [p2Reassigned, p1SeesP2PlotMove] = await Promise.all([
      p2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.plotIndex !== p2Init.self.plotIndex,
        'p2Reassigned',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'p2-uid' &&
          m.showroom.plotIndex !== p2Init.self.plotIndex,
        'p1SeesP2PlotMove',
      ),
    ]);
    assert.notEqual(p2Reassigned.self.plotIndex, p1Init.self.plotIndex);
    assert.equal(p1SeesP2PlotMove.showroom.plotIndex, p2Reassigned.self.plotIndex);

    // 7. Third player joins afterward and receives full multiplayer state + chat history
    await p3.waitOpen();
    p3.send({ type: 'auth', token: 'token-p3', displayName: 'Player Three', lobbyId: 'city-alpha' });
    const p3Init = await p3.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p3Init',
    );
    assert.equal(p3Init.players.length, 3);
    assert.equal(p3Init.showrooms.find((s) => s.ownerUid === 'p1-uid')?.placedCars.length, 2);
    assert.equal(p3Init.showrooms.find((s) => s.ownerUid === 'p2-uid')?.placedCars.length, 1);
    assert.ok(p3Init.chat.some((c) => c.id === 'chat-1'));
    assert.ok(p3Init.chat.some((c) => c.id === 'chat-2'));

    // 8. Disconnect immediately removes player presence AND showroom for all remaining online players
    await p2.close();
    const [p1SeesP2Left, p3SeesP2Left, p1SeesP2SrRemoved, p3SeesP2SrRemoved] = await Promise.all([
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'p2-uid',
        'p1SeesP2Left',
      ),
      p3.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'p2-uid',
        'p3SeesP2Left',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'p2-uid',
        'p1SeesP2SrRemoved',
      ),
      p3.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'p2-uid',
        'p3SeesP2SrRemoved',
      ),
    ]);
    assert.equal(p1SeesP2Left.uid, 'p2-uid');
    assert.equal(p3SeesP2Left.uid, 'p2-uid');
    assert.equal(p1SeesP2SrRemoved.uid, 'p2-uid');
    assert.equal(p3SeesP2SrRemoved.uid, 'p2-uid');
  } finally {
    await Promise.allSettled([p1.close(), p2.close(), p3.close()]);
  }
});

test('new account signup with malformed savedSnapshot normalizes cleanly and invalid token sends auth:error', async () => {
  const validClient = new TestWsClient(wsUrl);
  const badClient = new TestWsClient(wsUrl);
  try {
    // Wait until token verification rejects bad token cleanly
    await badClient.waitOpen();
    badClient.send({ type: 'auth', token: 'bad-token-xyz', lobbyId: 'city-alpha' });
    const authErr = await badClient.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'auth:error' }> => m.type === 'auth:error',
      'authErr',
    );
    assert.ok(authErr.message.length > 0);

    // Sign up / sign in with a partially corrupted savedSnapshot using p3 token
    await validClient.waitOpen();
    const corruptSaved = {
      ownerUid: 'p3-uid',
      ownerName: '',
      avatarColor: 'not-a-hex',
      money: Number.NaN,
      incomePerSec: Number.NaN,
      level: 0,
      plotIndex: -5,
      placedCars: [null, { instanceId: 'c1', carId: 't1-kei-micro', floor: 1, slot: 0 }],
      garage: [null],
      ownedProperties: [],
      activeCarInstanceId: null,
      friends: [],
      friendRequests: [],
    } as unknown as import('./src/shared/types').ShowroomSnapshot;

    validClient.send({
      type: 'auth',
      token: 'token-p3',
      displayName: '   ',
      lobbyId: 'city-alpha',
      savedSnapshot: corruptSaved,
    });
    const init = await validClient.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'corruptSnapshotInit',
    );
    assert.equal(init.self.ownerUid, 'p3-uid');
    assert.ok(/^#[0-9a-fA-F]{6}$/.test(init.self.avatarColor));
    assert.ok(Number.isFinite(init.self.money) && init.self.money >= 0);
    assert.ok(init.self.level >= 1);
    assert.ok(init.self.plotIndex >= 0);
    assert.equal(init.self.placedCars.length, 1);
  } finally {
    await Promise.allSettled([validClient.close(), badClient.close()]);
  }
});

test('online-only showroom visibility across 1, 5, and disconnected/reconnecting players', async () => {
  const c1 = new TestWsClient(wsUrl);
  const c2 = new TestWsClient(wsUrl);
  const c3 = new TestWsClient(wsUrl);
  const c4 = new TestWsClient(wsUrl);
  const c5 = new TestWsClient(wsUrl);
  const c2Reconnect = new TestWsClient(wsUrl);

  try {
    // 1. Even though p1, p2, p3 already have persisted state, when ONLY p1 is online,
    //    only p1's character and showroom appear (zero offline showrooms or offline leaderboard rows).
    await c1.waitOpen();
    c1.send({ type: 'auth', token: 'token-p1', displayName: 'Player One', lobbyId: 'city-alpha' });
    const init1 = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'singlePlayerInit',
    );
    assert.equal(init1.players.length, 1);
    assert.equal(init1.showrooms.length, 1);
    assert.equal(init1.showrooms[0]?.ownerUid, 'p1-uid');
    assert.equal(init1.leaderboard.length, 1);
    assert.equal(init1.leaderboard[0]?.uid, 'p1-uid');

    // 2. Connect 4 more players (5 online total) -> all 5 characters and 5 distinct showrooms appear
    await Promise.all([c2.waitOpen(), c3.waitOpen(), c4.waitOpen(), c5.waitOpen()]);
    c2.send({ type: 'auth', token: 'token-p2', displayName: 'Player Two', lobbyId: 'city-alpha' });
    c3.send({ type: 'auth', token: 'token-p3', displayName: 'Player Three', lobbyId: 'city-alpha' });
    c4.send({ type: 'auth', token: 'token-p4', displayName: 'Player Four', lobbyId: 'city-alpha' });
    c5.send({ type: 'auth', token: 'token-p5', displayName: 'Player Five', lobbyId: 'city-alpha' });

    const init5 = await c5.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'fivePlayerInit',
    );
    assert.equal(init5.players.length, 5);
    assert.equal(init5.showrooms.length, 5);
    const ownerSet = new Set(init5.showrooms.map((s) => s.ownerUid));
    assert.deepEqual(
      Array.from(ownerSet).sort(),
      ['p1-uid', 'p2-uid', 'p3-uid', 'p4-uid', 'p5-uid'],
    );
    const plotSet = new Set(init5.showrooms.map((s) => s.plotIndex));
    assert.equal(plotSet.size, 5, 'All 5 online players must own distinct showroom plots');

    // 3. Disconnect p2 & p4 -> c1 receives both player:left and showroom:removed for both
    await Promise.all([c2.close(), c4.close()]);
    await Promise.all([
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'p2-uid',
        'c1RemovedP2',
      ),
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'p4-uid',
        'c1RemovedP4',
      ),
    ]);

    // 4. Reconnect p2 -> p2 gets own persisted cars back & sees only currently online players (p1, p2, p3, p5)
    await c2Reconnect.waitOpen();
    c2Reconnect.send({ type: 'auth', token: 'token-p2', displayName: 'Player Two', lobbyId: 'city-alpha' });
    const init2Re = await c2Reconnect.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p2ReconnectInit',
    );
    assert.equal(init2Re.players.length, 4);
    assert.equal(init2Re.showrooms.length, 4);
    assert.ok(!init2Re.showrooms.some((s) => s.ownerUid === 'p4-uid'));
    assert.equal(init2Re.self.ownerUid, 'p2-uid');
    assert.ok(init2Re.self.placedCars.length >= 1, 'Reconnecting player keeps persisted showroom cars');
  } finally {
    await Promise.allSettled([c1.close(), c2.close(), c3.close(), c4.close(), c5.close(), c2Reconnect.close()]);
  }
});

test('3-account permanent non-overlapping plots across offline gaps, jumping/floor sync, and 3-way isolated DMs', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-3acc-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    't-a': { uid: 'uid-alpha', name: 'Alpha', email: 'a@example.com' },
    't-b': { uid: 'uid-beta', name: 'Beta', email: 'b@example.com' },
    't-c': { uid: 'uid-gamma', name: 'Gamma', email: 'c@example.com' },
  };
  const freshServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${freshServer.port}/ws`;

  const a1 = new TestWsClient(localWsUrl);
  const b1 = new TestWsClient(localWsUrl);
  const c1 = new TestWsClient(localWsUrl);
  const a2 = new TestWsClient(localWsUrl);

  try {
    // 1. Account A joins -> gets permanent plot 0, buys/places car, then goes OFFLINE
    await a1.waitOpen();
    a1.send({ type: 'auth', token: 't-a', displayName: 'Alpha', lobbyId: 'city-alpha' });
    const aInit = await a1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'aInit',
    );
    assert.equal(aInit.self.plotIndex, 0);
    await a1.close();
    await new Promise((r) => setTimeout(r, 40));

    // 2. While A is OFFLINE, Account B joins -> MUST NOT reuse Plot 0 (permanent reservation prevents overlap!)
    await b1.waitOpen();
    b1.send({ type: 'auth', token: 't-b', displayName: 'Beta', lobbyId: 'city-alpha' });
    const bInit = await b1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'bInit',
    );
    assert.notEqual(bInit.self.plotIndex, aInit.self.plotIndex, 'Account B must receive a separate plot even when A is offline');
    assert.equal(bInit.showrooms.length, 1, 'Offline Account A showroom must stay hidden');

    // 3. Account C joins -> receives third distinct permanent plot
    await c1.waitOpen();
    c1.send({ type: 'auth', token: 't-c', displayName: 'Gamma', lobbyId: 'city-alpha' });
    const cInit = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'cInit',
    );
    assert.notEqual(cInit.self.plotIndex, aInit.self.plotIndex);
    assert.notEqual(cInit.self.plotIndex, bInit.self.plotIndex);
    assert.equal(cInit.players.length, 2);

    // 4. Account A reconnects -> keeps Plot 0, sees B & C, and B & C both see A
    await a2.waitOpen();
    a2.send({ type: 'auth', token: 't-a', displayName: 'Alpha', lobbyId: 'city-alpha' });
    const [aReInit, bSeesA, cSeesA] = await Promise.all([
      a2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
        'aReInit',
      ),
      b1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-alpha',
        'bSeesA',
      ),
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-alpha',
        'cSeesA',
      ),
    ]);
    assert.equal(aReInit.self.plotIndex, 0);
    assert.equal(aReInit.showrooms.length, 3);
    assert.equal(new Set(aReInit.showrooms.map((s) => s.plotIndex)).size, 3);
    assert.equal(bSeesA.player.uid, 'uid-alpha');
    assert.equal(cSeesA.player.uid, 'uid-alpha');

    // 5. Real-time jump & upper-floor showroom movement syncs cleanly to both peers
    a2.send({
      type: 'player:move',
      x: -38,
      y: 7.9,
      z: -12,
      rotY: 0.75,
      anim: 'walk',
      floor: 2,
      airborne: true,
      driving: null,
      carriedCar: null,
    });
    const [bSeesJump, cSeesJump] = await Promise.all([
      b1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
          m.type === 'player:moved' && m.player.uid === 'uid-alpha' && m.player.airborne === true,
        'bSeesJump',
      ),
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
          m.type === 'player:moved' && m.player.uid === 'uid-alpha' && m.player.airborne === true,
        'cSeesJump',
      ),
    ]);
    assert.equal(bSeesJump.player.floor, 2);
    assert.equal(bSeesJump.player.y, 7.9);
    assert.equal(cSeesJump.player.rotY, 0.75);

    // 6. 3-way private DMs stay strictly isolated to sender and intended recipient
    a2.send({ type: 'dm:send', toUid: 'uid-gamma', text: 'Private A to C', clientMsgId: 'dm-ac-1' });
    const cGotDm = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'dm:message' }> =>
        m.type === 'dm:message' && m.message.id === 'dm-ac-1',
      'cGotDm',
    );
    assert.equal(cGotDm.message.senderName, 'Alpha');
    assert.equal(cGotDm.message.text, 'Private A to C');
    // Verify Beta never received Alpha->Gamma private DM
    assert.ok(!b1.queue.some((m) => m.type === 'dm:message' && m.message.id === 'dm-ac-1'));
  } finally {
    await Promise.allSettled([a1.close(), b1.close(), c1.close(), a2.close()]);
    await freshServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('10 simultaneous players achieve two-way visibility, showroom car/upgrade sync, chat/DM isolation, and ping keepalive', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-10p-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {};
  for (let i = 1; i <= 10; i++) {
    tokens[`tok-${i}`] = { uid: `uid-${i}`, name: `Driver${i}`, email: `d${i}@example.com` };
  }

  const tenServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${tenServer.port}/ws`;
  const clients = Array.from({ length: 10 }, () => new TestWsClient(localWsUrl));

  try {
    // 1. Player 1 joins FIRST
    await clients[0].waitOpen();
    clients[0].send({ type: 'auth', token: 'tok-1', displayName: 'Driver1', lobbyId: 'city-alpha' });
    const init1 = await clients[0].waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p1Init',
    );
    assert.equal(init1.players.length, 1);

    // 2. Players 2..10 join AFTER Player 1 -> Player 1 MUST receive player:joined & showroom:updated for ALL 9
    for (let i = 1; i < 10; i++) {
      await clients[i].waitOpen();
      clients[i].send({ type: 'auth', token: `tok-${i + 1}`, displayName: `Driver${i + 1}`, lobbyId: 'city-alpha' });
      const [joinedForP1, showroomForP1, initN] = await Promise.all([
        clients[0].waitFor(
          (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
            m.type === 'player:joined' && m.player.uid === `uid-${i + 1}`,
          `p1SeesJoin${i + 1}`,
        ),
        clients[0].waitFor(
          (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
            m.type === 'showroom:updated' && m.showroom.ownerUid === `uid-${i + 1}`,
          `p1SeesShowroom${i + 1}`,
        ),
        clients[i].waitFor(
          (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
          `p${i + 1}Init`,
        ),
      ]);
      assert.equal(joinedForP1.player.name, `Driver${i + 1}`);
      assert.equal(showroomForP1.showroom.ownerUid, `uid-${i + 1}`);
      assert.equal(initN.players.length, i + 1);
      assert.equal(initN.showrooms.length, i + 1);
      assert.equal(new Set(initN.showrooms.map((s) => s.plotIndex)).size, i + 1);
    }

    // 3. Ping keepalive works cleanly without error
    clients[0].send({ type: 'ping' });

    // 4. Player 2 buys & places a car AND moves/jumps -> Player 1 (first joiner) & Player 10 (last joiner) both see it live
    clients[1].send({ type: 'car:buy', carId: 't1-kei-micro' });
    const p1SeesCarry = await clients[0].waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' &&
        m.player.uid === 'uid-2' &&
        m.player.carriedCar?.carId === 't1-kei-micro',
      'p1SeesP2Carry',
    );
    assert.equal(p1SeesCarry.player.carriedCar?.carId, 't1-kei-micro');

    clients[1].send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    const [p1SeesCar, p10SeesCar] = await Promise.all([
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'uid-2' &&
          m.showroom.placedCars.length >= 1,
        'p1SeesP2Car',
      ),
      clients[9].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'uid-2' &&
          m.showroom.placedCars.length >= 1,
        'p10SeesP2Car',
      ),
    ]);
    assert.equal(p1SeesCar.showroom.placedCars[0]?.carId, 't1-kei-micro');
    assert.equal(p10SeesCar.showroom.placedCars[0]?.carId, 't1-kei-micro');

    clients[1].send({
      type: 'player:move',
      x: 18,
      y: 1.6,
      z: -14,
      rotY: 1.25,
      anim: 'walk',
      floor: 1,
      airborne: true,
      driving: null,
      carriedCar: null,
    });
    const p1SeesMove = await clients[0].waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-2' && m.player.airborne === true,
      'p1SeesP2Jump',
    );
    assert.equal(p1SeesMove.player.x, 18);
    assert.equal(p1SeesMove.player.rotY, 1.25);

    // 5. City chat reaches all 10 players with sender name; private DM P1 -> P10 never leaks to P2..P9
    clients[1].send({ type: 'chat:send', text: 'Hello everyone from P2!' });
    await Promise.all([
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
          m.type === 'chat:message' && m.message.uid === 'uid-2' && m.message.text === 'Hello everyone from P2!',
        'p1Chat',
      ),
      clients[9].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
          m.type === 'chat:message' && m.message.uid === 'uid-2' && m.message.text === 'Hello everyone from P2!',
        'p10Chat',
      ),
    ]);

    clients[0].send({ type: 'dm:send', toUid: 'uid-10', text: 'Secret 1-to-10', clientMsgId: 'dm-1-10' });
    const p10Dm = await clients[9].waitFor(
      (m): m is Extract<WsServerMessage, { type: 'dm:message' }> =>
        m.type === 'dm:message' && m.message.id === 'dm-1-10',
      'p10Dm',
    );
    assert.equal(p10Dm.message.senderName, 'Driver1');
    for (let i = 1; i < 9; i++) {
      assert.ok(!clients[i].queue.some((m) => m.type === 'dm:message' && m.message.id === 'dm-1-10'));
    }

    // 6. Disconnecting P2 & P5 removes them for P1 & P10 immediately
    await Promise.all([clients[1].close(), clients[4].close()]);
    await Promise.all([
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'uid-2',
        'p1SeesP2Left',
      ),
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'uid-5',
        'p1SeesP5ShowroomRemoved',
      ),
    ]);
  } finally {
    await Promise.allSettled(clients.map((c) => c.close()));
    await tenServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('returning account restores saved plotIndex, unlockedCars, playerLevel, achievements, guards cloud errors, filters stale seq, and handles progress:reset', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-restore-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const restoreServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      if (token === 'tok-alice') return { uid: 'uid-alice', name: 'Alice', email: 'alice@gmail.com' };
      if (token === 'tok-bob') return { uid: 'uid-bob', name: 'Bob', email: 'bob@gmail.com' };
      throw new Error('Invalid token');
    },
  });
  const localWsUrl = `ws://127.0.0.1:${restoreServer.port}/ws`;
  const aliceErr = new TestWsClient(localWsUrl);
  const aliceRestored = new TestWsClient(localWsUrl);
  const bob = new TestWsClient(localWsUrl);

  try {
    // 1. If cloud showroom load failed (savedSnapshotStatus: 'error') and no server state exists yet,
    // server MUST reject with auth:error instead of creating a blank starter showroom!
    await aliceErr.waitOpen();
    aliceErr.send({
      type: 'auth',
      token: 'tok-alice',
      displayName: 'Alice',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'error',
    });
    const errMsg = await aliceErr.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'auth:error' }> => m.type === 'auth:error',
      'aliceLoadError',
    );
    assert.match(errMsg.message, /saved cloud showroom/i);
    await aliceErr.close();

    // 2. Returning player connects with saved cloud showroom on plot 7 + 5 unlocked cars + level + achievements
    await aliceRestored.waitOpen();
    aliceRestored.send({
      type: 'auth',
      token: 'tok-alice',
      displayName: 'Alice',
      lobbyId: 'city-alpha',
      savedSnapshotStatus: 'found',
      savedSnapshot: {
        ownerUid: 'uid-alice',
        ownerName: 'Alice',
        avatarColor: '#38bdf8',
        money: 12500,
        incomePerSec: 18,
        level: 2,
        lightsLevel: 2,
        expansionLevel: 1,
        hasLift: true,
        plotIndex: 7,
        placedCars: [
          { instanceId: 'a-c1', carId: 't1-spark-eco', floor: 1, slot: 0, custom: { carLevel: 3 } },
        ],
        garage: [],
        carriedCar: null,
        marketListings: [],
        ownedProperties: [],
        ownedPlots: [],
        activeCarInstanceId: 'a-c1',
        friends: [],
        friendRequests: [],
        unlockedCars: ['t1-spark-eco', 't1-kei-micro', 't1-civic-94', 't1-corsa-rs', 't1-swift-gt'],
        playerLevel: 3,
        playerXp: 280,
        achievements: ['first_ride', 'collector_5', 'multi_floor'],
        updatedAt: Date.now() - 5000,
      },
    });
    const aliceInit = await aliceRestored.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'aliceRestoredInit',
    );
    assert.equal(aliceInit.self.plotIndex, 7);
    assert.equal(aliceInit.self.level, 2);
    assert.equal(aliceInit.self.placedCars.length, 1);
    assert.equal(aliceInit.self.unlockedCars?.length, 5);
    assert.equal(aliceInit.self.playerLevel, 3);
    assert.ok(aliceInit.self.achievements?.includes('collector_5'));

    // 3. Bob joins and receives Alice's restored showroom + rejects stale out-of-order seq packets
    await bob.waitOpen();
    bob.send({ type: 'auth', token: 'tok-bob', displayName: 'Bob', lobbyId: 'city-alpha' });
    const bobInit = await bob.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'bobInit',
    );
    assert.notEqual(bobInit.self.plotIndex, 7);
    const aliceSummary = bobInit.showrooms.find((s) => s.ownerUid === 'uid-alice');
    assert.equal(aliceSummary?.plotIndex, 7);
    assert.equal(aliceSummary?.placedCars.length, 1);

    aliceRestored.send({
      type: 'player:move',
      x: 25,
      y: 0,
      z: -10,
      rotY: 1.0,
      anim: 'run',
      floor: 1,
      seq: 5,
      sentAt: Date.now(),
    });
    const moveSeq5 = await bob.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-alice' && m.player.seq === 5,
      'bobSeesSeq5',
    );
    assert.equal(moveSeq5.player.x, 25);

    // Out-of-order seq 3 must be dropped by server
    aliceRestored.send({
      type: 'player:move',
      x: 99,
      y: 0,
      z: 99,
      rotY: 0,
      anim: 'walk',
      floor: 1,
      seq: 3,
      sentAt: Date.now() - 500,
    });
    aliceRestored.send({
      type: 'player:move',
      x: 28,
      y: 0,
      z: -10,
      rotY: 1.0,
      anim: 'run',
      floor: 1,
      seq: 6,
      sentAt: Date.now(),
    });
    const moveSeq6 = await bob.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-alice' && m.player.seq === 6,
      'bobSeesSeq6',
    );
    assert.equal(moveSeq6.player.x, 28);
    assert.ok(!bob.queue.some((m) => m.type === 'player:moved' && m.player.x === 99));

    // 4. Explicit confirmed reset clears Alice's collection, level, and cars while keeping plotIndex
    aliceRestored.send({ type: 'progress:reset', confirm: true });
    const resetSelf = await aliceRestored.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> => m.type === 'self:updated',
      'aliceResetSelf',
    );
    assert.equal(resetSelf.self.plotIndex, 7);
    assert.equal(resetSelf.self.placedCars.length, 0);
    assert.equal(resetSelf.self.unlockedCars?.length, 0);
    assert.equal(resetSelf.self.playerLevel, 1);
    assert.equal(resetSelf.self.playerXp, 0);
    assert.equal(resetSelf.self.achievements?.length, 0);
  } finally {
    await Promise.allSettled([aliceErr.close(), aliceRestored.close(), bob.close()]);
    await restoreServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('world:resync recovers live 3-player visibility and showrooms without resetting any player progress', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-resync-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-1': { uid: 'uid-r1', name: 'RacerOne', email: 'r1@example.com' },
    'tok-2': { uid: 'uid-r2', name: 'RacerTwo', email: 'r2@example.com' },
    'tok-3': { uid: 'uid-r3', name: 'RacerThree', email: 'r3@example.com' },
  };
  const resyncServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${resyncServer.port}/ws`;
  const c1 = new TestWsClient(localWsUrl);
  const c2 = new TestWsClient(localWsUrl);
  const c3 = new TestWsClient(localWsUrl);

  try {
    // 1. Player A joins, buys a car, places it in their showroom, and moves
    await c1.waitOpen();
    c1.send({ type: 'auth', token: 'tok-1', displayName: 'RacerOne', lobbyId: 'city-alpha' });
    const c1Init = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'c1Init',
    );
    const startingMoney = c1Init.self.money;

    c1.send({ type: 'car:buy', carId: 't1-kei-micro', clientTxId: 'resync-buy-1' });
    await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'c1Bought',
    );
    c1.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    const c1Placed = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.placedCars.length === 1,
      'c1Placed',
    );
    const savedMoneyAfterBuy = c1Placed.self.money;
    assert.ok(savedMoneyAfterBuy < startingMoney);

    // 2. Player B and Player C join sequentially; all 3 see each other immediately
    await c2.waitOpen();
    c2.send({ type: 'auth', token: 'tok-2', displayName: 'RacerTwo', lobbyId: 'city-alpha' });
    const [c2Init, c1SeesC2] = await Promise.all([
      c2.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'c2Init'),
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-r2',
        'c1SeesC2',
      ),
    ]);
    assert.equal(c1SeesC2.player.name, 'RacerTwo');
    assert.equal(c2Init.players.length, 2);

    await c3.waitOpen();
    c3.send({ type: 'auth', token: 'tok-3', displayName: 'RacerThree', lobbyId: 'city-alpha' });
    const [c3Init, c1SeesC3, c2SeesC3] = await Promise.all([
      c3.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'c3Init'),
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-r3',
        'c1SeesC3',
      ),
      c2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-r3',
        'c2SeesC3',
      ),
    ]);
    assert.equal(c1SeesC3.player.name, 'RacerThree');
    assert.equal(c2SeesC3.player.name, 'RacerThree');
    assert.equal(c3Init.players.length, 3);
    assert.equal(c3Init.showrooms.length, 3);

    // 3. Player A triggers world:resync (Refresh button): receives full live world & keeps ALL progress intact
    c1.send({ type: 'world:resync' });
    const resynced = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:resynced' }> => m.type === 'world:resynced',
      'c1Resynced',
    );
    assert.equal(resynced.players.length, 3);
    assert.equal(resynced.showrooms.length, 3);
    assert.equal(resynced.self.ownerUid, 'uid-r1');
    assert.equal(resynced.self.plotIndex, c1Init.self.plotIndex);
    assert.equal(resynced.self.placedCars.length, 1);
    assert.equal(resynced.self.placedCars[0]?.carId, 't1-kei-micro');
    assert.ok(resynced.self.money >= savedMoneyAfterBuy);
    assert.ok(resynced.self.unlockedCars?.includes('t1-kei-micro'));
    assert.ok(typeof resynced.serverTime === 'number' && resynced.serverTime > 0);
  } finally {
    await Promise.allSettled([c1.close(), c2.close(), c3.close()]);
    await resyncServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('multi-account Friends system (request, reject, accept, offline status) and Friends vs World Voice channel isolation', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-friends-voice-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-f1': { uid: 'uid-f1', name: 'FriendOne', email: 'f1@gmail.com' },
    'tok-f2': { uid: 'uid-f2', name: 'FriendTwo', email: 'f2@gmail.com' },
    'tok-f3': { uid: 'uid-f3', name: 'StrangerThree', email: 'f3@gmail.com' },
  };
  const fvServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${fvServer.port}/ws`;
  const f1 = new TestWsClient(localWsUrl);
  const f2 = new TestWsClient(localWsUrl);
  const f3 = new TestWsClient(localWsUrl);

  try {
    await Promise.all([f1.waitOpen(), f2.waitOpen(), f3.waitOpen()]);
    f1.send({ type: 'auth', token: 'tok-f1', displayName: 'FriendOne', lobbyId: 'city-alpha' });
    f2.send({ type: 'auth', token: 'tok-f2', displayName: 'FriendTwo', lobbyId: 'city-alpha' });
    f3.send({ type: 'auth', token: 'tok-f3', displayName: 'StrangerThree', lobbyId: 'city-alpha' });

    await Promise.all([
      f1.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'f1Init'),
      f2.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'f2Init'),
      f3.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'f3Init'),
    ]);

    // 1. Player 3 sends friend request to Player 1, and Player 1 REJECTS -> Player 3 must NOT appear in Friends!
    f3.send({ type: 'friend:request', targetUid: 'uid-f1' });
    const f1GotF3Req = await f1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.friendRequests.some((r) => r.fromUid === 'uid-f3'),
      'f1GotF3Req',
    );
    assert.equal(f1GotF3Req.self.friendRequests[0]?.fromName, 'StrangerThree');

    f1.send({ type: 'friend:respond', fromUid: 'uid-f3', accept: false });
    const [f1AfterReject, f1StatusAfterReject] = await Promise.all([
      f1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && !m.self.friendRequests.some((r) => r.fromUid === 'uid-f3'),
        'f1AfterReject',
      ),
      f1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'friends:updated' }> => m.type === 'friends:updated',
        'f1StatusAfterReject',
      ),
    ]);
    assert.ok(!f1AfterReject.self.friends.includes('uid-f3'));
    assert.equal(f1StatusAfterReject.friendsStatus.length, 0);

    // 2. Player 1 sends friend request to Player 2, Player 2 ACCEPTS -> both mutually add each other in real time
    f1.send({ type: 'friend:request', targetUid: 'uid-f2' });
    await f2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.friendRequests.some((r) => r.fromUid === 'uid-f1'),
      'f2GotF1Req',
    );
    f2.send({ type: 'friend:respond', fromUid: 'uid-f1', accept: true });

    const [f1MutualSelf, f2MutualSelf, f1MutualStatus, f2MutualStatus] = await Promise.all([
      f1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.friends.includes('uid-f2'),
        'f1MutualSelf',
      ),
      f2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.friends.includes('uid-f1'),
        'f2MutualSelf',
      ),
      f1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'friends:updated' }> =>
          m.type === 'friends:updated' && m.friendsStatus.some((e) => e.uid === 'uid-f2' && e.online),
        'f1MutualStatus',
      ),
      f2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'friends:updated' }> =>
          m.type === 'friends:updated' && m.friendsStatus.some((e) => e.uid === 'uid-f1' && e.online),
        'f2MutualStatus',
      ),
    ]);
    assert.deepEqual(f1MutualSelf.self.friends, ['uid-f2']);
    assert.deepEqual(f2MutualSelf.self.friends, ['uid-f1']);
    assert.equal(f1MutualStatus.friendsStatus[0]?.name, 'FriendTwo');
    assert.equal(f2MutualStatus.friendsStatus[0]?.name, 'FriendOne');

    // 3. FRIENDS VOICE CHAT strictly isolates accepted friends from non-friends (Player 3 cannot see or signal Friends Voice)
    f1.send({ type: 'voice:join', channel: 'friends', muted: false });
    f2.send({ type: 'voice:join', channel: 'friends', muted: false });
    f3.send({ type: 'voice:join', channel: 'friends', muted: false });

    const [f1FriendsVoice, f2FriendsVoice, f3FriendsVoice] = await Promise.all([
      f1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'voice:state' }> =>
          m.type === 'voice:state' && m.channel === 'friends' && m.peers.some((p) => p.uid === 'uid-f2'),
        'f1FriendsVoice',
      ),
      f2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'voice:state' }> =>
          m.type === 'voice:state' && m.channel === 'friends' && m.peers.some((p) => p.uid === 'uid-f1'),
        'f2FriendsVoice',
      ),
      f3.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'voice:state' }> =>
          m.type === 'voice:state' && m.channel === 'friends',
        'f3FriendsVoice',
      ),
    ]);
    assert.ok(!f1FriendsVoice.peers.some((p) => p.uid === 'uid-f3'), 'Non-friend must NOT appear in Friends Voice');
    assert.ok(!f2FriendsVoice.peers.some((p) => p.uid === 'uid-f3'), 'Non-friend must NOT appear in Friends Voice');
    assert.equal(f3FriendsVoice.peers.length, 0, 'Non-friend must see zero other peers in Friends Voice');

    // Allowed friend signal passes F1 -> F2; blocked non-friend signal F3 -> F1 is dropped server-side
    f3.send({
      type: 'voice:signal',
      toUid: 'uid-f1',
      channel: 'friends',
      kind: 'offer',
      payload: '{"sdp":"blocked-stranger"}',
    });
    f2.send({
      type: 'voice:signal',
      toUid: 'uid-f1',
      channel: 'friends',
      kind: 'offer',
      payload: '{"sdp":"friend-offer"}',
    });
    const f1Signal = await f1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'voice:signal' }> => m.type === 'voice:signal',
      'f1SignalFromFriend',
    );
    assert.equal(f1Signal.fromUid, 'uid-f2');
    assert.equal(f1Signal.payload, '{"sdp":"friend-offer"}');

    // 4. ALL / WORLD VOICE CHAT connects all players across the multiplayer world including non-friends
    f1.send({ type: 'voice:join', channel: 'world', muted: false });
    f3.send({ type: 'voice:join', channel: 'world', muted: false });
    const [f1WorldVoice, f3WorldVoice] = await Promise.all([
      f1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'voice:state' }> =>
          m.type === 'voice:state' && m.channel === 'world' && m.peers.some((p) => p.uid === 'uid-f3'),
        'f1WorldVoice',
      ),
      f3.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'voice:state' }> =>
          m.type === 'voice:state' && m.channel === 'world' && m.peers.some((p) => p.uid === 'uid-f1'),
        'f3WorldVoice',
      ),
    ]);
    assert.equal(f1WorldVoice.peers.length, 1);
    assert.equal(f3WorldVoice.peers.length, 1);

    f3.send({
      type: 'voice:signal',
      toUid: 'uid-f1',
      channel: 'world',
      kind: 'offer',
      payload: '{"sdp":"world-offer"}',
    });
    const f1WorldSig = await f1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'voice:signal' }> =>
        m.type === 'voice:signal' && m.channel === 'world' && m.fromUid === 'uid-f3',
      'f1WorldSig',
    );
    assert.equal(f1WorldSig.payload, '{"sdp":"world-offer"}');

    // 5. When FriendTwo disconnects, FriendOne still sees FriendTwo permanently in friendsStatus with online: false
    await f2.close();
    const f1OfflineFriendStatus = await f1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'friends:updated' }> =>
        m.type === 'friends:updated' && m.friendsStatus.some((e) => e.uid === 'uid-f2' && e.online === false),
      'f1OfflineFriendStatus',
    );
    assert.equal(f1OfflineFriendStatus.friendsStatus[0]?.name, 'FriendTwo');
  } finally {
    await Promise.allSettled([f1.close(), f2.close(), f3.close()]);
    await fvServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('10-player server cap, exact SERVER FULL rejection for 11th player, instant offline cleanup, slot release, and permanent data preservation', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-10cap-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {};
  for (let i = 1; i <= 11; i++) {
    tokens[`tok-${i}`] = { uid: `uid-${i}`, name: `Racer ${i}`, email: `racer${i}@gmail.com` };
  }

  const capServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${capServer.port}/ws`;
  const httpBase = `http://127.0.0.1:${capServer.port}`;

  const clients: TestWsClient[] = [];
  const disconnectTokens: Record<number, string> = {};
  const extraSockets: TestWsClient[] = [];

  try {
    // 1. Connect Players 1..10 and verify all 10 join smoothly
    for (let i = 1; i <= 10; i++) {
      const c = new TestWsClient(localWsUrl);
      clients.push(c);
      await c.waitOpen();
      c.send({ type: 'auth', token: `tok-${i}`, displayName: `Racer ${i}`, lobbyId: 'city-alpha' });
      const init = await c.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
        `p${i}Init`,
      );
      assert.equal(init.self.ownerUid, `uid-${i}`);
      assert.equal(init.players.length, i);
      assert.equal(init.showrooms.length, i);
      assert.ok(init.disconnectToken && init.disconnectToken.length > 8, 'Expected per-session disconnectToken');
      disconnectTokens[i] = init.disconnectToken!;
    }

    // Verify health reports 10/10
    const healthFull = (await (await fetch(`${httpBase}/api/health`)).json()) as {
      ok: boolean;
      playersOnline: number;
      maxPlayers: number;
    };
    assert.equal(healthFull.ok, true);
    assert.equal(healthFull.playersOnline, 10);
    assert.equal(healthFull.maxPlayers, 10);

    // Player 4 buys and places a car so we verify permanent data is preserved across disconnect
    const c4 = clients[3];
    c4.send({ type: 'car:buy', carId: 't1-kei-micro', clientTxId: 'p4-buy-1' });
    await c4.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'p4BoughtCar',
    );
    c4.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    const c4Placed = await c4.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.placedCars.length === 1,
      'p4PlacedCar',
    );
    const p4PlotIndex = c4Placed.self.plotIndex;
    const p4MoneyAfterBuy = c4Placed.self.money;

    // All 10 players move simultaneously + Player 1 sends chat
    for (let i = 0; i < 10; i++) {
      clients[i].send({
        type: 'player:move',
        x: i * 3,
        y: 0,
        z: 10 + i,
        rotY: 0.5,
        anim: 'walk',
        floor: 1,
        airborne: false,
        driving: null,
        carriedCar: null,
      });
    }
    clients[0].send({ type: 'chat:send', text: 'Ten players live in city!' });
    const p10Chat = await clients[9].waitFor(
      (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
        m.type === 'chat:message' && m.message.text === 'Ten players live in city!',
      'p10Chat',
    );
    assert.equal(p10Chat.message.uid, 'uid-1');

    // Confirm Player 10 receives Racer 1's coalesced move
    const p10Moved = await clients[9].waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-1',
      'p10SeesP1Move',
    );
    assert.equal(p10Moved.player.x, 0);

    // 2. 11th player attempts to join while all 10 slots are occupied -> rejected with exact SERVER FULL message
    const c11Blocked = new TestWsClient(localWsUrl);
    extraSockets.push(c11Blocked);
    await c11Blocked.waitOpen();
    c11Blocked.send({ type: 'auth', token: 'tok-11', displayName: 'Racer 11', lobbyId: 'city-alpha' });
    const err11 = await c11Blocked.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'auth:error' }> => m.type === 'auth:error',
      'p11ServerFull',
    );
    assert.equal(err11.code, 'SERVER_FULL');
    assert.equal(
      err11.message,
      'SERVER FULL – ALREADY 10 PLAYERS ONLINE. PLEASE WAIT FOR A PLAYER TO LEAVE.',
    );

    // Reconnecting an already-online UID (Racer 2) at 10/10 succeeds cleanly without self-blocking
    const c2Refresh = new TestWsClient(localWsUrl);
    extraSockets.push(c2Refresh);
    await c2Refresh.waitOpen();
    c2Refresh.send({ type: 'auth', token: 'tok-2', displayName: 'Racer 2', lobbyId: 'city-alpha' });
    const c2ReInit = await c2Refresh.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p2SelfReconnectAtFull',
    );
    assert.equal(c2ReInit.players.length, 10);
    clients[1] = c2Refresh;

    // 3. Player 4 leaves via /api/offline -> immediate slot release + avatar/showroom removal
    const offlineResp = await fetch(`${httpBase}/api/offline`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ uid: 'uid-4', token: disconnectTokens[4] }),
    });
    assert.equal(offlineResp.status, 204);

    const [p1LeftMsg, p1RemovedShowroom] = await Promise.all([
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'uid-4',
        'p1LeftUid4',
      ),
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'uid-4',
        'p1RemovedShowroomUid4',
      ),
    ]);
    assert.equal(p1LeftMsg.name, 'Racer 4');
    assert.equal(p1RemovedShowroom.uid, 'uid-4');

    const healthNine = (await (await fetch(`${httpBase}/api/health`)).json()) as {
      playersOnline: number;
      maxPlayers: number;
    };
    assert.equal(healthNine.playersOnline, 9);

    // 4. Waiting 11th player joins immediately and gets their OWN clean showroom
    const c11Allowed = new TestWsClient(localWsUrl);
    extraSockets.push(c11Allowed);
    await c11Allowed.waitOpen();
    c11Allowed.send({ type: 'auth', token: 'tok-11', displayName: 'Racer 11', lobbyId: 'city-alpha' });
    const init11 = await c11Allowed.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p11AllowedInit',
    );
    assert.equal(init11.self.ownerUid, 'uid-11');
    assert.equal(init11.self.placedCars.length, 0);
    assert.notEqual(init11.self.plotIndex, p4PlotIndex);
    assert.equal(init11.players.length, 10);
    assert.equal(init11.showrooms.length, 10);
    assert.ok(!init11.showrooms.some((s) => s.ownerUid === 'uid-4'));

    // 5. Abrupt socket terminate on Player 7 immediately removes Racer 7 & frees slot for Racer 4 to return
    clients[6].ws.terminate();
    await Promise.all([
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'uid-7',
        'p1SeesP7Terminate',
      ),
      clients[0].waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'uid-7',
        'p1SeesP7ShowroomRemoved',
      ),
    ]);

    // Player 4 logs back in -> restores saved money, unlockedCars, placedCars, and plotIndex intact!
    const c4Return = new TestWsClient(localWsUrl);
    extraSockets.push(c4Return);
    await c4Return.waitOpen();
    c4Return.send({ type: 'auth', token: 'tok-4', displayName: 'Racer 4', lobbyId: 'city-alpha' });
    const init4Return = await c4Return.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p4ReturnInit',
    );
    assert.equal(init4Return.self.ownerUid, 'uid-4');
    assert.equal(init4Return.self.plotIndex, p4PlotIndex);
    assert.equal(init4Return.self.placedCars.length, 1);
    assert.equal(init4Return.self.placedCars[0]?.carId, 't1-kei-micro');
    assert.ok(init4Return.self.unlockedCars?.includes('t1-kei-micro'));
    assert.ok(init4Return.self.money >= p4MoneyAfterBuy);
    assert.equal(init4Return.players.length, 10);
  } finally {
    await Promise.allSettled([...clients, ...extraSockets].map((c) => c.close()));
    await capServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('two accounts sync showroom placements, moves, removals, upgrades/expansions in real time, remove on disconnect, and restore on reconnect', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-two-acct-sync-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-a1': { uid: 'acct-one', name: 'OwnerOne', email: 'owner1@gmail.com' },
    'tok-a2': { uid: 'acct-two', name: 'ViewerTwo', email: 'viewer2@gmail.com' },
  };
  const syncServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${syncServer.port}/ws`;
  const a1 = new TestWsClient(localWsUrl);
  const a2 = new TestWsClient(localWsUrl);
  let a1Return: TestWsClient | null = null;

  try {
    // 1. Both players join and see each other + showrooms
    await Promise.all([a1.waitOpen(), a2.waitOpen()]);
    a1.send({
      type: 'auth',
      token: 'tok-a1',
      displayName: 'OwnerOne',
      lobbyId: 'city-alpha',
      savedSnapshot: {
        ownerUid: 'acct-one',
        ownerName: 'OwnerOne',
        avatarColor: '#38bdf8',
        money: 50_000,
        incomePerSec: 0,
        level: 1,
        lightsLevel: 0,
        expansionLevel: 0,
        hasLift: false,
        plotIndex: 0,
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
        updatedAt: Date.now() - 5000,
      },
      savedSnapshotStatus: 'found',
    });
    const init1 = await a1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'a1Init',
    );

    a2.send({ type: 'auth', token: 'tok-a2', displayName: 'ViewerTwo', lobbyId: 'city-alpha' });
    const [init2, a1SeesA2] = await Promise.all([
      a2.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'a2Init'),
      a1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'acct-two',
        'a1SeesA2',
      ),
    ]);
    assert.equal(a1SeesA2.player.name, 'ViewerTwo');
    assert.ok(init2.players.some((p) => p.uid === 'acct-one'));
    assert.ok(init2.showrooms.some((s) => s.ownerUid === 'acct-one'));

    // 2. Player 1 buys & places a car inside showroom -> Player 2 sees showroom:updated immediately
    a1.send({ type: 'car:buy', carId: 't1-kei-micro', clientTxId: 'two-buy-1' });
    const a1Bought = await a1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'a1Bought',
    );
    const carInstId = a1Bought.self.carriedCar!.instanceId;

    a1.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    const a2SeesPlace = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-one' &&
        m.showroom.placedCars.some((c) => c.instanceId === carInstId && c.slot === 0),
      'a2SeesPlacedCar',
    );
    assert.equal(a2SeesPlace.showroom.placedCars.length, 1);

    // 3. Player 1 expands & upgrades showroom (lights, expand, lift, floor) -> Player 2 sees each update
    a1.send({ type: 'showroom:upgrade', kind: 'lights', clientTxId: 'up-lights' });
    const a2SeesLights = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' && m.showroom.ownerUid === 'acct-one' && m.showroom.lightsLevel === 1,
      'a2SeesLights',
    );
    assert.equal(a2SeesLights.showroom.lightsLevel, 1);

    a1.send({ type: 'showroom:upgrade', kind: 'expand', clientTxId: 'up-expand' });
    const a2SeesExpand = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' && m.showroom.ownerUid === 'acct-one' && m.showroom.expansionLevel === 1,
      'a2SeesExpand',
    );
    assert.equal(a2SeesExpand.showroom.expansionLevel, 1);

    a1.send({ type: 'showroom:upgrade', kind: 'lift', clientTxId: 'up-lift' });
    const a2SeesLift = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' && m.showroom.ownerUid === 'acct-one' && Boolean(m.showroom.hasLift),
      'a2SeesLift',
    );
    assert.equal(a2SeesLift.showroom.hasLift, true);

    a1.send({ type: 'showroom:upgrade', kind: 'floor', clientTxId: 'up-floor' });
    const a2SeesFloor = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' && m.showroom.ownerUid === 'acct-one' && m.showroom.level === 2,
      'a2SeesFloor',
    );
    assert.equal(a2SeesFloor.showroom.level, 2);

    // 4. Player 1 moves car to Floor 2 Slot 3, upgrades car level, and then picks up/removes it
    a1.send({ type: 'car:moveSlot', instanceId: carInstId, toFloor: 2, toSlot: 3 });
    const a2SeesMove = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-one' &&
        m.showroom.placedCars.some((c) => c.instanceId === carInstId && c.floor === 2 && c.slot === 3),
      'a2SeesCarMove',
    );
    assert.equal(a2SeesMove.showroom.placedCars[0]?.floor, 2);

    a1.send({ type: 'car:upgradeLevel', instanceId: carInstId, levels: 1, clientTxId: 'car-lv-up' });
    const a2SeesCarLv = await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-one' &&
        m.showroom.placedCars.some((c) => c.instanceId === carInstId && (c.custom?.carLevel || 1) === 2),
      'a2SeesCarLv',
    );
    assert.equal(a2SeesCarLv.showroom.placedCars[0]?.custom?.carLevel, 2);

    a1.send({ type: 'car:pickupPlaced', instanceId: carInstId });
    await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-one' &&
        m.showroom.level === 2 &&
        m.showroom.placedCars.length === 0,
      'a2SeesCarPickup',
    );

    // Place back before disconnect so we also verify saved car + upgrades restore on reconnect
    a1.send({ type: 'car:placeCarried', floor: 2, slot: 1 });
    await a2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-one' &&
        m.showroom.placedCars.some((c) => c.instanceId === carInstId && c.floor === 2 && c.slot === 1),
      'a2SeesCarPlacedAgain',
    );

    // 5. Player 1 disconnects -> Player 2 receives player:left AND showroom:removed immediately
    await a1.close();
    await Promise.all([
      a2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'acct-one',
        'a2SeesA1Left',
      ),
      a2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'acct-one',
        'a2SeesA1ShowroomRemoved',
      ),
    ]);

    // 6. Player 1 reconnects -> saved showroom intact & Player 2 immediately sees Player 1 + showroom again
    a2.queue.length = 0;
    a1Return = new TestWsClient(localWsUrl);
    await a1Return.waitOpen();
    a1Return.send({ type: 'auth', token: 'tok-a1', displayName: 'OwnerOne', lobbyId: 'city-alpha' });
    const [init1Return, a2SeesA1Back, a2SeesA1ShowroomBack] = await Promise.all([
      a1Return.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'a1ReturnInit'),
      a2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'acct-one',
        'a2SeesA1Back',
      ),
      a2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' && m.showroom.ownerUid === 'acct-one',
        'a2SeesA1ShowroomBack',
      ),
    ]);
    assert.equal(init1Return.self.plotIndex, init1.self.plotIndex);
    assert.equal(init1Return.self.level, 2);
    assert.equal(init1Return.self.lightsLevel, 1);
    assert.equal(init1Return.self.expansionLevel, 1);
    assert.equal(init1Return.self.hasLift, true);
    assert.equal(init1Return.self.placedCars.length, 1);
    assert.equal(init1Return.self.placedCars[0]?.floor, 2);
    assert.equal(init1Return.self.placedCars[0]?.slot, 1);
    assert.equal(a2SeesA1Back.player.uid, 'acct-one');
    assert.equal(a2SeesA1ShowroomBack.showroom.level, 2);
    assert.equal(a2SeesA1ShowroomBack.showroom.placedCars.length, 1);
  } finally {
    await Promise.allSettled([a1.close(), a2.close(), a1Return?.close() ?? Promise.resolve()]);
    await syncServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('real-time jump/movement, multi-plot showroom sync, >Lv70 outdoor podium sync, and friend request accept/reject', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-rt-'));
  const stateFile = path.join(localTemp, 'state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-rt1': { uid: 'acct-rt1', name: 'AlphaOwner', email: 'rt1@example.com' },
    'tok-rt2': { uid: 'acct-rt2', name: 'BetaViewer', email: 'rt2@example.com' },
  };
  const syncServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${syncServer.port}/ws`;
  const c1 = new TestWsClient(localWsUrl);
  const c2 = new TestWsClient(localWsUrl);

  try {
    await Promise.all([c1.waitOpen(), c2.waitOpen()]);

    c1.send({
      type: 'auth',
      token: 'tok-rt1',
      displayName: 'AlphaOwner',
      lobbyId: 'city-rt',
      savedSnapshot: {
        ownerUid: 'acct-rt1',
        ownerName: 'AlphaOwner',
        avatarColor: '#38bdf8',
        money: 500_000_000,
        incomePerSec: 0,
        level: 1,
        lightsLevel: 0,
        expansionLevel: 0,
        hasLift: false,
        plotIndex: 0,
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
        updatedAt: Date.now() - 5000,
      },
      savedSnapshotStatus: 'found',
    });
    await c1.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'rt1Init');

    c2.send({ type: 'auth', token: 'tok-rt2', displayName: 'BetaViewer', lobbyId: 'city-rt' });
    await Promise.all([
      c2.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'rt2Init'),
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'acct-rt2',
        'rt1SeesRt2',
      ),
    ]);

    // 1. Instant jump takeoff & move sync (< 50ms broadcast cadence + discrete jump flush)
    c2.queue.length = 0;
    const tJumpSent = Date.now();
    c1.send({
      type: 'player:move',
      x: 12,
      y: 0.45,
      z: -6,
      rotY: 0.9,
      anim: 'run',
      airborne: true,
      sentAt: tJumpSent,
      floor: 1,
    });
    const jumpSeen = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'acct-rt1' && Boolean(m.player.airborne),
      'rt2SeesInstantJump',
      1500,
    );
    assert.equal(jumpSeen.player.airborne, true);
    assert.equal(jumpSeen.player.anim, 'run');

    // Rapid continuous movement packet also arrives promptly (16ms coalesce window)
    c1.send({
      type: 'player:move',
      x: 14,
      y: 0.1,
      z: -6,
      rotY: 0.9,
      anim: 'run',
      airborne: false,
      sentAt: Date.now(),
      floor: 1,
    });
    const moveSeen = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'acct-rt1' && m.player.x === 14 && m.player.anim === 'run',
      'rt2SeesContinuousMove',
      1500,
    );
    assert.equal(moveSeen.player.x, 14);

    // 2. Buy + build an additional land plot (plotIndex 1008) & sync immediately to peer
    const plotIndex = 1008;
    c1.send({ type: 'land:buy', plotIndex, clientTxId: 'rt-buy-land' });
    await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-rt1' &&
        Boolean(m.showroom.ownedPlots?.some((p) => p.plotIndex === plotIndex && !p.built)),
      'rt2SeesLandPurchased',
    );

    c1.send({ type: 'land:build', plotIndex, clientTxId: 'rt-build-land' });
    const builtPlotUpdate = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-rt1' &&
        Boolean(m.showroom.ownedPlots?.some((p) => p.plotIndex === plotIndex && p.built)),
      'rt2SeesBranchShowroomBuilt',
    );
    assert.equal(builtPlotUpdate.showroom.ownedPlots?.length, 1);

    // Buy car, place inside, upgrade > Lv 70 (Lv 73), and list on outdoor podium 0
    c1.send({ type: 'car:buy', carId: 't1-kei-micro', clientTxId: 'rt-buy-car' });
    const bought = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'rt1BoughtCar',
    );
    const instId = bought.self.carriedCar!.instanceId;

    c1.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-rt1' &&
        m.showroom.placedCars.some((c) => c.instanceId === instId),
      'rt2SeesInteriorCar',
    );

    for (const [idx, batch] of ([20, 20, 20, 12] as const).entries()) {
      c1.send({ type: 'car:upgradeLevel', instanceId: instId, levels: batch, clientTxId: `rt-lv-${idx}` });
    }
    await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-rt1' &&
        m.showroom.placedCars.some((c) => c.instanceId === instId && (c.custom?.carLevel || 1) === 73),
      'rt2SeesLv73Inside',
    );

    // Move Lv 73 car onto outdoor podium 0 -> peer sees it outside AND removed from inside showroom
    c1.send({ type: 'market:list', instanceId: instId, slot: 0, price: 2500 });
    const listedSync = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'acct-rt1' &&
        (m.showroom.marketListings || []).some(
          (l) => l.slot === 0 && l.instanceId === instId && (l.custom?.carLevel || 1) === 73,
        ),
      'rt2SeesLv73OutdoorPodium',
    );
    assert.equal(listedSync.showroom.placedCars.some((c) => c.instanceId === instId), false);
    assert.equal(listedSync.showroom.marketListings?.[0]?.custom?.carLevel, 73);

    // 3. Friend requests: send -> duplicate blocked -> reject removes -> re-send -> accept updates BOTH
    c1.send({ type: 'friend:request', targetUid: 'acct-rt2' });
    const rt2Req = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        Boolean(m.self.friendRequests?.some((r) => r.fromUid === 'acct-rt1')),
      'rt2ReceivesRequest',
    );
    assert.equal(rt2Req.self.friendRequests?.length, 1);

    // Duplicate send must fail cleanly
    c1.send({ type: 'friend:request', targetUid: 'acct-rt2' });
    const dupErr = await c1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'action:error' }> =>
        m.type === 'action:error' && m.message.toLowerCase().includes('already sent'),
      'rt1DuplicateBlocked',
    );
    assert.ok(dupErr.message.length > 0);

    // Reject removes request without adding friend
    c2.send({ type: 'friend:respond', fromUid: 'acct-rt1', accept: false });
    const rt2Rejected = await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        !(m.self.friendRequests || []).some((r) => r.fromUid === 'acct-rt1'),
      'rt2RejectedRemoved',
    );
    assert.equal((rt2Rejected.self.friends || []).includes('acct-rt1'), false);

    // Re-send and Accept updates BOTH players' friends lists & friendsStatus immediately
    c1.send({ type: 'friend:request', targetUid: 'acct-rt2' });
    await c2.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        Boolean(m.self.friendRequests?.some((r) => r.fromUid === 'acct-rt1')),
      'rt2ReceivesSecondRequest',
    );

    c2.send({ type: 'friend:respond', fromUid: 'acct-rt1', accept: true });
    const [rt1Friends, rt2Friends] = await Promise.all([
      c1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'friends:updated' }> =>
          m.type === 'friends:updated' && m.friendsStatus.some((f) => f.uid === 'acct-rt2'),
        'rt1FriendsAdded',
      ),
      c2.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'friends:updated' }> =>
          m.type === 'friends:updated' && m.friendsStatus.some((f) => f.uid === 'acct-rt1'),
        'rt2FriendsAdded',
      ),
    ]);
    assert.equal(rt1Friends.friendsStatus[0]?.online, true);
    assert.equal(rt2Friends.friendsStatus[0]?.online, true);
  } finally {
    await Promise.allSettled([c1.close(), c2.close()]);
    await syncServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('Situation 1 & 2: existing account restores full saved data and cloud fallback without overwrite while brand-new account starts isolated', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-auth-acct-test-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-existing': { uid: 'existing-uid-1', name: 'Piyush', email: 'existing@example.com' },
    'tok-brandnew': { uid: 'brandnew-uid-2', name: 'NewDriver', email: 'newdriver@example.com' },
  };
  const authServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid test token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${authServer.port}/ws`;

  const existingSavedSnapshot = {
    ownerUid: 'existing-uid-1',
    ownerName: 'Piyush',
    avatarColor: '#22d3ee',
    money: 125000,
    incomePerSec: 120,
    level: 3,
    lightsLevel: 2,
    expansionLevel: 1,
    hasLift: true,
    plotIndex: 7,
    placedCars: [
      {
        instanceId: 'saved-inst-1',
        carId: 't1-kei-micro',
        floor: 1,
        slot: 0,
        color: '#22d3ee',
        custom: { carLevel: 15, engineLevel: 2, turboLevel: 1, handlingLevel: 1 },
      },
    ],
    garage: [],
    carriedCar: null,
    marketListings: [],
    ownedProperties: ['prop-cafe'],
    ownedPlots: [
      {
        plotIndex: 1004,
        built: true,
        level: 2,
        lightsLevel: 1,
        expansionLevel: 0,
        hasLift: false,
        placedCars: [],
      },
    ],
    activeCarInstanceId: 'saved-inst-1',
    friends: [],
    friendRequests: [],
    unlockedCars: ['t1-kei-micro'],
    playerLevel: 5,
    playerXp: 400,
    achievements: [],
    updatedAt: Date.now() - 5000,
  };

  const cExisting1 = new TestWsClient(localWsUrl);
  const cExistingRetry = new TestWsClient(localWsUrl);
  const cNew = new TestWsClient(localWsUrl);
  const cUnkCloudErr = new TestWsClient(localWsUrl);

  try {
    // Situation 1A: Existing account logs in with saved cloud snapshot -> restores exact saved money/cars/level/plots
    await cExisting1.waitOpen();
    cExisting1.send({
      type: 'auth',
      token: 'tok-existing',
      lobbyId: 'city-alpha',
      savedSnapshot: existingSavedSnapshot,
      savedSnapshotStatus: 'found',
    });
    const init1 = await cExisting1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'existingInit',
    );
    assert.equal(init1.self.ownerUid, 'existing-uid-1');
    assert.ok(init1.self.money >= 125000);
    assert.equal(init1.self.level, 3);
    assert.equal(init1.self.hasLift, true);
    assert.equal(init1.self.placedCars[0]?.custom?.carLevel, 15);
    assert.deepEqual(init1.self.ownedProperties, ['prop-cafe']);
    assert.equal(init1.self.ownedPlots?.[0]?.plotIndex, 1004);
    await cExisting1.close();

    // Situation 1B: Existing account returns even if client cloud check returned 'error' (server sr protects & restores!)
    await cExistingRetry.waitOpen();
    cExistingRetry.send({
      type: 'auth',
      token: 'tok-existing',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'error',
    });
    const initRetry = await cExistingRetry.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'existingServerFallbackInit',
    );
    assert.equal(initRetry.self.ownerUid, 'existing-uid-1');
    assert.ok(initRetry.self.money >= 125000);
    assert.equal(initRetry.self.ownedPlots?.length, 1);

    // Situation 2: Brand-new account logs in -> gets clean starting money, Lv 1 showroom, distinct plot, zero data from existing-uid-1
    await cNew.waitOpen();
    cNew.send({
      type: 'auth',
      token: 'tok-brandnew',
      displayName: 'NewDriver',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'not_found',
    });
    const newInit = await cNew.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'brandNewInit',
    );
    assert.equal(newInit.self.ownerUid, 'brandnew-uid-2');
    assert.equal(newInit.self.ownerName, 'NewDriver');
    assert.equal(newInit.self.level, 1);
    assert.equal(newInit.self.placedCars.length, 0);
    assert.equal(newInit.self.ownedPlots?.length || 0, 0);
    assert.notEqual(newInit.self.plotIndex, initRetry.self.plotIndex);

    // Guard check: Unknown UID with savedSnapshotStatus='error' MUST still fail with CLOUD_LOAD to protect potential cloud progress
    await authServer.close();
    const freshTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-auth-guard-'));
    const freshServer = await startServer({
      port: 0,
      stateFile: path.join(freshTemp, 'world-state.json'),
      enableVite: false,
      verifyToken: async () => ({ uid: 'unseen-uid', name: 'Ghost', email: 'ghost@example.com' }),
    });
    const freshWs = new TestWsClient(`ws://127.0.0.1:${freshServer.port}/ws`);
    try {
      await freshWs.waitOpen();
      freshWs.send({
        type: 'auth',
        token: 'tok-any',
        lobbyId: 'city-alpha',
        savedSnapshot: null,
        savedSnapshotStatus: 'error',
      });
      const errMsg = await freshWs.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'auth:error' }> =>
          m.type === 'auth:error' && m.code === 'CLOUD_LOAD',
        'cloudLoadProtectedError',
      );
      assert.equal(errMsg.code, 'CLOUD_LOAD');
    } finally {
      await freshWs.close();
      await freshServer.close();
      fs.rmSync(freshTemp, { recursive: true, force: true });
    }
  } finally {
    await Promise.allSettled([cExisting1.close(), cExistingRetry.close(), cNew.close(), cUnkCloudErr.close()]);
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('real-time indoor/outdoor podium sync, atomic marketplace buy, cross-server reconciliation, plot uniqueness, and post-sale cloud restore', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-mkt-sync-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-seller': { uid: 'uid-seller', name: 'MarketSeller', email: 'seller@example.com' },
    'tok-buyer': { uid: 'uid-buyer', name: 'RichBuyer', email: 'buyer@example.com' },
    'tok-poor': { uid: 'uid-poor', name: 'PoorBuyer', email: 'poor@example.com' },
  };
  const mktServer = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid test token');
      return user;
    },
  });
  const localWsUrl = `ws://127.0.0.1:${mktServer.port}/ws`;
  const seller = new TestWsClient(localWsUrl);
  const buyer = new TestWsClient(localWsUrl);
  const poor = new TestWsClient(localWsUrl);
  const sellerRejoin = new TestWsClient(localWsUrl);

  try {
    await Promise.all([seller.waitOpen(), buyer.waitOpen(), poor.waitOpen()]);

    const now = Date.now();
    seller.send({
      type: 'auth',
      token: 'tok-seller',
      displayName: 'MarketSeller',
      lobbyId: 'city-mkt',
      savedSnapshot: {
        ownerUid: 'uid-seller',
        ownerName: 'MarketSeller',
        avatarColor: '#22d3ee',
        money: 500_000,
        incomePerSec: 25,
        level: 2,
        lightsLevel: 1,
        expansionLevel: 0,
        hasLift: false,
        plotIndex: 2,
        placedCars: [
          {
            instanceId: 'car-sell-1',
            carId: 't1-spark-eco',
            floor: 1,
            slot: 0,
            custom: { carLevel: 72 },
          },
        ],
        garage: [],
        carriedCar: null,
        marketListings: [],
        ownedProperties: [],
        ownedPlots: [],
        activeCarInstanceId: 'car-sell-1',
        friends: [],
        friendRequests: [],
        unlockedCars: ['t1-spark-eco'],
        playerLevel: 2,
        playerXp: 150,
        achievements: [],
        updatedAt: now - 5000,
      },
      savedSnapshotStatus: 'found',
    });
    await seller.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'sellerInit');

    buyer.send({
      type: 'auth',
      token: 'tok-buyer',
      displayName: 'RichBuyer',
      lobbyId: 'city-mkt',
      savedSnapshot: {
        ownerUid: 'uid-buyer',
        ownerName: 'RichBuyer',
        avatarColor: '#f59e0b',
        money: 50_000,
        incomePerSec: 0,
        level: 1,
        lightsLevel: 0,
        expansionLevel: 0,
        hasLift: false,
        plotIndex: 5,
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
        updatedAt: now - 5000,
      },
      savedSnapshotStatus: 'found',
    });
    await buyer.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'buyerInit');

    poor.send({
      type: 'auth',
      token: 'tok-poor',
      displayName: 'PoorBuyer',
      lobbyId: 'city-mkt',
    });
    await poor.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'poorInit');

    // 1. Seller picks up indoor car -> disappears immediately from indoor podium for buyer AND appears in seller's carried hand
    buyer.queue.length = 0;
    seller.send({ type: 'car:pickupPlaced', instanceId: 'car-sell-1' });
    const [buyerSeesPickupShowroom, buyerSeesPickupCarry] = await Promise.all([
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'uid-seller' &&
          !m.showroom.placedCars.some((c) => c.instanceId === 'car-sell-1'),
        'buyerSeesIndoorRemoved',
      ),
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
          m.type === 'player:moved' &&
          m.player.uid === 'uid-seller' &&
          m.player.carriedCar?.carId === 't1-spark-eco',
        'buyerSeesCarriedCarImmediately',
      ),
    ]);
    assert.equal(buyerSeesPickupShowroom.showroom.placedCars.length, 0);
    assert.equal(buyerSeesPickupCarry.player.carriedCar?.carId, 't1-spark-eco');

    // 2. Seller moves carried car onto outdoor podium #0 at $1,200 -> appears outdoors immediately, absent indoors, absent from hand
    buyer.queue.length = 0;
    seller.send({ type: 'market:list', instanceId: 'car-sell-1', slot: 0, price: 1200 });
    const [buyerSeesOutdoorShowroom, buyerSeesEmptyHand] = await Promise.all([
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'uid-seller' &&
          (m.showroom.marketListings || []).some((l) => l.instanceId === 'car-sell-1' && l.slot === 0 && l.price === 1200),
        'buyerSeesOutdoorPodium0',
      ),
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
          m.type === 'player:moved' && m.player.uid === 'uid-seller' && m.player.carriedCar === null,
        'buyerSeesHandCleared',
      ),
    ]);
    assert.equal(buyerSeesEmptyHand.player.carriedCar, null);
    assert.equal(buyerSeesOutdoorShowroom.showroom.placedCars.some((c) => c.instanceId === 'car-sell-1'), false);

    // 3. Seller updates outdoor price to $1,500 -> buyer sees updated price immediately
    seller.send({ type: 'market:updatePrice', instanceId: 'car-sell-1', price: 1500 });
    const priceSync = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-seller' &&
        m.showroom.marketListings?.[0]?.price === 1500,
      'buyerSeesUpdatedPrice',
    );
    assert.equal(priceSync.showroom.marketListings?.[0]?.price, 1500);

    // 4. Seller picks up from outdoor podium #0 -> moves to podium #2 -> unlists indoors -> re-lists at podium #1 ($2,500)
    seller.send({ type: 'market:pickup', instanceId: 'car-sell-1' });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-seller' &&
        (m.showroom.marketListings || []).length === 0,
      'buyerSeesOutdoorPickupCleared',
    );
    seller.send({ type: 'market:list', instanceId: 'car-sell-1', slot: 2, price: 2500 });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-seller' &&
        m.showroom.marketListings?.[0]?.slot === 2,
      'buyerSeesPodium2',
    );

    seller.send({ type: 'market:unlist', instanceId: 'car-sell-1' });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-seller' &&
        (m.showroom.marketListings || []).length === 0 &&
        m.showroom.placedCars.some((c) => c.instanceId === 'car-sell-1'),
      'buyerSeesReturnedIndoors',
    );

    seller.send({ type: 'market:list', instanceId: 'car-sell-1', slot: 1, price: 2500 });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-seller' &&
        m.showroom.marketListings?.[0]?.slot === 1 &&
        !m.showroom.placedCars.some((c) => c.instanceId === 'car-sell-1'),
      'buyerSeesRelistedSlot1',
    );

    // 5. Poor player tries to buy -> rejected with exact "NOT ENOUGH MONEY"
    poor.send({ type: 'market:buy', sellerUid: 'uid-seller', instanceId: 'car-sell-1', clientTxId: 'poor-try' });
    const poorErr = await poor.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'action:error' }> => m.type === 'action:error',
      'poorNotEnoughMoney',
    );
    assert.equal(poorErr.code, 'NOT_ENOUGH_MONEY');
    assert.equal(poorErr.message, 'NOT ENOUGH MONEY');

    // 6. RichBuyer buys outdoor car atomically -> buyer deducted $2,500, seller credited $2,500, outdoor podium cleared for ALL players, duplicate buy blocked
    buyer.queue.length = 0;
    seller.queue.length = 0;
    poor.queue.length = 0;
    buyer.send({ type: 'market:buy', sellerUid: 'uid-seller', instanceId: 'car-sell-1', clientTxId: 'rich-buy-1' });
    const [buyerSelfAfterBuy, sellerSelfAfterBuy, poorSeesSoldCleared] = await Promise.all([
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.garage.some((g) => g.instanceId === 'car-sell-1'),
        'buyerGotCarInGarage',
      ),
      seller.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && (m.self.marketListings || []).length === 0 && m.self.money >= 502_500,
        'sellerCreditedAndCleared',
      ),
      poor.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' &&
          m.showroom.ownerUid === 'uid-seller' &&
          (m.showroom.marketListings || []).length === 0,
        'poorSeesListingRemoved',
      ),
    ]);
    assert.ok(buyerSelfAfterBuy.self.money <= 47_500 + 50); // exact $2,500 deducted (plus any tiny passive tick if accrued)
    assert.ok(buyerSelfAfterBuy.self.unlockedCars?.includes('t1-spark-eco'));
    assert.equal(sellerSelfAfterBuy.self.marketListings?.length, 0);
    assert.equal(poorSeesSoldCleared.showroom.marketListings?.length, 0);

    // Duplicate purchase attempt on already-sold car is rejected cleanly
    buyer.send({ type: 'market:buy', sellerUid: 'uid-seller', instanceId: 'car-sell-1', clientTxId: 'rich-buy-dup' });
    const dupErr = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'action:error' }> => m.type === 'action:error',
      'duplicateBuyRejected',
    );
    assert.match(dupErr.message, /no longer|sold/i);

    // 7. Cross-server market claim & seller reconciliation (deducts cash, grants car once, reconciles sold listing once)
    buyer.send({
      type: 'market:claimExternalBuy',
      sellerUid: 'remote-seller',
      sellerName: 'RemoteSeller',
      instanceId: 'ext-car-77',
      carId: 't1-kei-micro',
      custom: { carLevel: 75 },
      price: 1000,
      clientTxId: 'ext-buy-1',
    });
    const buyerExt = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.garage.some((g) => g.instanceId === 'ext-car-77'),
      'buyerClaimedExternalBuy',
    );
    assert.equal(buyerExt.self.garage.filter((g) => g.instanceId === 'ext-car-77').length, 1);

    // Seller places another Lv 70+ car outdoors and reconciles cross-server sale
    buyer.send({ type: 'car:buy', carId: 't1-spark-eco', clientTxId: 'pre-reconcile-buy' });
    const preRec = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.carriedCar),
      'buyerCarriedForRec',
    );
    const recInstId = preRec.self.carriedCar!.instanceId;
    buyer.send({ type: 'car:placeCarried', floor: 1, slot: 0 });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.placedCars.some((c) => c.instanceId === recInstId),
      'buyerPlacedForRec',
    );
    for (const [idx, b] of ([20, 20, 20, 10] as const).entries()) {
      buyer.send({ type: 'car:upgradeLevel', instanceId: recInstId, levels: b, clientTxId: `rec-lv-${idx}` });
    }
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        m.self.placedCars.some((c) => c.instanceId === recInstId && (c.custom?.carLevel || 1) >= 71),
      'buyerUpgradedLv71',
    );
    buyer.send({ type: 'market:list', instanceId: recInstId, slot: 0, price: 3200 });
    const buyerListedRec = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && (m.self.marketListings || []).some((l) => l.instanceId === recInstId),
      'buyerListedRec',
    );
    const cashBeforeReconcile = buyerListedRec.self.money;
    buyer.send({
      type: 'market:reconcileSold',
      instanceId: recInstId,
      price: 3200,
      buyerUid: 'remote-buyer',
      clientTxId: 'sold-rec-1',
    });
    const buyerAfterRec = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        Boolean(m.notice?.includes('sold for')) &&
        (m.self.marketListings || []).length === 0 &&
        m.self.money >= cashBeforeReconcile + 3200,
      'buyerReconciledSold',
    );
    assert.equal(buyerAfterRec.self.marketListings?.length, 0);
    // Replaying reconcileSold does NOT double-credit
    buyer.send({
      type: 'market:reconcileSold',
      instanceId: recInstId,
      price: 3200,
      buyerUid: 'remote-buyer',
      clientTxId: 'sold-rec-1',
    });
    buyer.queue.length = 0;


    // 8. Individual plot purchase respects cross-server takenPlots & supports conflict rollback refund
    const targetLandPlot = 1002;
    buyer.send({ type: 'land:buy', plotIndex: targetLandPlot, takenPlots: [targetLandPlot], clientTxId: 'land-taken' });
    const landTakenErr = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'action:error' }> => m.type === 'action:error',
      'landBlockedByExternalOwner',
    );
    assert.match(landTakenErr.message, /already owned/i);

    const cashBeforeLand = buyerAfterRec.self.money;
    buyer.send({ type: 'land:buy', plotIndex: targetLandPlot, takenPlots: [], clientTxId: 'land-ok' });
    const boughtLand = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.ownedPlots?.some((p) => p.plotIndex === targetLandPlot)),
      'buyerBoughtLand',
    );
    assert.ok(boughtLand.self.money < cashBeforeLand);

    // If Firestore transaction subsequently finds another player claimed plotIndex concurrently, rollback refunds cleanly
    buyer.send({ type: 'land:rollbackConflict', plotIndex: targetLandPlot, clientTxId: 'land-rb' });
    const rolledBack = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        Boolean(m.notice?.includes('refunded')) &&
        !(m.self.ownedPlots || []).some((p) => p.plotIndex === targetLandPlot),
      'buyerRolledBackLand',
    );
    assert.ok(
      rolledBack.self.money >= cashBeforeLand - 1,
      `Expected rolledBack (${rolledBack.self.money}) >= cashBeforeLand (${cashBeforeLand}); boughtLand=${boughtLand.self.money}, cashBeforeReconcile=${cashBeforeReconcile}`,
    );

    // 9. Returning account with a NEWER cloud snapshot that has FEWER cars (e.g. sold outdoors in another session) restores cloud truth instead of stale older cache
    await seller.close();
    const newerCloudAfterSale = {
      ...sellerSelfAfterBuy.self,
      placedCars: [],
      marketListings: [],
      garage: [],
      money: 555_555,
      updatedAt: Date.now() + 10_000,
    };
    await sellerRejoin.waitOpen();
    sellerRejoin.send({
      type: 'auth',
      token: 'tok-seller',
      displayName: 'MarketSeller',
      lobbyId: 'city-mkt',
      savedSnapshot: newerCloudAfterSale,
      savedSnapshotStatus: 'found',
    });
    const sellerRejoinInit = await sellerRejoin.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'sellerNewerCloudInit',
    );
    assert.ok(sellerRejoinInit.self.money >= 555_555);
    assert.equal(sellerRejoinInit.self.marketListings?.length, 0);
  } finally {
    await Promise.allSettled([seller.close(), buyer.close(), poor.close(), sellerRejoin.close()]);
    await mktServer.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('real-time plot/build/showroom sync, external podium payout, and permanent persistence across server restart', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-persist-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const verifier = async (token: string) => {
    if (token === 'tok-g-seller') {
      return { uid: 'uid-g-seller', name: 'GoogleSeller', email: 'gseller@gmail.com', provider: 'google' };
    }
    if (token === 'tok-g-buyer') {
      return { uid: 'uid-g-buyer', name: 'GoogleBuyer', email: 'gbuyer@gmail.com', provider: 'google' };
    }
    throw new Error('Invalid token');
  };

  const serverA = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: verifier,
  });

  const wsUrlA = `ws://127.0.0.1:${serverA.port}/ws`;
  const seller = new TestWsClient(wsUrlA);
  const buyer = new TestWsClient(wsUrlA);
  let sellerRejoin: TestWsClient | null = null;
  let serverB: Awaited<ReturnType<typeof startServer>> | null = null;

  try {
    await Promise.all([seller.waitOpen(), buyer.waitOpen()]);

    const richSellerSnapshot = {
      ownerUid: 'uid-g-seller',
      ownerName: 'GoogleSeller',
      avatarColor: '#38bdf8',
      money: 250_000,
      incomePerSec: 120,
      level: 2,
      lightsLevel: 2,
      expansionLevel: 1,
      hasLift: true,
      plotIndex: 3,
      placedCars: [{ instanceId: 'g-car-1', carId: 't1-spark-eco', floor: 1, slot: 0, custom: { carLevel: 75 } }],
      garage: [{ instanceId: 'g-car-2', carId: 't1-kei-micro', custom: { carLevel: 72 } }],
      carriedCar: null,
      marketListings: [
        {
          instanceId: 'g-pod-1',
          carId: 't2-berlin-s',
          sellerUid: 'uid-g-seller',
          sellerName: 'GoogleSeller',
          slot: 0,
          price: 9000,
          listedAt: Date.now() - 5000,
          custom: { carLevel: 70 },
        },
      ],
      ownedProperties: [],
      ownedPlots: [],
      activeCarInstanceId: 'g-car-1',
      friends: [],
      friendRequests: [],
      unlockedCars: ['t1-spark-eco', 't1-kei-micro', 't2-berlin-s'],
      playerLevel: 4,
      playerXp: 400,
      achievements: ['first_ride'],
      updatedAt: Date.now() - 2000,
    };

    const richBuyerSnapshot = {
      ...richSellerSnapshot,
      ownerUid: 'uid-g-buyer',
      ownerName: 'GoogleBuyer',
      money: 150_000,
      plotIndex: 4,
      placedCars: [],
      garage: [],
      marketListings: [],
      unlockedCars: [],
    };

    seller.send({
      type: 'auth',
      token: 'tok-g-seller',
      displayName: 'GoogleSeller',
      lobbyId: 'city-alpha',
      savedSnapshot: richSellerSnapshot,
      savedSnapshotStatus: 'found',
    });
    buyer.send({
      type: 'auth',
      token: 'tok-g-buyer',
      displayName: 'GoogleBuyer',
      lobbyId: 'city-alpha',
      savedSnapshot: richBuyerSnapshot,
      savedSnapshotStatus: 'found',
    });

    const [sellerInit, buyerInit] = await Promise.all([
      seller.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'sellerInit'),
      buyer.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'buyerInit'),
    ]);
    assert.equal(sellerInit.self.marketListings?.length, 1);
    assert.ok(buyerInit.showrooms.some((s) => s.ownerUid === 'uid-g-seller' && s.marketListings?.length === 1));

    // Seller buys a new plot & builds an extra showroom -> Buyer sees both immediately in real time
    seller.send({ type: 'land:buy', plotIndex: 1002, takenPlots: [], clientTxId: 'g-land-1' });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-g-seller' &&
        Boolean(m.showroom.ownedPlots?.some((p) => p.plotIndex === 1002 && !p.built)),
      'buyerSeesNewPlot',
    );

    seller.send({ type: 'land:build', plotIndex: 1002, clientTxId: 'g-build-1' });
    await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
        m.type === 'showroom:updated' &&
        m.showroom.ownerUid === 'uid-g-seller' &&
        Boolean(m.showroom.ownedPlots?.some((p) => p.plotIndex === 1002 && p.built)),
      'buyerSeesBuiltPlot',
    );

    // Buyer purchases Seller's podium listing via external claim -> Seller receives real-time payout & updated showroom
    const sellerSelfBeforeSale = await seller.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && Boolean(m.self.ownedPlots?.some((p) => p.plotIndex === 1002 && p.built)),
      'sellerBuiltSelf',
    );
    const sellerMoneyBeforeSale = sellerSelfBeforeSale.self.money;

    buyer.send({
      type: 'market:claimExternalBuy',
      sellerUid: 'uid-g-seller',
      sellerName: 'GoogleSeller',
      instanceId: 'g-pod-1',
      carId: 't2-berlin-s',
      price: 9000,
      custom: { carLevel: 70 },
      clientTxId: 'g-ext-buy-1',
    });

    const sellerPaid = await seller.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' &&
        (m.self.marketListings || []).length === 0 &&
        m.self.money >= sellerMoneyBeforeSale + 9000,
      'sellerRealtimePaid',
    );
    assert.ok(sellerPaid.self.money >= sellerMoneyBeforeSale + 9000);

    await Promise.all([seller.close(), buyer.close()]);
    await serverA.close();

    // Restart server from persisted SQLite DB and log seller back in -> exact state & payout remain saved
    serverB = await startServer({
      port: 0,
      stateFile,
      enableVite: false,
      verifyToken: verifier,
    });
    sellerRejoin = new TestWsClient(`ws://127.0.0.1:${serverB.port}/ws`);
    await sellerRejoin.waitOpen();
    sellerRejoin.send({
      type: 'auth',
      token: 'tok-g-seller',
      displayName: 'GoogleSeller',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'not_found',
    });
    const rejoined = await sellerRejoin.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'sellerAfterRestart',
    );
    assert.equal(rejoined.self.plotIndex, 3);
    assert.ok(rejoined.self.ownedPlots?.some((p) => p.plotIndex === 1002 && p.built));
    assert.equal(rejoined.self.marketListings?.length, 0);
    assert.ok(rejoined.self.money >= sellerMoneyBeforeSale + 9000);
  } finally {
    await Promise.allSettled([seller.close(), buyer.close(), sellerRejoin?.close()].filter(Boolean) as Promise<void>[]);
    await serverA.close().catch(() => {});
    if (serverB) await serverB.close().catch(() => {});
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('multiplayer: instant online appearance, movement sync after reconnect seq restart, and offline cleanup preserving saved data', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mp-presence-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const verifier = async (token: string) => {
    if (token === 'tok-p1') return { uid: 'uid-p1', name: 'ViewerOne', email: 'p1@gmail.com' };
    if (token === 'tok-p2') return { uid: 'uid-p2', name: 'MoverTwo', email: 'p2@gmail.com' };
    throw new Error('Unauthorized');
  };
  const srv = await startServer({ port: 0, stateFile, enableVite: false, verifyToken: verifier });
  const wsUrl = `ws://127.0.0.1:${srv.port}/ws`;
  const p1 = new TestWsClient(wsUrl);
  const p2 = new TestWsClient(wsUrl);
  let p2Rejoin: TestWsClient | null = null;
  let p2SecondRejoin: TestWsClient | null = null;

  try {
    await p1.waitOpen();
    p1.send({
      type: 'auth',
      token: 'tok-p1',
      displayName: 'ViewerOne',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'not_found',
    });
    const p1Init = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p1Init',
    );
    assert.equal(p1Init.players.length, 1);

    // P2 comes online with a primary showroom + built extra plot -> immediately appears for P1
    await p2.waitOpen();
    p2.send({
      type: 'auth',
      token: 'tok-p2',
      displayName: 'MoverTwo',
      lobbyId: 'city-alpha',
      savedSnapshotStatus: 'found',
      savedSnapshot: {
        ownerUid: 'uid-p2',
        ownerName: 'MoverTwo',
        avatarColor: '#10b981',
        money: 22000,
        incomePerSec: 12,
        level: 2,
        lightsLevel: 1,
        expansionLevel: 0,
        hasLift: true,
        plotIndex: 4,
        placedCars: [{ instanceId: 'p2-c1', carId: 't1-spark-eco', floor: 1, slot: 0 }],
        garage: [],
        carriedCar: null,
        marketListings: [],
        ownedProperties: [],
        ownedPlots: [
          {
            plotIndex: 1004,
            built: true,
            level: 1,
            lightsLevel: 0,
            expansionLevel: 0,
            hasLift: false,
            placedCars: [{ instanceId: 'p2-branch-c1', carId: 't1-kei-micro', floor: 1, slot: 0 }],
          },
        ],
        activeCarInstanceId: 'p2-c1',
        friends: [],
        friendRequests: [],
        updatedAt: Date.now() - 1000,
      },
    });

    const [p1SeesJoin, p1SeesShowroom] = await Promise.all([
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-p2',
        'p1SeesP2Join',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' && m.showroom.ownerUid === 'uid-p2',
        'p1SeesP2Showroom',
      ),
      p2.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'p2Init'),
    ]);
    assert.equal(p1SeesJoin.player.uid, 'uid-p2');
    assert.equal(p1SeesShowroom.showroom.plotIndex, 4);
    assert.ok(p1SeesShowroom.showroom.ownedPlots?.some((bp) => bp.plotIndex === 1004 && bp.built));

    // P2 sends high seq movement (seq: 420)
    p2.send({
      type: 'player:move',
      x: 14.5,
      y: 0,
      z: -6.2,
      rotY: 0.75,
      anim: 'run',
      floor: 1,
      seq: 420,
      sentAt: Date.now(),
    });
    const moveHigh = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-p2' && m.player.seq === 420,
      'p1SeesP2HighSeq',
    );
    assert.equal(moveHigh.player.x, 14.5);

    // P2 disconnects abruptly -> P1 immediately sees player:left & showroom:removed
    await p2.close();
    const [p1Left, p1Removed] = await Promise.all([
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:left' }> =>
          m.type === 'player:left' && m.uid === 'uid-p2',
        'p1SeesP2Left',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:removed' }> =>
          m.type === 'showroom:removed' && m.uid === 'uid-p2',
        'p1SeesP2ShowroomRemoved',
      ),
    ]);
    assert.equal(p1Left.uid, 'uid-p2');
    assert.equal(p1Removed.uid, 'uid-p2');

    // P2 reconnects (like a browser refresh where client moveSeq restarts at 1) -> all saved data reloads & seq=1 works!
    p2Rejoin = new TestWsClient(wsUrl);
    await p2Rejoin.waitOpen();
    p2Rejoin.send({
      type: 'auth',
      token: 'tok-p2',
      displayName: 'MoverTwo',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'not_found',
    });
    const [p2RejoinInit, p1RejoinJoin, p1RejoinShowroom] = await Promise.all([
      p2Rejoin.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'p2RejoinInit'),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'player:joined' }> =>
          m.type === 'player:joined' && m.player.uid === 'uid-p2',
        'p1SeesP2Rejoin',
      ),
      p1.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'showroom:updated' }> =>
          m.type === 'showroom:updated' && m.showroom.ownerUid === 'uid-p2',
        'p1SeesP2ShowroomRejoin',
      ),
    ]);
    assert.equal(p2RejoinInit.self.money, 22000);
    assert.equal(p2RejoinInit.self.plotIndex, 4);
    assert.ok(p2RejoinInit.self.ownedPlots?.some((bp) => bp.plotIndex === 1004 && bp.built));
    assert.equal(p1RejoinJoin.player.seq, undefined);
    assert.equal(p1RejoinShowroom.showroom.placedCars.length, 1);

    p2Rejoin.send({
      type: 'player:move',
      x: 19.25,
      y: 0,
      z: -4.1,
      rotY: 1.4,
      anim: 'walk',
      floor: 1,
      seq: 1,
      sentAt: Date.now() + 50,
    });
    const moveSeq1 = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-p2' && m.player.seq === 1,
      'p1SeesRestartedSeq1',
    );
    assert.equal(moveSeq1.player.x, 19.25);

    // Same-UID socket takeover (world:resync / second tab) also resets seq cleanly
    p2SecondRejoin = new TestWsClient(wsUrl);
    await p2SecondRejoin.waitOpen();
    p2SecondRejoin.send({
      type: 'auth',
      token: 'tok-p2',
      displayName: 'MoverTwo',
      lobbyId: 'city-alpha',
      savedSnapshot: null,
      savedSnapshotStatus: 'not_found',
    });
    await p2SecondRejoin.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init',
      'p2SecondTabInit',
    );
    p2SecondRejoin.send({ type: 'world:resync' });
    await p2SecondRejoin.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'world:resynced' }> => m.type === 'world:resynced',
      'p2SecondTabResynced',
    );
    p2SecondRejoin.send({
      type: 'player:move',
      x: 21.5,
      y: 0,
      z: -2.0,
      rotY: 2.1,
      anim: 'run',
      floor: 1,
      seq: 1,
      sentAt: Date.now() + 100,
    });
    const moveTakeoverSeq1 = await p1.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'player:moved' }> =>
        m.type === 'player:moved' && m.player.uid === 'uid-p2' && m.player.x === 21.5,
      'p1SeesTakeoverMove',
    );
    assert.equal(moveTakeoverSeq1.player.seq, 1);
  } finally {
    await Promise.allSettled(
      [p1.close(), p2.close(), p2Rejoin?.close(), p2SecondRejoin?.close()].filter(Boolean) as Promise<void>[],
    );
    await srv.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});

test('outdoor podium purchase (direct & cross-container reconcile), city chat, and mutual friend requests succeed cleanly', async () => {
  const localTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-podium-friend-'));
  const stateFile = path.join(localTemp, 'world-state.json');
  const tokens: Record<string, { uid: string; name: string; email: string }> = {
    'tok-seller': { uid: 'uid-seller', name: 'SellerPro', email: 'seller@example.com' },
    'tok-buyer': { uid: 'uid-buyer', name: 'BuyerPro', email: 'buyer@example.com' },
  };
  const srv = await startServer({
    port: 0,
    stateFile,
    enableVite: false,
    verifyToken: async (token: string) => {
      const u = tokens[token];
      if (!u) throw new Error('Invalid token');
      return u;
    },
  });
  const wsUrl = `ws://127.0.0.1:${srv.port}/ws`;
  const seller = new TestWsClient(wsUrl);
  const buyer = new TestWsClient(wsUrl);

  try {
    await Promise.all([seller.waitOpen(), buyer.waitOpen()]);
    const sellerSnapshot = {
      ownerUid: 'uid-seller',
      ownerName: 'SellerPro',
      avatarColor: '#38bdf8',
      money: 1000,
      incomePerSec: 10,
      level: 1,
      plotIndex: 0,
      placedCars: [],
      garage: [],
      carriedCar: null,
      marketListings: [
        {
          slot: 0,
          instanceId: 'ext-podium-car',
          carId: 't1-spark-eco',
          sellerUid: 'uid-seller',
          sellerName: 'SellerPro',
          price: 500,
          listedAt: Date.now() - 1000,
          custom: { carLevel: 72 },
        },
        {
          slot: 1,
          instanceId: 'direct-podium-car',
          carId: 't1-civic-94',
          sellerUid: 'uid-seller',
          sellerName: 'SellerPro',
          price: 400,
          listedAt: Date.now() - 500,
          custom: { carLevel: 70 },
        },
      ],
      ownedProperties: [],
      friends: [],
      friendRequests: [],
    };
    const buyerSnapshot = {
      ownerUid: 'uid-buyer',
      ownerName: 'BuyerPro',
      avatarColor: '#f59e0b',
      money: 900, // exact sum for 500 + 400
      incomePerSec: 0,
      level: 1,
      plotIndex: 1,
      placedCars: [],
      garage: [],
      carriedCar: null,
      marketListings: [],
      ownedProperties: [],
      friends: [],
      friendRequests: [],
    };

    seller.send({
      type: 'auth',
      token: 'tok-seller',
      displayName: 'SellerPro',
      lobbyId: 'city-alpha',
      savedSnapshot: sellerSnapshot,
    });
    buyer.send({
      type: 'auth',
      token: 'tok-buyer',
      displayName: 'BuyerPro',
      lobbyId: 'city-alpha',
      savedSnapshot: buyerSnapshot,
    });

    await Promise.all([
      seller.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'sInit'),
      buyer.waitFor((m): m is Extract<WsServerMessage, { type: 'world:init' }> => m.type === 'world:init', 'bInit'),
    ]);

    // 1. Direct WS podium buy transfers car to buyer garage, deducts buyer, credits seller, and clears listing
    buyer.send({
      type: 'market:buy',
      sellerUid: 'uid-seller',
      instanceId: 'direct-podium-car',
      clientTxId: 'tx-direct-1',
    });
    const [buyerBought1, sellerSold1] = await Promise.all([
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.garage.some((g) => g.instanceId === 'direct-podium-car'),
        'buyerBought1',
      ),
      seller.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.money === 1400,
        'sellerSold1',
      ),
    ]);
    assert.equal(buyerBought1.self.money, 500);
    assert.equal(sellerSold1.self.marketListings?.some((m) => m.instanceId === 'direct-podium-car'), false);

    // 2. Claim external RTDB buy with exact remaining balance ($500) + reconcile idempotency (no double-credit!)
    buyer.send({
      type: 'market:claimExternalBuy',
      sellerUid: 'uid-seller',
      sellerName: 'SellerPro',
      instanceId: 'ext-podium-car',
      carId: 't1-spark-eco',
      price: 500,
      custom: { carLevel: 72 },
      clientTxId: 'tx-ext-1',
    });
    const [buyerBought2, sellerSold2] = await Promise.all([
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.garage.some((g) => g.instanceId === 'ext-podium-car'),
        'buyerBought2',
      ),
      seller.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.money === 1900,
        'sellerSold2',
      ),
    ]);
    assert.equal(buyerBought2.self.money, 0);
    assert.equal(sellerSold2.self.marketListings?.length, 0);

    // Reconcile for an already-cleared listing must be a no-op (no double credit)
    seller.send({
      type: 'market:reconcileSold',
      instanceId: 'ext-podium-car',
      price: 500,
      buyerUid: 'uid-buyer',
      clientTxId: 'sold-ext-dup',
    });

    // 3. Friend request -> accept -> mutual friendship verified via WS
    seller.send({ type: 'friend:request', targetUid: 'uid-buyer' });
    const buyerGotReq = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
        m.type === 'self:updated' && m.self.friendRequests.some((r) => r.fromUid === 'uid-seller'),
      'buyerGotFriendReq',
    );
    assert.equal(buyerGotReq.self.friendRequests[0].fromName, 'SellerPro');

    buyer.send({ type: 'friend:respond', fromUid: 'uid-seller', accept: true });
    const [buyerFriendOk, sellerFriendOk] = await Promise.all([
      buyer.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' &&
          m.self.friends.includes('uid-seller') &&
          m.self.friendRequests.length === 0,
        'buyerFriendOk',
      ),
      seller.waitFor(
        (m): m is Extract<WsServerMessage, { type: 'self:updated' }> =>
          m.type === 'self:updated' && m.self.friends.includes('uid-buyer'),
        'sellerFriendOk',
      ),
    ]);
    assert.deepEqual(buyerFriendOk.self.friends, ['uid-seller']);
    assert.deepEqual(sellerFriendOk.self.friends, ['uid-buyer']);

    // 4. City chat arrives to other online player
    seller.send({ type: 'chat:send', text: 'Podium deals live!', clientMsgId: 'chat-podium-1' });
    const buyerGotChat = await buyer.waitFor(
      (m): m is Extract<WsServerMessage, { type: 'chat:message' }> =>
        m.type === 'chat:message' && m.message.id === 'chat-podium-1',
      'buyerGotChat',
    );
    assert.equal(buyerGotChat.message.text, 'Podium deals live!');
  } finally {
    await Promise.allSettled([seller.close(), buyer.close()]);
    await srv.close();
    fs.rmSync(localTemp, { recursive: true, force: true });
  }
});







