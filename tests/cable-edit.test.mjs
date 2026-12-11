import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createSiteIndex } from '../src/state/siting.js';
import {
  createGame,
  startGame,
  placeNode,
  confirmNode,
  finishBuilds,
  cablePlan,
  startCable,
  flipCableSide,
  moveCablePole,
  resetCableEdit,
} from '../src/state/game.js';
import { serializeGame, restoreGame } from '../src/state/save.js';
import { sampleLamps, lampClearance } from '../src/world/streetlights.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.money = 1e9;
  return game;
}

/** ODC yang sudah berdiri ±d m dari data center, dengan rencana feeder bertiang. */
function odcAway(game, d) {
  const t = game.topology;
  for (let a = 0; a < Math.PI * 2; a += 0.35) {
    const r = placeNode(game, 'odc', t.pop.x + Math.cos(a) * d, t.pop.z + Math.sin(a) * d);
    if (!r.ok) continue;
    confirmNode(game, r.node.id);
    finishBuilds(game);
    const plan = cablePlan(game, r.node.id);
    if (plan?.udara?.poles.total >= 3) return r.node;
    // Rute terlalu pendek untuk diuji; coba arah lain (ODC berikutnya boleh dipasang setelah yang ini berdiri).
  }
  throw new Error('tidak ada ODC uji');
}

test('lampu jalan tidak berdiri di aspal atau di dalam gedung', () => {
  const lamps = sampleLamps(city.roads, { clear: lampClearance(city.roads, city.buildings) });
  const site = createSiteIndex({ roads: city.roads, buildings: city.buildings });
  assert.ok(lamps.length > 1000, `lampu ${lamps.length}`);
  const onRoad = lamps.filter((l) => site.roadClearance(l.x, l.z, 25) < 0).length;
  const inside = lamps.filter((l) => site.inBuilding(l.x, l.z, 0)).length;
  assert.equal(onRoad, 0, `${onRoad} lampu di aspal`);
  assert.equal(inside, 0, `${inside} lampu di gedung`);
});

test('pindah ke seberang jalan: sisi rute berbalik, bisa dikembalikan', () => {
  const game = freshGame();
  const odc = odcAway(game, 260);
  const auto = cablePlan(game, odc.id);
  assert.equal(auto.edited, false);
  const flip = flipCableSide(game, odc.id);
  assert.ok(flip.ok, flip.reason);
  assert.equal(flip.plan.side, -auto.side);
  assert.equal(flip.plan.edited, true);
  assert.notDeepEqual(flip.plan.points, auto.points);
  const reset = resetCableEdit(game, odc.id);
  assert.ok(reset.ok);
  const back = cablePlan(game, odc.id);
  assert.equal(back.side, auto.side);
  assert.equal(back.edited, false);
});

test('geser tiang rencana: hanya tiang itu yang pindah, dipakai saat kabel ditarik, ikut tersimpan', () => {
  const game = freshGame();
  const odc = odcAway(game, 260);
  const before = cablePlan(game, odc.id).udara.poles.spots;
  const target = before[1];
  const moved = moveCablePole(game, odc.id, 1, target.x + 6, target.z + 6);
  assert.ok(moved.ok, moved.reason);
  const after = moved.plan.udara.poles.spots;
  assert.equal(after.length, before.length);
  assert.deepEqual({ x: after[1].x, z: after[1].z }, { x: moved.spot.x, z: moved.spot.z });
  for (const i of [0, 2]) assert.deepEqual({ x: after[i].x, z: after[i].z }, { x: before[i].x, z: before[i].z });

  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  const copy = restoreGame(createGame(buildTopology(city)), saved);
  assert.deepEqual(cablePlan(copy, odc.id).udara.poles.spots, after, 'edit rute ikut tersimpan');

  const r = startCable(game, odc.id, 'udara');
  assert.ok(r.ok, r.reason);
  assert.deepEqual({ x: r.work.poleSpots[1].x, z: r.work.poleSpots[1].z }, { x: moved.spot.x, z: moved.spot.z });
  assert.equal(game.cableEdits[odc.id], undefined, 'edit dibuang setelah kabel ditarik');
});
