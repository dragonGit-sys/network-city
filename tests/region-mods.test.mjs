import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, placeNode, confirmNode, finishBuilds, cablePlan, pickTicketType } from '../src/state/game.js';
import { poleCost } from '../src/state/build.js';
import { POLE_COST } from '../src/state/network.js';
import { regionMods, NO_MODS, REGIONS } from '../src/state/regions.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.money = 1e9;
  return game;
}

function lock(game, region) {
  game.region = region;
  game.regionLocked = true;
}

test('sebelum wilayah dipilih, tutorial, dan tantangan: tanpa modifier', () => {
  const game = freshGame();
  game.region = 'selatan';
  assert.equal(regionMods(game), NO_MODS, 'belum dikunci');
  lock(game, 'selatan');
  assert.notEqual(regionMods(game), NO_MODS);
  game.tutorial = { active: true };
  assert.equal(regionMods(game), NO_MODS, 'tutorial');
  game.tutorial = null;
  game.mode = 'challenge';
  assert.equal(regionMods(game), NO_MODS, 'tantangan harian');
});

test('harga tiang mengikuti wilayah', () => {
  const game = freshGame();
  assert.equal(poleCost(game), POLE_COST);
  lock(game, 'selatan');
  assert.equal(poleCost(game), Math.round(POLE_COST * REGIONS.selatan.mods.pole));
  lock(game, 'utara');
  assert.equal(poleCost(game), POLE_COST);
});

test('kabel Utara lebih mahal per meter daripada rute yang sama tanpa modifier', () => {
  const game = freshGame();
  const t = game.topology;
  let best = null;
  for (const id of t.component.ids) {
    const n = t.graph.nodes[id];
    const err = Math.abs(Math.hypot(n.x - t.pop.x, n.z - t.pop.z) - 300);
    if (!best || err < best.err) best = { n, err };
  }
  const odc = placeNode(game, 'odc', best.n.x, best.n.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  const base = cablePlan(game, odc.id);
  lock(game, 'utara');
  const north = cablePlan(game, odc.id);
  assert.equal(north.meters, base.meters);
  assert.equal(north.galian.cable, Math.round(base.galian.cable * REGIONS.utara.mods.cable));
  assert.ok(north.galian.cost > base.galian.cost);
});

test('Barat memperbesar peluang gangguan NOC, Pusat memperbesar peluang SOC', () => {
  assert.ok(REGIONS.barat.mods.noc > 0 && REGIONS.barat.mods.wet > 0);
  const share = (rules, bias, type) => {
    let n = 0;
    for (let i = 0; i < 1000; i += 1) if (pickTicketType(3, i / 1000, bias, rules) === type) n += 1;
    return n;
  };
  const rules = { soc: true, nocLight: false };
  assert.ok(share(rules, REGIONS.barat.mods.noc, 'noc') > share(rules, 0, 'noc'));
  assert.ok(share({ ...rules, socBias: REGIONS.pusat.mods.soc }, 0, 'soc') > share(rules, 0, 'soc'));
});
