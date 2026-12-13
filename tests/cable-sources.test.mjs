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
  cablePlan,
  startCable,
  finishBuilds,
} from '../src/state/game.js';
import { cableSources, shareExistingPoles, moveCablePole, coresCarried } from '../src/state/build.js';
import { tapOptions } from '../src/state/feeder-plan.js';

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

function runUntilIdle(game, seconds = 600) {
  for (let i = 0; i < seconds * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

function build(game, id) {
  const result = confirmNode(game, id);
  finishBuilds(game);
  return result;
}

function odcAt(game, d) {
  const spot = roadSpotAway(game, d);
  const node = placeNode(game, 'odc', spot.x, spot.z).node;
  assert.ok(build(game, node.id).ok);
  return node;
}

function withFedOdc() {
  const game = createGame(buildTopology(city));
  startGame(game);
  const odc = odcAt(game, 320);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  assert.ok(odc.fed);
  return { game, odc };
}

test('cableSources menyusun sumber langsung dan sadapan, termurah dulu', () => {
  const { game, odc } = withFedOdc();
  const child = odcAt(game, 620);
  const options = cableSources(game, child.id);
  assert.ok(options.length >= 2, 'harus ada sumber langsung dan sadapan');
  assert.ok(options.some((o) => o.from === 'POP'), 'rute langsung dari data center ditawarkan');
  const taps = options.filter((o) => o.tap);
  assert.ok(taps.length > 0, 'sadapan di tiang feeder ditawarkan');
  assert.ok(taps.every((o) => o.from === odc.id));
  const paid = options.filter((o) => !o.blocked);
  assert.ok(paid.every((o) => typeof o.cost === 'number' && typeof o.meters === 'number'));
  assert.ok(paid.every((o) => Number.isFinite(o.design)));
  assert.ok(taps.some((o) => o.savings), 'sadapan menyebut hemat');
  for (let i = 1; i < paid.length; i += 1) assert.ok(paid[i - 1].cost <= paid[i].cost);
  assert.deepEqual(cableSources(game, odc.id), [], 'ODC yang sudah tersambung tidak butuh sumber');
});

test('pemain bisa memilih core feeder dan harganya ikut turun', () => {
  const { game } = withFedOdc();
  const child = odcAt(game, 620);
  const full = cablePlan(game, child.id, { from: 'POP', cores: 96 });
  const small = cablePlan(game, child.id, { from: 'POP', cores: 8 });
  assert.equal(full.cores, 96);
  assert.equal(small.cores, 8);
  assert.ok(small.udara.cost < full.udara.cost, 'kabel 8 core lebih murah');
  const chosen = small.coreOptions.find((c) => c.selected);
  assert.equal(chosen.cores, 8);
});

test('kabel 8 core ditolak kalau pohon ODC butuh lebih banyak core', () => {
  const { game, odc } = withFedOdc();
  const child = odcAt(game, 560);
  child.splitters = 9; // pohon di bawah ODC ini sudah memakai 9 core
  const tight = cablePlan(game, child.id, { from: 'POP', cores: 8 });
  assert.ok(tight.blocked, 'core feeder 8 tidak cukup');
  assert.match(tight.blocked, /core/i);
  const wide = cablePlan(game, child.id, { from: 'POP', cores: 16 });
  assert.ok(!wide.blocked, wide.blocked);
  assert.ok(coresCarried(game, child.id) >= 9);
  assert.ok(cableSources(game, child.id, { cores: 8 }).some((o) => o.blocked));
});

test('shareExistingPoles memakai tiang kabel lain dan mencatat tiang bersama', () => {
  const { game, odc } = withFedOdc();
  const child = odcAt(game, 520);
  const before = cablePlan(game, child.id, { from: 'POP' });
  assert.ok(before.udara.poles.fresh > 0);
  assert.ok(before.udara.poles.shared > 0, 'rute ini sudah menumpang tiang kabel feeder');
  // Tiang milik kabel lain 25 m dari tiang rencana: di luar radius rekat otomatis
  // (18 m) tetapi di dalam radius tumpang (30 m), jadi tombol ini yang menolong.
  const freshSpot = before.udara.poles.spots.find((s) => !s.reuseId);
  assert.ok(freshSpot);
  game.topology.poles.push({ id: 'T-SHARE', x: freshSpot.x + 25, z: freshSpot.z, used: true, cables: 1 });
  const result = shareExistingPoles(game, child.id);
  assert.ok(result.ok, result.reason);
  assert.ok(result.shared > 0, 'ada tiang yang dipakai bersama');
  const after = result.plan;
  assert.ok(after.udara.poles.reused >= result.shared);
  assert.ok(after.udara.poles.saved > 0, 'hemat biaya tiang');
  assert.ok(after.udara.poles.fresh <= before.udara.poles.fresh, 'tidak menambah tiang baru');
  assert.ok(after.udara.cost <= before.udara.cost, 'kabel tidak jadi lebih mahal');
  assert.ok(startCable(game, child.id, 'udara').ok);
  runUntilIdle(game);
  assert.ok(child.fed);
  const sharedPoles = game.topology.poles.filter((p) => (p.cables ?? 0) > 1);
  assert.ok(sharedPoles.length > 0, '3D bisa mewarnai tiang bersama');
  assert.ok(odc.feeder.poleSpots.length > 0);
});

test('sunting tiang pada feeder sadapan tidak berputar tanpa henti', () => {
  const { game, odc } = withFedOdc();
  const child = odcAt(game, 620);
  const option = tapOptions(game, odc.id)[0];
  game.cableEdits = { [child.id]: { from: odc.id, side: 0, spots: [{ x: 1, z: 1 }], tap: { poleId: option.poleId } } };
  const plan = cablePlan(game, child.id);
  assert.ok(plan, 'rencana tetap terbaca');
  assert.ok(plan.tap, 'sadapan dipertahankan');
  assert.ok(plan.savings, 'pembanding hemat dihitung dari rute langsung');
  const straight = cablePlan(game, child.id, { direct: true });
  assert.ok(straight && !straight.tap, 'rute pembanding tanpa sadapan');
  assert.ok(straight.meters >= plan.meters);
  const moved = moveCablePole(game, child.id, 0, plan.points[1].x, plan.points[1].z);
  assert.equal(typeof moved.ok, 'boolean', 'geser tiang tidak melempar error');
});
