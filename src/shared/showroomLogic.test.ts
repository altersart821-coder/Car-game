import test from 'node:test';
import assert from 'node:assert/strict';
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
  computeRemoteTargetWithPrediction,
  deduplicatePublicShowroomSummary,
  deduplicateShowroomVehicles,
  filterOnlineShowrooms,
  getCarPerformanceStats,
  getFloorCarsAndEarnings,
  getPlayerLevelFromXp,
  getShowroomProgressScore,
  isPeerEligibleForVoiceChannel,
  isRemoteAvatarAirborne,
  isShowroomOwner,
  mergeLobbyPresences,
  mergePublicShowrooms,
  normalizeShowroomProgression,
  smoothVelocityEstimate,
  stepCameraYaw,
  stepLocalFootKinematics,
} from './showroomLogic.ts';
import { CAR_BY_ID, CAR_INCOME_MULTIPLIER } from './carCatalog.ts';
import {
  CITY_HALF_EXTENT,
  DEALERSHIP_POS,
  FLOOR_HEIGHT,
  FRONT_DOOR_HALF_WIDTH,
  LIFT_WING_WIDTH,
  STAIR_WING_WIDTH,
  allocateNextPlotIndex,
  allocateOnlinePlotIndex,
  allocatePermanentPlotIndex,
  formatShowroomFloorLabel,
  getDealershipSpawn,
  getElevatorFloorOptions,
  getMarketplacePodiumOffsets,
  getPlot,
  getShowroomDimensions,
  getShowroomFloorY,
  getShowroomLightingProfile,
  getShowroomWalkElevation,
  resolveShowroomLocalMovement,
  zoomMapViewportAtPoint,
} from './cityLayout.ts';
import { CITY_PROPERTIES, PURCHASABLE_LAND_PLOTS } from './properties.ts';
import {
  LIFT_UPGRADE_COST,
  MARKETPLACE_MIN_CAR_LEVEL,
  MARKETPLACE_SLOTS,
  getCarLevelUpgradeCost,
  getCarUpgradeCost,
  getConversationId,
  getEffectiveCarIncome,
  getSellValue,
  type PlacedCar,
  type PlayerPresence,
  type PublicShowroomSummary,
  type ShowroomSnapshot,
  type StockItem,
} from './types.ts';

function makeShowroom(money = 5000): ShowroomSnapshot {
  return {
    ownerUid: 'test-user',
    ownerName: 'Tester',
    avatarColor: '#38bdf8',
    money,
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
    activeCarInstanceId: null,
    friends: [],
    friendRequests: [],
  };
}

test('car buy deducts money, decrements stock, assigns carried car, and blocks insufficient funds', () => {
  const sr = makeShowroom(100);
  const stock: StockItem = { carId: 't1-spark-eco', stock: 5, maxStock: 5, nextRestockAt: null };

  const res = applyBuyCar(sr, stock, 't1-spark-eco', 'car-1');
  assert.equal(res.ok, true);
  assert.equal(sr.money, 75);
  assert.equal(stock.stock, 4);
  assert.equal(sr.carriedCar?.carId, 't1-spark-eco');

  // Cannot buy while already carrying
  const blockedCarry = applyBuyCar(sr, stock, 't1-spark-eco', 'car-2');
  assert.equal(blockedCarry.ok, false);

  // Place carried car on podium
  const placeRes = applyPlaceCarriedCar(sr, 1, 0);
  assert.equal(placeRes.ok, true);
  assert.equal(sr.carriedCar, null);
  assert.equal(sr.placedCars.length, 1);
  assert.ok(sr.incomePerSec > 0);

  // Insufficient money check for expensive car
  const expensiveStock: StockItem = { carId: 't4-huracan-t', stock: 3, maxStock: 3, nextRestockAt: null };
  const poorRes = applyBuyCar(sr, expensiveStock, 't4-huracan-t', 'car-3');
  assert.equal(poorRes.ok, false);
  assert.match(poorRes.error || '', /Not enough money/);
});

test('car level upgrade, performance tuning deductions, stats calculation, and car selling work accurately', () => {
  const sr = makeShowroom(2000);
  const car = CAR_BY_ID['t1-civic-94'];
  const stock: StockItem = { carId: car.id, stock: 5, maxStock: 5, nextRestockAt: null };

  assert.equal(applyBuyCar(sr, stock, car.id, 'car-tune-1').ok, true);
  assert.equal(applyPlaceCarriedCar(sr, 1, 0).ok, true);
  const cashAfterBuy = sr.money;

  // Performance tuning (Engine Lv1 + Turbo Lv1 + Handling Lv1) deducts exact cost
  const expectedUnitCost = getCarUpgradeCost(car.price, 1);
  const tuneRes = applyCarCustomize(sr, 'car-tune-1', {
    engineLevel: 1,
    turboLevel: 1,
    handlingLevel: 1,
    paintColor: '#ef4444',
  });
  assert.equal(tuneRes.ok, true);
  assert.equal(tuneRes.amount, expectedUnitCost * 3);
  assert.equal(sr.money, Math.round((cashAfterBuy - expectedUnitCost * 3) * 100) / 100);

  const stats = getCarPerformanceStats(car, sr.placedCars[0].custom);
  assert.ok(stats.topSpeedKmh > car.topSpeedKmh);
  assert.ok(stats.accelMs2 > car.accel);
  assert.ok(stats.handlingScore > car.handling);

  // Car income level upgrade deducts exact level cost and increases income/sec
  const cashBeforeLv = sr.money;
  const incomeBeforeLv = sr.incomePerSec;
  const lvCost = getCarLevelUpgradeCost(car.price, 1);
  const lvRes = applyCarLevelUpgrade(sr, 'car-tune-1', 1);
  assert.equal(lvRes.ok, true);
  assert.equal(lvRes.amount, lvCost);
  assert.equal(sr.money, Math.round((cashBeforeLv - lvCost) * 100) / 100);
  assert.ok(sr.incomePerSec > incomeBeforeLv);

  // Selling car refunds exact 70% value and removes income
  const cashBeforeSell = sr.money;
  const sellRes = applySellCar(sr, 'car-tune-1');
  assert.equal(sellRes.ok, true);
  assert.equal(sr.money, Math.round((cashBeforeSell + getSellValue(car.price)) * 100) / 100);
  assert.equal(sr.placedCars.length, 0);
  assert.equal(sr.incomePerSec, 0);
});

test('showroom upgrade menu actions: add lights, expand showroom, add lift, add floor', () => {
  const sr = makeShowroom(5000);

  const l1 = applyShowroomUpgrade(sr, 'lights');
  assert.equal(l1.ok, true);
  assert.equal(sr.lightsLevel, 1);
  assert.equal(sr.money, 4750);

  const e1 = applyShowroomUpgrade(sr, 'expand');
  assert.equal(e1.ok, true);
  assert.equal(sr.expansionLevel, 1);
  assert.equal(sr.money, 4150);

  const dim0 = getShowroomDimensions(1, 0);
  const dim1 = getShowroomDimensions(1, 1);
  assert.ok(dim1.width > dim0.width);
  assert.ok(dim1.depth > dim0.depth);

  const liftRes = applyShowroomUpgrade(sr, 'lift');
  assert.equal(liftRes.ok, true);
  assert.equal(sr.hasLift, true);
  assert.equal(sr.money, 4150 - LIFT_UPGRADE_COST);

  const floorRes = applyShowroomUpgrade(sr, 'floor');
  assert.equal(floorRes.ok, true);
  assert.equal(sr.level, 2);
});

test('showroom doorway exit allows player to walk outside freely without getting trapped', () => {
  const { width, depth } = getShowroomDimensions(1, 0);
  const halfD = depth / 2;

  const exitFront = resolveShowroomLocalMovement(0, halfD + 0.6, 0.16, 1, 1, 0, false);
  assert.equal(exitFront.exited, true);

  const exitRear = resolveShowroomLocalMovement(0, -halfD - 0.6, 0.16, 1, 1, 0, false);
  assert.equal(exitRear.exited, true);

  const hitWall = resolveShowroomLocalMovement(width / 2 - 1, halfD + 0.6, 0.16, 1, 1, 0, false);
  assert.equal(hitWall.exited, false);
  assert.ok(hitWall.lz <= halfD);
});

