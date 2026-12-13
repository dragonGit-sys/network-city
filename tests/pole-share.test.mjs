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
  finishBuilds,
  networkStats,
} from '../src/state/game.js';
import { polePlan } from '../src/state/build.js';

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
  return { game, odc };
}

test('setiap tiang kabel mencatat berapa kabel yang memakainya', () => {
  const { game, odc } = fedOdc();
  const used = game.topology.poles.filter((p) => odc.feeder.poleSpots.some((s) => s.poleId === p.id));
  assert.ok(used.length > 0);
  for (const pole of used) assert.ok((pole.cables ?? 0) >= 1);
  assert.equal(typeof networkStats(game).polesShared, 'number');
});

test('rencana kabel di rute yang sama memakai ulang tiang tanpa biaya', () => {
  const { game, odc } = fedOdc();
  const plan = polePlan(game, odc.feeder.points, { spots: odc.feeder.poleSpots });
  assert.equal(plan.fresh, 0);
  assert.equal(plan.reused, plan.total);
  assert.equal(plan.cost, 0);
});

test('ODP baru di jalan yang sama memakai ulang sebagian tiang', () => {
  const { game, odc } = fedOdc();
  const feederSpots = odc.feeder.poleSpots.map((s) => ({ x: s.x, z: s.z }));
  const plan = polePlan(game, feederSpots, {});
  assert.ok(plan.reused > 0, 'tiang feeder lama harus dipakai ulang');
  assert.ok(plan.reused + plan.fresh === plan.total);
});
