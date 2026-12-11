import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  stepGame,
  placeNode,
  confirmNode,
  startCable,
  installHouse,
  spawnTicket,
  finishBuilds,
} from '../src/state/game.js';
import { LEVELS } from '../src/state/levels.js';
import {
  createProgress,
  sanitizeProgress,
  recordLevelResult,
  totalStars,
  isUnlocked,
  startLevel,
  nextLevel,
  retryLevel,
  snapshotLevel,
  MAX_STARS,
} from '../src/state/campaign.js';
import { serializeGame, restoreGame, saveSummary, saveProblem, SAVE_VERSION } from '../src/state/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function levelGame(level = 1) {
  const game = createGame(buildTopology(city), 987654, { level });
  startGame(game);
  startLevel(game, level);
  game.network.firstOdcReady = true;
  game.outbox.length = 0;
  return game;
}

function roadSpotAway(game, d) {
  const t = game.topology;
  let best = null;
  for (const id of t.component.ids) {
    const n = t.graph.nodes[id];
    const err = Math.abs(Math.hypot(n.x - t.pop.x, n.z - t.pop.z) - d);
    if (!best || err < best.err) best = { n, err };
  }
  return best.n;
}

function runUntilIdle(game, seconds = 400) {
  for (let i = 0; i < seconds * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

/** ODC + feeder + ODP + distribusi + pelanggan. */
function buildNetwork(game) {
  const a = roadSpotAway(game, 170);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  assert.ok(ticket, 'butuh tiket rtnet');
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  assert.ok(startCable(game, odp.id, 'galian').ok);
  runUntilIdle(game);
  let installed = 0;
  for (const id of ticket.payload.houseIds) {
    if (installed >= 2) break;
    if (installHouse(game, id).ok) installed += 1;
  }
  assert.ok(installed >= 1);
  game.outbox.length = 0;
}

const shape = (game) => ({
  money: game.money,
  subs: game.subscribers,
  odcs: game.topology.odcs.length,
  odps: game.topology.odps.length,
  poles: game.topology.poles.length,
  installed: game.topology.houses.filter((h) => h.installed).length,
  level: game.level,
  day: game.day,
});

test('progres kampanye: bintang terbaik, buka level berikut, tamat di level 5', () => {
  const p = createProgress();
  assert.deepEqual(p, { unlocked: 1, stars: [0, 0, 0, 0, 0], finished: false });
  assert.ok(isUnlocked(p, 1) && !isUnlocked(p, 2));
  recordLevelResult(p, 1, 0);
  assert.equal(p.unlocked, 1, '0 bintang tidak membuka level berikut');
  recordLevelResult(p, 1, 2);
  assert.equal(p.unlocked, 2);
  recordLevelResult(p, 1, 1);
  assert.equal(p.stars[0], 2, 'yang disimpan bintang terbaik');
  recordLevelResult(p, 5, 3);
  assert.ok(p.finished);
  assert.equal(totalStars(p), 5);
  assert.equal(MAX_STARS, 15);
});

test('sanitizeProgress memulihkan data rusak dan menjaga level terbuka konsisten', () => {
  assert.deepEqual(sanitizeProgress(null), createProgress());
  const p = sanitizeProgress({ unlocked: 99, stars: [3, 9, 'x', 1, -2], finished: true });
  assert.deepEqual(p.stars, [3, 0, 0, 1, 0]);
  assert.equal(p.unlocked, 5, 'level 4 berbintang membuka level 5');
  assert.equal(p.finished, false, 'tamat hanya sah bila level 5 berbintang');
  const q = sanitizeProgress({ stars: [1, 0, 0, 0, 0], unlocked: 1 });
  assert.equal(q.unlocked, 2);
});

test('startLevel: jaringan dan pelanggan terbawa, kas bertambah, hari dan SLA direset', () => {
  const game = levelGame(1);
  buildNetwork(game);
  game.day = 3;
  game.sla = 70;
  game.status = 'won';
  const before = shape(game);
  assert.ok(nextLevel(game));
  const after = shape(game);
  assert.equal(after.level, 2);
  assert.equal(after.day, 1);
  assert.equal(after.money, before.money + LEVELS[1].addCash);
  assert.equal(game.sla, 100);
  for (const k of ['subs', 'odcs', 'odps', 'poles', 'installed']) assert.equal(after[k], before[k], k);
  assert.equal(game.status, 'playing');
  assert.equal(game.tickets.length, 0);
  assert.equal(game.outbox.at(-1).type, 'level-start');
  // Tidak bisa maju bila level belum dimenangkan, atau sudah level terakhir.
  assert.equal(nextLevel(game), false);
  game.status = 'won';
  game.level = 5;
  assert.equal(nextLevel(game), false);
});

test('snapshot level tidak bersarang dan membawa jaringan saat level dimulai', () => {
  const game = levelGame(1);
  buildNetwork(game);
  game.status = 'won';
  nextLevel(game);
  const snap = game.levelSnapshot;
  assert.equal(snap.levelSnapshot, null, 'snapshot tidak membawa snapshot lain');
  assert.equal(snap.game.level, 2);
  assert.equal(snap.topology.odps.length, 1);
  const size = JSON.stringify(snap).length;
  game.status = 'won';
  nextLevel(game);
  assert.ok(JSON.stringify(game.levelSnapshot).length < size * 1.2, 'ukuran snapshot tidak menumpuk');
});

test('ulangi level mengembalikan jaringan dan kas ke awal level, lalu game tetap berjalan', () => {
  const game = levelGame(1);
  buildNetwork(game);
  game.status = 'won';
  nextLevel(game);
  const atStart = shape(game);
  // Bermain di level 2: tambah ODP, habiskan kas, ganti hari, lalu gagal.
  const b = roadSpotAway(game, 330);
  const extra = placeNode(game, 'odp', b.x, b.z).node;
  confirmNode(game, extra.id);
  finishBuilds(game);
  game.money -= 3_000_000;
  game.day = 3;
  game.subscribers += 5;
  game.status = 'lost';
  assert.notDeepEqual(shape(game), atStart);

  assert.ok(retryLevel(game));
  assert.deepEqual(shape(game), atStart);
  assert.equal(game.status, 'playing');
  assert.equal(game.paused, false);
  assert.equal(game.topology.nodes.has(extra.id), false, 'ODP tambahan hilang dari indeks node');
  assert.equal(game.topology.site.obstacles.has(extra.id), false, 'penghalangnya ikut dilepas');
  // Posisi bekas ODP tambahan bisa dipakai lagi, dan simulasi berjalan normal.
  const again = placeNode(game, 'odp', b.x, b.z);
  assert.ok(again.ok, again.reason);
  for (let i = 0; i < 20 * 5; i += 1) stepGame(game, 0.05);
  assert.equal(game.status, 'playing');
  // Snapshot yang sama bisa dipakai berkali-kali.
  game.money = 0;
  assert.ok(retryLevel(game));
  assert.equal(game.money, atStart.money);
});

test('ulangi level tanpa snapshot atau di kota lain ditolak tanpa merusak game', () => {
  const game = createGame(buildTopology(city), 987654, { level: 1 });
  startGame(game);
  assert.equal(retryLevel(game), null, 'belum ada snapshot');
  const other = levelGame(1);
  other.levelSnapshot = { ...other.levelSnapshot, city: 'kota-lain' };
  const money = other.money;
  assert.equal(retryLevel(other), null);
  assert.equal(other.money, money);
});

test('simpan lalu muat di tengah level 3: level, hari, dan snapshot ikut pulih', () => {
  const game = levelGame(1);
  buildNetwork(game);
  game.status = 'won';
  nextLevel(game);
  game.status = 'won';
  nextLevel(game); // level 3
  game.day = 2;
  game.subscribers += 2;
  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  assert.equal(saved.version, SAVE_VERSION);
  assert.equal(saved.game.level, 3);
  assert.ok(saved.levelSnapshot, 'snapshot awal level ikut tersimpan');
  assert.equal(saved.levelSnapshot.levelSnapshot, null);

  const summary = saveSummary(saved);
  assert.equal(summary.level, 3);
  assert.equal(summary.mode, 'campaign');

  const copy = restoreGame(createGame(buildTopology(city)), saved);
  assert.ok(copy);
  assert.equal(copy.level, 3);
  assert.equal(copy.mode, 'campaign');
  assert.equal(copy.day, 2);
  assert.deepEqual({ ...shape(copy) }, { ...shape(game) });
  assert.ok(copy.levelSnapshot);
  // Dari game yang dipulihkan, ulangi level tetap bekerja.
  const snapMoney = copy.levelSnapshot.game.money;
  assert.ok(retryLevel(copy));
  assert.equal(copy.money, snapMoney);
  assert.equal(copy.level, 3);
  assert.equal(copy.day, 1);
});

test('simpanan versi 1, rusak, atau level tidak sah ditolak dengan alasan yang jelas', () => {
  const game = levelGame(1);
  buildNetwork(game);
  const saved = serializeGame(game);
  assert.equal(saveProblem(saved), null);
  const old = { ...saved, version: 1 };
  assert.equal(saveProblem(old), 'versi-lama');
  assert.equal(saveSummary(old), null);
  assert.equal(restoreGame(createGame(buildTopology(city)), old), null);
  assert.equal(saveProblem(null), 'rusak');
  assert.equal(saveProblem({ version: SAVE_VERSION, game: {} }), 'rusak');
  const badLevel = { ...saved, game: { ...saved.game, level: 9 } };
  assert.equal(saveProblem(badLevel), 'rusak');
  const badMode = { ...saved, game: { ...saved.game, mode: 'cheat' } };
  assert.equal(saveProblem(badMode), 'rusak');
  assert.equal(saveProblem(saved, buildTopology(city)), null);
  assert.equal(saveProblem({ ...saved, city: 'x' }, buildTopology(city)), 'rusak');
});

test('snapshotLevel memakai kondisi sekarang tanpa menumpuk snapshot lama', () => {
  const game = levelGame(1);
  buildNetwork(game);
  const first = snapshotLevel(game);
  game.money += 123;
  const second = snapshotLevel(game);
  assert.equal(second.game.money, first.game.money + 123);
  assert.equal(second.levelSnapshot, null);
});