test('showroom lighting progression starts dim with subtle visibility at Lv0 and brightens monotonically through Lv3', () => {
  const lv0 = getShowroomLightingProfile(0);
  const lv1 = getShowroomLightingProfile(1);
  const lv2 = getShowroomLightingProfile(2);
  const lv3 = getShowroomLightingProfile(3);

  assert.equal(lv0.opaqueDarkRoof, true);
  assert.ok(lv0.ambientFillIntensity > 0 && lv0.ambientFillIntensity < 5);
  assert.ok(lv0.envIntensity > 0 && lv0.envIntensity <= 0.25);

  assert.equal(lv1.opaqueDarkRoof, false);
  assert.ok(lv0.ambientFillIntensity < lv1.ambientFillIntensity);
  assert.ok(lv1.ambientFillIntensity < lv2.ambientFillIntensity);
  assert.ok(lv2.ambientFillIntensity < lv3.ambientFillIntensity);
  assert.ok(lv0.ceilingLedEmissive < lv1.ceilingLedEmissive);
  assert.ok(lv1.ceilingLedEmissive < lv2.ceilingLedEmissive);
  assert.ok(lv2.ceilingLedEmissive < lv3.ceilingLedEmissive);
});

test('online plot reclamation reuses freed saved plots and assigns next unique plot on collision', () => {
  assert.equal(allocateOnlinePlotIndex(2, [0, 1, 3]), 2);
  assert.equal(allocateOnlinePlotIndex(2, [0, 1, 2, 3]), 4);
  assert.equal(allocateOnlinePlotIndex(undefined, [0, 2]), 1);
  assert.equal(isShowroomOwner('uid-owner', 'uid-owner'), true);
  assert.equal(isShowroomOwner('uid-owner', 'uid-visitor'), false);
  assert.equal(getConversationId('uidB', 'uidA'), 'uidA__uidB');
  assert.equal(getConversationId('uidA', 'uidB'), 'uidA__uidB');
});

test('Free-Fire camera stays stationary without auto-rotation when finger or joystick is released', () => {
  const step1 = stepCameraYaw({
    camYawTarget: 1.5,
    joystickX: 0.8,
    isDriving: false,
    draggingCam: false,
    autoOrbitSpeed: 0,
    lastOrbitDir: 1,
    dt: 0.1,
  });
  assert.equal(step1.camYawTarget, 1.5);

  const step2 = stepCameraYaw({
    camYawTarget: step1.camYawTarget,
    joystickX: 0,
    isDriving: false,
    draggingCam: false,
    autoOrbitSpeed: 0,
    lastOrbitDir: step1.lastOrbitDir,
    dt: 0.5,
  });
  assert.equal(step2.camYawTarget, 1.5);

  const optOrbit = stepCameraYaw({
    camYawTarget: 1.5,
    joystickX: 0,
    isDriving: false,
    draggingCam: false,
    autoOrbitSpeed: 0.95,
    lastOrbitDir: 1,
    dt: 0.1,
  });
  assert.ok(Math.abs(optOrbit.camYawTarget - 1.5) > 0.08);
});

test('new players spawn at main dealership plaza and 400+ plots stay non-overlapping with zero demo shops', () => {
  const spawn = getDealershipSpawn();
  const distToDealership = Math.hypot(spawn.x - DEALERSHIP_POS.x, spawn.z - DEALERSHIP_POS.z);
  assert.ok(distToDealership <= DEALERSHIP_POS.radius);

  assert.ok(CITY_HALF_EXTENT >= 2400);
  assert.equal(CITY_PROPERTIES.length, 0);

  assert.equal(allocateNextPlotIndex([]), 0);
  assert.equal(allocateNextPlotIndex([0, 1, 3]), 2);

  const plots = Array.from({ length: 400 }, (_, idx) => getPlot(idx));
  const allPlots = [...plots, ...PURCHASABLE_LAND_PLOTS.map((p) => getPlot(p.plotIndex))];
  for (let i = 0; i < allPlots.length; i++) {
    assert.ok(Math.abs(allPlots[i].x) < CITY_HALF_EXTENT);
    assert.ok(Math.abs(allPlots[i].z) < CITY_HALF_EXTENT);
    for (let j = i + 1; j < allPlots.length; j++) {
      const dist = Math.hypot(allPlots[i].x - allPlots[j].x, allPlots[i].z - allPlots[j].z);
      assert.ok(dist >= 34, `Plot ${allPlots[i].index} and ${allPlots[j].index} too close: ${dist}`);
    }
  }
});

test('outdoor showroom has exactly 4 podiums (2 left, 2 right) leaving center doorway completely clear', () => {
  assert.equal(MARKETPLACE_SLOTS, 4);
  for (let exp = 0; exp <= 4; exp++) {
    const offsets = getMarketplacePodiumOffsets(1, exp);
    assert.equal(offsets.length, 4);
    const leftCount = offsets.filter((o) => o.x < -FRONT_DOOR_HALF_WIDTH - 1.5).length;
    const rightCount = offsets.filter((o) => o.x > FRONT_DOOR_HALF_WIDTH + 1.5).length;
    const centerBlocking = offsets.filter((o) => Math.abs(o.x) <= FRONT_DOOR_HALF_WIDTH + 1.2).length;
    assert.equal(leftCount, 2);
    assert.equal(rightCount, 2);
    assert.equal(centerBlocking, 0);
  }
});

test('permanent plot allocation never overlaps persisted or extra plots across accounts', () => {
  assert.equal(allocatePermanentPlotIndex(0, [0, 1]), 2);
  assert.equal(allocatePermanentPlotIndex(3, [0, 1]), 3);
  assert.equal(allocatePermanentPlotIndex(1008, [0]), 1); // never picks purchasable district plot
});

test('Level 70 outdoor podium marketplace supports listing, price editing, pickup/reposition, unlist, and atomic purchase', () => {
  assert.equal(MARKETPLACE_MIN_CAR_LEVEL, 70);
  const seller = makeShowroom(500000);
  seller.ownerUid = 'seller-uid';
  seller.ownerName = 'SellerOne';
  const buyerPoor = makeShowroom(150);
  buyerPoor.ownerUid = 'buyer-uid-1';
  buyerPoor.ownerName = 'BuyerOne';
  const buyerRich = makeShowroom(5000);
  buyerRich.ownerUid = 'buyer-uid-2';
  buyerRich.ownerName = 'BuyerTwo';

  const stock: StockItem = { carId: 't1-spark-eco', stock: 5, maxStock: 5, nextRestockAt: null };
  assert.equal(applyBuyCar(seller, stock, 't1-spark-eco', 'car-mkt-1').ok, true);

  // Level 1 car is rejected without losing the carried car
  const lowLvRes = applyListCarOnOutdoorPodium(seller, 'car-mkt-1', 1, 750);
  assert.equal(lowLvRes.ok, false);
  assert.match(lowLvRes.error || '', /Level 70/);
  assert.equal(seller.carriedCar?.instanceId, 'car-mkt-1');

  // Place car in showroom, upgrade to Level 70, then list on Podium #2
  assert.equal(applyPlaceCarriedCar(seller, 1, 0).ok, true);
  assert.equal(applyCarLevelUpgrade(seller, 'car-mkt-1', 20).ok, true);
  assert.equal(applyCarLevelUpgrade(seller, 'car-mkt-1', 20).ok, true);
  assert.equal(applyCarLevelUpgrade(seller, 'car-mkt-1', 20).ok, true);
  assert.equal(applyCarLevelUpgrade(seller, 'car-mkt-1', 9).ok, true);
  assert.equal(seller.placedCars[0]?.custom?.carLevel, 70);

  const listRes = applyListCarOnOutdoorPodium(seller, 'car-mkt-1', 1, 750);
  assert.equal(listRes.ok, true);
  assert.equal(seller.carriedCar, null);
  assert.equal(seller.marketListings?.length, 1);
  assert.equal(seller.marketListings?.[0]?.custom?.carLevel, 70);
  assert.equal(seller.marketListings?.[0]?.slot, 1);

  // Owner updates selling price on podium
  const updatePriceRes = applyUpdateOutdoorPodiumPrice(seller, 'car-mkt-1', 920);
  assert.equal(updatePriceRes.ok, true);
  assert.equal(seller.marketListings?.[0]?.price, 920);

  // Owner picks up podium car into carried hand, repositions to Podium #4, then unlists & re-lists
  const pickupRes = applyPickupOutdoorPodiumCar(seller, 'car-mkt-1');
  assert.equal(pickupRes.ok, true);
  assert.equal(seller.marketListings?.length, 0);
  const pickedCar = (seller as ShowroomSnapshot).carriedCar;
  assert.equal(pickedCar?.instanceId, 'car-mkt-1');
  assert.equal(pickedCar?.custom?.carLevel, 70);

  const relistRes = applyListCarOnOutdoorPodium(seller, 'car-mkt-1', 3, 750);
  assert.equal(relistRes.ok, true);
  assert.equal(seller.marketListings?.[0]?.slot, 3);

  // Remove to showroom free slot then list again
  const unlistRes = applyUnlistOutdoorPodiumCar(seller, 'car-mkt-1', { floor: 1, slot: 0 });
  assert.equal(unlistRes.ok, true);
  assert.equal(seller.marketListings?.length, 0);
  assert.equal(seller.placedCars.some((c) => c.instanceId === 'car-mkt-1'), true);
  assert.equal(applyListCarOnOutdoorPodium(seller, 'car-mkt-1', 2, 750).ok, true);

  // Poor buyer fails with explicit NOT_ENOUGH_MONEY
  const failRes = applyMarketBuy(buyerPoor, seller, 'car-mkt-1');
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, 'NOT_ENOUGH_MONEY');
  assert.equal(failRes.error, 'NOT ENOUGH MONEY');
  assert.equal(buyerPoor.money, 150);
  assert.equal(seller.marketListings?.length, 1);

  // Rich buyer succeeds atomically
  const sellerCashBefore = seller.money;
  const buyRes = applyMarketBuy(buyerRich, seller, 'car-mkt-1');
  assert.equal(buyRes.ok, true);
  assert.equal(buyerRich.money, 4250);
  assert.equal(seller.money, sellerCashBefore + 750);
  assert.equal(seller.marketListings?.length, 0);
  assert.equal(buyerRich.garage.some((g) => g.instanceId === 'car-mkt-1'), true);

  // Duplicate purchase attempt fails cleanly with no double-charge
  const dupRes = applyMarketBuy(buyerRich, seller, 'car-mkt-1');
  assert.equal(dupRes.ok, false);
  assert.equal(buyerRich.money, 4250);
});

