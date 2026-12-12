import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, DAY_SECONDS } from '../src/state/game.js';
import { makeWishes } from '../src/state/citizens.js';
import { grantHumas } from '../src/state/crew.js';
import {
  AWARENESS_MAX,
  CLUSTER_MIN,
  ORGANIC_INTEREST_MAX,
  PEMICU_LEVELS,
  awarenessEffect,
  coveredClusters,
  createMarketing,
  marketingSnapshot,
  organicInterest,
  pemicuDuration,
  startPemicu,
  stepMarketing,
} from '../src/state/marketing.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  return game;
}

/** ODP bawaan untuk uji kluster: `n` rumah belum berpasang di sekitar satu titik. */
function addOdp(game, { id = 'ODP-9', fed = true, status = 'built', used = 0, ports = 8, n = 6 } = {}) {
  const houses = Array.from({ length: n }, (_, i) => ({
    id: `${id}-H${i + 1}`,
    x: 100 + i,
    z: 200 + i,
    installed: false,
    odpId: id,
  }));
  const odp = { id, kind: 'odp', x: 100, z: 200, fed, status, used, ports, houses };
  game.topology.odps.push(odp);
  game.topology.nodes.set(id, odp);
  return odp;
}

test('paket pemicu memakai angka rencana', () => {
  assert.deepEqual(
    PEMICU_LEVELS.map((l) => [l.id, l.seconds, l.cost, l.interest]),
    [
      ['selebaran', 45, 250_000, 0.1],
      ['sosmed', 90, 750_000, 0.2],
      ['kampanye', 120, 1_500_000, 0.25],
    ],
  );
  assert.equal(PEMICU_LEVELS[2].extraNeed, 1, 'kampanye menambah satu rumah');
});

test('kluster hanya dari ODP ber-feeder dan terbangun, minimal 4 rumah', () => {
  const game = freshGame();
  addOdp(game, { id: 'ODP-nofeeder', fed: false });
  addOdp(game, { id: 'ODP-plan', status: 'plan' });
  addOdp(game, { id: 'ODP-few', n: CLUSTER_MIN - 1 });
  assert.equal(coveredClusters(game).length, 0);

  addOdp(game, { id: 'ODP-ok', n: 6 });
  const clusters = coveredClusters(game);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].id, 'ODP-ok');
  assert.equal(clusters[0].count, 6);
  assert.equal(clusters[0].houseIds.length, 6);
});

test('kluster memperhitungkan port bebas dan rumah yang sudah terpasang', () => {
  const game = freshGame();
  const odp = addOdp(game, { id: 'ODP-port', n: 8, used: 3 });
  odp.houses[0].installed = true;
  const [cluster] = coveredClusters(game);
  assert.equal(cluster.houses, 7, 'satu rumah sudah berpasang');
  assert.equal(cluster.count, 5, 'dibatasi 5 port tersisa');
  assert.equal(cluster.freePorts, 5);
});

test('pemicu ditolak dengan alasan jelas saat tidak layak', () => {
  const game = freshGame();
  const level = PEMICU_LEVELS[0].id;
  assert.equal(startPemicu(game, 'ODP-hilang', level).ok, false);
  assert.match(startPemicu(game, 'ODP-hilang', level).reason, /kluster/i);
  assert.equal(startPemicu(game, 'ODP-ok', 'tidak-ada').ok, false);

  addOdp(game, { id: 'ODP-ok' });
  game.money = 0;
  const poor = startPemicu(game, 'ODP-ok', level);
  assert.equal(poor.ok, false);
  assert.match(poor.reason, /kas/i);
});

test('pemicu berhasil memotong kas dan mencatat Humas', () => {
  const game = freshGame();
  addOdp(game, { id: 'ODP-ok' });
  grantHumas(game);
  const level = PEMICU_LEVELS[1];
  const money = game.money;
  const expense = game.today.expense;
  const expected = pemicuDuration(game, level.id);
  const result = startPemicu(game, 'ODP-ok', level.id);
  assert.equal(result.ok, true);
  assert.equal(game.money, money - level.cost);
  assert.equal(game.today.expense, expense + level.cost);
  assert.equal(game.marketing.active.levelId, level.id);
  assert.ok(game.marketing.active.crew, 'Humas menganggur ikut diklaim');
  assert.equal(game.marketing.active.total, expected);
  assert.equal(startPemicu(game, 'ODP-ok', level.id).ok, false, 'satu pemicu saja');
  const snap = marketingSnapshot(game);
  assert.equal(snap.active.levelId, level.id);
  assert.equal(snap.clusters.length, 1);
});

