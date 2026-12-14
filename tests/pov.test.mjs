import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYER_RADIUS,
  findSpawn,
  isBlocked,
  movePlayer,
  withinBounds,
  yawToFace,
  viewDirection,
} from '../src/pov/player.js';
import { boomFraction, cameraTargets } from '../src/pov/camera.js';

/** Site tiruan: kotak bangunan + obstacle lingkaran. */
function makeSite({ buildings = [], obstacles = [] } = {}) {
  return {
    inBuilding(x, z, r = 0) {
      return buildings.some(
        (b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r,
      );
    },
    obstacles: new Map(obstacles.map((o, i) => [i, o])),
    roadClearance: () => 0,
  };
}

test('isBlocked mendeteksi gedung dan obstacle', () => {
  const site = makeSite({
    buildings: [{ minX: -2, maxX: 2, minZ: -2, maxZ: 2 }],
    obstacles: [{ x: 10, z: 0, r: 1 }],
  });
  assert.equal(isBlocked(site, 0, 0), true);
  assert.equal(isBlocked(site, 5, 0), false);
  assert.equal(isBlocked(site, 10, 0), true);
  assert.equal(isBlocked(site, 10, 3), false);
});

test('findSpawn keluar dari gedung dan tidak menabrak obstacle', () => {
  const site = makeSite({
    buildings: [{ minX: -6, maxX: 6, minZ: -6, maxZ: 6 }],
    obstacles: [{ x: 8, z: 0, r: 1 }],
  });
  const spot = findSpawn(site, 0, 0, { max: 12 });
  assert.ok(spot, 'harus ada titik');
  assert.equal(isBlocked(site, spot.x, spot.z), false);
  assert.ok(Math.hypot(spot.x, spot.z) >= 6, 'di luar gedung');
});

test('findSpawn menggeser pemain dari tiang ODP', () => {
  const site = makeSite({ obstacles: [{ x: 0, z: 0, r: 0.6 }] });
  const spot = findSpawn(site, 0, 0, { max: 5 });
  assert.ok(spot);
  assert.ok(Math.hypot(spot.x, spot.z) >= 0.6 + PLAYER_RADIUS);
});

test('movePlayer maju ke utara dan berhenti di dinding', () => {
  // Dinding di x >= 1; pemain berjalan ke timur (yaw -PI/2).
  const site = {
    inBuilding(x, z, r = 0) {
      return x + r > 1 && Math.abs(z) < 20;
    },
    obstacles: new Map(),
  };
  const player = { x: 0, z: 0, yaw: -Math.PI / 2, pitch: 0 };
  movePlayer(player, { forward: 1, dt: 1, site });
  assert.ok(player.x > 0.5, 'sudah bergerak');
  assert.ok(player.x <= 1 - PLAYER_RADIUS + 1e-6, 'tidak menembus dinding');
  assert.ok(Math.abs(player.z) < 1e-6, 'tidak menyimpang');
});

test('movePlayer menggeser di dinding, bukan berhenti total', () => {
  const site = {
    inBuilding(x, z, r = 0) {
      return x + r > 1 && Math.abs(z) < 20;
    },
    obstacles: new Map(),
  };
  const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const result = movePlayer(player, { forward: 1, strafe: 1, dt: 1, site });
  assert.equal(result.moved, true);
  assert.ok(player.x <= 1 - PLAYER_RADIUS + 1e-6, 'x tertahan dinding');
  assert.ok(player.z < -1, 'z tetap meluncur ke utara');
});

test('movePlayer memakai kecepatan lari', () => {
  const site = makeSite();
  const walk = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const run = { x: 0, z: 0, yaw: 0, pitch: 0 };
  movePlayer(walk, { forward: 1, dt: 0.5, site });
  movePlayer(run, { forward: 1, dt: 0.5, site, run: true });
  assert.ok(Math.abs(run.z) > Math.abs(walk.z));
});

test('movePlayer berhenti di batas jelajah kerja', () => {
  const site = makeSite();
  const player = { x: 0, z: -1.5, yaw: 0, pitch: 0 };
  const bounds = { x: 0, z: 0, r: 2 };
  movePlayer(player, { forward: 1, dt: 1, site, bounds });
  assert.ok(withinBounds(player.x, player.z, bounds));
  assert.ok(player.z >= -2 - 1e-6, `z ${player.z}`);
  assert.equal(withinBounds(0, 0, null), true);
  assert.equal(withinBounds(3, 0, bounds), false);
});

test('yawToFace dan viewDirection konsisten', () => {
  const yaw = yawToFace(0, 0, 0, -10); // menghadap utara
  assert.ok(Math.abs(yaw) < 1e-9);
  const dir = viewDirection(yaw);
  assert.ok(Math.abs(dir.x) < 1e-9);
  assert.ok(dir.z < -0.99);
});

test('boomFraction memendek saat kamera menabrak gedung', () => {
  const blocked = (x) => x < -2;
  const frac = boomFraction(0, 0, -3.4, 0, blocked);
  assert.ok(frac > 0.3 && frac < 1, `frac ${frac}`);
  assert.equal(boomFraction(0, 0, -3.4, 0, () => false), 1);
});

test('cameraTargets orang ketiga berada di belakang, orang pertama di mata', () => {
  const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const third = cameraTargets(player, 'third', () => false);
  assert.ok(third.pos.z > 3, 'kamera di belakang (selatan)');
  assert.ok(third.look.z < 0, 'melihat ke utara');
  assert.equal(third.headVisible, true);

  const first = cameraTargets(player, 'first', () => false);
  assert.ok(Math.abs(first.pos.z) < 0.2, 'kamera di posisi pemain');
  assert.ok(first.pos.y > 1.5 && first.pos.y < 1.8, 'setinggi mata');
  assert.equal(first.headVisible, false);
});