test('multiplayer sync helpers preserve freshest showroom cars and active remote presences across WS and Firestore', () => {
  const fsShowroom: PublicShowroomSummary = {
    ownerUid: 'p2',
    ownerName: 'PlayerTwo',
    avatarColor: '#f59e0b',
    level: 2,
    lightsLevel: 1,
    expansionLevel: 0,
    plotIndex: 1,
    incomePerSec: 12,
    money: 5000,
    placedCars: [{ instanceId: 'p2-c1', carId: 't1-spark-eco', floor: 1, slot: 0, custom: { carLevel: 70 } }],
    marketListings: [],
    ownedProperties: [],
    updatedAt: 2000,
  };
  const staleWsShowroom: PublicShowroomSummary = {
    ownerUid: 'p2',
    ownerName: 'PlayerTwo',
    avatarColor: '#f59e0b',
    level: 1,
    plotIndex: 1,
    incomePerSec: 0,
    money: 1000,
    placedCars: [],
    marketListings: [],
    ownedProperties: [],
    updatedAt: 1000,
  };
  const freshWsShowroom: PublicShowroomSummary = {
    ...fsShowroom,
    placedCars: [
      ...fsShowroom.placedCars,
      { instanceId: 'p2-c2', carId: 't1-civic-94', floor: 1, slot: 1, custom: { carLevel: 2 } },
    ],
    updatedAt: 3000,
  };

  // Newer Firestore snapshot beats stale WS snapshot
  const mergedStale = mergePublicShowrooms([fsShowroom], [staleWsShowroom]);
  assert.equal(mergedStale[0]?.placedCars.length, 1);
  // Newer WS snapshot beats older Firestore snapshot
  const mergedFresh = mergePublicShowrooms([fsShowroom], [freshWsShowroom]);
  assert.equal(mergedFresh[0]?.placedCars.length, 2);

  const now = 100_000;
  const fsPlayers: Array<PlayerPresence & { updatedAt: number }> = [
    {
      uid: 'p2',
      name: 'PlayerTwo',
      color: '#f59e0b',
      x: 42,
      y: 0,
      z: 10,
      rotY: 0,
      anim: 'idle',
      floor: 1,
      driving: null,
      carriedCar: null,
      updatedAt: now - 5000,
    },
    {
      uid: 'stale-p3',
      name: 'StaleUser',
      color: '#ef4444',
      x: 0,
      y: 0,
      z: 0,
      rotY: 0,
      anim: 'idle',
      floor: 1,
      driving: null,
      carriedCar: null,
      updatedAt: now - 130_000,
    },
  ];
  const wsPlayers: PlayerPresence[] = [
    {
      uid: 'p2',
      name: 'PlayerTwo',
      color: '#f59e0b',
      x: 48,
      y: 0,
      z: 14,
      rotY: 1.2,
      anim: 'walk',
      floor: 1,
      driving: null,
      carriedCar: null,
    },
  ];
  // Active WS position takes precedence when recently updated
  const mergedWithLiveWs = mergeLobbyPresences(
    'self-uid',
    fsPlayers,
    wsPlayers,
    new Map([['p2', now - 500]]),
    now,
  );
  assert.equal(mergedWithLiveWs.length, 1);
  assert.equal(mergedWithLiveWs[0]?.x, 48);

  // When WS hasn't moved recently, Firestore cross-device presence keeps player visible and stale >120s stays pruned
  const mergedFsFallback = mergeLobbyPresences(
    'self-uid',
    fsPlayers,
    [],
    new Map(),
    now,
  );
  assert.equal(mergedFsFallback.length, 1);
  assert.equal(mergedFsFallback[0]?.uid, 'p2');

  // Disconnected WS player is immediately suppressed from stale Firestore snapshot
  const mergedAfterLeave = mergeLobbyPresences(
    'self-uid',
    fsPlayers,
    [],
    new Map(),
    now,
    90_000,
    new Map([['p2', now - 2000]]),
  );
  assert.equal(mergedAfterLeave.length, 0);

  // If the player reconnects and writes a newer Firestore presence after leaving, they reappear immediately
  const mergedAfterReconnect = mergeLobbyPresences(
    'self-uid',
    [{ ...fsPlayers[0], updatedAt: now - 500 }],
    [],
    new Map(),
    now,
    90_000,
    new Map([['p2', now - 2000]]),
  );
  assert.equal(mergedAfterReconnect.length, 1);
  assert.equal(mergedAfterReconnect[0]?.uid, 'p2');

  // Pre-disconnect Firestore doc (older than WS leaveAt) stays suppressed for the full TTL window so ghosts never resurrect after 10s
  const mergedStillSuppressedAfter11s = mergeLobbyPresences(
    'self-uid',
    [{ ...fsPlayers[0], updatedAt: now - 12_000 }],
    [],
    new Map(),
    now,
    30_000,
    new Map([['p2', now - 11_000]]),
  );
  assert.equal(mergedStillSuppressedAfter11s.length, 0);
});

test('purchasable city land plots allow buying, building additional showrooms, and placing cars for extra income', () => {
  const sr = makeShowroom(5000);
  const target = PURCHASABLE_LAND_PLOTS[0];
  const buyLand = applyBuyLandPlot(sr, target.plotIndex, []);
  assert.equal(buyLand.ok, true);
  assert.equal(sr.ownedPlots?.length, 1);
  assert.equal(sr.ownedPlots?.[0].built, false);

  // Another player cannot buy the same land plot
  const other = makeShowroom(5000);
  other.ownerUid = 'other-uid';
  const conflict = applyBuyLandPlot(other, target.plotIndex, [target.plotIndex]);
  assert.equal(conflict.ok, false);

  const buildLand = applyBuildLandShowroom(sr, target.plotIndex);
  assert.equal(buildLand.ok, true);
  assert.equal(sr.ownedPlots?.[0].built, true);

  const stock: StockItem = { carId: 't1-spark-eco', stock: 5, maxStock: 5, nextRestockAt: null };
  assert.equal(applyBuyCar(sr, stock, 't1-spark-eco', 'branch-car-1').ok, true);
  const placeBranch = applyPlaceCarriedCar(sr, 1, 0, target.plotIndex);
  assert.equal(placeBranch.ok, true);
  assert.ok(sr.incomePerSec > 0);
});

test('map pinch-to-zoom keeps world coordinate pinned beneath focal point and clamps bounds', () => {
  const start = { zoom: 1, centerX: 0, centerZ: 0 };
  const zoomed = zoomMapViewportAtPoint(start, 2.5, 0.25, -0.25, 450);
  assert.equal(zoomed.zoom, 2.5);
  // Focal world point before zoom: (0 + 0.25 * 900, 0 - 0.25 * 900) = (225, -225)
  // After zoom: centerX + 0.25 * (900 / 2.5) should equal 225
  const newSpan = 900 / zoomed.zoom;
  assert.ok(Math.abs(zoomed.centerX + 0.25 * newSpan - 225) < 1e-6);
  assert.ok(Math.abs(zoomed.centerZ - 0.25 * newSpan - -225) < 1e-6);
});

