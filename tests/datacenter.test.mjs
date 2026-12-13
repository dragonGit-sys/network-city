import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, spawnTicket, DAILY_OPEX } from '../src/state/game.js';
import { billDay, PLANS } from '../src/state/citizens.js';
import { serializeGame, restoreGame } from '../src/state/save.js';
import {
  dcSnapshot,
  dcCases,
  pickDcCase,
  applyDcChoice,
  recordDcVisit,
  markDcSeen,
  loadFactor,
  planMbps,
  ensureDc,
  REFUEL_COST,
  UPS_SLA_HIT,
  MILESTONES,
  UPLINK_MBPS,
} from '../src/state/datacenter.js';
import { OLT_PON_PORTS } from '../src/state/network.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  return game;
}

/** ODC dan ODP tiruan di topologi supaya snapshot punya jaringan untuk dibaca. */
function withNetwork(game, { odcs = 1, splitters = 1 } = {}) {
  const t = game.topology;
  for (let i = 1; i <= odcs; i += 1) {
    const odc = {
      id: `ODC-${i}`, kind: 'odc', status: 'built', fed: true, x: 0, z: 0, splitters, outputsUsed: 2,
      feeder: { from: 'POP', mode: 'udara', meters: 120 },
    };
    t.odcs.push(odc);
    t.nodes.set(odc.id, odc);
  }
  const odp = { id: 'ODP-01', kind: 'odp', status: 'built', fed: true, x: 0, z: 0, ports: 8, used: 0, odcId: 'ODC-1', houses: [] };
  t.odps.push(odp);
  t.nodes.set(odp.id, odp);
  return odp;
}

/** Pasang `n` pelanggan dengan paket bergantian pada ODP yang diberikan. */
function subscribe(game, n, odp) {
  const keys = ['hemat', 'keluarga', 'ngebut'];
  const houses = game.topology.houses.slice(0, n);
  houses.forEach((h, i) => {
    h.installed = true;
    h.odpId = odp.id;
    game.billing.plans[h.id] = keys[i % keys.length];
    odp.used += 1;
  });
  game.subscribers = n;
  return houses;
}

test('snapshot: pelanggan dan tagihan cocok dengan billDay', () => {
  const game = freshGame();
  const odp = withNetwork(game);
  const houses = subscribe(game, 9, odp);
  const snap = dcSnapshot(game);

  assert.equal(snap.customers.total, 9);
  assert.equal(snap.customers.rows.length, 9);
  assert.deepEqual(snap.customers.byPlan, { hemat: 3, keluarga: 3, ngebut: 3 });
  assert.equal(snap.revenue.perPlan.reduce((s, p) => s + p.count, 0), 9);

  const bill = billDay(game);
  assert.equal(snap.revenue.daily, bill.total, 'tagihan harian dashboard = total billDay');
  assert.equal(snap.customers.daily, 3 * (PLANS.hemat.daily + PLANS.keluarga.daily + PLANS.ngebut.daily));
  assert.equal(snap.customers.arpu, Math.round(snap.customers.daily / 9));
  assert.equal(snap.customers.monthly, 3 * (PLANS.hemat.monthly + PLANS.keluarga.monthly + PLANS.ngebut.monthly));
  assert.equal(snap.customers.rows[0].odcId, 'ODC-1');
  assert.ok(houses.every((h) => snap.customers.rows.some((r) => r.id === h.id)));
});

