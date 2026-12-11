import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, DAY_SECONDS } from '../src/state/game.js';
import {
  setPreset,
  hireCrew,
  fireCrew,
  runPayroll,
  workFactor,
  crewDailyCost,
  crewOwed,
  nextPayday,
  rollCandidates,
  MONTH_DAYS,
  SOLO_FACTOR,
  LEVEL_FACTOR,
  PRESETS,
  PRESET_ORDER,
} from '../src/state/crew.js';
import { serializeGame, restoreGame } from '../src/state/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  return game;
}

function endOfDay(game) {
  game.dayTime = DAY_SECONDS;
  stepGame(game, 0.05);
}

test('kru awal: tiga orang Tim Seimbang, tanpa gaji tambahan', () => {
  const game = freshGame();
  assert.equal(game.crew.members.length, 3);
  assert.deepEqual(game.crew.members.map((m) => m.skill).sort(), ['lapangan', 'noc', 'security']);
  assert.ok(game.crew.members.every((m) => m.free && m.salary === 0 && m.level === 1));
  assert.equal(crewDailyCost(game), 0);
  assert.equal(game.crew.candidates.length, 3);
});

test('tiga paket awal tersedia dan memasang tiga kru', () => {
  assert.deepEqual(PRESET_ORDER, ['pembangun', 'seimbang', 'responder']);
  for (const key of PRESET_ORDER) {
    const game = freshGame();
    setPreset(game, key);
    assert.equal(game.crew.preset, key);
    assert.deepEqual(
      game.crew.members.map((m) => [m.skill, m.level]),
      PRESETS[key].members.map((m) => [m.skill, m.level]),
    );
  }
});

test('rekrut: butuh kas minimal satu gaji, kandidat hilang, gaji tercatat', () => {
  const game = freshGame();
  const cand = game.crew.candidates[0];
  game.money = cand.salary - 1;
  assert.equal(hireCrew(game, cand.id).ok, false);
  game.money = cand.salary * 5;
  const r = hireCrew(game, cand.id);
  assert.ok(r.ok);
  assert.equal(r.warn, false);
  assert.equal(game.crew.members.length, 4);
  assert.equal(r.member.salary, cand.salary);
  assert.equal(r.member.free, false);
  assert.equal(game.crew.candidates.some((c) => c.id === cand.id), false);
  assert.equal(hireCrew(game, cand.id).ok, false, 'kandidat sudah diambil');
  const next = game.crew.candidates[0];
  game.money = next.salary; // pas satu gaji: boleh tapi diberi peringatan
  const again = hireCrew(game, next.id);
  assert.ok(again.ok && again.warn);
});

test('gaji menumpuk harian dan dibayar penuh tiap hari ke-5', () => {
  const game = freshGame();
  game.crew.candidates[0] = { id: 'C-T', name: 'Uji', skill: 'lapangan', level: 1, salary: 1_000_000 };
  assert.ok(hireCrew(game, 'C-T').ok);
  const money = game.money;
  const member = game.crew.members.at(-1);
  for (let day = 1; day <= 4; day += 1) {
    game.day = day;
    runPayroll(game);
    assert.equal(game.money, money, `hari ${day}: belum gajian`);
  }
  assert.equal(member.accrued, 800_000);
  assert.equal(crewOwed(game), 800_000);
  game.day = 5;
  const r = runPayroll(game);
  assert.equal(r.paid, 1_000_000);
  assert.equal(game.money, money - 1_000_000);
  assert.equal(member.accrued, 0);
  assert.equal(member.paidDay, 5);
  const row = game.finance.ledger.at(-1);
  assert.deepEqual([row.day, row.kind, row.total], [5, 'gaji', 1_000_000]);
  assert.ok(game.outbox.some((e) => e.type === 'payday' && e.total === 1_000_000));
  assert.equal(game.crew.candidates.length, 3, 'kandidat baru');
  assert.equal(nextPayday(game), 5);
  game.day = 6;
  assert.equal(nextPayday(game), 10);
});

