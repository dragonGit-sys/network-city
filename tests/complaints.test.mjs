import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, spawnTicket, resolveNoc } from '../src/state/game.js';
import { bubbleKinds, BUBBLE, complaintLevel, UPSET_AT, ANGRY_AT } from '../src/state/bubbles.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

/** Satu ODP dengan `n` pelanggan, tanpa membangun jaringan sungguhan. */
function networkWithCustomers(n = 4) {
  const game = createGame(buildTopology(city));
  startGame(game);
  const t = game.topology;
  const odc = { id: 'ODC-1', kind: 'odc', status: 'built', fed: true, x: t.pop.x + 50, z: t.pop.z, splitters: 1, outputsUsed: 1, feeder: null };
  const odp = { id: 'ODP-01', kind: 'odp', status: 'built', fed: true, x: t.pop.x + 100, z: t.pop.z, ports: 8, used: n, odcId: 'ODC-1', houses: [] };
  t.odcs.push(odc);
  t.odps.push(odp);
  t.nodes.set(odc.id, odc);
  t.nodes.set(odp.id, odp);
  t.houses.slice(0, n).forEach((h) => {
    h.installed = true;
    h.odpId = odp.id;
    game.billing.plans[h.id] = 'keluarga';
  });
  game.subscribers = n;
  odp.houses = t.houses.slice(0, n);
  return { game, odp };
}

const kindsOf = (game, odp) => bubbleKinds(game).filter((b) => b.houseId && game.housesById.get(b.houseId).odpId === odp.id).map((b) => b.kind);

test('tahap keluhan mengikuti umur tiket NOC terhadap tenggatnya', () => {
  const { game } = networkWithCustomers();
  const ticket = spawnTicket(game, { type: 'noc', odpId: 'ODP-01', symptom: 'los' });
  const open = game.tickets.find((t) => t.id === ticket.id);
  const span = open.deadline - open.createdAt;
  assert.equal(complaintLevel(game, open), 0);
  game.elapsed = open.createdAt + span * (UPSET_AT + 0.01);
  assert.equal(complaintLevel(game, open), 1);
  game.elapsed = open.createdAt + span * (ANGRY_AT + 0.01);
  assert.equal(complaintLevel(game, open), 2);
});

test('ikon di atas rumah: putus, lalu kesal, lalu marah; kembali hijau setelah diperbaiki', () => {
  const { game, odp } = networkWithCustomers(3);
  const ticket = spawnTicket(game, { type: 'noc', odpId: 'ODP-01', symptom: 'los' });
  const open = game.tickets.find((t) => t.id === ticket.id);
  const span = open.deadline - open.createdAt;
  assert.ok(kindsOf(game, odp).every((k) => k === BUBBLE.OFFLINE));
  game.elapsed = open.createdAt + span * 0.5;
  assert.ok(kindsOf(game, odp).every((k) => k === BUBBLE.UPSET));
  game.elapsed = open.createdAt + span * 0.8;
  assert.ok(kindsOf(game, odp).every((k) => k === BUBBLE.ANGRY));
  resolveNoc(game, open.id);
  assert.ok(kindsOf(game, odp).every((k) => k === BUBBLE.CUSTOMER));
});

test('gangguan dibiarkan sampai gagal: sebagian pelanggan berhenti, reputasi dan tagihan ikut', () => {
  const { game, odp } = networkWithCustomers(6);
  const ticket = spawnTicket(game, { type: 'noc', odpId: 'ODP-01', symptom: 'los' });
  const open = game.tickets.find((t) => t.id === ticket.id);
  const rep = game.reputation;
  game.elapsed = open.deadline + 1;
  stepGame(game, 0.05);
  assert.equal(open.state, 'failed');
  const churn = game.outbox.find((e) => e.type === 'churn');
  assert.ok(churn, 'ada event churn');
  assert.ok(churn.houses.length >= 1 && churn.houses.length <= 6);
  assert.equal(game.subscribers, 6 - churn.houses.length);
  assert.equal(odp.used, 6 - churn.houses.length);
  for (const h of churn.houses) {
    assert.equal(h.installed, false);
    assert.equal(game.billing.plans[h.id], undefined);
  }
  assert.ok(game.reputation <= rep - 5 - 2 * churn.houses.length + 0.001, 'denda tiket gagal + 2 per pelanggan');
  assert.equal(game.topology.houses.filter((h) => h.installed).length, game.subscribers);
});

test('hasil churn deterministik, tiket latihan tidak membuat pelanggan berhenti', () => {
  const a = networkWithCustomers(6);
  const b = networkWithCustomers(6);
  for (const { game } of [a, b]) {
    const tk = spawnTicket(game, { type: 'noc', odpId: 'ODP-01', symptom: 'los' });
    const open = game.tickets.find((t) => t.id === tk.id);
    game.elapsed = open.deadline + 1;
    stepGame(game, 0.05);
  }
  const ids = (x) => x.game.outbox.find((e) => e.type === 'churn').houses.map((h) => h.id);
  assert.deepEqual(ids(a), ids(b));

  const c = networkWithCustomers(4);
  const tk = spawnTicket(c.game, { type: 'noc', odpId: 'ODP-01', symptom: 'los', practice: true });
  const open = c.game.tickets.find((t) => t.id === tk.id);
  c.game.elapsed = open.deadline + 1;
  stepGame(c.game, 0.05);
  assert.equal(c.game.subscribers, 4);
});