test('snapshot: status pelanggan mengikuti alarm NOC dan tunggakan', () => {
  const game = freshGame();
  const odp = withNetwork(game);
  const houses = subscribe(game, 4, odp);
  game.tickets.push({
    id: 'T-9001', type: 'noc', state: 'open', deadline: game.elapsed + 90, createdAt: 0, resolvedAt: null,
    payload: { odpId: 'ODP-01', symptom: 'los', dispatched: false },
  });
  let snap = dcSnapshot(game);
  assert.equal(snap.customers.offline, 4);
  assert.ok(snap.customers.rows.every((r) => r.status === 'putus'));
  assert.equal(snap.monitor.level, 'waspada');
  assert.equal(snap.monitor.alarms[0].odpId, 'ODP-01');

  game.tickets[0].payload.symptom = 'latency';
  snap = dcSnapshot(game);
  assert.equal(snap.customers.slow, 4);

  game.tickets.length = 0;
  game.billing.pending = { day: 1, houseIds: [houses[0].id], amount: PLANS.hemat.daily, contactId: houses[0].id };
  snap = dcSnapshot(game);
  assert.equal(snap.customers.late, 1);
  assert.equal(snap.customers.rows.at(-1).status, 'aktif', 'yang bermasalah diurutkan lebih dulu');
  assert.equal(snap.customers.rows[0].status, 'telat');
  assert.equal(snap.revenue.arrears.houses, 1);
});

test('snapshot: proyeksi tutup buku dan riwayat hari', () => {
  const game = freshGame();
  const odp = withNetwork(game);
  subscribe(game, 6, odp);
  game.today.income = 700_000;
  game.today.expense = 300_000;
  game.history.push({ day: 1, income: 500_000, expense: 200_000, completed: 2, subscribers: 3, sla: 100 });
  const snap = dcSnapshot(game);
  assert.equal(snap.revenue.projected.opex, DAILY_OPEX);
  assert.equal(snap.revenue.projected.net, snap.revenue.projected.bill - DAILY_OPEX);
  assert.equal(snap.revenue.series.length, 2);
  assert.equal(snap.revenue.series.at(-1).open, true);
  assert.equal(snap.revenue.total.income, 1_200_000);
  assert.equal(snap.revenue.today.net, 400_000);
});

test('monitoring: slot PON mengikuti modul splitter, uplink wajar dan terbatas', () => {
  const game = freshGame();
  const odp = withNetwork(game, { odcs: 2, splitters: 2 });
  subscribe(game, 12, odp);
  const m = dcSnapshot(game).monitor;
  assert.equal(m.pon.used, 4);
  assert.equal(m.pon.total, OLT_PON_PORTS);
  assert.equal(m.pon.slots.length, OLT_PON_PORTS);
  assert.deepEqual(m.pon.slots.slice(0, 4).map((s) => s.odcId), ['ODC-1', 'ODC-1', 'ODC-2', 'ODC-2']);
  assert.equal(m.pon.slots[4].odcId, null);
  assert.ok(m.uplink.mbps > 0 && m.uplink.mbps < UPLINK_MBPS);
  assert.equal(m.odcs.length, 2);
  assert.equal(m.odcs[0].odps[0].id, 'ODP-01');
  assert.equal(m.power.source, 'PLN');
  game.weather.kind = 'badai';
  assert.equal(dcSnapshot(game).monitor.power.source, 'Genset');
});

test('beban jaringan: puncak malam, sepi dini hari, selalu di 0..1', () => {
  assert.ok(loadFactor(20) > loadFactor(3));
  assert.ok(loadFactor(20) > loadFactor(10));
  for (let h = -5; h < 50; h += 0.5) {
    const v = loadFactor(h);
    assert.ok(v >= 0 && v <= 1, `jam ${h}: ${v}`);
  }
  assert.equal(planMbps(PLANS.ngebut), 50);
  assert.equal(planMbps(PLANS.hemat), 10);
});

test('kasus: kunjungan pertama didahulukan, lalu hilang setelah dikunjungi', () => {
  const game = freshGame();
  assert.equal(pickDcCase(game).key, 'first');
  assert.equal(game.dc.visits, 0);
  recordDcVisit(game);
  assert.equal(game.dc.visits, 1);
  assert.equal(pickDcCase(game), null, 'tanpa kasus unik tidak ada dialog');
});

