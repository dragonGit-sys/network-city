import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROOM,
  SPAWN,
  BOXES,
  STATIONS,
  stationById,
  createRoomSite,
  nearestStation,
} from '../src/interior/layout.js';
import { isBlocked, movePlayer, PLAYER_RADIUS } from '../src/pov/player.js';
import { cameraBlocked } from '../src/pov/camera.js';
import { SPLICE_STEPS, STEP_STATIONS } from '../src/state/fiberlab.js';

const site = createRoomSite();

test('pemain muncul di tempat yang bebas, di dalam ruangan', () => {
  assert.equal(isBlocked(site, SPAWN.x, SPAWN.z), false);
  assert.ok(Math.abs(SPAWN.x) < ROOM.halfW && Math.abs(SPAWN.z) < ROOM.halfD);
});

test('dinding dan perabot menghalangi; ruang kosong tidak', () => {
  assert.equal(isBlocked(site, ROOM.halfW + 1, 0), true, 'di luar dinding timur');
  assert.equal(isBlocked(site, 0, -ROOM.halfD - 1), true, 'di luar dinding utara');
  assert.equal(isBlocked(site, ROOM.halfW - 0.1, 0), true, 'menempel dinding (radius badan)');
  const bench = BOXES.find((b) => b.id === 'bench');
  assert.equal(isBlocked(site, (bench.minX + bench.maxX) / 2, (bench.minZ + bench.maxZ) / 2), true);
  assert.equal(isBlocked(site, bench.minX - 0.1, bench.minZ + 0.1), true, 'sisi meja memperhitungkan radius');
  assert.equal(isBlocked(site, 0, 0), false);
  // Kamera orang ketiga memakai pemeriksaan yang sama.
  assert.equal(cameraBlocked(site, ROOM.halfW + 2, 0), true);
  assert.equal(cameraBlocked(site, 0, 0), false);
});

test('semua stasiun punya id unik dan posisi berdiri yang bebas', () => {
  assert.equal(new Set(STATIONS.map((s) => s.id)).size, STATIONS.length);
  for (const s of STATIONS) {
    assert.equal(isBlocked(site, s.x, s.z), false, `${s.id}: tempat berdiri tidak boleh di dalam perabot/dinding`);
    assert.ok(s.r > 0);
    assert.ok(Math.hypot(s.at.x - s.x, s.at.z - s.z) > 0.3, `${s.id}: benda yang dihadap tidak boleh di bawah kaki`);
  }
});

test('stasiun cukup berjauhan sehingga "terdekat" tidak ambigu', () => {
  for (let i = 0; i < STATIONS.length; i += 1) {
    for (let j = i + 1; j < STATIONS.length; j += 1) {
      const a = STATIONS[i];
      const b = STATIONS[j];
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      assert.ok(d >= 1.9, `${a.id} dan ${b.id} hanya ${d.toFixed(2)} m`);
      // Berdiri tepat di satu stasiun tidak boleh masuk jangkauan yang lain.
      assert.equal(nearestStation(a.x, a.z)?.id, a.id, `berdiri di ${a.id} memilih stasiun lain`);
    }
  }
});

test('lab: setiap tahap splicing punya stasiun, ditambah OPM, papan, dan pintu', () => {
  const ids = new Set(STATIONS.map((s) => s.id));
  for (const step of SPLICE_STEPS) assert.ok(ids.has(step.station), `stasiun ${step.station} ada di ruangan`);
  assert.deepEqual([...STEP_STATIONS], SPLICE_STEPS.map((s) => s.station));
  for (const id of ['opm', 'board', 'pcNoc', 'pcLab', 'door']) assert.ok(ids.has(id), id);
  assert.equal(stationById('rak').kind, 'splice');
  assert.equal(stationById('tidak-ada'), null);
});

test('nearestStation: dalam jangkauan, di luar jangkauan, dan pilih yang terdekat', () => {
  const door = stationById('door');
  assert.equal(nearestStation(door.x, door.z)?.id, 'door');
  // Tepat di luar jangkauan pintu (ke arah tengah ruangan) tidak ada stasiun mana pun.
  assert.equal(nearestStation(door.x, door.z - door.r - 0.3), null);
  assert.equal(nearestStation(0, 0), null, 'tengah ruangan kosong tidak dekat apa pun');
  const strip = stationById('strip');
  // Sedikit di antara strip dan clean, lebih dekat ke clean.
  assert.equal(nearestStation(strip.x + 1.3, strip.z)?.id, 'clean');
});

/** Pencarian lebar (BFS) di grid 0,25 m memakai aturan tabrakan yang sama dengan permainan. */
function reachable(from, step = 0.25) {
  const key = (ix, iz) => `${ix},${iz}`;
  const toCell = (v) => Math.round(v / step);
  const start = [toCell(from.x), toCell(from.z)];
  const seen = new Set([key(...start)]);
  const queue = [start];
  while (queue.length) {
    const [ix, iz] = queue.shift();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = ix + dx;
      const nz = iz + dz;
      const k = key(nx, nz);
      if (seen.has(k)) continue;
      if (isBlocked(site, nx * step, nz * step)) continue;
      seen.add(k);
      queue.push([nx, nz]);
    }
  }
  return (x, z) => seen.has(key(toCell(x), toCell(z)));
}

test('semua stasiun bisa dicapai dengan berjalan dari pintu', () => {
  const can = reachable(SPAWN);
  for (const s of STATIONS) assert.ok(can(s.x, s.z), `${s.id} tidak terjangkau dari pintu`);
});

test('berjalan lurus ke dinding berhenti di dalam ruangan (tidak menembus)', () => {
  const player = { x: SPAWN.x, z: SPAWN.z, yaw: Math.PI / 2, pitch: 0 }; // menghadap barat
  for (let i = 0; i < 400; i += 1) movePlayer(player, { forward: 1, dt: 0.05, site });
  assert.ok(player.x > -ROOM.halfW && player.x < ROOM.halfW);
  assert.ok(player.x <= -ROOM.halfW + PLAYER_RADIUS + 0.2, `berhenti di dinding barat (x=${player.x.toFixed(2)})`);
  assert.equal(isBlocked(site, player.x, player.z), false);
});
