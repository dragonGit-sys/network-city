import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  placeNode,
  confirmNode,
  cancelPlan,
  finishBuilds,
  canDemolish,
} from '../src/state/game.js';
import { polePlan, poleSpotsAlong, NODE_COST } from '../src/state/build.js';
import {
  TOWER_COST,
  TOWER_RADIUS,
  TOWER_SPAN_RADIUS,
  GENSET_COST_PER_DAY,
  isPowered,
  poweredOdcs,
  unpoweredOdcs,
  gensetDaily,
  powerSummary,
} from '../src/state/power.js';
import { serializeGame, restoreGame, isValidSave } from '../src/state/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame(opts) {
  const game = createGame(buildTopology(city), 987654, opts);
  startGame(game);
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

const build = (game, id) => {
  const result = confirmNode(game, id);
  finishBuilds(game);
  return result;
};

test('menara SUTET dibangun seperti node lain: rencana, bayar, jadi', () => {
  const game = freshGame();
  const a = roadSpotAway(game, 170);
  const placed = placeNode(game, 'tower', a.x, a.z);
  assert.equal(placed.ok, true, placed.reason);
  assert.equal(placed.node.id, 'SUTET-1');
  assert.equal(placed.node.kind, 'tower');
  assert.equal(placed.node.status, 'plan');
  assert.ok(Math.abs(placed.node.x - a.x) < 40 && Math.abs(placed.node.z - a.z) < 40);

  const money = game.money;
  const paid = build(game, placed.node.id);
  assert.equal(paid.ok, true, paid.reason);
  assert.equal(paid.cost, TOWER_COST);
  assert.equal(game.money, money - TOWER_COST);
  assert.equal(game.topology.towers.length, 1);
  assert.equal(game.topology.towers[0].status, 'built');
  assert.equal(game.topology.nodes.get('SUTET-1').status, 'built');
});

test('hanya satu rencana menara sekaligus', () => {
  const game = freshGame();
  const a = roadSpotAway(game, 170);
  const b = roadSpotAway(game, 260);
  assert.equal(placeNode(game, 'tower', a.x, a.z).ok, true);
  const second = placeNode(game, 'tower', b.x, b.z);
  assert.equal(second.ok, false);
  assert.match(second.reason, /menara SUTET/);
  cancelPlan(game, 'SUTET-1');
  assert.equal(game.topology.towers.length, 0);
  assert.equal(game.topology.nodes.has('SUTET-1'), false);
});

test('radius tenaga: ODC di dalam radius menyala, di luar pakai genset', () => {
  const topology = {
    towers: [{ id: 'SUTET-1', kind: 'tower', status: 'built', x: 0, z: 0 }],
    odcs: [
      { id: 'ODC-1', kind: 'odc', status: 'built', x: TOWER_RADIUS - 1, z: 0 },
      { id: 'ODC-2', kind: 'odc', status: 'built', x: TOWER_RADIUS + 1, z: 0 },
      { id: 'ODC-3', kind: 'odc', status: 'plan', x: 10, z: 0 },
    ],
  };
  const game = { topology, mode: 'campaign', level: 2, tutorial: { active: false } };
  assert.equal(isPowered(topology, topology.odcs[0]), true);
  assert.equal(isPowered(topology, topology.odcs[1]), false);
  assert.deepEqual([...poweredOdcs(game)], ['ODC-1']);
  assert.deepEqual(unpoweredOdcs(game).map((o) => o.id), ['ODC-2']);
  assert.equal(gensetDaily(game), GENSET_COST_PER_DAY);

  const summary = powerSummary(game);
  assert.equal(summary.towers, 1);
  assert.equal(summary.odcs, 2);
  assert.equal(summary.powered, 1);
  assert.equal(summary.unpowered, 1);
  assert.equal(summary.genset, GENSET_COST_PER_DAY);
});

