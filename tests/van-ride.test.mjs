import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createSiteWork,
  rideableTicket,
  vanBusyWith,
  rideStatusText,
  REPAIR_SECONDS,
  FALLBACK_SECONDS,
} from '../src/pov/site-work.js';
import { TechnicianVan } from '../src/world/vehicle.js';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  spawnTicket,
  dispatchTo,
  resolveNoc,
  placeNode,
  confirmNode,
  finishBuilds,
  startCable,
  stepGame,
} from '../src/state/game.js';
import { serializeGame, restoreGame } from '../src/state/save.js';

// TechnicianVan memakai window.setTimeout untuk menyembunyikan van setelah tiba.
globalThis.window ??= { setTimeout: () => 0 };

const always = () => true;

// ---------------------------------------------------------------- timer lokasi

test('perbaikan selesai tepat REPAIR_SECONDS dan hanya sekali', () => {
  const work = createSiteWork();
  assert.equal(work.startRepair('T-1', 100), true);
  assert.equal(work.startRepair('T-2', 100), false, 'tidak boleh dua perbaikan sekaligus');
  assert.equal(work.repairLeft('T-1', 101), REPAIR_SECONDS - 1);
  assert.equal(work.repairLeft('T-2', 101), 0);
  assert.deepEqual(work.tick(100 + REPAIR_SECONDS - 0.01, always), []);
  assert.deepEqual(work.tick(100 + REPAIR_SECONDS, always), [{ type: 'repair-done', ticketId: 'T-1' }]);
  assert.deepEqual(work.tick(200, always), [], 'tidak terulang');
  assert.equal(work.repair, null);
});

test('jaring pengaman: tunduk pada jam game, dibatalkan bila perbaikan dimulai', () => {
  const work = createSiteWork();
  assert.equal(work.armFallback('T-1', 50), true);
  assert.equal(work.armFallback('T-2', 50), false, 'tidak menimpa yang sudah ada');
  assert.equal(work.fallbackLeft(50), FALLBACK_SECONDS);
  assert.equal(work.fallbackLeft(55), FALLBACK_SECONDS - 5);
  assert.equal(work.fallbackLeft(999), 0);

  // Jam game berhenti (jeda): tidak ada kemajuan, tidak ada kejadian.
  assert.deepEqual(work.tick(50, always), []);

  // Pemain menekan Perbaiki: jaring pengaman mati dan perbaikan menggantikannya.
  assert.equal(work.startRepair('T-1', 53), true);
  assert.equal(work.fallback, null);
  assert.equal(work.fallbackLeft(53), null);
  assert.equal(work.armFallback('T-1', 53), false, 'perbaikan berjalan: jaring pengaman tidak perlu');
});

test('jaring pengaman selesai setelah FALLBACK_SECONDS', () => {
  const work = createSiteWork();
  work.armFallback('T-9', 10);
  assert.deepEqual(work.tick(10 + FALLBACK_SECONDS - 0.1, always), []);
  assert.deepEqual(work.tick(10 + FALLBACK_SECONDS, always), [{ type: 'fallback-done', ticketId: 'T-9' }]);
  assert.equal(work.fallback, null);
});

test('tiket ditutup lewat jalur lain: timer dibuang tanpa menyelesaikannya lagi', () => {
  const work = createSiteWork();
  work.startRepair('T-1', 0);
  assert.equal(work.cancel('T-1'), true);
  assert.equal(work.cancel('T-1'), false);
  assert.deepEqual(work.tick(99, always), []);

  work.armFallback('T-2', 0);
  const lost = work.tick(1, (id) => id !== 'T-2');
  assert.deepEqual(lost, [{ type: 'fallback-lost', ticketId: 'T-2' }]);

  work.startRepair('T-3', 0);
  assert.deepEqual(work.tick(1, () => false), [{ type: 'repair-lost', ticketId: 'T-3' }]);
});

test('disarmFallback dan clear', () => {
  const work = createSiteWork();
  work.armFallback('T-1', 0);
  work.disarmFallback();
  assert.equal(work.fallback, null);
  work.startRepair('T-1', 0);
  work.clear();
  assert.equal(work.repair, null);
});

// ---------------------------------------------------------------- aturan van

