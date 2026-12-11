import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, spawnTicket, DAY_SECONDS } from '../src/state/game.js';
import { rulesFor } from '../src/state/levels.js';
import {
  dateSeed,
  addDays,
  calendarDays,
  sanitizeDaily,
  recordDaily,
  dailyChallenge,
  CHALLENGE_IDS,
  pickByMix,
  startChallenge,
  challengeProgress,
  challengeStars,
  challengeStarLines,
  challengeOutcome,
} from '../src/state/challenges.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

/** Game mode bebas dengan satu ODC dan satu ODP berjaringan, siap dijadikan dasar tantangan. */
function challengeGame(templateId, seed = 20261209) {
  const game = createGame(buildTopology(city), 987654, { level: 5, mode: 'free' });
  startGame(game);
  game.network.firstOdcReady = true;
  game.nextSpawn = 1e9;
  const t = game.topology;
  t.odcs.push({ id: 'ODC-1', kind: 'odc', status: 'built', fed: true, x: 0, z: 0, splitters: 1, outputsUsed: 1, feeder: null });
  t.odps.push({ id: 'ODP-01', kind: 'odp', status: 'built', fed: true, x: 5, z: 5, ports: 8, used: 0, houses: [], odcId: 'ODC-1' });
  for (const n of [...t.odcs, ...t.odps]) t.nodes.set(n.id, n);
  startChallenge(game, dailyChallenge(seed, templateId));
  game.outbox.length = 0;
  return game;
}

const events = (game, type) => game.outbox.filter((e) => e.type === type);

test('tanggal: seed lokal, geser hari melewati batas bulan dan tahun', () => {
  assert.equal(dateSeed(new Date(2026, 11, 9)), 20261209);
  assert.equal(addDays(20261201, -1), 20261130);
  assert.equal(addDays(20261231, 1), 20270101);
  assert.equal(addDays(20240301, -1), 20240229, 'tahun kabisat');
  const cal = calendarDays({ 20261209: { stars: 3 }, 20261207: { stars: 1 } }, 20261209);
  assert.equal(cal.length, 7);
  assert.equal(cal.at(-1).today, true);
  assert.equal(cal.at(-1).stars, 3);
  assert.equal(cal[4].stars, 1);
  assert.equal(cal[0].stars, null);
  assert.equal(cal[0].seed, 20261203);
});

test('tantangan harian: tanggal sama → tantangan sama; semua templat pernah terpilih', () => {
  const a = dailyChallenge(20261209);
  const b = dailyChallenge(20261209);
  assert.deepEqual(a, b);
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) seen.add(dailyChallenge(addDays(20260101, i)).id);
  assert.equal(seen.size, CHALLENGE_IDS.length, 'semua templat muncul dalam setahun');
  assert.equal(CHALLENGE_IDS.length, 10);
  for (const id of CHALLENGE_IDS) {
    const c = dailyChallenge(1, id);
    assert.equal(c.id, id);
    assert.ok(c.title.length > 5 && c.text.length > 20);
    assert.equal(c.starLines.length, 3);
    assert.ok(['rina', 'antok'].includes(c.who));
  }
});

test('pickByMix mengikuti bobot', () => {
  assert.equal(pickByMix({ soc: 1 }, 0.99), 'soc');
  assert.equal(pickByMix({ rtnet: 0.5, noc: 0.5 }, 0.25), 'rtnet');
  assert.equal(pickByMix({ rtnet: 0.5, noc: 0.5 }, 0.75), 'noc');
  assert.equal(pickByMix({ rtnet: 1, noc: 3 }, 0.3), 'noc');
});