test('genset tidak ditagih selama tutorial', () => {
  const topology = {
    towers: [],
    odcs: [{ id: 'ODC-1', kind: 'odc', status: 'built', x: 0, z: 0 }],
  };
  const tutorial = { topology, mode: 'campaign', tutorial: { active: true } };
  assert.equal(gensetDaily(tutorial), 0);
  assert.equal(gensetDaily({ ...tutorial, tutorial: { active: false } }), GENSET_COST_PER_DAY);
});

test('menara jadi penguat: tiang di sekitar menara tidak perlu dibangun', () => {
  const points = [{ x: 0, z: 0 }, { x: 300, z: 0 }];
  const kosong = { topology: { poles: [], towers: [] }, mode: 'campaign' };
  const denganMenara = {
    topology: { poles: [], towers: [{ id: 'SUTET-1', kind: 'tower', status: 'built', x: 150, z: 0 }] },
    mode: 'campaign',
  };
  const before = polePlan(kosong, points);
  const after = polePlan(denganMenara, points);
  assert.equal(after.total, before.total, 'jumlah titik tetap: jalur tidak berubah');
  assert.ok(after.onTower > 0, 'ada titik yang menggantung di menara');
  assert.ok(after.fresh < before.fresh, 'tiang baru berkurang');
  assert.ok(after.cost < before.cost, 'biaya tiang turun');
  // Hanya titik di dalam radius menara yang gratis.
  for (const spot of after.spots.filter((s) => s.free)) {
    assert.ok(Math.abs(spot.x - 150) <= TOWER_SPAN_RADIUS, `titik ${spot.x} harus dekat menara`);
  }
});

test('bongkar menara: 40% kembali dan ODC yang kehilangan daya disebut', () => {
  const game = freshGame();
  const spot = roadSpotAway(game, 170);
  const odc = placeNode(game, 'odc', spot.x, spot.z).node;
  build(game, odc.id);
  const towerSpot = roadSpotAway(game, 250);
  const tower = placeNode(game, 'tower', towerSpot.x, towerSpot.z).node;
  build(game, tower.id);

  const check = canDemolish(game, tower.id);
  assert.equal(check.ok, true, check.reason);
  assert.equal(check.refund, Math.round(TOWER_COST * 0.4));
  assert.equal(check.customers, 0);
  const powered = game.topology.odcs
    .filter((o) => Math.hypot(o.x - tower.x, o.z - tower.z) <= TOWER_RADIUS)
    .map((o) => o.id);
  assert.deepEqual(check.powered, powered);
});

test('simpanan: menara ikut tersimpan, simpanan lama tanpa menara tetap sah', () => {
  const game = freshGame();
  const a = roadSpotAway(game, 170);
  const tower = placeNode(game, 'tower', a.x, a.z).node;
  build(game, tower.id);

  const saved = serializeGame(game);
  assert.equal(saved.topology.towers.length, 1);
  assert.equal(saved.topology.towers[0].id, 'SUTET-1');
  assert.equal(saved.topology.counters.tower, 1);

  const next = freshGame();
  restoreGame(next, saved);
  assert.equal(next.topology.towers.length, 1);
  assert.equal(next.topology.nodes.get('SUTET-1').kind, 'tower');
  assert.equal(next.topology.nodes.get('SUTET-1').status, 'built');

  const lama = JSON.parse(JSON.stringify(saved));
  delete lama.topology.towers;
  delete lama.topology.counters.tower;
  assert.equal(isValidSave(lama), true);
  const restored = freshGame();
  restoreGame(restored, lama);
  assert.equal(restored.topology.towers.length, 0);
  assert.equal(restored.topology.counters.tower, 0);
  const tempat = roadSpotAway(restored, 170);
  const baru = placeNode(restored, 'tower', tempat.x, tempat.z);
  assert.equal(baru.ok, true, baru.reason);
  assert.equal(baru.node.id, 'SUTET-1', 'penomoran lanjut walau simpanan lama');
});

test('harga menara satu sumber: NODE_COST.tower = TOWER_COST', () => {
  assert.equal(NODE_COST.tower, TOWER_COST);
  assert.ok(poleSpotsAlong([{ x: 0, z: 0 }, { x: 80, z: 0 }]).length > 0);
});