test('tiket yang boleh dinaiki: NOC/feeder terbuka, sudah dikirim, bukan kru/latihan', () => {
  const base = { state: 'open', type: 'noc', payload: { dispatched: true } };
  assert.equal(rideableTicket(base), true);
  assert.equal(rideableTicket({ ...base, type: 'feeder' }), true);
  assert.equal(rideableTicket({ ...base, payload: { dispatched: false } }), false, 'belum dikirim');
  assert.equal(rideableTicket({ ...base, payload: { dispatched: true, delegate: { member: 'x' } } }), false, 'kru');
  assert.equal(rideableTicket({ ...base, practice: true }), false, 'latihan tutorial');
  assert.equal(rideableTicket({ ...base, state: 'done' }), false);
  assert.equal(rideableTicket({ ...base, type: 'soc' }), false);
  assert.equal(rideableTicket(null), false);
});

test('hanya satu van: sibuk bila menuju atau parkir untuk tiket terbuka lain', () => {
  const open = (id) => id === 'T-1';
  const driving = { state: 'driving', returning: false, hold: false };
  assert.equal(vanBusyWith(driving, 'T-1', 'T-2', open), 'T-1');
  assert.equal(vanBusyWith(driving, 'T-1', 'T-1', open), null, 'tiket yang sama boleh dikirim ulang');
  assert.equal(vanBusyWith({ ...driving, returning: true }, 'T-1', 'T-2', open), null, 'van pulang bebas');
  assert.equal(vanBusyWith({ state: 'arrived', hold: true }, 'T-1', 'T-2', open), 'T-1', 'parkir menunggu perbaikan');
  assert.equal(vanBusyWith({ state: 'arrived', hold: false }, 'T-1', 'T-2', open), null);
  assert.equal(vanBusyWith(driving, 'T-1', 'T-2', () => false), null, 'tiket lama sudah tutup');
  assert.equal(vanBusyWith(driving, null, 'T-2', open), null, 'van belum bertugas');
  assert.equal(vanBusyWith({ state: 'idle' }, 'T-1', 'T-2', open), null);
});

test('teks ETA', () => {
  assert.equal(rideStatusText('ODP-03', 42), 'Menuju ODP-03 · 0:42');
  assert.equal(rideStatusText('ODC-1', 61.2), 'Menuju ODC-1 · 1:02');
  assert.equal(rideStatusText('ODP-01', 0), 'Menuju ODP-01 · 0:00');
  assert.equal(rideStatusText('ODP-01', -5), 'Menuju ODP-01 · 0:00');
  assert.equal(rideStatusText('ODP-01', Number.NaN), 'Menuju ODP-01 · 0:00');
});

// ---------------------------------------------------------------- TechnicianVan

const pts = (...xs) => xs.map(([x, z]) => ({ x, z }));
const route = pts([0, 0], [100, 0], [100, 100]);

test('van: ETA, tiba memanggil onArrive sekali, hold menahan van tetap terlihat', () => {
  const scene = { add() {}, remove() {} };
  const van = new TechnicianVan(scene);
  let arrived = 0;
  assert.equal(van.send(route, { onArrive: () => { arrived += 1; } }), true);
  assert.equal(van.state, 'driving');
  assert.equal(van.returning, false);
  assert.ok(Math.abs(van.eta - 200 / 26) < 0.01, `eta ${van.eta}`);

  van.holdAtArrival();
  van.update(100 / 26); // sampai tikungan
  assert.equal(van.state, 'driving');
  van.update(10); // lewat tujuan
  assert.equal(van.state, 'arrived');
  assert.equal(arrived, 1);
  assert.equal(van.group.visible, true, 'ditahan: tetap terlihat');
  van.update(5);
  assert.equal(arrived, 1, 'onArrive tidak terulang');
});

test('van: skipToEnd langsung tiba tanpa memajukan waktu', () => {
  const van = new TechnicianVan({ add() {}, remove() {} });
  let arrived = 0;
  van.send(route, { onArrive: () => { arrived += 1; } });
  van.holdAtArrival();
  assert.equal(van.skipToEnd(), true);
  assert.equal(van.state, 'arrived');
  assert.equal(arrived, 1);
  assert.equal(van.eta, 0);
  assert.equal(van.skipToEnd(), false, 'van sudah tiba');
});