test('online-only showroom and presence filtering excludes offline players in single and 5-player modes', () => {
  const mkSummary = (uid: string, plotIndex: number): PublicShowroomSummary => ({
    ownerUid: uid,
    ownerName: `Owner ${uid}`,
    avatarColor: '#38bdf8',
    level: 1,
    plotIndex,
    incomePerSec: 10,
    money: 1000,
    placedCars: [],
    marketListings: [],
    ownedProperties: [],
    updatedAt: 5000,
  });

  const selfSummary = mkSummary('u1', 0);
  const allFive = [
    selfSummary,
    mkSummary('u2', 1),
    mkSummary('u3', 2),
    mkSummary('u4', 3),
    mkSummary('u5', 4),
  ];

  // Single player online: only u1 showroom is visible; offline u2..u5 showrooms are hidden
  const singleMode = mergePublicShowrooms(allFive, [], selfSummary, new Set(['u1']));
  assert.equal(singleMode.length, 1);
  assert.equal(singleMode[0]?.ownerUid, 'u1');

  // Five players online: all 5 showrooms appear
  const fiveOnline = new Set(['u1', 'u2', 'u3', 'u4', 'u5']);
  const fiveMode = filterOnlineShowrooms(allFive, fiveOnline, 'u1');
  assert.equal(fiveMode.length, 5);

  // Presence pruning at 25s TTL and explicit online=false
  const now = 200_000;
  const fsPresences: Array<PlayerPresence & { updatedAt: number; online?: boolean }> = [
    {
      uid: 'u2',
      name: 'Two',
      color: '#f59e0b',
      x: 1,
      y: 0,
      z: 2,
      rotY: 0,
      anim: 'idle',
      floor: 1,
      driving: null,
      carriedCar: null,
      updatedAt: now - 5_000,
      online: true,
    },
    {
      uid: 'u3',
      name: 'Three',
      color: '#ef4444',
      x: 3,
      y: 0,
      z: 4,
      rotY: 0,
      anim: 'idle',
      floor: 1,
      driving: null,
      carriedCar: null,
      updatedAt: now - 18_000, // active session heartbeat stays online within 30s TTL
      online: true,
    },
    {
      uid: 'u5',
      name: 'Five',
      color: '#a855f7',
      x: 7,
      y: 0,
      z: 8,
      rotY: 0,
      anim: 'idle',
      floor: 1,
      driving: null,
      carriedCar: null,
      updatedAt: now - 35_000, // genuinely stale >30s
      online: true,
    },
    {
      uid: 'u4',
      name: 'Four',
      color: '#22c55e',
      x: 5,
      y: 0,
      z: 6,
      rotY: 0,
      anim: 'idle',
      floor: 1,
      driving: null,
      carriedCar: null,
      updatedAt: now - 1_000,
      online: false, // explicitly signed out / closed tab
    },
  ];
  const onlineNow = mergeLobbyPresences('u1', fsPresences, [], new Map(), now);
  assert.deepEqual(
    onlineNow.map((p) => p.uid).sort(),
    ['u2', 'u3'],
  );
});

test('mergeLobbyPresences preserves live WebSocket driving/rotation when player stops moving >5s and detects airborne jumps', () => {
  const now = 500_000;
  const wsPlayer: PlayerPresence = {
    uid: 'p2',
    name: 'DriverTwo',
    color: '#38bdf8',
    x: 22,
    y: 0,
    z: -15,
    rotY: 2.4,
    anim: 'drive',
    floor: 1,
    driving: { carId: 't1-spark-eco', color: '#ef4444', speed: 0, steerAngle: 0.2 },
    carriedCar: null,
    updatedAt: now - 12_000,
  };
  const olderFsHeartbeat: PlayerPresence & { updatedAt: number; online: boolean } = {
    uid: 'p2',
    name: 'DriverTwo',
    color: '#38bdf8',
    x: 10,
    y: 0,
    z: 0,
    rotY: Math.PI,
    anim: 'idle',
    floor: 1,
    driving: null,
    carriedCar: null,
    updatedAt: now - 10_500, // within 2s of lastWs (not fresher cross-instance move)
    online: true,
  };

  // Even after 12s idle, live WS state must NOT revert to older/partial Firestore heartbeat
  const keptWs = mergeLobbyPresences('p1', [olderFsHeartbeat], [wsPlayer], new Map([['p2', now - 12_000]]), now);
  assert.equal(keptWs.length, 1);
  assert.equal(keptWs[0]?.x, 22);
  assert.equal(keptWs[0]?.rotY, 2.4);
  assert.equal(keptWs[0]?.anim, 'drive');

  // If Firestore has a genuinely newer cross-container update (>2s newer), prefer it
  const newerFs = { ...olderFsHeartbeat, x: 40, updatedAt: now - 1_000 };
  const crossContainer = mergeLobbyPresences('p1', [newerFs], [wsPlayer], new Map([['p2', now - 12_000]]), now);
  assert.equal(crossContainer[0]?.x, 40);

  // Explicit airborne flag survives Firestore/WS merge
  const airborneWs: PlayerPresence = { ...wsPlayer, y: 1.4, airborne: true };
  const mergedAirborne = mergeLobbyPresences('p1', [olderFsHeartbeat], [airborneWs], new Map([['p2', now - 500]]), now);
  assert.equal(mergedAirborne[0]?.airborne, true);

  // Airborne detection works from explicit WS airborne flag AND y elevation over ground
  assert.equal(isRemoteAvatarAirborne(0.1, 0, false), false);
  assert.equal(isRemoteAvatarAirborne(0.15, 0, true), true);
  assert.equal(isRemoteAvatarAirborne(1.3, 0, false), true);
  assert.equal(isRemoteAvatarAirborne(6.55, 6.45, false), false);
});

test('mergePublicShowrooms preserves fresh WS car purchases across clock skew and supports 10 simultaneous players', () => {
  const now = 1_000_000;
  const makeShowroom = (uid: string, plotIndex: number, cars: number, updatedAt: number): PublicShowroomSummary => ({
    ownerUid: uid,
    ownerName: `Player ${uid}`,
    avatarColor: '#38bdf8',
    level: 1,
    lightsLevel: 0,
    expansionLevel: 0,
    hasLift: false,
    plotIndex,
    incomePerSec: cars * 2,
    money: 1000,
    placedCars: Array.from({ length: cars }, (_, idx) => ({
      instanceId: `${uid}-c-${idx}`,
      carId: 't1-kei-micro',
      floor: 1,
      slot: idx,
    })),
    marketListings: [],
    ownedProperties: [],
    ownedPlots: [],
    updatedAt,
  });

  // Player 2 buys & places a car via WS; Firestore serverTimestamp happens to be 1.5s ahead of Node clock
  const wsP2 = makeShowroom('u2', 1, 1, now - 1_500);
  const staleFsP2 = makeShowroom('u2', 1, 0, now);
  const mergedSkew = mergePublicShowrooms(
    [staleFsP2],
    [wsP2],
    makeShowroom('u1', 0, 0, now),
    new Set(['u1', 'u2']),
    new Map([['u2', now - 200]]),
    now,
  );
  const p2Summary = mergedSkew.find((s) => s.ownerUid === 'u2');
  assert.equal(p2Summary?.placedCars.length, 1, 'Fresh WS showroom with new car must not be overwritten by clock-skewed empty Firestore doc');

  // 10 simultaneous online players: all 10 showrooms & 9 remote presences merge symmetrically
  const uids = Array.from({ length: 10 }, (_, idx) => `player-${idx + 1}`);
  const onlineSet = new Set(uids);
  const fsAll = uids.map((uid, idx) => makeShowroom(uid, idx, 1, now - 500));
  const merged10 = mergePublicShowrooms(
    fsAll,
    [makeShowroom('player-1', 0, 1, now)],
    makeShowroom('player-1', 0, 1, now),
    onlineSet,
    new Map(),
    now,
  );
  assert.equal(merged10.length, 10);
  assert.equal(new Set(merged10.map((s) => s.plotIndex)).size, 10);

  const fsPres10 = uids.map((uid, idx) => ({
    uid,
    name: `P${idx + 1}`,
    color: '#38bdf8',
    x: idx * 5,
    y: 0,
    z: 0,
    rotY: 0,
    anim: 'walk' as const,
    floor: 1,
    driving: null,
    carriedCar: null,
    updatedAt: now - 1_000,
    online: true,
  }));
  const remotesForP1 = mergeLobbyPresences('player-1', fsPres10, [], new Map(), now);
  assert.equal(remotesForP1.length, 9);
});

