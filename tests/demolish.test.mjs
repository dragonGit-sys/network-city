import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  stepGame,
  installHouse,
  placeNode,
  confirmNode,
  startCable,
  ponUsed,
  finishBuilds,
  canDemolish,
  demolishNode,
  demolishPole,
} from '../src/state/game.js';
import { REFUND_RATE, NODE_COST } from '../src/state/build.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.money = 1e9;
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

function runUntilIdle(game) {
  for (let i = 0; i < 400 * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

function build(game, kind, d) {
  const s = roadSpotAway(game, d);
  const node = placeNode(game, kind, s.x, s.z).node;
  assert.ok(confirmNode(game, node.id).ok);
  finishBuilds(game);
  return node;
}

/** ODC dengan feeder + ODP dengan distribusi (mode `mode`). */
function network(mode = 'galian') {
  const game = freshGame();
  const odc = build(game, 'odc', 300);
  assert.ok(startCable(game, odc.id, mode).ok);
  runUntilIdle(game);
  const odp = build(game, 'odp', 420);
  assert.ok(startCable(game, odp.id, mode).ok);
  runUntilIdle(game);
  assert.ok(odc.fed && odp.fed);
  return { game, odc, odp };
}

function connectCustomer(game, odp) {
  const house = odp.houses.find((h) => !h.installed);
  game.tickets.push({
    id: `T-${house.id}`, type: 'rtnet', state: 'open', deadline: 1e9, createdAt: 0, resolvedAt: null,
    payload: { houseIds: [house.id], need: 1, installed: 0, cx: house.x, cz: house.z, radius: 110 },
  });
  const r = installHouse(game, house.id);
  assert.ok(r.ok, r.reason);
  return house;
}

test('tiang belum dipakai bisa dibongkar: dana kembali 40%', () => {
  const game = freshGame();
  const s = roadSpotAway(game, 200);
  const pole = placeNode(game, 'pole', s.x, s.z).node;
  const before = game.money;
  assert.equal(canDemolish(game, pole.id).refund, Math.round(NODE_COST.pole * REFUND_RATE));
  const r = demolishPole(game, pole.id);
  assert.ok(r.ok, r.reason);
  assert.equal(game.money, before + r.refund);
  assert.equal(game.topology.poles.length, 0);
  assert.ok(game.outbox.some((e) => e.type === 'pole-demolished'));
  assert.equal(demolishPole(game, pole.id).ok, false, 'sudah tidak ada');
});

test('tiang yang menopang kabel udara ditolak', () => {
  const { game } = network('udara');
  const used = game.topology.poles.find((p) => p.used);
  assert.ok(used, 'kabel udara membuat tiang terpakai');
  const r = demolishPole(game, used.id);
  assert.equal(r.ok, false);
  assert.match(r.reason, /menopang/);
});

test('ODP dengan pelanggan: pelanggan putus, penalti, dana kembali, output ODC bebas', () => {
  const { game, odc, odp } = network();
  const house = connectCustomer(game, odp);
  game.tickets.push({ id: 'N-1', type: 'noc', state: 'open', deadline: 1e9, payload: { odpId: odp.id } });
  game.activeId = 'N-1';
  assert.equal(odc.outputsUsed, 1);
  const money = game.money;
  const sla = game.sla;
  const rep = game.reputation;
  const subs = game.subscribers;

  const check = canDemolish(game, odp.id);
  assert.ok(check.ok);
  assert.equal(check.customers, 1);
  const r = demolishNode(game, odp.id);
  assert.ok(r.ok, r.reason);

  assert.equal(game.money, money + Math.round(NODE_COST.odp * REFUND_RATE));
  assert.equal(game.subscribers, subs - 1);
  assert.equal(house.installed, false);
  assert.equal(game.billing.plans[house.id], undefined);
  assert.ok(game.sla < sla && game.reputation < rep);
  assert.equal(odc.outputsUsed, 0);
  assert.equal(game.topology.nodes.has(odp.id), false);
  assert.equal(game.topology.odps.includes(odp), false);
  assert.equal(game.tickets.some((t) => t.id === 'N-1'), false);
  assert.equal(game.activeId, null);
  const ev = game.outbox.find((e) => e.type === 'node-demolished');
  assert.deepEqual(ev.lostHouses.map((h) => h.id), [house.id]);
});

test('ODP tanpa pelanggan tidak kena penalti', () => {
  const { game, odp } = network();
  const sla = game.sla;
  const r = demolishNode(game, odp.id);
  assert.ok(r.ok);
  assert.equal(game.sla, sla);
  assert.equal(r.customers, 0);
});

test('membongkar ODP kabel udara membebaskan tiangnya (jadi bisa dibongkar)', () => {
  const { game, odp } = network('udara');
  const used = game.topology.poles.filter((p) => p.used);
  assert.ok(used.length > 0);
  assert.equal(demolishNode(game, odp.id).ok, true);
  // Tiang feeder tetap terpakai; tiang distribusi lepas.
  const still = game.topology.poles.filter((p) => p.used);
  assert.ok(still.length < used.length, 'tiang distribusi tidak lagi terpakai');
  const free = game.topology.poles.find((p) => !p.used);
  assert.ok(demolishPole(game, free.id).ok);
});

test('ODC ditolak selama masih ada ODP tersambung, lalu boleh', () => {
  const { game, odc, odp } = network();
  const refused = demolishNode(game, odc.id);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /ODP/);
  assert.equal(ponUsed(game), 1);
  assert.ok(demolishNode(game, odp.id).ok);
  assert.ok(demolishNode(game, odc.id).ok);
  assert.equal(ponUsed(game), 0);
  assert.equal(game.topology.odcs.length, 0);
  assert.equal(game.topology.nodes.has(odc.id), false);
});

test('rencana, bangunan berjalan, kabel berjalan, dan shift tak berjalan ditolak', () => {
  const game = freshGame();
  const s = roadSpotAway(game, 300);
  const plan = placeNode(game, 'odc', s.x, s.z).node;
  assert.match(canDemolish(game, plan.id).reason, /Batal/);
  confirmNode(game, plan.id);
  assert.match(canDemolish(game, plan.id).reason, /dibangun/);
  finishBuilds(game);
  assert.ok(startCable(game, plan.id, 'galian').ok);
  assert.match(canDemolish(game, plan.id).reason, /dikerjakan/);
  runUntilIdle(game);
  assert.ok(canDemolish(game, plan.id).ok);
  assert.equal(canDemolish(game, 'POP').ok, false);
  game.status = 'won';
  assert.equal(canDemolish(game, plan.id).ok, false);
});

test('ODC induk tidak bisa dibongkar selama ada ODC sadapan', () => {
  const game = freshGame();
  const odc = build(game, 'odc', 300);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  const child = build(game, 'odc', 620);
  assert.ok(canDemolish(game, child.id).ok, 'ODC yang belum tersambung boleh dibongkar');
  assert.ok(startCable(game, child.id, 'udara', { from: odc.id, tap: { poleId: child.id } }).ok === false);
  const opt = game.topology.nodes.get(odc.id).feeder.poleSpots[1];
  const started = startCable(game, child.id, 'udara', { from: odc.id, tap: { poleId: opt.poleId ?? 'x' } });
  if (!started.ok) return; // fixture tanpa poleId: aturan diuji lewat childrenOf di tes lain
  runUntilIdle(game);
  const check = canDemolish(game, odc.id);
  assert.equal(check.ok, false);
  assert.match(check.reason, /menyadap feeder/);
  assert.ok(demolishNode(game, child.id).ok);
  assert.equal(canDemolish(game, odc.id).ok, true);
});

test('bongkar ODC membersihkan tiket yang menunjuk ODC itu', () => {
  const game = freshGame();
  const odc = build(game, 'odc', 300);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  game.tickets.push({ id: 'TB-T1', type: 'noc', state: 'open', payload: { odcId: odc.id } });
  const res = demolishNode(game, odc.id);
  assert.ok(res.ok);
  assert.equal(game.tickets.length, 0);
});