test('van: sendHome menandai returning, tidak bisa dinaiki, dan release membersihkan', () => {
  const van = new TechnicianVan({ add() {}, remove() {} });
  let home = 0;
  assert.equal(van.sendHome(route, { onArrive: () => { home += 1; } }), true);
  assert.equal(van.state, 'driving');
  assert.equal(van.returning, true);
  van.update(60);
  assert.equal(home, 1);

  // Pengiriman berikutnya membatalkan status pulang.
  van.send(route, {});
  assert.equal(van.returning, false);

  van.sendHome(route, {});
  van.release();
  assert.equal(van.returning, false);
  assert.equal(van.state, 'idle');
  assert.equal(van.group.visible, false);

  assert.equal(van.sendHome(pts([0, 0]), {}), false, 'rute tidak valid melepas van');
  assert.equal(van.state, 'idle');
});

// ---------------------------------------------------------------- state: hasil sama dan simpanan

const city = buildCity(JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url))));

function networkGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.money = 200_000_000;
  const t = game.topology;
  const near = [...t.component.ids]
    .map((id) => t.graph.nodes[id])
    .sort((a, b) => Math.hypot(a.x - t.pop.x, a.z - t.pop.z) - Math.hypot(b.x - t.pop.x, b.z - t.pop.z));
  const at = (d) => near.find((n) => Math.hypot(n.x - t.pop.x, n.z - t.pop.z) > d);
  const a = at(260);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  startCable(game, odc.id, 'galian');
  for (let i = 0; i < 8000 && game.works.length; i += 1) stepGame(game, 0.05);
  const b = at(380);
  const odp = placeNode(game, 'odp', b.x, b.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  for (let i = 0; i < 8000 && game.works.length; i += 1) stepGame(game, 0.05);
  game.nextSpawn = 1e9;
  return { game, odp };
}

test('menyelesaikan di lokasi memberi hasil yang sama dengan jalur otomatis', () => {
  const run = () => {
    const { game, odp } = networkGame();
    const ticket = spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'los' });
    assert.ok(ticket);
    const live = game.tickets.find((t) => t.id === ticket.id);
    assert.ok(dispatchTo(game, odp.id).ok);
    return { game, live };
  };
  const auto = run();
  const manual = run();

  // Jalur otomatis: van tiba lalu resolveNoc. Jalur POV: tandai naik/di lokasi, tunggu timer, lalu resolveNoc.
  manual.live.payload.ride = true;
  manual.live.payload.onSite = true;
  const work = createSiteWork();
  work.startRepair(manual.live.id, manual.game.elapsed);
  const events = work.tick(manual.game.elapsed + REPAIR_SECONDS, always);
  assert.deepEqual(events.map((e) => e.type), ['repair-done']);

  const a = resolveNoc(auto.game, auto.live.id);
  const m = resolveNoc(manual.game, manual.live.id);
  assert.ok(a && m);
  assert.equal(manual.game.money, auto.game.money);
  assert.equal(manual.game.sla, auto.game.sla);
  assert.equal(manual.game.reputation, auto.game.reputation);
  assert.equal(manual.live.state, 'done');
  assert.equal(
    manual.game.tickets.filter((t) => t.state === 'open' && (t.type === 'noc' || t.type === 'feeder')).length,
    0,
    'tidak ada tiket NOC yang menggantung',
  );
});

test('muat simpanan membuang penanda sesi POV (ride, onSite)', () => {
  const { game, odp } = networkGame();
  const ticket = spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'los' });
  const live = game.tickets.find((t) => t.id === ticket.id);
  dispatchTo(game, odp.id);
  live.payload.ride = true;
  live.payload.onSite = true;

  const data = JSON.parse(JSON.stringify(serializeGame(game)));
  const fresh = createGame(buildTopology(city));
  assert.ok(restoreGame(fresh, data), 'simpanan valid');
  const restored = fresh.tickets.find((t) => t.id === ticket.id);
  assert.ok(restored, 'tiket terpulihkan');
  assert.equal(restored.payload.dispatched, true, 'status kirim tetap');
  assert.equal('ride' in restored.payload, false);
  assert.equal('onSite' in restored.payload, false);
});
