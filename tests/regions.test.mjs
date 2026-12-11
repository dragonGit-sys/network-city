import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, placeNode, confirmNode, finishBuilds, startCable, stepGame, installHouse } from '../src/state/game.js';
import { REGIONS, REGION_ORDER, sanitizeRegion } from '../src/state/regions.js';
import { chooseRegion, canChooseRegion } from '../src/state/region-choice.js';
import { serializeGame, restoreGame, saveSummary } from '../src/state/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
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

function buildOdcWithFeeder(game) {
  const s = roadSpotAway(game, 300);
  const odc = placeNode(game, 'odc', s.x, s.z).node;
  assert.ok(confirmNode(game, odc.id).ok);
  finishBuilds(game);
  assert.ok(startCable(game, odc.id, 'galian').ok);
  for (let i = 0; i < 8000 && game.works.length; i += 1) stepGame(game, 0.05);
  assert.ok(odc.fed);
  return odc;
}

test('empat wilayah, id tidak dikenal jatuh ke Pusat Kota', () => {
  assert.deepEqual(REGION_ORDER, ['pusat', 'utara', 'selatan', 'barat']);
  assert.equal(sanitizeRegion('timur'), 'pusat');
  assert.equal(REGIONS.pusat.bonus, 0);
  for (const id of REGION_ORDER.slice(1)) assert.ok(REGIONS[id].bonus > 0);
});

test('tiap wilayah menaruh data center di dekat titiknya, dekat jalan, dan bukan di atas gedung', () => {
  const game = freshGame();
  const t = game.topology;
  const origin = { x: t.pop.x, z: t.pop.z };
  for (const id of REGION_ORDER.slice(1)) {
    const game2 = freshGame();
    chooseRegion(game2, id);
    const pop = game2.topology.pop;
    const at = REGIONS[id].at;
    assert.ok(Math.hypot(pop.x - at.x, pop.z - at.z) < 250, `${id} dekat titik wilayah`);
    assert.ok(Math.hypot(pop.x - origin.x, pop.z - origin.z) > 400, `${id} jauh dari Pusat`);
    const node = game2.topology.graph.nodes[pop.nodeId];
    assert.ok(Math.hypot(node.x - pop.x, node.z - pop.z) < 120, `${id} dekat simpul jalan`);
    assert.equal(game2.topology.nodes.get('POP'), pop);
  }
});

test('Pusat Kota setelah tutorial: jaringan dipakai, tanpa bonus', () => {
  const game = freshGame();
  const odc = buildOdcWithFeeder(game);
  const money = game.money;
  const pop = { x: game.topology.pop.x, z: game.topology.pop.z };
  const r = chooseRegion(game, 'pusat');
  assert.ok(r.ok);
  assert.equal(r.reset, false);
  assert.equal(game.money, money);
  assert.equal(game.topology.odcs.length, 1);
  assert.ok(odc.fed);
  assert.deepEqual({ x: game.topology.pop.x, z: game.topology.pop.z }, pop);
  assert.equal(game.regionLocked, true);
  assert.equal(chooseRegion(game, 'utara').ok, false, 'hanya sekali');
});

test('wilayah lain membongkar jaringan tutorial tanpa refund dan memberi bonus sekali', () => {
  const game = freshGame();
  buildOdcWithFeeder(game);
  const money = game.money;
  const r = chooseRegion(game, 'utara');
  assert.ok(r.ok && r.reset);
  assert.equal(r.bonus, REGIONS.utara.bonus);
  assert.equal(game.money, money + REGIONS.utara.bonus);
  assert.equal(game.topology.odcs.length, 0);
  assert.equal(game.topology.poles.length, 0);
  assert.equal(game.topology.nodes.size, 1, 'hanya data center');
  assert.equal(game.network.firstOdcReady, false);
  assert.equal(game.works.length, 0);
  const ev = game.outbox.find((e) => e.type === 'region');
  assert.equal(ev.id, 'utara');
  assert.equal(ev.removed.nodes.length, 1);
  assert.equal(canChooseRegion(game), false);
});

test('rumah pelanggan tutorial dilepas saat jaringan dibongkar', () => {
  const game = freshGame();
  const odc = buildOdcWithFeeder(game);
  const s = roadSpotAway(game, 420);
  const odp = placeNode(game, 'odp', s.x, s.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  for (let i = 0; i < 8000 && game.works.length; i += 1) stepGame(game, 0.05);
  const house = odp.houses[0];
  game.tickets.push({
    id: 'T-X', type: 'rtnet', state: 'open', deadline: 1e9, createdAt: 0, resolvedAt: null,
    payload: { houseIds: [house.id], need: 1, installed: 0, cx: house.x, cz: house.z, radius: 110 },
  });
  assert.ok(installHouse(game, house.id).ok);
  assert.equal(game.subscribers, 1);
  assert.ok(odc.fed);
  chooseRegion(game, 'barat');
  assert.equal(game.subscribers, 0);
  assert.equal(house.installed, false);
  assert.equal(game.billing.plans[house.id], undefined);
  assert.equal(game.tickets.some((tk) => tk.state === 'open' && (tk.type === 'rtnet' || tk.type === 'noc')), false);
});

test('simpan lalu muat mempertahankan wilayah dan posisi data center', () => {
  const game = freshGame();
  chooseRegion(game, 'barat');
  const popAt = { x: game.topology.pop.x, z: game.topology.pop.z };
  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  assert.equal(saveSummary(saved) != null, true);

  const game2 = createGame(buildTopology(city));
  assert.ok(restoreGame(game2, saved), 'sidik jari tidak bergantung pada posisi data center');
  assert.equal(game2.region, 'barat');
  assert.equal(game2.regionLocked, true);
  assert.equal(game2.topology.pop.x, popAt.x);
  assert.equal(game2.topology.pop.z, popAt.z);
});

test('simpanan lama tanpa wilayah dibaca sebagai Pusat Kota', () => {
  const game = freshGame();
  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  delete saved.game.region;
  delete saved.game.regionLocked;
  const game2 = createGame(buildTopology(city));
  const origin = { x: game2.topology.pop.x, z: game2.topology.pop.z };
  assert.ok(restoreGame(game2, saved));
  assert.equal(game2.region, 'pusat');
  assert.deepEqual({ x: game2.topology.pop.x, z: game2.topology.pop.z }, origin);
});
