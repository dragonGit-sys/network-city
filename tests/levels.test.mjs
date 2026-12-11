import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  stepGame,
  spawnTicket,
  pickTicketType,
  DAY_SECONDS,
} from '../src/state/game.js';
import {
  LEVELS,
  rulesFor,
  starsFor,
  starConditions,
  levelOutcome,
  targetLabel,
  starHints,
  freeRules,
  freeTier,
} from '../src/state/levels.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function levelGame(level, mode = 'campaign') {
  const game = createGame(buildTopology(city), 987654, { level, mode });
  startGame(game);
  game.network.firstOdcReady = true;
  return game;
}

/** Majukan satu hari penuh tanpa tiket acak. */
function endOneDay(game) {
  game.dayTime = DAY_SECONDS - 0.01;
  game.nextSpawn = 1e9;
  stepGame(game, 0.05);
}

const events = (game, type) => game.outbox.filter((e) => e.type === type);

test('tabel level: lima level, makin besar, target dan hari naik', () => {
  assert.equal(LEVELS.length, 5);
  for (let i = 1; i < LEVELS.length; i += 1) {
    assert.ok(LEVELS[i].targetSubs > LEVELS[i - 1].targetSubs);
    assert.ok(LEVELS[i].days > LEVELS[i - 1].days);
    assert.ok(LEVELS[i].targetCash >= LEVELS[i - 1].targetCash);
  }
  assert.deepEqual(LEVELS.map((l) => l.days), [3, 4, 5, 6, 7]);
  assert.deepEqual(LEVELS.map((l) => l.targetSubs), [8, 20, 35, 55, 80]);
});

test('pickTicketType lama tetap kompatibel; aturan level memblokir SOC', () => {
  assert.equal(pickTicketType(1, 0.1, 0), 'rtnet');
  assert.equal(pickTicketType(5, 0.95, 0), 'soc');
  assert.equal(pickTicketType(5, 0.95, 0, rulesFor({ level: 1, mode: 'campaign', day: 5 })), 'noc');
  assert.equal(pickTicketType(5, 0.95, 0, rulesFor({ level: 3, mode: 'campaign', day: 5 })), 'soc');
  // nocLight: hari berapa pun diperlakukan seperti hari pertama (dominan RT/RW).
  assert.equal(pickTicketType(3, 0.5, 0, LEVELS[0]), 'rtnet');
  assert.equal(pickTicketType(3, 0.5, 0, LEVELS[1]), 'noc');
});

test('level 1 tidak pernah membuat tiket SOC, level 3 membuatnya', () => {
  const seen = (level) => {
    const game = levelGame(level);
    game.day = 3;
    const types = new Set();
    for (let i = 0; i < 60; i += 1) {
      game.tickets = [];
      const t = spawnTicket(game);
      if (t) types.add(t.type);
    }
    return types;
  };
  assert.ok(!seen(1).has('soc'));
  assert.ok(!seen(2).has('soc'));
  assert.ok(seen(3).has('soc'), 'level 3 membuka SOC');
});

test('permainan klasik (tanpa level) tetap 7 hari dan semua jenis tiket', () => {
  const game = createGame(buildTopology(city));
  startGame(game);
  assert.equal(game.level, null);
  assert.equal(rulesFor(game).days, 7);
  for (let d = 0; d < 7; d += 1) endOneDay(game);
  assert.equal(game.status, 'won');
  assert.equal(events(game, 'end').at(-1).status, 'won');
  assert.equal(events(game, 'level-end').length, 0);
});

test('level selesai di akhir hari ke-N dengan event level-end dan bintang', () => {
  const game = levelGame(1);
  game.subscribers = 8;
  game.sla = 100;
  for (let d = 1; d < 3; d += 1) {
    endOneDay(game);
    assert.equal(game.status, 'playing', `hari ${d} belum mengakhiri level`);
    assert.equal(game.day, d + 1);
  }
  endOneDay(game);
  const end = events(game, 'level-end').at(-1);
  assert.ok(end, 'event level-end terkirim');
  assert.equal(end.status, 'won');
  assert.equal(end.level, 1);
  assert.ok(end.stars >= 2, 'target + SLA tinggi = minimal 2 bintang');
  assert.equal(game.status, 'won');
  assert.equal(game.day, 3, 'hari terakhir ditampilkan, tidak melompat ke 4');
  assert.equal(events(game, 'end').length, 0, 'event klasik tidak dikirim');
});

test('bintang bertingkat: 0, 1, 2, 3', () => {
  const game = levelGame(1);
  const r = LEVELS[0];
  game.subscribers = r.targetSubs - 1;
  game.sla = 100;
  game.money = r.targetCash * 2;
  assert.equal(starsFor(game), 0, 'target belum tercapai walau kas dan SLA bagus');
  game.subscribers = r.targetSubs;
  game.sla = 70;
  game.money = r.targetCash * 2;
  assert.equal(starsFor(game), 1, 'SLA rendah: hanya bintang pertama');
  game.sla = 85;
  game.money = r.targetCash - 1;
  assert.equal(starsFor(game), 2);
  game.money = r.targetCash;
  assert.equal(starsFor(game), 3);
  game.sla = 84.9;
  assert.equal(starsFor(game), 1, 'bintang bertingkat: SLA turun menurunkan hasil');
  const c = starConditions(game);
  assert.deepEqual(c, { target: true, sla: false, cash: true });
});