test('kasus: urutan prioritas SOC > badai > NOC > PON penuh > kas tipis > pencapaian', () => {
  const game = freshGame();
  const odp = withNetwork(game, { odcs: 1, splitters: OLT_PON_PORTS });
  subscribe(game, 6, odp);
  recordDcVisit(game);
  game.money = DAILY_OPEX; // kas tipis
  game.subscribers = MILESTONES[1];

  let keys = dcCases(game).map((c) => c.key.split(':')[0]);
  assert.deepEqual(keys, ['pon-full', 'cash-low', 'milestone']);

  game.tickets.push({
    id: 'T-9101', type: 'noc', state: 'open', deadline: game.elapsed + 80, createdAt: 0, resolvedAt: null,
    payload: { odpId: 'ODP-01', symptom: 'los', dispatched: false },
  });
  keys = dcCases(game).map((c) => c.key.split(':')[0]);
  assert.equal(keys[0], 'noc');

  game.weather.kind = 'badai';
  keys = dcCases(game).map((c) => c.key.split(':')[0]);
  assert.deepEqual(keys.slice(0, 2), ['storm', 'noc']);

  const soc = spawnTicket(game, { type: 'soc', attack: 'ddos', nodeId: 'POP', practice: true });
  assert.ok(soc);
  keys = dcCases(game).map((c) => c.key.split(':')[0]);
  assert.deepEqual(keys.slice(0, 3), ['soc', 'storm', 'noc']);
  const c = pickDcCase(game);
  assert.equal(c.who, 'rina');
  assert.ok(c.choices.some((x) => x.go === `ticket:${soc.id}`));
});

test('kasus: yang sudah tampil tidak diulang, kasus baru tetap muncul', () => {
  const game = freshGame();
  recordDcVisit(game);
  game.weather.kind = 'badai';
  const first = pickDcCase(game);
  assert.equal(first.key, `storm:${game.day}`);
  markDcSeen(game, first.key);
  assert.equal(pickDcCase(game), null);
  game.day += 1; // badai hari berikutnya = kasus baru
  assert.equal(pickDcCase(game).key, `storm:${game.day}`);
});

test('kasus: milestone hanya yang tertinggi dan hanya sekali', () => {
  const game = freshGame();
  recordDcVisit(game);
  game.subscribers = 22;
  const c = pickDcCase(game);
  assert.equal(c.key, 'milestone:20');
  markDcSeen(game, c.key);
  assert.equal(pickDcCase(game), null);
  game.subscribers = 36;
  assert.equal(pickDcCase(game).key, 'milestone:35');
});

test('kasus: bentuk data lengkap dan aman untuk HTML', () => {
  const game = freshGame();
  withNetwork(game);
  game.weather.kind = 'badai';
  game.tickets.push({
    id: 'T-<b>', type: 'noc', state: 'open', deadline: game.elapsed + 80, createdAt: 0, resolvedAt: null,
    payload: { odpId: 'ODP-<i>', symptom: 'los', dispatched: false },
  });
  for (const c of dcCases(game)) {
    assert.ok(c.key && c.title && c.kicker && c.lines.length);
    assert.ok(['antok', 'rina'].includes(c.who));
    assert.ok(c.choices.length >= 1);
    assert.ok(c.choices.every((x) => x.key && x.label && x.go));
    const html = [c.title, ...c.lines, ...c.choices.map((x) => x.label + (x.detail ?? ''))].join(' ');
    assert.ok(!/<(b|i)>/.test(html.replace(/<b>[^<]*<\/b>/g, '')), `HTML mentah tidak ter-escape: ${html}`);
  }
});

