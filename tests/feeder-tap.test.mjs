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
import { feederLength, coresCarried, tapPoint, wouldCycle } from '../src/state/build.js';
import { tapOptions, tapChoice } from '../src/state/feeder-plan.js';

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

/** Data center → ODC-1 dengan feeder udara selesai, siap disadap. */
function withFedOdc() {
  const game = createGame(buildTopology(city));
  startGame(game);
  const s1 = roadSpotAway(game, 320);
  const odc = placeNode(game, 'odc', s1.x, s1.z).node;
  assert.ok(build(game, odc.id).ok);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  assert.ok(odc.fed);
  assert.ok(odc.feeder.poleSpots.length > 2, 'feeder punya tiang untuk sadapan');
  return { game, odc };
}

test('tapOptions menawarkan tiang di sepanjang feeder dengan trunk dari data center', () => {
  const { game, odc } = withFedOdc();
  const options = tapOptions(game, odc.id);
  assert.ok(options.length >= 2);
  for (const option of options) {
    assert.ok(option.poleId, 'setiap titik sadap punya tiang');
    assert.ok(option.trunk > 0 && option.trunk <= odc.feeder.meters + 1);
  }
  const picked = tapChoice(game, odc.id, options[0].poleId);
  assert.ok(picked);
  assert.equal(tapChoice(game, odc.id, 'P-9999'), null);
});

test('feeder sadapan hanya membayar bentang baru dan mencatat trunk', () => {
  const { game, odc } = withFedOdc();
  const s2 = roadSpotAway(game, 620);
  const child = placeNode(game, 'odc', s2.x, s2.z).node;
  assert.ok(build(game, child.id).ok);
  const option = tapOptions(game, odc.id)[0];
  const direct = cablePlan(game, child.id);
  const tapped = cablePlan(game, child.id, { from: odc.id, tap: { poleId: option.poleId } });
  assert.ok(direct && !direct.blocked, direct?.blocked);
  assert.ok(tapped && !tapped.blocked, tapped?.blocked);
  assert.equal(tapped.kind, 'feeder');
  assert.equal(tapped.from, odc.id);
  assert.ok(tapped.trunk > 0);
  assert.equal(tapped.tap.poleId, option.poleId);
  assert.ok(tapped.meters < direct.meters, 'bentang sadapan lebih pendek dari feeder penuh');
  assert.ok(tapped.udara.cost <= direct.udara.cost);

  const started = startCable(game, child.id, 'udara', { from: odc.id, tap: { poleId: option.poleId } });
  assert.ok(started.ok, started.reason);
  runUntilIdle(game);
  assert.ok(child.fed);
  assert.equal(child.feeder.from, odc.id);
  assert.equal(child.feeder.trunk, tapped.trunk);
  assert.equal(feederLength(game, child.id), child.feeder.trunk + child.feeder.meters);
});

test('core feeder habis menolak ODC anak baru', () => {
  const { game, odc } = withFedOdc();
  odc.feeder.cores = 2; // ODC sendiri memakai 1 core, sisa 1
  const s2 = roadSpotAway(game, 560);
  const first = placeNode(game, 'odc', s2.x, s2.z).node;
  assert.ok(build(game, first.id).ok);
  const option = tapOptions(game, odc.id)[0];
  assert.ok(startCable(game, first.id, 'udara', { from: odc.id, tap: { poleId: option.poleId } }).ok);
  runUntilIdle(game);
  assert.equal(coresCarried(game, odc.id), 2);

  const s3 = roadSpotAway(game, 700);
  const second = placeNode(game, 'odc', s3.x, s3.z).node;
  assert.ok(build(game, second.id).ok);
  const plan = cablePlan(game, second.id, { from: odc.id, tap: { poleId: option.poleId } });
  assert.ok(plan.blocked, 'harus ditolak karena core habis');
  assert.match(plan.blocked, /Core feeder/);
  const started = startCable(game, second.id, 'udara', { from: odc.id, tap: { poleId: option.poleId } });
  assert.equal(started.ok, false);
});

test('tapPoint hanya mengenal tiang milik feeder ODC itu', () => {
  const { game, odc } = withFedOdc();
  const option = tapOptions(game, odc.id)[0];
  assert.ok(tapPoint(game, odc.id, option.poleId));
  assert.equal(tapPoint(game, 'ODC-99', option.poleId), null);
});

test('pratinjau sadapan menyebut hemat dan pilihan core', () => {
  const { game, odc } = withFedOdc();
  const hidden = game.topology.nodes;
  hidden.set('odc-x', { id: 'odc-x', kind: 'odc', splitters: 1, status: 'built', fed: true, feeder: { from: odc.id, meters: 100, trunk: 100, tap: { poleId: 'x' } } });
  assert.equal(wouldCycle(game, odc.id, 'odc-x'), false);
  assert.equal(wouldCycle(game, 'odc-x', odc.id), true);

  const s2 = roadSpotAway(game, 620);
  const child = placeNode(game, 'odc', s2.x, s2.z).node;
  assert.ok(build(game, child.id).ok);
  const option = tapOptions(game, odc.id)[0];
  const plan = cablePlan(game, child.id, { from: odc.id, tap: { poleId: option.poleId } });
  assert.equal(plan.coreOptions.length, 4);
  assert.ok(plan.coreOptions.every((c) => c.enough));
  assert.ok(plan.savings.meters > 0);
  assert.ok(plan.savings.cost > 0);
  assert.ok(plan.savings.cost === cablePlan(game, child.id).udara.cost - plan.udara.cost);
});