test('startChallenge: hari 1, baseline dicatat, tiket dan SLA direset, jaringan utuh', () => {
  const game = createGame(buildTopology(city), 987654, { level: 5, mode: 'free' });
  startGame(game);
  game.day = 9;
  game.sla = 70;
  game.stats.installed = 40;
  game.tickets.push({ id: 'T-1', state: 'open', type: 'rtnet', payload: { houseIds: [] }, deadline: 1e9 });
  game.subscribers = 55;
  startChallenge(game, dailyChallenge(5, 'no-galian'));
  assert.equal(game.mode, 'challenge');
  assert.equal(game.day, 1);
  assert.equal(game.sla, 100);
  assert.deepEqual(game.tickets, []);
  assert.equal(game.subscribers, 55);
  assert.equal(game.challenge.base.stats.installed, 40, 'baseline = kondisi saat mulai');
  assert.equal(events(game, 'challenge-start').length, 1);
  assert.equal(challengeProgress(game).value, 0, 'yang lama tidak dihitung');
});

test('aturan tantangan menimpa mode bebas: jeda tiket, dan tiket mengikuti komposisi', () => {
  const game = challengeGame('soc-streak');
  assert.ok(rulesFor(game).spawnMul < 0.5);
  assert.equal(rulesFor(game).days, Infinity);
  for (let i = 0; i < 12; i += 1) {
    game.tickets = [];
    const t = spawnTicket(game);
    assert.ok(['soc', 'rtnet', 'noc'].includes(t.type));
  }
  let soc = 0;
  for (let i = 0; i < 80; i += 1) {
    game.tickets = [];
    if (spawnTicket(game)?.type === 'soc') soc += 1;
  }
  assert.ok(soc > 35, `SOC dominan (${soc}/80)`);
});

test('badai: cuaca dikunci ke badai selama tantangan', () => {
  const game = challengeGame('storm-cash');
  assert.equal(game.weather.mode, 'badai');
  assert.equal(game.weather.kind, 'badai');
});

test('pasang tanpa galian: galian terpakai membatalkan, bintang naik per rumah', () => {
  const game = challengeGame('no-galian');
  const n = game.challenge.params.n;
  assert.ok(n >= 4 && n <= 6);
  assert.equal(challengeStars(game), 0);
  game.stats.installed += n;
  assert.equal(challengeStars(game), 1);
  game.stats.installed += 2;
  assert.equal(challengeStars(game), 2);
  game.stats.installed += 2;
  assert.equal(challengeStars(game), 3);
  game.stats.galian += 1;
  assert.equal(challengeStars(game), 0, 'satu galian membatalkan semuanya');
  assert.equal(challengeProgress(game).broken, true);
});

test('tahan serangan: salah sekali membatalkan', () => {
  const game = challengeGame('soc-streak');
  game.stats.mitigated += 3;
  assert.equal(challengeStars(game), 1);
  game.stats.mitigated += 2;
  assert.equal(challengeStars(game), 3);
  game.stats.wrong += 1;
  assert.equal(challengeStars(game), 0);
});

test('NOC dengan SLA: SLA di bawah 90 membatalkan', () => {
  const game = challengeGame('noc-sla');
  game.stats.fixed += 4;
  game.sla = 95;
  assert.equal(challengeStars(game), 1);
  game.stats.fixed += 2;
  assert.equal(challengeStars(game), 3);
  game.sla = 89;
  assert.equal(challengeStars(game), 0);
});

test('drop pendek: rata-rata jarak menentukan bintang, minimal enam rumah', () => {
  const game = challengeGame('short-drop');
  game.stats.installed += 5;
  game.stats.dropMeters += 5 * 10;
  assert.equal(challengeStars(game), 0, 'baru lima rumah');
  game.stats.installed += 1;
  game.stats.dropMeters += 10;
  assert.equal(challengeStars(game), 3, 'rata-rata 10 m');
  game.stats.dropMeters += 6 * 25; // total 210 / 6 = 35
  assert.equal(challengeStars(game), 1);
  game.stats.dropMeters += 6 * 10; // 270/6 = 45
  assert.equal(challengeStars(game), 0);
});

