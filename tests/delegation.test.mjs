import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame, stepGame, spawnTicket, delegationInfo, delegateTicket } from '../src/state/game.js';
import { setPreset, crewOn, hireCrew } from '../src/state/crew.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame(preset = 'responder') {
  const game = createGame(buildTopology(city));
  startGame(game);
  setPreset(game, preset);
  game.money = 50_000_000;
  const t = game.topology;
  const odc = { id: 'ODC-1', kind: 'odc', status: 'built', fed: true, x: t.pop.x + 100, z: t.pop.z, splitters: 1, outputsUsed: 1, feeder: { from: 'POP', mode: 'udara', meters: 100 } };
  const odp = { id: 'ODP-01', kind: 'odp', status: 'built', fed: true, x: t.pop.x + 300, z: t.pop.z, ports: 8, used: 1, odcId: 'ODC-1', houses: [] };
  t.odcs.push(odc);
  t.odps.push(odp);
  t.nodes.set(odc.id, odc);
  t.nodes.set(odp.id, odp);
  game.lab = {
    available: true,
    scenarios: [
      { id: 's1', title: 'VLAN', story: 'Atur VLAN.', deadline: 400, objectives: ['a'], reward: { money: 1_000_000, sla: 3 }, penalty: { sla: 5, money: 100_000 }, hintCount: 2 },
    ],
  };
  return game;
}

const noc = (game) => spawnTicket(game, { type: 'noc', odpId: 'ODP-01', symptom: 'los' });
const soc = (game) => spawnTicket(game, { type: 'soc', attack: 'scan' });
const cfg = (game) => spawnTicket(game, { type: 'config' });
const open = (game, id) => game.tickets.find((t) => t.id === id);

function runFor(game, seconds) {
  for (let i = 0; i < seconds * 2; i += 1) stepGame(game, 0.5);
}

test('NOC: diserahkan ke Teknisi NOC, van jalan lalu perbaikan, tiket selesai tanpa terminal', () => {
  const game = freshGame();
  const tk = noc(game);
  const info = delegationInfo(game, tk.id);
  assert.ok(info.ok);
  assert.equal(info.member.skill, 'noc');
  assert.ok(info.travel >= 8);
  assert.equal(info.work, Math.round(15 * 0.75));
  assert.equal(info.success, 1);

  const money = game.money;
  const r = delegateTicket(game, tk.id);
  assert.ok(r.ok);
  const ticket = open(game, tk.id);
  assert.equal(ticket.payload.dispatched, true, 'pemain tidak bisa mengirim van kedua');
  assert.equal(crewOn(game, tk.id).id, info.member.id);
  assert.ok(game.outbox.some((e) => e.type === 'delegated'));

  runFor(game, info.seconds + 2);
  assert.equal(ticket.state, 'done');
  assert.equal(game.money, money + 520_000);
  assert.equal(crewOn(game, tk.id), null, 'kru bebas lagi');
  assert.equal(game.stats.fixed, 1);
});

test('SOC: berhasil menahan serangan; gagal memakai penalti salah mitigasi dan tiket tetap terbuka', () => {
  const win = freshGame();
  const a = soc(win);
  assert.ok(delegateTicket(win, a.id).ok);
  const ticketA = open(win, a.id);
  ticketA.payload.delegate.success = 1;
  const money = win.money;
  runFor(win, 14);
  assert.equal(ticketA.state, 'done');
  assert.ok(win.money > money);
  assert.equal(win.stats.mitigated, 1);

  const lose = freshGame();
  const b = soc(lose);
  delegateTicket(lose, b.id);
  open(lose, b.id).payload.delegate.success = 0;
  const sla = lose.sla;
  const cash = lose.money;
  runFor(lose, 20);
  const ticket = open(lose, b.id);
  assert.equal(ticket.state, 'open');
  assert.equal(ticket.payload.delegate, null);
  assert.equal(lose.money, cash - 250_000);
  assert.ok(lose.sla < sla);
  assert.equal(lose.stats.wrong, 1);
  assert.equal(crewOn(lose, b.id), null);
  assert.ok(lose.outbox.some((e) => e.type === 'delegation-failed'));
  // kru yang sama boleh dicoba lagi, atau pemain mengerjakan sendiri
  assert.ok(delegationInfo(lose, b.id).ok);
});

test('konfigurasi: kru Network Engineer menyelesaikan dengan hadiah 80%, gagal hanya memakan waktu', () => {
  const game = freshGame('seimbang');
  const none = cfg(game);
  const info = delegationInfo(game, none.id);
  assert.equal(info.ok, false);
  assert.match(info.reason, /Network Engineer/);

  // Rekrut Network Engineer
  game.crew.candidates[0] = { id: 'C-E', name: 'Uji', skill: 'engineer', level: 2, salary: 1_800_000 };
  assert.ok(hireCrew(game, 'C-E').ok);
  assert.ok(delegateTicket(game, none.id).ok);
  const doneTicket = open(game, none.id);
  doneTicket.payload.delegate.success = 1;
  const money = game.money;
  runFor(game, 30);
  assert.equal(doneTicket.state, 'done');
  assert.equal(game.money, money + 800_000);
  assert.equal(game.stats.configured, 1);

  const fail = cfg(game);
  delegateTicket(game, fail.id);
  open(game, fail.id).payload.delegate.success = 0;
  const cash = game.money;
  runFor(game, 40);
  assert.equal(open(game, fail.id).state, 'open');
  assert.equal(game.money, cash);
  assert.equal(crewOn(game, fail.id), null);
});

test('ditolak: tanpa kru berskill, kru sibuk, sudah diserahkan, latihan tutorial, van sudah jalan', () => {
  const game = freshGame('pembangun'); // hanya Lapangan
  const a = soc(game);
  assert.match(delegationInfo(game, a.id).reason, /Security/);

  const g2 = freshGame('seimbang'); // satu Security
  const s1 = soc(g2);
  const s2 = spawnTicket(g2, { type: 'soc', attack: 'ddos' });
  assert.ok(delegateTicket(g2, s1.id).ok);
  assert.match(delegationInfo(g2, s2.id).reason, /Security/);
  assert.match(delegationInfo(g2, s1.id).reason, /Sudah diserahkan/);

  const g3 = freshGame();
  const n = noc(g3);
  open(g3, n.id).payload.dispatched = true;
  assert.match(delegationInfo(g3, n.id).reason, /di jalan/);

  const g4 = freshGame();
  const p = soc(g4);
  open(g4, p.id).practice = true;
  assert.equal(delegationInfo(g4, p.id).ok, false);
  g4.tutorial = { active: true };
  const q = spawnTicket(g4, { type: 'soc', attack: 'scan', practice: true });
  assert.equal(delegateTicket(g4, q.id).ok, false);
});

test('tiket kedaluwarsa saat dikerjakan kru: kru dibebaskan', () => {
  const game = freshGame();
  const tk = soc(game);
  delegateTicket(game, tk.id);
  const ticket = open(game, tk.id);
  ticket.deadline = game.elapsed + 1;
  ticket.payload.delegate.doneAt = game.elapsed + 1000;
  runFor(game, 3);
  assert.equal(ticket.state, 'failed');
  assert.equal(crewOn(game, tk.id), null);
});
