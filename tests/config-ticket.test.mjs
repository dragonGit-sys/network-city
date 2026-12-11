import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  stepGame,
  spawnTicket,
  setLabScenarios,
  markConfigStarted,
  noteConfigHint,
  applyConfigResult,
  configRewardFactor,
  START_MONEY,
} from '../src/state/game.js';
import { loadScenarios, publicScenario } from '../server/lab/scenarios.mjs';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);
const scenarios = [...loadScenarios().values()].map(publicScenario);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  game.network.firstOdcReady = true;
  return game;
}

/** rng tetap 0.1: lolos peluang tiket config dan memilih skenario pertama. */
function forceConfig(game) {
  game.day = 2;
  game.rng = () => 0.1;
  // spawnTicket mengembalikan templat; yang hidup di game adalah salinannya.
  return spawnTicket(game) ? game.tickets.at(-1) : null;
}

const openConfig = (game) => game.tickets.find((t) => t.state === 'open' && t.type === 'config');

test('lab mati: tiket config tidak pernah muncul', () => {
  const game = freshGame();
  assert.equal(game.lab.available, false);
  const ticket = forceConfig(game);
  assert.notEqual(ticket?.type, 'config');
});

test('lab siap: tiket config muncul dari hari ke-2 dengan data skenario', () => {
  const game = freshGame();
  setLabScenarios(game, scenarios);
  game.day = 1;
  game.rng = () => 0.1;
  assert.notEqual(spawnTicket(game)?.type, 'config', 'hari 1 tidak ada tiket config');
  game.tickets = [];

  const ticket = forceConfig(game);
  assert.equal(ticket.type, 'config');
  assert.equal(ticket.payload.scenarioId, scenarios[0].id);
  assert.ok(ticket.payload.objectives.length > 0);
  assert.equal(ticket.payload.started, false);
  assert.equal(ticket.deadline, game.elapsed + scenarios[0].deadline);

  // hanya satu tiket config terbuka sekaligus
  const second = spawnTicket(game);
  assert.notEqual(second?.type, 'config');
});

test('submit lulus menutup tiket dengan hadiah penuh', () => {
  const game = freshGame();
  setLabScenarios(game, scenarios);
  const ticket = forceConfig(game);
  const reward = ticket.payload.reward;
  assert.ok(markConfigStarted(game, ticket.payload.scenarioId));

  const before = { money: game.money, sla: game.sla };
  game.sla = 80;
  const res = applyConfigResult(game, { scenarioId: ticket.payload.scenarioId, passed: true, fraction: 1, hintsUsed: 0, attempts: 1 });
  assert.equal(res.passed, true);
  assert.equal(res.reward, reward.money);
  assert.equal(game.money, before.money + reward.money);
  assert.equal(game.sla, 80 + reward.sla);
  assert.equal(game.stats.configured, 1);
  assert.equal(openConfig(game), undefined);
});

test('petunjuk mengurangi hadiah, minimal 40%', () => {
  assert.equal(configRewardFactor(0), 1);
  assert.equal(configRewardFactor(1), 0.85);
  assert.equal(configRewardFactor(10), 0.4);

  const game = freshGame();
  setLabScenarios(game, scenarios);
  const ticket = forceConfig(game);
  noteConfigHint(game, ticket.payload.scenarioId, 2);
  const res = applyConfigResult(game, { scenarioId: ticket.payload.scenarioId, passed: true, fraction: 1 });
  assert.equal(res.reward, Math.round((ticket.payload.reward.money * 0.7) / 1000) * 1000);
});

test('submit gagal mencatat percobaan tanpa menutup tiket atau memotong kas', () => {
  const game = freshGame();
  setLabScenarios(game, scenarios);
  const ticket = forceConfig(game);
  const money = game.money;
  const res = applyConfigResult(game, {
    scenarioId: ticket.payload.scenarioId,
    passed: false,
    fraction: 0.4,
    attempts: 1,
    results: [{ id: 'a', ok: true, label: 'x' }, { id: 'b', ok: false, label: 'y' }],
  });
  assert.equal(res.passed, false);
  assert.equal(game.money, money);
  assert.equal(ticket.state, 'open');
  assert.equal(ticket.payload.attempts, 1);
  assert.equal(ticket.payload.fraction, 0.4);
  assert.deepEqual(ticket.payload.results, [{ id: 'a', ok: true }, { id: 'b', ok: false }]);
  assert.equal(game.outbox.at(-1).type, 'config');
});