test('permanent unlockedCars collection survives selling, XP levels up, achievements trigger, and progress reset clears cleanly', () => {
  const sr = makeShowroom(50000);
  assert.equal(applyShowroomUpgrade(sr, 'expand').ok, true);
  const models = ['t1-spark-eco', 't1-kei-micro', 't1-civic-94', 't1-corsa-rs', 't1-swift-gt'];
  models.forEach((carId, idx) => {
    const stock: StockItem = { carId, stock: 5, maxStock: 5, nextRestockAt: null };
    assert.equal(applyBuyCar(sr, stock, carId, `inst-${idx}`).ok, true);
    assert.equal(applyPlaceCarriedCar(sr, 1, idx).ok, true);
  });

  // 5 distinct unlocked models trigger first_ride & collector_5 achievements and award XP
  assert.equal(sr.unlockedCars?.length, 5);
  assert.ok(sr.achievements?.includes('first_ride'));
  assert.ok(sr.achievements?.includes('collector_5'));
  assert.ok((sr.playerXp || 0) > 200);
  assert.ok((sr.playerLevel || 1) >= 2);
  assert.ok(getShowroomProgressScore(sr) > 500);

  // Selling a placed car refunds money but NEVER removes it from permanent unlockedCars
  assert.equal(applySellCar(sr, 'inst-0').ok, true);
  assert.ok(sr.unlockedCars?.includes('t1-spark-eco'));
  assert.equal(sr.unlockedCars?.length, 5);

  // Backfill recovers unlockedCars from legacy snapshots missing the array
  const legacySr = makeShowroom(1000);
  legacySr.placedCars.push({ instanceId: 'leg-1', carId: 't1-spark-eco', floor: 1, slot: 0 });
  normalizeShowroomProgression(legacySr);
  assert.deepEqual(legacySr.unlockedCars, ['t1-spark-eco']);

  // XP curve check
  const lvInfo = getPlayerLevelFromXp(120);
  assert.equal(lvInfo.level, 2);
  assert.equal(lvInfo.currentLevelXp, 20);

  // Explicit reset clears cars, money, XP, and achievements back to starter defaults
  applyResetProgress(sr);
  assert.equal(sr.placedCars.length, 0);
  assert.equal(sr.unlockedCars?.length, 0);
  assert.equal(sr.playerLevel, 1);
  assert.equal(sr.playerXp, 0);
  assert.equal(sr.achievements?.length, 0);
  assert.equal(getShowroomProgressScore(sr), 0);
});

test('computeRemoteTargetWithPrediction bounds dead-reckoning lead time without overshoot', () => {
  const shortLag = computeRemoteTargetWithPrediction({
    x: 10,
    y: 0,
    z: 20,
    vx: 10,
    vy: 0,
    vz: -5,
    elapsedSinceUpdateSec: 0.05,
    maxLeadSec: 0.11,
  });
  assert.ok(Math.abs(shortLag.x - 10.5) < 1e-6);
  assert.ok(Math.abs(shortLag.z - 19.75) < 1e-6);

  // Stale packet (> 1s) must cap prediction at maxLeadSec (0.11s)
  const longPause = computeRemoteTargetWithPrediction({
    x: 10,
    y: 0,
    z: 20,
    vx: 10,
    vy: 0,
    vz: -5,
    elapsedSinceUpdateSec: 2.0,
    maxLeadSec: 0.11,
  });
  assert.ok(Math.abs(longPause.x - 11.1) < 1e-6);
  assert.ok(Math.abs(longPause.z - 19.45) < 1e-6);
});

test('smoothVelocityEstimate suppresses micro-packet jitter spikes, adapts fast on sharp turns, and zeroes on idle or teleport', () => {
  // Micro-interval packet bunching (dt=0.002s) clamps dt >= 0.028s so velocity never spikes wildly
  const clamped = smoothVelocityEstimate({
    dx: 0.28,
    dy: 0,
    dz: 0,
    dtSec: 0.002,
    prevVx: 8,
    prevVy: 0,
    prevVz: 0,
    isGroundedIdle: false,
  });
  assert.ok(clamped.vx <= 10.5 && clamped.vx >= 8.5, `Expected clamped smooth vx ~9, got ${clamped.vx}`);

  // Sharp direction reversal blends rapidly (82% new velocity) for responsive turning
  const reversed = smoothVelocityEstimate({
    dx: -1.0,
    dy: 0,
    dz: 0,
    dtSec: 0.1,
    prevVx: 10,
    prevVy: 0,
    prevVz: 0,
    isGroundedIdle: false,
  });
  assert.ok(reversed.vx < -5, `Expected rapid reversal toward -10, got ${reversed.vx}`);

  // Grounded idle stops residual drift immediately
  const idle = smoothVelocityEstimate({
    dx: 0.01,
    dy: 0,
    dz: 0.01,
    dtSec: 0.05,
    prevVx: 5,
    prevVy: 0,
    prevVz: 5,
    isGroundedIdle: true,
  });
  assert.deepEqual(idle, { vx: 0, vy: 0, vz: 0 });

  // Teleport (>35m jump) zeroes stale velocity
  const teleport = smoothVelocityEstimate({
    dx: 120,
    dy: 0,
    dz: 0,
    dtSec: 0.05,
    prevVx: 10,
    prevVy: 0,
    prevVz: 0,
    isGroundedIdle: false,
  });
  assert.deepEqual(teleport, { vx: 0, vy: 0, vz: 0 });
});

test('isPeerEligibleForVoiceChannel strictly isolates Friends Voice to accepted friends while World Voice connects all participants', () => {
  assert.equal(
    isPeerEligibleForVoiceChannel({
      channel: 'friends',
      selfUid: 'u1',
      peerUid: 'u2',
      peerChannel: 'friends',
      selfFriends: ['u2'],
    }),
    true,
  );
  // Non-friend on 'friends' channel is blocked
  assert.equal(
    isPeerEligibleForVoiceChannel({
      channel: 'friends',
      selfUid: 'u1',
      peerUid: 'u3',
      peerChannel: 'friends',
      selfFriends: ['u2'],
    }),
    false,
  );
  // Friend currently in 'world' channel is NOT mixed into 'friends' channel
  assert.equal(
    isPeerEligibleForVoiceChannel({
      channel: 'friends',
      selfUid: 'u1',
      peerUid: 'u2',
      peerChannel: 'world',
      selfFriends: ['u2'],
    }),
    false,
  );
  // World voice connects friends AND non-friends in 'world'
  assert.equal(
    isPeerEligibleForVoiceChannel({
      channel: 'world',
      selfUid: 'u1',
      peerUid: 'u3',
      peerChannel: 'world',
      selfFriends: ['u2'],
    }),
    true,
  );
  // Never connects to self or when channel is 'none'
  assert.equal(
    isPeerEligibleForVoiceChannel({
      channel: 'world',
      selfUid: 'u1',
      peerUid: 'u1',
      peerChannel: 'world',
      selfFriends: [],
    }),
    false,
  );
  assert.equal(
    isPeerEligibleForVoiceChannel({
      channel: 'none',
      selfUid: 'u1',
      peerUid: 'u2',
      peerChannel: 'world',
      selfFriends: ['u2'],
    }),
    false,
  );
});

