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
  upgradeFeeder,
  finishBuilds,
} from '../src/state/game.js';
import { FEEDER_CORES, cableCost } from '../src/state/network.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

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
  for (let i = 0; i < 600 * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

function fedOdc() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.money = 1e9;
  const s = roadSpotAway(game, 320);
  const odc = placeNode(game, 'odc', s.x, s.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  assert.ok(odc.fed);
  return { game, odc };
}

test('upgrade hanya boleh menaikkan core dan mengganti udara → galian', () => {
  const { game, odc } = fedOdc();
  assert.equal(upgradeFeeder(game, odc.id, { cores: 8 }).ok, false);
  assert.equal(upgradeFeeder(game, odc.id, { mode: 'udara' }).ok, false);
  const up = upgradeFeeder(game, odc.id, { cores: FEEDER_CORES });
  assert.equal(up.ok, false, 'core sama berarti tidak ada pekerjaan');
  const better = upgradeFeeder(game, odc.id, { mode: 'galian' });
  assert.ok(better.ok, better.reason);
  assert.equal(better.work.kind, 'upgrade');
  runUntilIdle(game);
  assert.equal(odc.feeder.mode, 'galian');
  assert.equal(upgradeFeeder(game, odc.id, { mode: 'udara' }).ok, false, 'tidak bisa balik ke udara');
});

test('upgrade tidak membuat tiang baru dan memakai ulang rute', () => {
  const { game, odc } = fedOdc();
  const polesBefore = game.topology.poles.length;
  const points = odc.feeder.points;
  const meters = odc.feeder.meters;
  assert.ok(upgradeFeeder(game, odc.id, { mode: 'galian' }).ok);
  runUntilIdle(game);
  assert.equal(game.topology.poles.length, polesBefore);
  assert.equal(odc.feeder.meters, meters);
  assert.deepEqual(odc.feeder.points, points);
});

test('biaya upgrade memakai selisih harga kabel, bukan harga penuh', () => {
  const { game, odc } = fedOdc();
  const res = upgradeFeeder(game, odc.id, { mode: 'galian' });
  const full = cableCost('feeder', odc.feeder.meters, 'galian', FEEDER_CORES);
  assert.ok(res.cost < full);
  assert.ok(res.cost > 0);
});