test('dua tiang ODP baru: hitung hanya tiang yang baru dan tersambung, isi rumah menaikkan bintang', () => {
  const game = challengeGame('two-odp');
  const t = game.topology;
  assert.equal(challengeStars(game), 0);
  const mk = (id) => {
    const o = { id, kind: 'odp', status: 'built', fed: true, x: 1, z: 1, ports: 8, used: 0, houses: [], odcId: 'ODC-1' };
    t.odps.push(o);
    t.nodes.set(id, o);
    return o;
  };
  mk('ODP-02');
  assert.equal(challengeStars(game), 0, 'baru satu');
  mk('ODP-03');
  assert.equal(challengeStars(game), 1);
  const fill = (id, count) => {
    let n = 0;
    for (const h of t.houses) {
      if (n >= count) break;
      if (!h.installed) {
        h.installed = true;
        h.odpId = id;
        n += 1;
      }
    }
  };
  fill('ODP-02', 3);
  fill('ODP-03', 3);
  assert.equal(challengeStars(game), 2);
  fill('ODP-02', 1);
  fill('ODP-03', 1);
  assert.equal(challengeStars(game), 3);
  // Rumah di ODP lama tidak dihitung.
  assert.equal(game.challenge.base.odpIds.includes('ODP-01'), true);
  for (const h of t.houses) h.installed = false;
});

test('badai: kas tidak boleh turun dari saat mulai', () => {
  const game = challengeGame('storm-cash');
  const start = game.challenge.base.money;
  game.money = start - 1;
  assert.equal(challengeStars(game), 0);
  game.money = start;
  assert.equal(challengeStars(game), 1);
  game.money = start + 1_000_000;
  assert.equal(challengeStars(game), 2);
  game.money = start + 3_000_000;
  assert.equal(challengeStars(game), 3);
});

test('ODC baru dengan tiga ODP: hanya ODP yang tersambung ke ODC baru', () => {
  const game = challengeGame('new-odc');
  const t = game.topology;
  const odc = { id: 'ODC-2', kind: 'odc', status: 'built', fed: false, x: 9, z: 9, splitters: 1, outputsUsed: 0 };
  t.odcs.push(odc);
  t.nodes.set(odc.id, odc);
  assert.equal(challengeStars(game), 0, 'ODC baru belum dapat feeder');
  odc.fed = true;
  assert.equal(challengeStars(game), 1);
  const add = (id, odcId) => {
    const o = { id, kind: 'odp', status: 'built', fed: true, x: 2, z: 2, ports: 8, used: 0, houses: [], odcId };
    t.odps.push(o);
    t.nodes.set(id, o);
  };
  add('ODP-05', 'ODC-1'); // ke ODC lama: tidak dihitung
  assert.equal(challengeStars(game), 1);
  add('ODP-06', 'ODC-2');
  add('ODP-07', 'ODC-2');
  assert.equal(challengeStars(game), 2);
  add('ODP-08', 'ODC-2');
  assert.equal(challengeStars(game), 3);
});

test('hemat: biaya material per lima rumah', () => {
  const game = challengeGame('thrifty');
  game.stats.installed += 4;
  game.stats.dropCost += 4 * 100_000;
  assert.equal(challengeStars(game), 0, 'baru empat rumah');
  game.stats.installed += 1;
  game.stats.dropCost += 100_000;
  assert.equal(challengeStars(game), 3, '500 rb');
  game.stats.dropCost += 5 * 80_000; // 900 rb / 10 rumah... 
  game.stats.installed += 0;
  // 5 rumah, biaya total 900 rb → ekuivalen 900 rb per 5 rumah
  assert.equal(challengeStars(game), 1);
  game.stats.dropCost += 1;
  assert.equal(challengeStars(game), 0);
});