test('efek badai: isi solar mengurangi kas, UPS menurunkan SLA', () => {
  const game = freshGame();
  game.money = 5_000_000;
  const rep = game.reputation;
  const expense = game.today.expense;
  const r = applyDcChoice(game, 'storm:1', 'refuel');
  assert.ok(r.ok);
  assert.equal(game.money, 5_000_000 - REFUEL_COST);
  assert.equal(game.today.expense, expense + REFUEL_COST);
  assert.equal(game.reputation, rep + 1);

  const sla = game.sla;
  assert.ok(applyDcChoice(game, 'storm:1', 'ups').ok);
  assert.equal(game.sla, sla - UPS_SLA_HIT);

  game.money = REFUEL_COST - 1;
  const failed = applyDcChoice(game, 'storm:1', 'refuel');
  assert.equal(failed.ok, false);
  assert.equal(game.money, REFUEL_COST - 1, 'gagal tidak memotong kas');

  const refuel = dcCases(Object.assign(freshGame(), { money: REFUEL_COST - 1, weather: { kind: 'badai' } }))
    .find((c) => c.key.startsWith('storm'))
    .choices.find((x) => x.key === 'refuel');
  assert.equal(refuel.disabled, true, 'pilihan isi solar nonaktif saat kas kurang');
  assert.ok(applyDcChoice(game, 'first', 'tour').ok);
});

test('simpan dan muat: penanda cerita ikut tersimpan', () => {
  const game = freshGame();
  recordDcVisit(game);
  markDcSeen(game, 'first');
  markDcSeen(game, 'storm:1');
  const save = JSON.parse(JSON.stringify(serializeGame(game)));
  assert.deepEqual(save.game.dc.seen, { first: true, 'storm:1': true });

  const next = freshGame();
  assert.ok(restoreGame(next, save), 'simpanan valid dimuat');
  assert.equal(next.dc.visits, 1);
  assert.deepEqual(next.dc.seen, { first: true, 'storm:1': true });
  assert.equal(pickDcCase(next), null);
});

test('simpanan lama tanpa game.dc tetap bisa dibuka', () => {
  const game = freshGame();
  const save = JSON.parse(JSON.stringify(serializeGame(game)));
  delete save.game.dc;
  const next = freshGame();
  delete next.dc;
  assert.ok(restoreGame(next, save));
  const dc = ensureDc(next);
  assert.equal(dc.visits, 0);
  assert.equal(pickDcCase(next).key, 'first');
});

test('feeder putus: pelanggan di bawahnya berstatus putus dan alarm menunjuk ODC', () => {
  const game = freshGame();
  const odp = withNetwork(game);
  subscribe(game, 3, odp);
  game.tickets.push({
    id: 'T-900',
    type: 'feeder',
    state: 'open',
    targetId: 'ODC-1',
    deadline: game.elapsed + 120,
    payload: { odcId: 'ODC-1', odpId: null, odpIds: ['ODP-01'], houseCount: 3, symptom: 'los' },
  });
  const snap = dcSnapshot(game);
  assert.ok(snap.monitor.alarms.some((a) => a.feeder && a.odcId === 'ODC-1'), 'alarm feeder tampil di monitoring');
  assert.equal(snap.monitor.odcs[0].live, false, 'ODC ditandai padam');
  assert.equal(snap.monitor.signal[0].tier, 'mati', 'tabel sinyal menandai ODP mati');
  assert.equal(snap.customers.rows.filter((r) => r.status === 'putus').length, 3);
  assert.equal(snap.customers.offline, 3);
});

test('tabel kualitas sinyal mengurutkan yang terburuk lebih dulu', () => {
  const game = freshGame();
  const odp = withNetwork(game);
  subscribe(game, 2, odp);
  const second = { id: 'ODP-02', kind: 'odp', status: 'built', fed: true, x: 10, z: 0, ports: 8, used: 1, odcId: 'ODC-1', houses: [], backbone: { meters: 30 } };
  game.topology.odps.push(second);
  game.topology.nodes.set(second.id, second);
  const snap = dcSnapshot(game);
  assert.equal(snap.monitor.signal.length, 2);
  assert.ok(Array.isArray(snap.monitor.signal));
  assert.ok(snap.monitor.signal.every((s) => typeof s.rx === 'number' && s.rx < 0));
  assert.equal(snap.monitor.signal[0].tier === 'mati' || snap.monitor.signal[0].rx <= snap.monitor.signal[1].rx, true);
});