test('tenggat habis memberi penalti dari skenario', () => {
  const game = freshGame();
  setLabScenarios(game, scenarios);
  const ticket = forceConfig(game);
  const { penalty } = ticket.payload;
  game.nextSpawn = 1e9;
  const money = game.money;
  game.sla = 90;
  ticket.deadline = game.elapsed + 10; // tetap dalam satu hari supaya opex harian tidak ikut terhitung
  stepGame(game, 11);
  assert.equal(ticket.state, 'failed');
  assert.equal(game.money, money - penalty.money);
  assert.equal(game.sla, 90 - penalty.sla);
  assert.equal(game.stats.expired, 1);
  assert.ok(game.money < START_MONEY + 1);
});

test('submit tanpa tiket cocok ditolak dengan sopan', () => {
  const game = freshGame();
  const res = applyConfigResult(game, { scenarioId: 'vlan-pelanggan', passed: true, fraction: 1 });
  assert.equal(res.ok, false);
});

test('alur lama tanpa lab tidak memakai rng tambahan (deterministik)', () => {
  const run = () => {
    const game = freshGame();
    game.day = 2;
    const types = [];
    for (let i = 0; i < 6; i += 1) {
      game.tickets = [];
      types.push(spawnTicket(game)?.type);
    }
    return types;
  };
  assert.deepEqual(run(), run());
});

test('alur penuh: tiket → lab start → hint → submit gagal → submit lulus → hadiah', async () => {
  const { LabSession } = await import('../server/lab/session.mjs');
  const { MockDriver } = await import('../server/lab/mock-driver.mjs');
  const { installScenarios } = await import('../server/lab/scenario-handlers.mjs');
  const { createLabShell } = await import('../src/lab/shell.js');
  const { installScenarioCommands } = await import('../src/lab/scenario-commands.js');
  const { VLAN_OK } = await import('./lab-fixtures.mjs');

  // Keadaan CHR palsu yang berubah mengikuti "konfigurasi" pemain.
  const state = {};
  const driver = new MockDriver({ handler: (cmd) => state[cmd] ?? '' });
  const session = installScenarios(new LabSession({ driver }));
  const client = { request: (type, payload) => session.handle({ type, ...payload }) };

  const game = freshGame();
  game.day = 2;
  game.rng = () => 0.1;
  const list = await client.request('scenario.list');
  const vlan = list.scenarios.find((s) => s.id === 'vlan-pelanggan');
  setLabScenarios(game, [vlan]);
  spawnTicket(game);
  const ticket = openConfig(game);
  assert.equal(ticket.payload.scenarioId, 'vlan-pelanggan');

  const shell = createLabShell({ client });
  installScenarioCommands(shell, client, {
    onStart: (s) => markConfigStarted(game, s.id),
    onSubmit: (res) => applyConfigResult(game, res),
    onHint: (res) => noteConfigHint(game, res.scenarioId, res.hintsUsed),
  });
  await shell.handle('lab connect');
  await shell.handle('lab start vlan-pelanggan');
  assert.equal(ticket.payload.started, true);
  assert.equal(driver.resets, 1);

  await shell.handle('lab hint');
  assert.equal(ticket.payload.hintsUsed, 1);

  const fail = await shell.handle('lab submit');
  assert.match(fail[0].text, /Belum lengkap/);
  assert.equal(ticket.state, 'open');
  assert.equal(ticket.payload.attempts, 1);

  Object.assign(state, VLAN_OK); // pemain selesai mengonfigurasi
  const money = game.money;
  const ok = await shell.handle('lab submit');
  assert.match(ok[0].text, /LULUS/);
  assert.equal(ticket.state, 'done');
  assert.equal(game.money, money + Math.round((vlan.reward.money * 0.85) / 1000) * 1000);
});
