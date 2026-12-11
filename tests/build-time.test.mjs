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
  moveNode,
  cancelPlan,
  confirmNode,
  cablePlan,
  startCable,
  installHouse,
  ponUsed,
  buildProgress,
  finishBuilds,
  BUILD_SECONDS,
  START_MONEY,
} from '../src/state/game.js';
import { NODE_COST } from '../src/state/build.js';
import { OLT_PON_PORTS } from '../src/state/network.js';

const city = buildCity(JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url))));

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.nextSpawn = 1e9; // tanpa tiket acak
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

const step = (game, seconds) => {
  for (let i = 0; i < Math.round(seconds * 20); i += 1) stepGame(game, 0.05);
};

test('pasang ODC: bayar langsung, status building, aktif setelah BUILD_SECONDS', () => {
  const game = freshGame();
  const s = roadSpotAway(game, 300);
  const odc = placeNode(game, 'odc', s.x, s.z).node;
  const res = confirmNode(game, odc.id);
  assert.ok(res.ok);
  assert.equal(res.seconds, BUILD_SECONDS.odc);
  assert.equal(odc.status, 'building');
  assert.equal(game.money, START_MONEY - NODE_COST.odc);
  assert.equal(game.outbox.at(-1).type, 'node-building');

  assert.equal(cablePlan(game, odc.id), null, 'belum bisa dikabel');
  assert.match(startCable(game, odc.id, 'galian').reason, /masih dibangun/);
  assert.match(moveNode(game, odc.id, s.x + 5, s.z).reason, /sedang dibangun/);
  assert.equal(cancelPlan(game, odc.id).ok, false, 'sudah dibayar, tidak bisa dibatalkan');

  step(game, BUILD_SECONDS.odc / 2);
  const mid = buildProgress(game, odc);
  assert.ok(mid.ratio > 0.4 && mid.ratio < 0.6, `ratio ${mid.ratio}`);
  assert.equal(odc.status, 'building');

  step(game, BUILD_SECONDS.odc / 2 + 0.2);
  assert.equal(odc.status, 'built');
  assert.equal(buildProgress(game, odc), null);
  assert.equal(game.builds.length, 0);
  assert.ok(game.outbox.some((e) => e.type === 'node-built' && e.node === odc));
  assert.ok(startCable(game, odc.id, 'galian').ok);
});

test('waktu bangun mengikuti jeda dan kecepatan', () => {
  const game = freshGame();
  const s = roadSpotAway(game, 300);
  const odp = placeNode(game, 'odp', s.x, s.z).node;
  confirmNode(game, odp.id);

  game.paused = true;
  step(game, BUILD_SECONDS.odp * 2);
  assert.equal(odp.status, 'building', 'jeda menghentikan pembangunan');

  game.paused = false;
  game.speed = 3;
  step(game, BUILD_SECONDS.odp / 3 + 0.2);
  assert.equal(odp.status, 'built', 'kecepatan 3× mempercepat');
});

test('ODP yang dibangun menolak drop ke rumah dan memberi waktu ke tiket', () => {
  const game = freshGame();
  const s = roadSpotAway(game, 300);
  const odp = placeNode(game, 'odp', s.x, s.z).node;
  const house = odp.houses[0];
  assert.ok(house, 'tiang menjangkau rumah');
  const ticket = {
    id: 'T-X', type: 'rtnet', state: 'open', deadline: 500, createdAt: 0, resolvedAt: null,
    payload: { houseIds: [house.id], need: 1, installed: 0, cx: house.x, cz: house.z, radius: 110 },
  };
  game.tickets.push(ticket);
  confirmNode(game, odp.id);
  assert.equal(ticket.deadline, 500 + BUILD_SECONDS.odp);
  assert.match(installHouse(game, house.id).reason, /masih dibangun/);
});

test('ODC yang sedang dibangun sudah memesan port PON', () => {
  const game = freshGame();
  game.money = 1e12;
  const s = roadSpotAway(game, 300);
  const odc = placeNode(game, 'odc', s.x, s.z).node;
  confirmNode(game, odc.id);
  assert.equal(ponUsed(game), 1);
  finishBuilds(game);
  assert.equal(odc.status, 'built');
  assert.equal(ponUsed(game), 1);

  // Isi port sampai penuh lewat modul splitter, lalu ODC baru (masih dibangun) tidak boleh lewat.
  odc.splitters = OLT_PON_PORTS - 1;
  const s2 = roadSpotAway(game, 500);
  const second = placeNode(game, 'odc', s2.x, s2.z).node;
  assert.ok(confirmNode(game, second.id).ok);
  assert.equal(ponUsed(game), OLT_PON_PORTS);
  const s3 = roadSpotAway(game, 700);
  const third = placeNode(game, 'odc', s3.x, s3.z).node;
  assert.match(confirmNode(game, third.id).reason, /PON/);
});
