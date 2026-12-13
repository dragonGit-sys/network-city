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
  spawnTicket,
  installHouse,
  dispatchTo,
  resolveNoc,
} from '../src/state/game.js';
import { isLive, affectedOdps, affectedHouses, feederCutTargets, alarmNodeId, deadOdps } from '../src/state/dependency.js';
import { billDay } from '../src/state/citizens.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

const cut = (odcId) => ({
  id: `T-cut-${odcId}`,
  type: 'feeder',
  state: 'open',
  targetId: odcId,
  payload: { odcId, odpId: null, odpIds: [], houseCount: 0 },
});

/** Topologi buatan: POP → odc-a → odc-b → odp-1, odc-a → odp-2. */
function chainGame(tickets = []) {
  const nodes = new Map([
    ['POP', { id: 'POP', kind: 'pop', x: 0, z: 0 }],
    ['odc-a', { id: 'odc-a', kind: 'odc', status: 'built', fed: true, splitters: 2, x: 100, z: 0, feeder: { from: 'POP', meters: 600, trunk: 0, cores: 96 } }],
    ['odc-b', { id: 'odc-b', kind: 'odc', status: 'built', fed: true, splitters: 1, x: 300, z: 0, feeder: { from: 'odc-a', meters: 200, trunk: 400, cores: 96 } }],
    ['odp-1', { id: 'odp-1', kind: 'odp', status: 'built', fed: true, odcId: 'odc-b', used: 4, ports: 8, x: 320, z: 0 }],
    ['odp-2', { id: 'odp-2', kind: 'odp', status: 'built', fed: true, odcId: 'odc-a', used: 2, ports: 8, x: 120, z: 0 }],
  ]);
  const houses = [
    { id: 'h1', installed: true, odpId: 'odp-1', x: 320, z: 10 },
    { id: 'h2', installed: true, odpId: 'odp-2', x: 120, z: 10 },
    { id: 'h3', installed: false, odpId: 'odp-1', x: 322, z: 12 },
  ];
  const odcs = [...nodes.values()].filter((n) => n.kind === 'odc');
  const odps = [...nodes.values()].filter((n) => n.kind === 'odp');
  return { topology: { nodes, odcs, odps, houses, pop: nodes.get('POP') }, tickets, works: [], elapsed: 10 };
}

test('feeder putus memadamkan ODC di hilirnya, bukan hanya ODC itu', () => {
  const game = chainGame();
  assert.ok(isLive(game, 'odc-a'));
  assert.ok(isLive(game, 'odp-1'));
  game.tickets.push(cut('odc-a'));
  assert.equal(isLive(game, 'odc-a'), false, 'ODC yang feedernya putus padam');
  assert.equal(isLive(game, 'odc-b'), false, 'ODC cabang ikut padam');
  assert.equal(isLive(game, 'odp-1'), false, 'ODP di bawah cabang ikut padam');
  assert.equal(isLive(game, 'odp-2'), false);
  assert.equal(affectedOdps(game, 'odc-a').length, 2);
  assert.equal(affectedHouses(game, 'odc-a').length, 2);
  assert.deepEqual(deadOdps(game).map((o) => o.id).sort(), ['odp-1', 'odp-2']);
});

test('potongan di ODC cabang hanya memadamkan cabangnya', () => {
  const game = chainGame();
  game.tickets.push(cut('odc-b'));
  assert.ok(isLive(game, 'odc-a'));
  assert.equal(isLive(game, 'odp-1'), false);
  assert.ok(isLive(game, 'odp-2'));
  assert.equal(affectedOdps(game, 'odc-b').length, 1);
});

test('alarm feeder mengarah ke ODC, bukan ODP', () => {
  const ticket = cut('odc-b');
  assert.equal(alarmNodeId(ticket), 'odc-b');
  assert.equal(alarmNodeId({ payload: { odpId: 'odp-1' } }), 'odp-1');
});

test('target potong hanya ODC hidup dengan pelanggan, dan tidak dobel saat sudah ada tiket', () => {
  const game = chainGame();
  assert.deepEqual(feederCutTargets(game).map((o) => o.id).sort(), ['odc-a', 'odc-b']);
  game.tickets.push(cut('odc-a'));
  assert.deepEqual(feederCutTargets(game).map((o) => o.id), []);
});

