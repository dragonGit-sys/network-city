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
import { bubbleKinds, BUBBLE, URGENT_SECONDS, complaintLevel } from '../src/state/bubbles.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city), 987654, { level: 1 });
  startGame(game);
  game.network.firstOdcReady = true;
  game.nextSpawn = 1e9; // tanpa tiket acak: tes menentukan sendiri tiketnya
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

/** Jalankan sampai pekerjaan selesai; tiket acak yang muncul selama itu dibuang (hanya tiket tes yang dipertahankan). */
function runUntilIdle(game, seconds = 400) {
  const keep = [...game.tickets];
  for (let i = 0; i < seconds * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
  game.tickets = keep;
  game.nextSpawn = 1e9;
}

function withOdc(game) {
  const a = roadSpotAway(game, 170);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  startCable(game, odc.id, 'udara');
  runUntilIdle(game);
  return odc;
}

const byKind = (list, kind) => list.filter((b) => b.kind === kind);

test('tanpa tiket dan pelanggan tidak ada balon', () => {
  const game = freshGame();
  assert.deepEqual(bubbleKinds(game), []);
  withOdc(game);
  assert.deepEqual(bubbleKinds(game), [], 'ODC saja tidak membuat balon');
});

test('rumah peminta: amber sebelum ODP siap, teal sesudahnya', () => {
  const game = freshGame();
  withOdc(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  let list = bubbleKinds(game);
  const houses = list.filter((b) => b.houseId);
  assert.equal(houses.length, ticket.payload.houseIds.length);
  // Rumah yang mau: amber (belum ada ODP). Rumah yang menolak: abu-abu "belum mau".
  const wants = (b) => ticket.payload.wishes[b.houseId].wants;
  assert.ok(houses.filter(wants).every((b) => b.kind === BUBBLE.WAIT), 'belum ada ODP: yang mau amber');
  assert.ok(houses.filter((b) => !wants(b)).every((b) => b.kind === BUBBLE.DECLINE), 'yang menolak abu-abu');
  assert.ok(houses.filter(wants).length >= ticket.payload.need, 'cukup rumah yang mau');
  assert.ok(houses.every((b) => b.ticketId === ticket.id));

  const house = game.housesById.get(ticket.payload.houseIds.find((id) => ticket.payload.wishes[id].wants));
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  list = bubbleKinds(game);
  assert.ok(byKind(list, BUBBLE.READY).length === 0, 'ODP berdiri tapi belum dikabeli: masih amber');
  startCable(game, odp.id, 'galian');
  runUntilIdle(game);
  list = bubbleKinds(game);
  const ready = byKind(list, BUBBLE.READY);
  assert.ok(ready.length >= 1, 'ODP tersambung: rumah dalam jangkauan jadi teal');
  assert.ok(ready.every((b) => game.housesById.get(b.houseId).odpId === odp.id));
  assert.ok(byKind(list, BUBBLE.WAIT).length === houses.filter(wants).length - ready.length);
  assert.equal(byKind(list, BUBBLE.DECLINE).length, houses.filter((b) => !wants(b)).length);
});

test('ODP penuh membuat rumah di jangkauannya kembali amber', () => {
  const game = freshGame();
  withOdc(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  runUntilIdle(game);
  assert.ok(byKind(bubbleKinds(game), BUBBLE.READY).length >= 1);
  odp.used = odp.ports;
  assert.equal(byKind(bubbleKinds(game), BUBBLE.READY).length, 0);
});

test('pelanggan: centang, dan merah bila ODP-nya alarm; rumah terpasang tidak lagi minta', () => {
  const game = freshGame();
  withOdc(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  runUntilIdle(game);
  assert.ok(installHouse(game, house.id).ok);
  let list = bubbleKinds(game);
  const mine = list.find((b) => b.houseId === house.id);
  assert.equal(mine.kind, BUBBLE.CUSTOMER);
  assert.equal(list.filter((b) => b.houseId === house.id).length, 1, 'satu balon per rumah');

  spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'los' });
  list = bubbleKinds(game);
  assert.equal(list.find((b) => b.houseId === house.id).kind, BUBBLE.OFFLINE);
  assert.ok(byKind(list, BUBBLE.ADVISOR).some((b) => b.who === 'antok'), 'alarm NOC memanggil Pak Antok');
});

test('wajah tokoh: tiket pasang mendesak memanggil Bu Rina di tengah area', () => {
  const game = freshGame();
  withOdc(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  assert.equal(byKind(bubbleKinds(game), BUBBLE.ADVISOR).length, 0, 'tenggat masih longgar');
  game.elapsed = ticket.deadline - (URGENT_SECONDS - 1);
  const face = byKind(bubbleKinds(game), BUBBLE.ADVISOR)[0];
  assert.equal(face.who, 'rina');
  assert.equal(face.mood, 'khawatir');
  assert.equal(face.ticketId, ticket.id);
  assert.equal(face.x, ticket.payload.cx);
  assert.equal(face.z, ticket.payload.cz);
});

test('cuaca buruk membuat alarm NOC memanggil Pak Antok yang marah', () => {
  const game = freshGame();
  const odc = withOdc(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  runUntilIdle(game);
  assert.ok(odc.fed);
  spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'los' });
  game.weather.kind = 'cerah';
  assert.equal(byKind(bubbleKinds(game), BUBBLE.ADVISOR)[0].mood, 'sedih');
  game.weather.kind = 'badai';
  assert.equal(byKind(bubbleKinds(game), BUBBLE.ADVISOR)[0].mood, 'marah');
});

test('batas jumlah: yang offline dan wajah tokoh dipertahankan, centang dipangkas lebih dulu', () => {
  const game = freshGame();
  const t = game.topology;
  // Banyak pelanggan (centang) + satu ODP alarm + satu tiket pasang.
  t.odps.push({ id: 'ODP-99', kind: 'odp', status: 'built', fed: true, used: 3, ports: 8, x: 0, z: 0, houses: [] });
  t.nodes.set('ODP-99', t.odps[0]);
  const subs = t.houses.slice(0, 60);
  subs.forEach((h, i) => {
    h.installed = true;
    h.odpId = i < 3 ? 'ODP-99' : null;
  });
  spawnTicket(game, { type: 'noc', odpId: 'ODP-99', symptom: 'los' });
  const all = bubbleKinds(game, { max: 1000 });
  assert.equal(byKind(all, BUBBLE.CUSTOMER).length, 57);
  assert.equal(byKind(all, BUBBLE.OFFLINE).length, 3);
  const capped = bubbleKinds(game, { max: 10 });
  assert.equal(capped.length, 10);
  assert.equal(byKind(capped, BUBBLE.OFFLINE).length, 3, 'offline tidak ikut terpangkas');
  assert.equal(byKind(capped, BUBBLE.ADVISOR).length, 1);
  assert.equal(byKind(capped, BUBBLE.CUSTOMER).length, 6);
  const keys = new Set(capped.map((b) => b.key));
  assert.equal(keys.size, capped.length, 'kunci balon unik');
  for (const h of subs) h.installed = false;
});

test('tiket latihan tutorial juga menampilkan balon', () => {
  const game = freshGame();
  withOdc(game);
  const ticket = spawnTicket(game, { type: 'rtnet', practice: true, deadline: 420 });
  const list = bubbleKinds(game);
  assert.equal(list.filter((b) => b.houseId).length, ticket.payload.houseIds.length);
});

test('keluhan pelanggan naik lebih cepat saat sinyal kritis atau mati', () => {
  const game = freshGame();
  const t = game.topology;
  const odc = placeNode(game, 'odc', t.pop.x + 160, t.pop.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  startCable(game, odc.id, 'udara');
  for (let i = 0; i < 600 * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  for (let i = 0; i < 600 * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
  assert.ok(installHouse(game, house.id).ok);

  const base = {
    id: 'T-X',
    type: 'noc',
    state: 'open',
    createdAt: 0,
    deadline: 100,
    payload: { odpId: odp.id, symptom: 'latency' },
  };
  const healthy = { ...base, payload: { ...base.payload, tier: 'sehat' } };
  const dead = { ...base, payload: { ...base.payload, tier: 'mati' } };
  const at = { ...game, elapsed: 10 };
  assert.equal(complaintLevel(at, { ...healthy, deadline: 50 }), 0, 'sinyal sehat belum mengeluh di awal tenggat');
  assert.ok(complaintLevel(at, { ...dead, deadline: 50 }) > 0, 'link mati sudah mengeluh lebih cepat');
});
