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
  installHouse,
  spawnTicket,
  finishBuilds,
} from '../src/state/game.js';
import { serializeGame, restoreGame, isValidSave, saveSummary, SAVE_VERSION } from '../src/state/save.js';
import { mulberry32 } from '../src/util/rng.js';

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

function runUntilIdle(game, seconds = 400) {
  for (let i = 0; i < seconds * 20 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

/** ODC + feeder + ODP + distribusi + 2 pelanggan, lalu satu kabel & satu tiang setengah jadi. */
function builtGame() {
  const game = freshGame();
  const a = roadSpotAway(game, 170);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  runUntilIdle(game);
  game.outbox.length = 0;

  // Tiket pasang dibuat paksa; ODP ditaruh di rumah peminta pertama.
  let ticket = null;
  for (let i = 0; i < 20 && !ticket; i += 1) {
    const t = spawnTicket(game);
    if (t?.type === 'rtnet') ticket = t;
  }
  assert.ok(ticket, 'butuh tiket rtnet');
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  assert.ok(startCable(game, odp.id, 'galian').ok);
  runUntilIdle(game);
  let installed = 0;
  for (const id of ticket.payload.houseIds) {
    if (installed >= 2) break;
    if (installHouse(game, id).ok) installed += 1;
  }
  assert.ok(installed >= 1, 'minimal satu rumah tersambung');

  // Pekerjaan setengah jalan: tiang ODP kedua sedang dibangun.
  const b = roadSpotAway(game, 320);
  const odp2 = placeNode(game, 'odp', b.x, b.z).node;
  confirmNode(game, odp2.id);
  stepGame(game, 1);
  game.outbox.length = 0;
  return game;
}

function snapshot(game) {
  const t = game.topology;
  return {
    money: game.money,
    sla: game.sla,
    elapsed: Number(game.elapsed.toFixed(6)),
    subscribers: game.subscribers,
    tickets: game.tickets.map((x) => `${x.id}:${x.type}:${x.state}`),
    nodes: [...t.nodes.values()].map((n) => `${n.id}:${n.status}:${n.fed}:${n.used ?? ''}`),
    poles: t.poles.length,
    installed: t.houses.filter((h) => h.installed).map((h) => `${h.id}@${h.odpId}`),
    coverage: t.odps.map((o) => `${o.id}:${o.houses.length}`),
    works: game.works.length,
    builds: game.builds.join(','),
  };
}

test('rng: state yang disimpan melanjutkan urutan yang sama', () => {
  const a = mulberry32(1234);
  for (let i = 0; i < 17; i += 1) a();
  const b = mulberry32(a.getState());
  for (let i = 0; i < 50; i += 1) assert.equal(a(), b());
});

test('serializeGame: JSON biasa tanpa mesh, Map atau fungsi', () => {
  const game = builtGame();
  for (const n of game.topology.nodes.values()) n.mesh = { fake: 'three-object', parent: null };
  const out = serializeGame(game, { now: 1 });
  const text = JSON.stringify(out);
  assert.ok(!text.includes('three-object'), 'mesh tidak ikut tersimpan');
  assert.deepEqual(JSON.parse(text), out, 'stabil lewat JSON');
  assert.equal(out.version, SAVE_VERSION);
  const odc = out.topology.odcs[0];
  assert.ok(Array.isArray(odc.feeder.poleSpots), 'feeder menyimpan titik tiang');
  assert.ok(!('houses' in out.topology.odps[0]));
});

test('restoreGame: hasil pemulihan berjalan identik dengan aslinya', () => {
  const game = builtGame();
  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  const copy = restoreGame(createGame(buildTopology(city)), saved);
  assert.ok(copy, 'simpanan diterima');
  assert.equal(copy.paused, true, 'dibuka dalam keadaan dijeda');
  copy.paused = false;
  assert.deepEqual(snapshot(copy), snapshot(game));
  for (let i = 0; i < 20 * 120; i += 1) {
    stepGame(game, 0.05);
    stepGame(copy, 0.05);
  }
  assert.deepEqual(snapshot(copy), snapshot(game), 'setelah 2 menit game tetap sama');
  // Tiang yang dipulihkan tetap jadi penghalang: tidak bisa menaruh ODP tepat di atasnya.
  const odp = copy.topology.odps[0];
  assert.ok(copy.topology.site.obstacles.has(odp.id));
});

test('simpanan rusak, versi lama, atau kota lain ditolak', () => {
  const game = builtGame();
  const saved = serializeGame(game);
  const fresh = () => createGame(buildTopology(city));
  assert.equal(restoreGame(fresh(), null), null);
  assert.equal(restoreGame(fresh(), { ...saved, version: 0 }), null);
  assert.equal(restoreGame(fresh(), { ...saved, city: 'lain' }), null);
  assert.equal(restoreGame(fresh(), { ...saved, game: { ...saved.game, money: 'x' } }), null);
  assert.equal(restoreGame(fresh(), { ...saved, topology: { ...saved.topology, odps: null } }), null);
  assert.equal(isValidSave({ ...saved, game: { ...saved.game, status: 'lost' } }), false, 'sesi selesai tidak dilanjutkan');
});

test('saveSummary: hari, jam, kas untuk kartu Lanjutkan', () => {
  const game = builtGame();
  const s = saveSummary(serializeGame(game));
  assert.equal(s.day, game.day);
  assert.equal(s.money, game.money);
  assert.equal(s.subscribers, game.subscribers);
  assert.equal(saveSummary({ version: 99 }), null);
});