test('pegawai yang masuk di tengah bulan dibayar proporsional', () => {
  const game = freshGame();
  game.day = 3;
  game.crew.candidates[0] = { id: 'C-T', name: 'Uji', skill: 'noc', level: 2, salary: 1_800_000 };
  assert.ok(hireCrew(game, 'C-T').ok);
  const money = game.money;
  for (const day of [3, 4, 5]) {
    game.day = day;
    runPayroll(game);
  }
  assert.equal(money - game.money, 3 * Math.round(1_800_000 / MONTH_DAYS));
});

test('kru awal tidak digaji: gajian kosong tidak mengubah kas', () => {
  const game = freshGame();
  const money = game.money;
  game.day = 5;
  const r = runPayroll(game);
  assert.equal(r.paid, 0);
  assert.equal(game.money, money);
  assert.equal(game.finance.ledger.length, 0);
});

test('berhentikan: gaji menumpuk dibayar, yang sedang bertugas ditolak', () => {
  const game = freshGame();
  game.crew.candidates[0] = { id: 'C-T', name: 'Uji', skill: 'lapangan', level: 1, salary: 1_000_000 };
  hireCrew(game, 'C-T');
  const member = game.crew.members.at(-1);
  game.day = 2;
  runPayroll(game);
  member.busy = { kind: 'kabel', ref: 'KB-1' };
  assert.equal(fireCrew(game, member.id).ok, false);
  member.busy = null;
  const money = game.money;
  const r = fireCrew(game, member.id);
  assert.ok(r.ok);
  assert.equal(r.paid, 200_000);
  assert.equal(game.money, money - 200_000);
  assert.equal(game.crew.members.length, 3);
  assert.equal(fireCrew(game, member.id).ok, false);
});

test('endDay membayar gaji lewat stepGame pada hari gajian, bukan di tantangan', () => {
  const game = freshGame();
  game.crew.candidates[0] = { id: 'C-T', name: 'Uji', skill: 'lapangan', level: 1, salary: 1_000_000 };
  hireCrew(game, 'C-T');
  game.money = 100_000_000;
  game.day = 4;
  endOfDay(game); // hari 4 → 5, gaji 200 rb menumpuk
  assert.equal(game.finance.ledger.length, 0);
  assert.equal(game.day, 5);
  const before = game.money;
  endOfDay(game); // hari 5: gajian
  assert.equal(game.finance.ledger.length, 1);
  assert.equal(game.finance.ledger[0].total, 400_000);
  assert.ok(game.money < before);

  const challenge = freshGame();
  challenge.mode = 'challenge';
  hireCrew(challenge, challenge.crew.candidates[0].id);
  challenge.day = 5;
  challenge.money = 100_000_000;
  endOfDay(challenge);
  assert.equal(challenge.finance.ledger.length, 0);
});

test('faktor kecepatan: kru bebas terbaik, tanpa kru lebih lambat, tutorial netral', () => {
  const game = freshGame();
  assert.equal(workFactor(game, 'lapangan'), LEVEL_FACTOR[1]);
  assert.equal(workFactor(game, 'engineer'), SOLO_FACTOR, 'tidak ada Network Engineer');
  setPreset(game, 'pembangun');
  assert.equal(workFactor(game, 'lapangan'), LEVEL_FACTOR[2]);
  for (const m of game.crew.members) m.busy = { kind: 'kabel', ref: 'KB-1' };
  assert.equal(workFactor(game, 'lapangan'), SOLO_FACTOR, 'semua sibuk');
  game.tutorial = { active: true };
  assert.equal(workFactor(game, 'lapangan'), 1);
});

test('kandidat deterministik dan simpan/muat mempertahankan kru dan keuangan', () => {
  const a = freshGame();
  const b = freshGame();
  assert.deepEqual(a.crew.candidates, b.crew.candidates);
  rollCandidates(a);
  assert.notDeepEqual(a.crew.candidates.map((c) => c.id), b.crew.candidates.map((c) => c.id));

  const game = freshGame();
  setPreset(game, 'responder');
  game.money = 50_000_000;
  hireCrew(game, game.crew.candidates[0].id);
  game.day = 5;
  runPayroll(game);
  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  const game2 = createGame(buildTopology(city));
  assert.ok(restoreGame(game2, saved));
  assert.deepEqual(game2.crew, game.crew);
  assert.deepEqual(game2.finance, game.finance);
});
