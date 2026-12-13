import test from 'node:test';
import assert from 'node:assert/strict';
import { cableCost, linkBudget, FEEDER_CORES, CABLE_COST } from '../src/state/network.js';
import { feederLength, childrenOf, chainOf, coresCarried, alongPolyline, fiberToOdp } from '../src/state/build.js';

function nodesGame() {
  const nodes = new Map([
    ['POP', { id: 'POP', kind: 'pop' }],
    ['odc-a', { id: 'odc-a', kind: 'odc', splitters: 2, feeder: { from: 'POP', meters: 800, trunk: 0, cores: 96 } }],
    ['odc-b', { id: 'odc-b', kind: 'odc', splitters: 1, feeder: { from: 'odc-a', meters: 400, trunk: 1100, cores: 96 } }],
    ['odc-c', { id: 'odc-c', kind: 'odc', splitters: 3, feeder: { from: 'odc-a', meters: 200, trunk: 1300, cores: 48 } }],
    ['odp-1', { id: 'odp-1', kind: 'odp', splitters: 1, odcId: 'odc-b', backbone: { meters: 250 } }],
  ]);
  return { topology: { nodes, odcs: [...nodes.values()].filter((n) => n.kind === 'odc'), poles: [] }, works: [] };
}

test('panjang feeder berantai menjumlahkan trunk + meters sampai data center', () => {
  const game = nodesGame();
  assert.equal(feederLength(game, 'odc-a'), 800);
  assert.equal(feederLength(game, 'odc-b'), 300 + 400 + 800);
  assert.equal(feederLength(game, 'odc-c'), 500 + 200 + 800);
  assert.equal(feederLength(game, 'POP'), 0);
});

test('fiberToOdp memakai feeder berantai, bukan hanya feeder ODC langsung', () => {
  const game = nodesGame();
  const odp = game.topology.nodes.get('odp-1');
  assert.deepEqual(fiberToOdp(game, odp), { feeder: 1500, dist: 250 });
});

test('childrenOf dan chainOf mengikuti arah feeder', () => {
  const game = nodesGame();
  assert.deepEqual(childrenOf(game, 'odc-a').sort(), ['odc-b', 'odc-c']);
  assert.deepEqual(chainOf(game, 'odc-b'), ['odc-b', 'odc-a']);
});

test('coresCarried menghitung modul splitter sendiri dan turunan', () => {
  const game = nodesGame();
  // odc-b: 1 modul sendiri, tanpa anak.
  assert.equal(coresCarried(game, 'odc-b'), 1);
  // odc-a: 2 modul sendiri + 1 (odc-b) + 3 (odc-c).
  assert.equal(coresCarried(game, 'odc-a'), 2 + 1 + 3);
});

test('feeder yang sedang ditarik ikut dihitung sebagai anak', () => {
  const game = nodesGame();
  game.works.push({ kind: 'feeder', from: 'odc-b', targetId: 'odc-d' });
  game.topology.nodes.set('odc-d', { id: 'odc-d', kind: 'odc', splitters: 1 });
  assert.ok(childrenOf(game, 'odc-b').includes('odc-d'));
  assert.equal(coresCarried(game, 'odc-b'), 1 + 1);
});

test('harga feeder mengikuti jumlah core, 96 core = harga lama', () => {
  const oldPrice = 1000 * CABLE_COST.feeder.udara;
  assert.equal(cableCost('feeder', 1000, 'udara'), oldPrice);
  assert.equal(cableCost('feeder', 1000, 'udara', FEEDER_CORES), oldPrice);
  assert.ok(cableCost('feeder', 1000, 'udara', 8) < oldPrice);
  assert.ok(cableCost('feeder', 1000, 'udara', 96) > cableCost('feeder', 1000, 'udara', 48));
  assert.equal(cableCost('distribusi', 1000, 'udara', 8), cableCost('distribusi', 1000, 'udara'));
});

test('linkBudget lama tidak berubah, taps dan cuaca menambah redaman', () => {
  const plain = linkBudget({ feeder: 1000, dist: 500, drop: 120 });
  const withOpts = linkBudget({ feeder: 1000, dist: 500, drop: 120 }, {});
  assert.deepEqual(withOpts.ont, plain.ont);
  const tapped = linkBudget({ feeder: 1000, dist: 500, drop: 120 }, { taps: 2 });
  assert.ok(Math.abs(tapped.ont - (plain.ont - 3)) < 1e-9);
  const rainy = linkBudget({ feeder: 1000, dist: 500, drop: 120 }, { weather: 0.5 });
  assert.ok(Math.abs(rainy.ont - (plain.ont - 0.5)) < 1e-9);
});

test('alongPolyline memberi meter dari ujung rute untuk titik di tengah', () => {
  const points = [
    { x: 0, z: 0 },
    { x: 100, z: 0 },
    { x: 100, z: 100 },
  ];
  const mid = alongPolyline(points, { x: 100, z: 40 });
  assert.equal(mid.index, 2);
  assert.ok(Math.abs(mid.meters - 140) < 1e-6);
  const start = alongPolyline(points, { x: 0, z: 0 });
  assert.equal(start.meters, 0);
});