test('cross-container multiplayer keeps both players and showrooms mutually visible and removes offline peers immediately', () => {
  const now = 2_000_000;
  const p1Presence: PlayerPresence & { updatedAt: number; online: boolean } = {
    uid: 'acct-1',
    name: 'PlayerOne',
    color: '#22d3ee',
    x: 12,
    y: 0,
    z: 8,
    rotY: 0.4,
    anim: 'walk',
    floor: 1,
    driving: null,
    carriedCar: null,
    updatedAt: now - 1_000,
    online: true,
  };
  const p2Presence: PlayerPresence & { updatedAt: number; online: boolean } = {
    uid: 'acct-2',
    name: 'PlayerTwo',
    color: '#f59e0b',
    x: -18,
    y: 0,
    z: 16,
    rotY: 1.8,
    anim: 'run',
    floor: 1,
    driving: null,
    carriedCar: null,
    updatedAt: now - 800,
    online: true,
  };
  const makeSr = (uid: string, name: string, plotIndex: number): PublicShowroomSummary => ({
    ownerUid: uid,
    ownerName: name,
    avatarColor: '#38bdf8',
    level: 2,
    lightsLevel: 1,
    expansionLevel: 1,
    hasLift: true,
    plotIndex,
    incomePerSec: 12,
    money: 5000,
    placedCars: [{ instanceId: `${uid}-car-1`, carId: 't1-kei-micro', floor: 1, slot: 0 }],
    marketListings: [],
    ownedProperties: [],
    ownedPlots: [],
    updatedAt: now - 500,
  });

  const sr1 = makeSr('acct-1', 'PlayerOne', 0);
  const sr2 = makeSr('acct-2', 'PlayerTwo', 3);

  // Even when WS on container A only knows self (acct-1), merging Firestore keeps acct-2 visible to acct-1
  const remotesSeenByP1 = mergeLobbyPresences('acct-1', [p1Presence, p2Presence], [p1Presence], new Map(), now);
  assert.deepEqual(remotesSeenByP1.map((p) => p.uid), ['acct-2']);
  const onlineSetForP1 = new Set<string>(['acct-1', ...remotesSeenByP1.map((p) => p.uid)]);
  const showroomsSeenByP1 = mergePublicShowrooms([sr1, sr2], [sr1], sr1, onlineSetForP1, new Map(), now);
  assert.deepEqual(
    showroomsSeenByP1.map((s) => s.ownerUid).sort(),
    ['acct-1', 'acct-2'],
  );
  assert.equal(showroomsSeenByP1.find((s) => s.ownerUid === 'acct-2')?.plotIndex, 3);

  // Symmetric view from Player 2 on container B
  const remotesSeenByP2 = mergeLobbyPresences('acct-2', [p1Presence, p2Presence], [p2Presence], new Map(), now);
  assert.deepEqual(remotesSeenByP2.map((p) => p.uid), ['acct-1']);
  const onlineSetForP2 = new Set<string>(['acct-2', ...remotesSeenByP2.map((p) => p.uid)]);
  const showroomsSeenByP2 = mergePublicShowrooms([sr1, sr2], [sr2], sr2, onlineSetForP2, new Map(), now);
  assert.deepEqual(
    showroomsSeenByP2.map((s) => s.ownerUid).sort(),
    ['acct-1', 'acct-2'],
  );

  // Live idle WS 2s cadence is not overwritten by a Firestore heartbeat 2.5s ahead
  const wsIdleP2: PlayerPresence = { ...p2Presence, x: -30, updatedAt: now - 3_000 };
  const jitterTest = mergeLobbyPresences(
    'acct-1',
    [{ ...p2Presence, x: -18, updatedAt: now - 500 }],
    [wsIdleP2],
    new Map([['acct-2', now - 3_000]]),
    now,
  );
  assert.equal(jitterTest[0]?.x, -30);

  // When Player 2 closes the game (online: false), both character and showroom disappear immediately
  const remotesAfterExit = mergeLobbyPresences(
    'acct-1',
    [p1Presence, { ...p2Presence, online: false, updatedAt: now }],
    [],
    new Map(),
    now,
  );
  assert.equal(remotesAfterExit.length, 0);
  const showroomsAfterExit = mergePublicShowrooms(
    [sr1, sr2],
    [sr1],
    sr1,
    new Set(['acct-1', ...remotesAfterExit.map((p) => p.uid)]),
    new Map(),
    now,
  );
  assert.deepEqual(showroomsAfterExit.map((s) => s.ownerUid), ['acct-1']);
});

test('remote character prediction provides continuous movement across jitter/Firestore intervals, parabolic jump arcs, and zero drift when stopped', () => {
  // Airborne jump follows parabolic arc and clamps cleanly to groundY
  const takeoff = computeRemoteTargetWithPrediction({
    x: 5,
    y: 0,
    z: 10,
    vx: 8.5,
    vy: 9.4,
    vz: 0,
    elapsedSinceUpdateSec: 0.25,
    maxLeadSec: 0.5,
    expectedIntervalSec: 0.4,
    airborne: true,
    groundY: 0,
    gravity: 26,
    isStopped: false,
  });
  // Expected: x = 5 + 8.5*0.25 = 7.125, y = 9.4*0.25 - 0.5*26*0.0625 = 2.35 - 0.8125 = 1.5375
  assert.ok(Math.abs(takeoff.x - 7.125) < 1e-6);
  assert.ok(Math.abs(takeoff.y - 1.5375) < 1e-6);

  // Late airborne frame clamps smoothly to ground instead of sinking underground
  const landedClamp = computeRemoteTargetWithPrediction({
    x: 5,
    y: 0.5,
    z: 10,
    vx: 0,
    vy: -6,
    vz: 0,
    elapsedSinceUpdateSec: 0.5,
    maxLeadSec: 0.6,
    airborne: true,
    groundY: 0,
    gravity: 26,
    isStopped: false,
  });
  assert.equal(landedClamp.y, 0);

  // Tapered horizontal extrapolation glides through slightly late packets without freezing
  const latePacket = computeRemoteTargetWithPrediction({
    x: 0,
    y: 0,
    z: 0,
    vx: 10,
    vy: 0,
    vz: 0,
    elapsedSinceUpdateSec: 0.14,
    maxLeadSec: 0.2,
    expectedIntervalSec: 0.06,
    isStopped: false,
  });
  // 0.06 + (0.14 - 0.06) * 0.65 = 0.06 + 0.052 = 0.112 -> x = 1.12m (keeps moving smoothly without full overshoot)
  assert.ok(Math.abs(latePacket.x - 1.12) < 1e-6);

  // When stopped idle, prediction locks to exact target with zero overshoot
  const stopped = computeRemoteTargetWithPrediction({
    x: 12.5,
    y: 0,
    z: -4,
    vx: 8,
    vy: 0,
    vz: 4,
    elapsedSinceUpdateSec: 0.2,
    maxLeadSec: 0.4,
    isStopped: true,
  });
  assert.deepEqual(stopped, { x: 12.5, y: 0, z: -4 });

  // Slower cross-container update (dt=0.8s) produces accurate speed instead of clamping to 0.45s
  const crossContainerVel = smoothVelocityEstimate({
    dx: 6.8,
    dy: 0,
    dz: 0,
    dtSec: 0.8,
    prevVx: 8.5,
    prevVy: 0,
    prevVz: 0,
    isGroundedIdle: false,
  });
  assert.ok(Math.abs(crossContainerVel.vx - 8.5) < 1e-6);

  // Jump apex reversal updates vy rapidly for crisp downward arc
  const apexTurn = smoothVelocityEstimate({
    dx: 0,
    dy: -0.45,
    dz: 0,
    dtSec: 0.05,
    prevVx: 0,
    prevVy: 2.0,
    prevVz: 0,
    isGroundedIdle: false,
  });
  assert.ok(apexTurn.vy < -5.0, `Expected rapid downward vy after apex, got ${apexTurn.vy}`);
});

test('stepLocalFootKinematics accelerates, turns, sprints, and decelerates smoothly', () => {
  const step1 = stepLocalFootKinematics({
    curVx: 0,
    curVz: 0,
    curRotY: 0,
    inputX: 0,
    inputY: -1,
    sprint: false,
    camYaw: 0,
    dt: 0.05,
  });
  assert.equal(step1.moving, true);
  assert.ok(step1.speed > 3 && step1.speed < 8.5, `Expected smooth ramp-up speed, got ${step1.speed}`);
  assert.equal(step1.anim, 'walk');

  // After sustained sprint input, reaches sprint speed and 'run' anim
  let vx = step1.vx;
  let vz = step1.vz;
  let rot = step1.targetRotY;
  let last = step1;
  for (let i = 0; i < 20; i++) {
    last = stepLocalFootKinematics({
      curVx: vx,
      curVz: vz,
      curRotY: rot,
      inputX: 0,
      inputY: -1,
      sprint: true,
      camYaw: 0,
      dt: 0.05,
    });
    vx = last.vx;
    vz = last.vz;
    rot = last.targetRotY;
  }
  assert.equal(last.anim, 'run');
  assert.ok(last.speed > 15 && last.speed <= 16.01);

  // Release input -> smooth deceleration to idle
  const decel1 = stepLocalFootKinematics({
    curVx: vx,
    curVz: vz,
    curRotY: rot,
    inputX: 0,
    inputY: 0,
    sprint: false,
    camYaw: 0,
    dt: 0.05,
  });
  assert.ok(decel1.speed < last.speed && decel1.speed > 1);
  for (let i = 0; i < 25; i++) {
    last = stepLocalFootKinematics({
      curVx: last.vx,
      curVz: last.vz,
      curRotY: last.targetRotY,
      inputX: 0,
      inputY: 0,
      sprint: false,
      camYaw: 0,
      dt: 0.05,
    });
  }
  assert.equal(last.moving, false);
  assert.equal(last.speed, 0);
  assert.equal(last.anim, 'idle');
});

test('getElevatorFloorOptions formats G, 1, 2, 3 and scales strictly with unlocked floors', () => {
  assert.equal(formatShowroomFloorLabel(1), 'G');
  assert.equal(formatShowroomFloorLabel(2), '1');
  assert.equal(formatShowroomFloorLabel(3), '2');
  assert.equal(formatShowroomFloorLabel(4), '3');

  const fourFloors = getElevatorFloorOptions(4);
  assert.deepEqual(
    fourFloors.map((o) => o.label),
    ['G', '1', '2', '3'],
  );

  const sixFloors = getElevatorFloorOptions(6);
  assert.deepEqual(
    sixFloors.map((o) => o.label),
    ['G', '1', '2', '3', '4', '5'],
  );
});