test('target tidak tercapai di akhir level = gagal, status lost', () => {
  const game = levelGame(2);
  game.subscribers = 3;
  for (let d = 0; d < LEVELS[1].days; d += 1) endOneDay(game);
  const end = events(game, 'level-end').at(-1);
  assert.equal(end.status, 'failed');
  assert.equal(end.stars, 0);
  assert.match(end.reason, /pelanggan/);
  assert.equal(game.status, 'lost');
  const out = levelOutcome(game);
  assert.equal(out.status, 'failed');
});

test('SLA di bawah 55 atau kas negatif langsung menggagalkan level', () => {
  const a = levelGame(1);
  a.sla = 54;
  stepGame(a, 0.05);
  const ea = events(a, 'level-end').at(-1);
  assert.equal(ea.status, 'failed');
  assert.match(ea.reason, /SLA/);
  assert.equal(a.status, 'lost');
  assert.equal(events(a, 'end').length, 0);

  const b = levelGame(1);
  b.money = -1;
  stepGame(b, 0.05);
  assert.match(events(b, 'level-end').at(-1).reason, /Kas/);
});

test('mode bebas tidak berakhir oleh hari; kalah mengirim free-end', () => {
  const game = levelGame(5, 'free');
  assert.equal(rulesFor(game).days, Infinity);
  for (let d = 0; d < 9; d += 1) {
    game.sla = 100;
    endOneDay(game);
  }
  assert.equal(game.status, 'playing');
  assert.equal(game.day, 10);
  assert.equal(events(game, 'level-end').length, 0);
  game.sla = 40;
  stepGame(game, 0.05);
  const end = events(game, 'free-end').at(-1);
  assert.equal(end.status, 'failed');
  assert.equal(end.day, 10);
  assert.equal(game.status, 'lost');
});

test('kesulitan mode bebas naik tiap 2 hari dan ada batasnya', () => {
  assert.equal(freeTier(1), 0);
  assert.equal(freeTier(2), 0);
  assert.equal(freeTier(3), 1);
  assert.equal(freeTier(7), 3);
  const early = freeRules(1);
  const late = freeRules(9);
  assert.ok(late.spawnMul < early.spawnMul);
  assert.ok(late.deadlineMul < early.deadlineMul);
  assert.ok(late.wetBias > early.wetBias);
  const capped = freeRules(500);
  assert.ok(capped.spawnMul >= 0.45 && capped.deadlineMul >= 0.6 && capped.wetBias <= 0.35);
});

test('deadlineMul memperpendek tenggat tiket, tiket latihan tidak terpengaruh', () => {
  const l1 = levelGame(1);
  const l5 = levelGame(5);
  const d1 = spawnTicket(l1, { type: 'rtnet' }).deadline - l1.elapsed;
  const d5 = spawnTicket(l5, { type: 'rtnet' }).deadline - l5.elapsed;
  assert.equal(d1, 300);
  assert.equal(d5, Math.round(300 * LEVELS[4].deadlineMul));
  assert.ok(d5 < d1);
  const practice = spawnTicket(levelGame(5), { type: 'rtnet', practice: true, deadline: 420 });
  assert.equal(practice.deadline - 0, 420);
});

test('spawnMul memperpendek jeda tiket dan wetBias diteruskan ke cuaca', () => {
  const game = levelGame(4);
  game.nextSpawn = 0.01;
  game.speed = 1;
  stepGame(game, 0.05);
  assert.equal(game.weather.wetBias, LEVELS[3].wetBias);
  // jeda berikutnya = 26..40 detik × spawnMul
  const lo = 26 * LEVELS[3].spawnMul - 0.2;
  const hi = 40 * LEVELS[3].spawnMul + 0.01;
  assert.ok(game.nextSpawn >= lo && game.nextSpawn <= hi, `jeda ${game.nextSpawn}`);
});

test('teks HUD: chip target dan syarat bintang', () => {
  const game = levelGame(2);
  game.subscribers = 14;
  game.day = 2;
  assert.equal(targetLabel(game), 'Level 2 · 14/20 pelanggan · Hari 2/4');
  const hints = starHints(game);
  assert.equal(hints.length, 3);
  assert.match(hints[0], /20 pelanggan/);
  assert.match(hints[1], /85%/);
  assert.match(hints[2], /28 jt/);
  const free = levelGame(5, 'free');
  assert.match(targetLabel(free), /Mode bebas/);
  const classic = createGame(buildTopology(city));
  assert.equal(targetLabel(classic), '');
});
