import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, placeNode, confirmNode, finishBuilds, startCable, cablePlan, BUILD_SECONDS } from '../src/state/game.js';
import { setPreset, fireCrew, sweepCrew, crewOn, LEVEL_FACTOR, SOLO_FACTOR } from '../src/state/crew.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame(preset = 'seimbang') {
  const game = createGame(buildTopology(city));
  startGame(game);
  setPreset(game, preset);
  game.money = 1e9;
  return game;
}

function roadSpot(game, d) {
  const t = game.topology;
  let best = null;
  for (const id of t.component.ids) {
    const n = t.graph.nodes[id];
    const err = Math.abs(Math.hypot(n.x - t.pop.x, n.z - t.pop.z) - d);
    if (!best || err < best.err) best = { n, err };
  }
  return best.n;
}

function plan(game, kind, d) {
  const s = roadSpot(game, d);
  return placeNode(game, kind, s.x, s.z).node;
}

const lapangan = (game) => game.crew.members.filter((m) => m.skill === 'lapangan');

test('lama bangun ODC mengikuti level kru Lapangan yang bebas', () => {
  const base = BUILD_SECONDS.odc;
  const seimbang = freshGame('seimbang');
  const a = confirmNode(seimbang, plan(seimbang, 'odc', 300).id);
  assert.equal(a.seconds, Math.round(base * LEVEL_FACTOR[1]));

  const pembangun = freshGame('pembangun');
  const b = confirmNode(pembangun, plan(pembangun, 'odc', 300).id);
  assert.equal(b.seconds, Math.round(base * LEVEL_FACTOR[2]));
  assert.ok(b.seconds < a.seconds);

  const solo = freshGame('seimbang');
  for (const m of lapangan(solo)) fireCrew(solo, m.id);
  const c = confirmNode(solo, plan(solo, 'odc', 300).id);
  assert.equal(c.seconds, Math.round(base * SOLO_FACTOR));
  assert.equal(c.node.build.crewId, null);
});

test('kru terikat ke pekerjaan, dibebaskan saat selesai, pekerjaan kedua tanpa kru lebih lambat', () => {
  const game = freshGame('seimbang'); // satu Lapangan
  const odc = plan(game, 'odc', 300);
  const first = confirmNode(game, odc.id);
  const worker = crewOn(game, odc.id);
  assert.ok(worker && worker.skill === 'lapangan');
  assert.equal(first.node.build.crewId, worker.id);
  assert.ok(worker.busy.doneAt > game.elapsed);

  const odp = plan(game, 'odp', 520);
  assert.ok(odp, 'tiang ODP dapat ditaruh');
  const second = confirmNode(game, odp.id);
  assert.ok(second.ok, second.reason);
  assert.equal(second.seconds, Math.round(BUILD_SECONDS.odp * SOLO_FACTOR), 'tidak ada Lapangan bebas');
  assert.equal(second.node.build.crewId, null);

  finishBuilds(game);
  assert.equal(worker.busy, null, 'dibebaskan saat ODC jadi');
  assert.equal(crewOn(game, odc.id), null);
});

test('kabel: rencana menampilkan lama kerja yang sudah dikali faktor, kru bebas lagi setelah selesai', () => {
  const game = freshGame('pembangun');
  const odc = plan(game, 'odc', 300);
  confirmNode(game, odc.id);
  finishBuilds(game);
  const preview = cablePlan(game, odc.id);
  const r = startCable(game, odc.id, 'galian');
  assert.ok(r.ok);
  assert.equal(r.work.seconds, preview.galian.seconds);
  assert.ok(r.work.crewId);
  const worker = crewOn(game, r.work.id);
  assert.equal(worker.level, 2, 'Lapangan terbaik dipilih dulu');
  for (let i = 0; i < 8000 && game.works.length; i += 1) stepGame(game, 0.05);
  assert.equal(game.works.length, 0);
  assert.equal(worker.busy, null);
});

test('tutorial: tanpa pelambatan walau tidak ada kru Lapangan', () => {
  const game = freshGame('seimbang');
  for (const m of lapangan(game)) fireCrew(game, m.id);
  game.tutorial = { active: true };
  const r = confirmNode(game, plan(game, 'odc', 300).id);
  assert.equal(r.seconds, BUILD_SECONDS.odc);
});

test('jaring pengaman membebaskan kru yang tugasnya sudah lewat', () => {
  const game = freshGame('seimbang');
  const member = game.crew.members[0];
  member.busy = { kind: 'kabel', ref: 'KB-HILANG', label: 'x', startAt: 0, doneAt: 10 };
  game.elapsed = 5;
  sweepCrew(game);
  assert.ok(member.busy, 'belum lewat');
  game.elapsed = 12;
  sweepCrew(game);
  assert.equal(member.busy, null);
});