function runUntilIdle(game, seconds = 600) {
  for (let i = 0; i < seconds * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

function withNetwork() {
  const game = createGame(buildTopology(city));
  startGame(game);
  const t = game.topology;
  const odc = placeNode(game, 'odc', t.pop.x + 160, t.pop.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  assert.ok(odc.fed, 'feeder ODC selesai');

  const ticket = spawnTicket(game, { type: 'rtnet' });
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  assert.ok(startCable(game, odp.id, 'galian').ok);
  runUntilIdle(game);
  assert.ok(odp.fed, 'distribusi ODP selesai');
  assert.ok(installHouse(game, house.id).ok);
  // Antrean penuh karena tiket RT/RW bawaan: sisakan satu tiket area, tutup sisanya.
  const area = game.tickets.find((t) => t.state === 'open' && t.type === 'rtnet');
  for (const t of game.tickets) if (t.state === 'open' && t !== area) t.state = 'done';
  return { game, odc, odp, house, area };
}

test('spawnTicket memilih feeder putus saat ODC punya cabang, lalu dispatch ke ODC memulihkannya', () => {
  const { game, odc, odp, house, area } = withNetwork();
  // Urutan roll: jenis tiket (NOC), pilih ODP, gejala LOS, lalu roll feeder putus.
  const rolls = [0.8, 0, 0, 0];
  game.rng = () => (rolls.length ? rolls.shift() : 0);
  const ticket = spawnTicket(game);
  assert.equal(ticket.type, 'feeder', 'jaringan bercabang menghasilkan tiket feeder putus');
  assert.equal(ticket.payload.odcId, odc.id);
  assert.ok(ticket.payload.odpIds.includes(odp.id));
  assert.equal(isLive(game, odp), false, 'pelanggan ODP padam saat feeder putus');
  const candidates = (area?.payload.houseIds ?? [])
    .map((id) => game.housesById.get(id))
    .filter((h) => h && !h.installed && h.id !== house.id)
    .sort((a, b) => Math.hypot(a.x - odp.x, a.z - odp.z) - Math.hypot(b.x - odp.x, b.z - odp.z));
  if (candidates[0] && Math.hypot(candidates[0].x - odp.x, candidates[0].z - odp.z) < 85) {
    assert.match(installHouse(game, candidates[0].id).reason ?? '', /padam/);
  }

  assert.ok(dispatchTo(game, ticket.payload.odcId).ok, 'dispatch ke ODC menerima tiket feeder');
  const reward = resolveNoc(game, ticket.id);
  assert.ok(reward, 'tiket feeder bisa diselesaikan');
  assert.ok(isLive(game, odp), 'setelah diperbaiki ODP hidup lagi');
});

test('tanpa jaringan ODC, tiket NOC tetap NOC biasa', () => {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.rng = () => 0;
  const t = game.topology;
  const odc = placeNode(game, 'odc', t.pop.x + 160, t.pop.z).node;
  assert.ok(confirmNode(game, odc.id).ok);
  finishBuilds(game);
  // ODC tanpa feeder/ODP: tidak ada cabang yang bisa dipotong.
  assert.equal(feederCutTargets(game).length, 0);
});

test('billDay memberi keringanan untuk pelanggan yang link-nya mati', () => {
  const { game, house } = withNetwork();
  const full = billDay(game, new Map([[house.id, 'sehat']]));
  const dead = billDay(game, new Map([[house.id, 'mati']]));
  assert.equal(dead.total, 0);
  assert.ok(dead.compensation > 0);
  assert.equal(dead.compensated, 1);
  assert.ok(full.total > 0);
  assert.equal(full.compensation, 0);
});

test('tiket NOC latensi menyebut redaman sebagai penyebab saat sinyal kritis', () => {
  const { game, odp } = withNetwork();
  game.rng = () => 0.99; // roll gejala latensi + tidak memotong feeder
  const ticket = spawnTicket(game, { type: 'noc' });
  assert.equal(ticket.type, 'noc');
  assert.ok(ticket.payload.tier);
  if (ticket.payload.tier === 'kritis' || ticket.payload.tier === 'tipis') {
    assert.equal(ticket.payload.cause, 'redaman');
  } else {
    assert.equal(ticket.payload.cause, 'perangkat');
  }
  assert.equal(ticket.payload.odpId, odp.id);
});