test('tanpa Humas pemicu tetap jalan tetapi lebih lama', () => {
  const game = freshGame();
  addOdp(game, { id: 'ODP-ok' });
  const solo = pemicuDuration(game, PEMICU_LEVELS[0].id);
  grantHumas(game);
  const withHumas = pemicuDuration(game, PEMICU_LEVELS[0].id);
  assert.ok(solo > withHumas, `${solo} > ${withHumas}`);
});

test('pemicu selesai: kesadaran turun, area menunggu permintaan, Humas bebas', () => {
  const game = freshGame();
  addOdp(game, { id: 'ODP-ok' });
  grantHumas(game);
  game.marketing.awareness = 40;
  startPemicu(game, 'ODP-ok', PEMICU_LEVELS[0].id);
  stepMarketing(game, game.marketing.active.remaining + 1);
  assert.equal(game.marketing.active, null);
  assert.equal(game.marketing.awareness, 40 - 20);
  assert.ok(game.marketing.pendingArea);
  assert.equal(game.marketing.pendingArea.houseIds.length, 6);
  assert.equal(game.marketing.history.length, 1);
  assert.equal(game.crew.members.find((m) => m.skill === 'humas').busy, null);
});

test('kesadaran memperpendek durasi dan menaikkan minat organik', () => {
  const game = freshGame();
  game.marketing.awareness = 0;
  const base = awarenessEffect(game);
  assert.equal(base.durationMul, 1);
  assert.equal(base.interest, 0);
  game.marketing.awareness = AWARENESS_MAX;
  const max = awarenessEffect(game);
  assert.equal(max.durationMul, 0.75);
  assert.equal(max.interest, ORGANIC_INTEREST_MAX);
  assert.ok(organicInterest(game) <= ORGANIC_INTEREST_MAX);
});

test('kesadaran naik +10 per hari selama Humas menganggur', () => {
  const game = freshGame();
  assert.equal(game.marketing.awareness, 0);
  stepMarketing(game, 0.1); // inisialisasi hari
  grantHumas(game);
  game.day += 1;
  game.dayTime = game.day * DAY_SECONDS;
  stepMarketing(game, 0.1);
  assert.equal(game.marketing.awareness, 10);
});

test('minat dari kesadaran menaikkan jumlah warga yang mau pasang', () => {
  const ids = Array.from({ length: 200 }, (_, i) => `H-${i}`);
  const count = (interest) => {
    const wishes = makeWishes('T-1', ids, 4, { interest });
    return Object.values(wishes).filter((w) => w.wants).length;
  };
  const base = count(0);
  const warm = count(ORGANIC_INTEREST_MAX);
  assert.ok(warm > base, `${warm} > ${base}`);
});

test('saluran pemicu menggeser porsi paket', () => {
  const ids = Array.from({ length: 400 }, (_, i) => `H-${i}`);
  const mix = (channel) => {
    const wishes = makeWishes('T-2', ids, 4, { channel });
    const out = { hemat: 0, keluarga: 0, ngebut: 0 };
    for (const w of Object.values(wishes)) out[w.plan] += 1;
    return out;
  };
  const base = mix(null);
  const sosmed = mix('sosmed');
  const selebaran = mix('selebaran');
  assert.ok(sosmed.ngebut > base.ngebut, `${sosmed.ngebut} > ${base.ngebut}`);
  assert.ok(selebaran.ngebut < base.ngebut, `${selebaran.ngebut} < ${base.ngebut}`);
});

test('createMarketing dan simpanan lama tetap aman', () => {
  const m = createMarketing();
  assert.equal(m.awareness, 0);
  assert.equal(m.active, null);
  const game = freshGame();
  game.marketing = { ...createMarketing() };
  assert.doesNotThrow(() => stepMarketing(game, 1));
  assert.doesNotThrow(() => marketingSnapshot(game));
});