test('2-lane switchback stairs & left elevator allow climbing all floors without jumping or getting stuck', () => {
  const level = 4;
  const exp = 0;
  const { width, depth } = getShowroomDimensions(level, exp);
  const halfW = width / 2;
  const halfD = depth / 2;
  const runHalfZ = Math.max(4.0, halfD - 2.6);
  const innerX = halfW + STAIR_WING_WIDTH * 0.28;
  const outerX = halfW + STAIR_WING_WIDTH * 0.72;

  // Walk from Ground Floor into Flight 1 (Front -> Back on inner lane) -> reaches Floor 2 cleanly
  const f1Mid = getShowroomWalkElevation(innerX, 0, getShowroomFloorY(1) + FLOOR_HEIGHT * 0.5, level, exp);
  assert.equal(f1Mid.floor, 2); // nearest floor halfway up
  assert.ok(f1Mid.y > getShowroomFloorY(1) + 1 && f1Mid.y < getShowroomFloorY(2) - 1);

  const f1Top = getShowroomWalkElevation(innerX, -runHalfZ - 0.5, getShowroomFloorY(2) - 0.3, level, exp);
  assert.equal(f1Top.floor, 2);
  assert.ok(Math.abs(f1Top.y - getShowroomFloorY(2)) < 0.05);

  // Continue on Floor 2 Back landing -> Flight 2 (Back -> Front on outer lane) -> reaches Floor 3 cleanly
  const f2Mid = getShowroomWalkElevation(outerX, 0, getShowroomFloorY(2) + FLOOR_HEIGHT * 0.5, level, exp);
  assert.ok(f2Mid.y > getShowroomFloorY(2) + 1 && f2Mid.y < getShowroomFloorY(3) - 1);

  const f2Top = getShowroomWalkElevation(outerX, runHalfZ + 0.5, getShowroomFloorY(3) - 0.3, level, exp);
  assert.equal(f2Top.floor, 3);
  assert.ok(Math.abs(f2Top.y - getShowroomFloorY(3)) < 0.05);

  // Elevator walk-in -> ride -> walk-out stays unclamped along shaft opening (|lz| <= 2.15)
  const insideShaft = resolveShowroomLocalMovement(
    -halfW - LIFT_WING_WIDTH * 0.5,
    0,
    getShowroomFloorY(1),
    1,
    level,
    exp,
    true,
    false,
  );
  assert.equal(insideShaft.exited, false);
  assert.ok(insideShaft.lx < -halfW);
  const exitShaft = resolveShowroomLocalMovement(-halfW + 0.5, 0, getShowroomFloorY(3), 3, level, exp, true, false);
  assert.equal(exitShaft.exited, false);
  assert.ok(exitShaft.lx > -halfW);
});

test('getFloorCarsAndEarnings isolates per-floor car counts and income rates', () => {
  const cars = [
    { instanceId: 'c1', carId: 't1-kei-micro', floor: 1, slot: 0 },
    { instanceId: 'c2', carId: 't1-kei-micro', floor: 1, slot: 1 },
    { instanceId: 'c3', carId: 't2-astra-tour', floor: 2, slot: 0 },
  ];
  const f1 = getFloorCarsAndEarnings(cars, 1);
  const f2 = getFloorCarsAndEarnings(cars, 2);
  const f3 = getFloorCarsAndEarnings(cars, 3);
  assert.equal(f1.count, 2);
  assert.equal(f1.incomePerSec, 0.04);
  assert.equal(f2.count, 1);
  assert.equal(f2.incomePerSec, 19.13);
  assert.equal(f3.count, 0);
  assert.equal(f3.incomePerSec, 0);
});

test('car level upgrades scale slightly reduced earnings smoothly without changing prices or upgrade costs', () => {
  assert.equal(CAR_INCOME_MULTIPLIER, 0.85);
  const astra = CAR_BY_ID['t2-astra-tour'];
  assert.equal(astra.price, 1500);
  assert.equal(astra.incomePerSec, 19.13);

  const swift = CAR_BY_ID['t1-pinto-box'];
  assert.equal(swift.price, 8);
  assert.equal(swift.incomePerSec, 0.14);

  const lv1Income = getEffectiveCarIncome(astra.incomePerSec, { carLevel: 1 });
  const lv6Income = getEffectiveCarIncome(astra.incomePerSec, { carLevel: 6 });
  const delta = Math.round((lv6Income - lv1Income) * 100) / 100;
  assert.ok(delta >= 2.3 && delta <= 2.8, `Expected ~$2.55/s boost over +5 levels, got +$${delta}/s`);

  // Low-income starter cars still see a steady positive income step every level
  const starter = CAR_BY_ID['t1-kei-micro'];
  assert.equal(starter.price, 1);
  assert.ok(starter.incomePerSec >= 0.01);
  const s1 = getEffectiveCarIncome(starter.incomePerSec, { carLevel: 1 });
  const s2 = getEffectiveCarIncome(starter.incomePerSec, { carLevel: 2 });
  assert.ok(s2 > s1, `Expected Lv 2 starter (${s2}) > Lv 1 starter (${s1})`);
});

test('mergePublicShowrooms keeps live WS car removals, slot moves, and structural upgrades without Firestore rollback', () => {
  const now = 5_000_000;
  const baseSr = (cars: PlacedCar[], level = 1, lights = 0, exp = 0, lift = false, updatedAt = now): PublicShowroomSummary => ({
    ownerUid: 'u2',
    ownerName: 'PlayerTwo',
    avatarColor: '#38bdf8',
    level,
    lightsLevel: lights,
    expansionLevel: exp,
    hasLift: lift,
    plotIndex: 2,
    incomePerSec: cars.length * 10,
    money: 5000,
    placedCars: cars,
    marketListings: [],
    ownedProperties: [],
    ownedPlots: [],
    updatedAt,
  });

  const selfSr = baseSr([], 1, 0, 0, false, now);
  selfSr.ownerUid = 'u1';
  selfSr.plotIndex = 0;

  // Player 2 picks up a car (placedCars shrinks 2 -> 1) and Firestore clock is 2s ahead of Node WS clock
  const olderFs2Cars = baseSr(
    [
      { instanceId: 'c1', carId: 't1-kei-micro', floor: 1, slot: 0 },
      { instanceId: 'c2', carId: 't1-kei-micro', floor: 1, slot: 1 },
    ],
    2,
    1,
    1,
    true,
    now + 2000,
  );
  const wsPickup1Car = baseSr(
    [{ instanceId: 'c1', carId: 't1-kei-micro', floor: 1, slot: 2 }],
    3,
    2,
    2,
    true,
    now,
  );

  const merged = mergePublicShowrooms(
    [olderFs2Cars],
    [wsPickup1Car],
    selfSr,
    new Set(['u1', 'u2']),
    new Map([['u2', now - 12_000]]),
    now,
    new Set(['u2']),
  );
  const res = merged.find((s) => s.ownerUid === 'u2');
  assert.equal(res?.placedCars.length, 1);
  assert.equal(res?.placedCars[0]?.slot, 2);
  assert.equal(res?.level, 3);
  assert.equal(res?.lightsLevel, 2);
  assert.equal(res?.expansionLevel, 2);

  // Even with larger Firestore clock skew (30s) on an active WS peer, WS car removal + outdoor listing stays intact
  const futureFs = baseSr(
    [{ instanceId: 'c1', carId: 't1-kei-micro', floor: 1, slot: 0 }],
    3,
    2,
    2,
    true,
    now + 30_000,
  );
  const wsOutdoor = baseSr([], 3, 2, 2, true, now);
  wsOutdoor.marketListings = [
    {
      slot: 0,
      instanceId: 'c1',
      carId: 't1-kei-micro',
      sellerUid: 'u2',
      sellerName: 'PlayerTwo',
      custom: { carLevel: 72 },
      price: 500,
      listedAt: now,
    },
  ];
  const mergedSkew = mergePublicShowrooms(
    [futureFs],
    [wsOutdoor],
    selfSr,
    new Set(['u1', 'u2']),
    new Map([['u2', now]]),
    now + 1000,
    new Set(['u2']),
  );
  const resSkew = mergedSkew.find((s) => s.ownerUid === 'u2');
  assert.equal(resSkew?.placedCars.length, 0);
  assert.equal(resSkew?.marketListings?.length, 1);
  assert.equal(resSkew?.marketListings?.[0]?.custom?.carLevel, 72);
});