test('nol tiket gagal dan hari panen', () => {
  const zero = challengeGame('zero-expired');
  zero.today.completed = 5;
  assert.equal(challengeStars(zero), 1);
  zero.today.completed = 9;
  assert.equal(challengeStars(zero), 3);
  zero.stats.expired += 1;
  assert.equal(challengeStars(zero), 0);

  const rich = challengeGame('rich-day');
  rich.today.income = 6_900_000;
  assert.equal(challengeStars(rich), 0);
  rich.today.income = 7_000_000;
  assert.equal(challengeStars(rich), 1);
  rich.today.income = 12_000_000;
  assert.equal(challengeStars(rich), 3);
});

test('akhir hari: challenge-end dikirim sekali dengan bintang, status won, dan game berhenti', () => {
  const game = challengeGame('rich-day');
  game.sla = 100;
  game.today.income = 8_000_000;
  game.dayTime = DAY_SECONDS - 0.01;
  stepGame(game, 0.05);
  const end = events(game, 'challenge-end');
  assert.equal(end.length, 1);
  assert.equal(end[0].status, 'won');
  assert.equal(end[0].passed, true);
  assert.ok(end[0].stars >= 1);
  assert.equal(end[0].id, 'rich-day');
  assert.equal(game.status, 'won');
  assert.equal(game.day, 1, 'hari tidak lanjut');
  stepGame(game, 0.05);
  assert.equal(events(game, 'challenge-end').length, 1, 'tidak terkirim ulang');
});

test('tantangan tidak terpenuhi: failed tanpa bintang dan alasannya jelas', () => {
  const game = challengeGame('no-galian');
  game.sla = 100;
  game.dayTime = DAY_SECONDS - 0.01;
  stepGame(game, 0.05);
  const end = events(game, 'challenge-end')[0];
  assert.equal(end.status, 'failed');
  assert.equal(end.stars, 0);
  assert.match(end.reason, /rumah/);
  assert.equal(game.status, 'lost');
});

test('kalah di tengah tantangan (SLA anjlok): hasil lengkap dengan judul dan syarat', () => {
  const game = challengeGame('zero-expired');
  game.sla = 40;
  stepGame(game, 0.05);
  const end = events(game, 'challenge-end')[0];
  assert.ok(end);
  assert.equal(end.status, 'failed');
  assert.equal(end.stars, 0);
  assert.equal(end.id, 'zero-expired');
  assert.ok(end.title.length > 3);
  assert.equal(end.lines.length, 3);
  assert.ok(end.lines.every((l) => l.ok === false));
  assert.match(end.reason, /SLA/);
});

test('outcome memuat tiga baris syarat bintang dan menandai yang tercapai', () => {
  const game = challengeGame('rich-day');
  game.today.income = 9_500_000;
  const out = challengeOutcome(game);
  assert.equal(out.stars, 2);
  assert.deepEqual(out.lines.map((l) => l.ok), [true, true, false]);
  assert.equal(challengeStarLines(game).length, 3);
});

test('hasil harian: hanya bintang terbaik yang disimpan; data rusak dibuang', () => {
  let daily = sanitizeDaily(null);
  let r = recordDaily(daily, 20261209, 2, 'rich-day');
  daily = r.daily;
  assert.equal(r.improved, true);
  r = recordDaily(daily, 20261209, 1, 'rich-day');
  assert.equal(r.improved, false);
  assert.equal(r.daily.results[20261209].stars, 2);
  r = recordDaily(r.daily, 20261209, 3, 'rich-day');
  assert.equal(r.daily.results[20261209].stars, 3);
  r = recordDaily(r.daily, 20261210, 0, 'thrifty');
  assert.equal(r.daily.results[20261210].stars, 0, '0 bintang tetap tercatat sebagai pernah dicoba');
  const dirty = sanitizeDaily({ results: { x: { stars: 2 }, 20261209: { stars: 9 }, 20261208: { stars: 2, id: 'a' }, 1: { stars: 1 } } });
  assert.deepEqual(Object.keys(dirty.results), ['20261208']);
});
