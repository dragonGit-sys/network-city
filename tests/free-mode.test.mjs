import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, DAY_SECONDS } from '../src/state/game.js';
import { LEVELS, freeRules, rulesFor } from '../src/state/levels.js';
import {
  startLevel,
  startFree,
  createRecords,
  sanitizeRecords,
  recordFreeRun,
  sanitizeFree,
  createProgress,
  recordLevelResult,
  totalStars,
} from '../src/state/campaign.js';
import { serializeGame, restoreGame } from '../src/state/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function wonLevel5() {
  const game = createGame(buildTopology(city), 987654, { level: 5 });
  startGame(game);
  startLevel(game, 5);
  game.network.firstOdcReady = true;
  game.nextSpawn = 1e9;
  game.subscribers = LEVELS[4].targetSubs + 3;
  game.status = 'won';
  game.outbox.length = 0;
  return game;
}

function endOneDay(game) {
  game.dayTime = DAY_SECONDS - 0.01;
  game.nextSpawn = 1e9;
  stepGame(game, 0.05);
}

const events = (game, type) => game.outbox.filter((e) => e.type === type);

test('startFree hanya setelah level 5 dimenangkan', () => {
  const fresh = createGame(buildTopology(city), 987654, { level: 3 });
  startGame(fresh);
  startLevel(fresh, 3);
  fresh.status = 'won';
  assert.equal(startFree(fresh), null, 'level 3 belum cukup');
  const playing = wonLevel5();
  playing.status = 'playing';
  assert.equal(startFree(playing), null, 'level 5 yang belum selesai');
  const free = wonLevel5();
  assert.ok(startFree(free));
  assert.equal(startFree(free), null, 'sudah mode bebas');
});

test('startFree: jaringan, pelanggan, kas terbawa; hari, SLA, tiket direset', () => {
  const game = wonLevel5();
  game.day = 7;
  game.sla = 62;
  game.money = 41_000_000;
  const subs = game.subscribers;
  game.tickets.push({ id: 'T-1', state: 'open', type: 'rtnet', payload: { houseIds: [] }, deadline: 1e9 });
  const snapshot = startFree(game);
  assert.equal(game.mode, 'free');
  assert.equal(game.level, 5, 'level tetap 5 supaya simpanan sah');
  assert.equal(game.status, 'playing');
  assert.equal(game.day, 1);
  assert.equal(game.sla, 100);
  assert.equal(game.money, 41_000_000);
  assert.equal(game.subscribers, subs);
  assert.deepEqual(game.tickets, []);
  assert.equal(game.levelSnapshot, null);
  assert.equal(events(game, 'free-start').length, 1);
  assert.equal(snapshot.game.mode, 'free');
  assert.equal(snapshot.levelSnapshot, null);
  assert.equal(rulesFor(game).days, Infinity);
});

test('mode bebas tak berakhir di hari ke-7 dan kesulitannya naik', () => {
  const game = wonLevel5();
  startFree(game);
  game.outbox.length = 0;
  for (let d = 0; d < 10; d += 1) {
    game.sla = 100;
    endOneDay(game);
  }
  assert.equal(game.status, 'playing');
  assert.equal(game.day, 11);
  assert.equal(events(game, 'level-end').length, 0);
  const now = rulesFor(game);
  assert.ok(now.tier >= 4);
  assert.ok(now.spawnMul < freeRules(1).spawnMul);
  assert.ok(now.deadlineMul < freeRules(1).deadlineMul);
});

test('kalah di mode bebas: event free-end, kampanye dan snapshot awal tetap utuh', () => {
  const progress = createProgress();
  recordLevelResult(progress, 5, 3);
  const before = JSON.stringify(progress);
  const game = wonLevel5();
  const snapshot = startFree(game);
  game.outbox.length = 0;
  game.day = 6;
  game.sla = 30;
  stepGame(game, 0.05);
  const end = events(game, 'free-end')[0];
  assert.ok(end);
  assert.equal(end.status, 'failed');
  assert.equal(end.day, 6);
  assert.equal(game.status, 'lost');
  assert.equal(JSON.stringify(progress), before, 'progres kampanye tidak disentuh');

  // Mulai lagi dari simpanan awal mode bebas: jaringan penuh, hari 1.
  const again = restoreGame(createGame(buildTopology(city)), JSON.parse(JSON.stringify(snapshot)));
  assert.ok(again);
  assert.equal(again.mode, 'free');
  assert.equal(again.day, 1);
  assert.equal(again.subscribers, game.subscribers);
  assert.equal(again.status, 'playing');
});

test('snapshot mode bebas bisa memulihkan game yang sedang berjalan (reset)', () => {
  const game = wonLevel5();
  const snapshot = startFree(game);
  const money = game.money;
  game.money -= 5_000_000;
  game.day = 4;
  assert.ok(restoreGame(game, snapshot, { reset: true }));
  assert.equal(game.money, money);
  assert.equal(game.day, 1);
});

test('rekor: nilai pertama memecahkan semuanya, lalu hanya yang lebih besar', () => {
  const r = createRecords();
  let out = recordFreeRun(r, { day: 5, subscribers: 90, money: 40_000_000 });
  assert.deepEqual(out.broke, ['day', 'subs', 'money']);
  out = recordFreeRun(r, { day: 5, subscribers: 95, money: 30_000_000 });
  assert.deepEqual(out.broke, ['subs'], 'hari sama dan kas lebih kecil tidak memecahkan rekor');
  assert.deepEqual(r, { bestDay: 5, bestSubs: 95, bestMoney: 40_000_000 });
  out = recordFreeRun(r, { day: 4, subscribers: 10, money: 1 });
  assert.deepEqual(out.broke, []);
});

test('sanitizeRecords dan sanitizeFree menolak data rusak', () => {
  assert.deepEqual(sanitizeRecords(null), createRecords());
  assert.deepEqual(sanitizeRecords({ bestDay: 'x', bestSubs: -3, bestMoney: 12 }), { bestDay: 0, bestSubs: 0, bestMoney: 12 });
  const bad = sanitizeFree({ records: { bestDay: 4 }, snapshot: { version: 2, game: {} } });
  assert.equal(bad.snapshot, null);
  assert.equal(bad.records.bestDay, 4);
  const game = wonLevel5();
  const snapshot = startFree(game);
  assert.ok(sanitizeFree({ snapshot }).snapshot, 'snapshot mode bebas yang sah diterima');
  const campaignSnap = serializeGame(wonLevel5());
  assert.equal(sanitizeFree({ snapshot: { ...campaignSnap, game: { ...campaignSnap.game, status: 'playing' } } }).snapshot, null, 'bukan mode bebas');
  assert.equal(totalStars(createProgress()), 0);
});