test('branch plot cars support upgrades beyond Lv 70, customization, selling, and outdoor podium listing', () => {
  const sr = makeShowroom(500_000_000);
  const plotIndex = PURCHASABLE_LAND_PLOTS[0].plotIndex;
  assert.equal(applyBuyLandPlot(sr, plotIndex, []).ok, true);
  assert.equal(applyBuildLandShowroom(sr, plotIndex).ok, true);
  assert.equal(sr.ownedPlots?.length, 1);

  const carInst: PlacedCar = {
    instanceId: 'branch-car-1',
    carId: 't1-kei-micro',
    floor: 1,
    slot: 0,
    custom: { carLevel: 1 },
  };
  sr.ownedPlots![0].placedCars.push(carInst);

  // Upgrade branch showroom car to Lv 72 (> Lv 70) via batched steps
  for (const batch of [20, 20, 20, 11]) {
    const upg = applyCarLevelUpgrade(sr, 'branch-car-1', batch);
    assert.equal(upg.ok, true);
  }
  assert.equal(sr.ownedPlots![0].placedCars[0].custom?.carLevel, 72);
  assert.ok(sr.incomePerSec > 0);

  // Customize branch showroom car paint
  const cust = applyCarCustomize(sr, 'branch-car-1', { paintColor: '#ff0044' });
  assert.equal(cust.ok, true);
  assert.equal(sr.ownedPlots![0].placedCars[0].custom?.paintColor, '#ff0044');

  // List Lv 72 branch showroom car on outdoor podium -> removed from branch showroom, present outside with Lv 72
  const listed = applyListCarOnOutdoorPodium(sr, 'branch-car-1', 0, 999);
  assert.equal(listed.ok, true);
  assert.equal(sr.ownedPlots![0].placedCars.length, 0);
  assert.equal(sr.marketListings?.length, 1);
  assert.equal(sr.marketListings![0].custom?.carLevel, 72);
  assert.equal(sr.marketListings![0].custom?.paintColor, '#ff0044');

  // Unlist returns it (or sell directly from branch plot works cleanly)
  const unlisted = applyUnlistOutdoorPodiumCar(sr, 'branch-car-1', { floor: 1, slot: 0 });
  assert.equal(unlisted.ok, true);
  assert.equal(sr.marketListings?.length, 0);
  sr.placedCars = [];
  sr.ownedPlots![0].placedCars.push(carInst);
  const sold = applySellCar(sr, 'branch-car-1');
  assert.equal(sold.ok, true);
  assert.equal(sr.ownedPlots![0].placedCars.length, 0);
});

test('smoothVelocityEstimate responds cleanly to high-rate WS samples when minDtSec and baseAlpha are tuned', () => {
  const est = smoothVelocityEstimate({
    dx: 0.24,
    dy: 0.17,
    dz: 0,
    dtSec: 0.018,
    prevVx: 0,
    prevVy: 9.4,
    prevVz: 0,
    isGroundedIdle: false,
    minDtSec: 0.012,
    baseAlpha: 0.78,
  });
  assert.ok(est.vx > 8.0, `Expected responsive vx (>8.0), got ${est.vx}`);
  assert.ok(est.vy > 8.5, `Expected upward jump vy preserved (>8.5), got ${est.vy}`);
});

test('deduplicateShowroomVehicles and deduplicatePublicShowroomSummary prevent duplicate cars across podiums or slots', () => {
  const sr = makeShowroom(50_000);
  sr.plotIndex = 3;
  sr.marketListings = [
    {
      slot: 0,
      instanceId: 'dup-car-1',
      carId: 't1-spark-eco',
      sellerUid: 'test-user',
      sellerName: 'Tester',
      custom: { carLevel: 72 },
      price: 1500,
      listedAt: 1000,
    },
    {
      // Duplicate outdoor slot 0 and duplicate instanceId
      slot: 0,
      instanceId: 'other-car-outside',
      carId: 't1-kei-micro',
      sellerUid: 'test-user',
      sellerName: 'Tester',
      custom: { carLevel: 70 },
      price: 900,
      listedAt: 1000,
    },
  ];
  // Same instanceId mistakenly duplicated into carriedCar, indoor placedCars, branch plot, and garage
  sr.carriedCar = { instanceId: 'dup-car-1', carId: 't1-spark-eco', custom: { carLevel: 72 } };
  sr.placedCars = [
    { instanceId: 'dup-car-1', carId: 't1-spark-eco', floor: 1, slot: 0, custom: { carLevel: 72 } },
    { instanceId: 'indoor-car-1', carId: 't1-civic-94', floor: 1, slot: 1 },
    { instanceId: 'indoor-car-dup-slot', carId: 't1-corsa-rs', floor: 1, slot: 1 },
  ];
  sr.ownedPlots = [
    {
      plotIndex: 1004,
      built: true,
      level: 1,
      lightsLevel: 0,
      expansionLevel: 0,
      hasLift: false,
      placedCars: [{ instanceId: 'dup-car-1', carId: 't1-spark-eco', floor: 1, slot: 0 }],
    },
  ];
  sr.garage = [
    { instanceId: 'dup-car-1', carId: 't1-spark-eco' },
    { instanceId: 'garage-car-1', carId: 't1-swift-gt' },
  ];

  deduplicateShowroomVehicles(sr);

  // Listed outdoor podium car wins and NEVER remains in carriedCar, indoor placedCars, branch placedCars, or garage
  assert.equal(sr.marketListings?.length, 1);
  assert.equal(sr.marketListings?.[0]?.instanceId, 'dup-car-1');
  assert.equal(sr.carriedCar, null);
  assert.deepEqual(sr.placedCars.map((c) => c.instanceId), ['indoor-car-1']);
  assert.equal(sr.ownedPlots?.[0]?.placedCars.length, 0);
  assert.deepEqual(sr.garage.map((g) => g.instanceId), ['garage-car-1']);

  // Public summary deduplication also ensures an outdoor car never coexists indoors for remote viewers
  const pub = deduplicatePublicShowroomSummary({
    ownerUid: 'u2',
    ownerName: 'ViewerTarget',
    avatarColor: '#38bdf8',
    level: 1,
    plotIndex: 4,
    incomePerSec: 10,
    money: 1000,
    placedCars: [
      { instanceId: 'car-x', carId: 't1-spark-eco', floor: 1, slot: 0, custom: { carLevel: 70 } },
      { instanceId: 'car-y', carId: 't1-civic-94', floor: 1, slot: 1 },
    ],
    marketListings: [
      {
        slot: 1,
        instanceId: 'car-x',
        carId: 't1-spark-eco',
        sellerUid: 'u2',
        sellerName: 'ViewerTarget',
        custom: { carLevel: 70 },
        price: 1200,
        listedAt: 5000,
      },
    ],
    ownedProperties: [],
    updatedAt: 5000,
  });
  assert.equal(pub.marketListings?.length, 1);
  assert.equal(pub.placedCars.some((c) => c.instanceId === 'car-x'), false);
  assert.deepEqual(pub.placedCars.map((c) => c.instanceId), ['car-y']);

  // Buying a player's own primary plotIndex is rejected cleanly
  const selfConflict = applyBuyLandPlot(sr, sr.plotIndex, []);
  assert.equal(selfConflict.ok, false);
});

test('applyMarketBuy accurately compares numeric/string-coerced balances and transfers money & car cleanly', () => {
  const seller = makeShowroom(1000);
  seller.ownerUid = 'seller-num';
  seller.ownerName = 'SellerNum';
  seller.marketListings = [
    {
      slot: 0,
      instanceId: 'podium-car-1',
      carId: 't1-spark-eco',
      sellerUid: 'seller-num',
      sellerName: 'SellerNum',
      price: '2500' as unknown as number,
      listedAt: 1000,
      custom: { carLevel: 72 },
    },
    {
      slot: 1,
      instanceId: 'podium-car-2',
      carId: 't1-civic-94',
      sellerUid: 'seller-num',
      sellerName: 'SellerNum',
      price: 999.99,
      listedAt: 1001,
      custom: { carLevel: 70 },
    },
  ];

  // Buyer has exact price represented as string/float without false "Not enough money"
  const buyer = makeShowroom('2500' as unknown as number);
  buyer.ownerUid = 'buyer-num';
  buyer.ownerName = 'BuyerNum';

  const buyExact = applyMarketBuy(buyer, seller, 'podium-car-1');
  assert.equal(buyExact.ok, true);
  assert.equal(buyer.money, 0);
  assert.equal(seller.money, 3500);
  assert.equal(seller.marketListings.length, 1);
  assert.equal(buyer.garage.some((g) => g.instanceId === 'podium-car-1'), true);

  // Floating point boundary (999.99 - 0.0000001) still succeeds cleanly
  buyer.money = 999.99 - 1e-7;
  const buyFloat = applyMarketBuy(buyer, seller, 'podium-car-2');
  assert.equal(buyFloat.ok, true);
  assert.equal(buyer.money, 0);
  assert.equal(seller.money, 4499.99);
  assert.equal(seller.marketListings.length, 0);
  assert.equal(buyer.garage.some((g) => g.instanceId === 'podium-car-2'), true);
});






