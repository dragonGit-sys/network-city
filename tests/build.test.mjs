import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  stepGame,
  installHouse,
  placeNode,
  moveNode,
  confirmNode,
  cancelPlan,
  cablePlan,
  startCable,
  ponUsed,
  odcCapacity,
  dropPreview,
  finishBuilds,
  START_MONEY,
} from '../src/state/game.js';
import { poleSpotsAlong } from '../src/state/build.js';
import { linkBudget, polesNeeded, ODP_SPLIT, ODC_SPLIT } from '../src/state/network.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const topology = buildTopology(city);
  const game = createGame(topology);
  startGame(game);
  return game;
}

/** Simpul jalan komponen utama sejauh ~d meter dari data center. */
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

function runUntilIdle(game, seconds = 400) {
  for (let i = 0; i < seconds * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

/** Bayar lalu langsung selesaikan waktu bangunnya (tes lama tidak menguji waktu bangun). */
function build(game, id) {
  const result = confirmNode(game, id);
  finishBuilds(game);
  return result;
}

test('awal permainan: hanya data center, tanpa ODC/ODP, tanpa tiket', () => {
  const game = freshGame();
  assert.equal(game.topology.odcs.length, 0);
  assert.equal(game.topology.odps.length, 0);
  assert.equal(game.topology.poles.length, 0);
  assert.ok(game.topology.houses.length > 500);
  for (let i = 0; i < 20 * 30; i += 1) stepGame(game, 0.05);
  assert.equal(game.tickets.length, 0, 'tiket belum boleh datang sebelum ODC aktif');
});

test('ODC: rencana bisa digeser & dibatalkan, pasang memotong kas', () => {
  const game = freshGame();
  const spot = roadSpotAway(game, 350);
  const placed = placeNode(game, 'odc', spot.x + 3, spot.z + 3);
  assert.ok(placed.ok, placed.reason);
  assert.equal(game.money, START_MONEY, 'rencana belum bayar');
  const other = roadSpotAway(game, 420);
  assert.ok(moveNode(game, placed.node.id, other.x, other.z).ok);
  assert.ok(cancelPlan(game, placed.node.id).ok);
  assert.equal(game.topology.odcs.length, 0);
  assert.equal(placeNode(game, 'odc', 99999, 99999).ok, false, 'jauh dari jalan ditolak');

  const again = placeNode(game, 'odc', spot.x, spot.z);
  assert.ok(build(game, again.node.id).ok);
  assert.ok(game.money < START_MONEY);
  assert.equal(moveNode(game, again.node.id, other.x, other.z).ok, false, 'ODC terpasang terkunci');
});

test('alur penuh: feeder → ODC aktif → tiang ODP → distribusi → drop', () => {
  const game = freshGame();
  const s1 = roadSpotAway(game, 300);
  const odc = placeNode(game, 'odc', s1.x, s1.z).node;
  build(game, odc.id);

  const feeder = cablePlan(game, odc.id);
  assert.equal(feeder.kind, 'feeder');
  assert.equal(feeder.from, 'POP');
  assert.ok(feeder.udara.poles.total >= polesNeeded(feeder.meters) - 2);
  assert.ok(feeder.galian.cost > 0 && feeder.galian.poles === null);
  const started = startCable(game, odc.id, 'udara');
  assert.ok(started.ok, started.reason);
  runUntilIdle(game);
  assert.ok(odc.fed);
  assert.ok(game.network.firstOdcReady);
  assert.ok(game.topology.poles.length >= feeder.udara.poles.fresh, 'tiang penyangga terpasang');
  assert.equal(ponUsed(game), 1);

  // Tiang ODP dekat ODC, di area yang banyak rumahnya.
  const s2 = roadSpotAway(game, 420);
  const odp = placeNode(game, 'odp', s2.x, s2.z).node;
  build(game, odp.id);
  const dist = cablePlan(game, odp.id);
  assert.equal(dist.kind, 'distribusi');
  assert.equal(dist.from, odc.id);
  assert.ok(startCable(game, odp.id, 'galian').ok);
  runUntilIdle(game);
  assert.ok(odp.fed);
  assert.equal(odp.odcId, odc.id);
  assert.equal(odcCapacity(odc).outputsUsed, 1);
  assert.equal(odcCapacity(odc).outputs, ODC_SPLIT);
  assert.equal(odp.ports, ODP_SPLIT);

  const house = odp.houses.find((h) => !h.installed);
  assert.ok(house, 'ODP menjangkau rumah');
  {
    game.tickets.push({
      id: 'T-TEST', type: 'rtnet', state: 'open', deadline: 1e9, createdAt: 0, resolvedAt: null,
      payload: { houseIds: [house.id], need: 1, installed: 0, cx: house.x, cz: house.z, radius: 110 },
    });
    const preview = dropPreview(game, house);
    assert.ok(preview.budget.total > preview.meters, 'anggaran daya menghitung feeder + distribusi');
    const result = installHouse(game, house.id);
    assert.ok(result.ok, result.reason);
    assert.equal(odp.used, 1);
  }
});

test('ODC penuh: output ke-5 menambah modul splitter (1 core feeder + 1 port PON)', () => {
  const game = freshGame();
  game.money = 1e9;
  const s1 = roadSpotAway(game, 250);
  const odc = placeNode(game, 'odc', s1.x, s1.z).node;
  build(game, odc.id);
  startCable(game, odc.id, 'galian');
  runUntilIdle(game);
  const rings = [260, 320, 380, 440, 500];
  for (const d of rings) {
    const s = roadSpotAway(game, d);
    const odp = placeNode(game, 'odp', s.x, s.z).node;
    build(game, odp.id);
    const r = startCable(game, odp.id, 'galian');
    assert.ok(r.ok, r.reason);
  }
  assert.equal(odc.splitters, 2);
  assert.equal(odc.outputsUsed, 5);
  assert.equal(ponUsed(game), 2);
});

test('tiang penyangga tiap ±40 m dan di tiap tikungan', () => {
  const straight = poleSpotsAlong([{ x: 0, z: 0 }, { x: 200, z: 0 }]);
  assert.equal(straight.length, 4);
  assert.ok(straight.every((s) => s.z === 0), 'tiang tepat di jalur bahu');
  const bend = poleSpotsAlong([{ x: 0, z: 0 }, { x: 60, z: 0 }, { x: 60, z: 60 }]);
  assert.ok(bend.some((s) => s.corner && s.x === 60 && s.z === 0), 'ada tiang di tikungan');
});

test('data center, ODC, tiang ODP dan rute kabel tidak berada di atas aspal', () => {
  const game = freshGame();
  const t = game.topology;
  const site = t.site;
  assert.ok(site.roadClearance(t.pop.x, t.pop.z) >= 10, `POP clearance ${site.roadClearance(t.pop.x, t.pop.z)}`);
  assert.ok(!site.inBuilding(t.pop.x, t.pop.z, 9), 'POP tidak menimpa gedung');
  for (const d of [200, 330, 470]) {
    const s = roadSpotAway(game, d);
    // Klik tepat di garis tengah jalan.
    const r = placeNode(game, d === 200 ? 'odc' : 'odp', s.x, s.z);
    assert.ok(r.ok, r.reason);
    const clear = site.roadClearance(r.node.x, r.node.z);
    assert.ok(clear >= (r.node.kind === 'odc' ? 2 : 1.4), `${r.node.id} clearance ${clear}`);
    build(game, r.node.id);
  }
  const odc = t.odcs[0];
  const plan = cablePlan(game, odc.id);
  const interior = plan.points.slice(1, -1);
  const onAsphalt = interior.filter((p) => site.roadClearance(p.x, p.z) < -0.5).length;
  assert.ok(onAsphalt <= Math.ceil(interior.length * 0.15), `${onAsphalt}/${interior.length} titik kabel di aspal`);
  for (const s of plan.udara.poles.spots) assert.ok(site.roadClearance(s.x, s.z) > -0.3, 'tiang tidak di tengah jalan');
});

test('drag: sumber kabel harus sah (DC→ODC, ODC aktif→ODP)', () => {
  const game = freshGame();
  game.money = 1e9;
  const s1 = roadSpotAway(game, 260);
  const odc = placeNode(game, 'odc', s1.x, s1.z).node;
  build(game, odc.id);
  const s2 = roadSpotAway(game, 380);
  const odp = placeNode(game, 'odp', s2.x, s2.z).node;
  build(game, odp.id);
  assert.ok(cablePlan(game, odp.id, { from: 'POP' }).blocked, 'ODP tidak boleh langsung dari DC');
  assert.ok(cablePlan(game, odp.id, { from: odc.id }).blocked, 'ODC belum aktif');
  assert.ok(startCable(game, odc.id, 'galian', { from: 'POP' }).ok);
  runUntilIdle(game);
  const p = cablePlan(game, odp.id, { from: odc.id });
  assert.ok(!p.blocked && p.from === odc.id);
});

test('anggaran daya: splitter 1:4 + 1:8 masih di dalam batas ONT untuk 2 km', () => {
  const b = linkBudget({ feeder: 1200, dist: 600, drop: 80 });
  assert.ok(b.ok, `ONT ${b.ont}`);
  assert.ok(b.loss > 17.7);
});

test('tiang penyangga tidak pernah di aspal atau gedung, di banyak rute feeder', () => {
  const game = freshGame();
  game.money = 1e9;
  const t = game.topology;
  let checked = 0;
  let bad = [];
  for (const d of [180, 260, 340, 420, 500, 580, 660, 740]) {
    const s = roadSpotAway(game, d);
    const placed = placeNode(game, 'odc', s.x, s.z);
    if (!placed.ok) continue;
    build(game, placed.node.id);
    const plan = cablePlan(game, placed.node.id);
    if (!plan || plan.blocked) continue;
    for (const sp of plan.udara.poles.spots) {
      checked += 1;
      const clr = t.site.roadClearance(sp.x, sp.z);
      if (clr < 0.2 || t.site.inBuilding(sp.x, sp.z, 0.3)) bad.push(`${d}m (${Math.round(sp.x)},${Math.round(sp.z)}) clr=${clr.toFixed(2)}`);
    }
  }
  assert.ok(checked > 30, `hanya ${checked} tiang diperiksa`);
  assert.deepEqual(bad, [], `tiang di aspal/gedung: ${bad.join('; ')}`);
});