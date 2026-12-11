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
  installHouse,
  placeNode,
  confirmNode,
  finishBuilds,
  startCable,
} from '../src/state/game.js';
import { makeWishes, wishOf, wishSummary, persuadeHouse, planOf, PERSUADE_COST, PLAN_ORDER } from '../src/state/citizens.js';
import { billDay } from '../src/state/citizens.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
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

function runUntilIdle(game) {
  for (let i = 0; i < 8000 && (game.works.length || game.builds.length); i += 1) stepGame(game, 0.05);
}

/** Jaringan siap: ODC + feeder, ODP di tengah area tiket + distribusi. */
function readyTicket(game, opts = {}) {
  const s = roadSpot(game, 300);
  const odc = placeNode(game, 'odc', s.x, s.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  startCable(game, odc.id, 'galian');
  runUntilIdle(game);
  const ticket = spawnTicket(game, { type: 'rtnet', ...opts });
  const wanting = ticket.payload.houseIds.find((id) => ticket.payload.wishes[id].wants);
  const house = game.housesById.get(wanting);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  runUntilIdle(game);
  return { ticket: game.tickets.find((t) => t.id === ticket.id), odp };
}

test('keinginan stabil, cukup rumah yang mau, paket beragam', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `R-${String(i + 1).padStart(4, '0')}`);
  const a = makeWishes('T-1', ids, 3);
  const b = makeWishes('T-1', ids, 3);
  assert.deepEqual(a, b, 'deterministik');
  const wanting = Object.values(a).filter((w) => w.wants).length;
  assert.ok(wanting >= 3 && wanting < ids.length, `sebagian mau (${wanting}/12)`);
  const plans = new Set(Object.values(a).map((w) => w.plan));
  assert.ok(plans.size >= 2, 'paket berbeda antar rumah');
  assert.ok(Object.values(a).every((w) => PLAN_ORDER.includes(w.plan) && w.tried === false));

  const needAll = makeWishes('T-2', ids, 12);
  assert.ok(Object.values(needAll).every((w) => w.wants), 'need sebesar jumlah rumah: semua dipaksa mau');

  const practice = makeWishes('T-3', ids, 2, { practice: true });
  assert.ok(Object.values(practice).every((w) => w.wants && w.plan === 'keluarga'));

  const fast = makeWishes('T-4', ids.concat(ids.map((i) => `${i}x`)), 3, { fast: 0.3 });
  const base = makeWishes('T-4', ids.concat(ids.map((i) => `${i}x`)), 3, { fast: 0 });
  const nb = (w) => Object.values(w).filter((x) => x.plan === 'ngebut').length;
  assert.ok(nb(fast) >= nb(base), 'wilayah cepat menggeser ke paket ngebut');
});

test('tiket baru membawa keinginan; tiket lama tanpa wishes dianggap semua mau', () => {
  const game = freshGame();
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const s = wishSummary(ticket);
  assert.equal(s.total, ticket.payload.houseIds.length);
  assert.ok(s.wanting >= ticket.payload.need);
  assert.equal(s.wanting + s.declined.length, s.total);

  const legacy = { id: 'T-0', payload: { houseIds: ['R-1', 'R-2'], plan: 'ngebut' } };
  assert.deepEqual(wishOf(legacy, 'R-1'), { wants: true, plan: 'ngebut', tried: true });
  assert.equal(wishSummary(legacy).wanting, 2);
});

test('rumah yang menolak tidak bisa dipasang; paket per rumah dipakai untuk tagihan', () => {
  const game = freshGame();
  const { ticket, odp } = readyTicket(game);
  const declined = ticket.payload.houseIds.find((id) => !ticket.payload.wishes[id].wants && game.housesById.get(id).odpId === odp.id);
  if (declined) {
    const r = installHouse(game, declined);
    assert.equal(r.ok, false);
    assert.equal(r.declined, true);
    assert.equal(r.ticketId, ticket.id);
  }
  const mine = ticket.payload.houseIds.filter((id) => ticket.payload.wishes[id].wants && game.housesById.get(id).odpId === odp.id);
  assert.ok(mine.length >= 1);
  const installed = [];
  for (const id of mine) {
    const r = installHouse(game, id);
    assert.ok(r.ok, `${id}: ${r.reason}`);
    installed.push(id);
    assert.equal(game.billing.plans[id], ticket.payload.wishes[id].plan, 'paket sesuai keinginan rumah');
    assert.equal(planOf(game, id).key, ticket.payload.wishes[id].plan);
    if (r.done) break; // tiket selesai: rumah lain tidak lagi diminta tiket ini
  }
  const bill = billDay(game);
  const expected = installed.reduce((sum, id) => sum + planOf(game, id).daily, 0);
  assert.equal(bill.total, expected, 'tagihan = jumlah paket tiap rumah');
});

test('bujuk: sekali per rumah, memotong kas, berhasil membuat rumah mau', () => {
  const game = freshGame();
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const declined = ticket.payload.houseIds.find((id) => !ticket.payload.wishes[id].wants);
  assert.ok(declined, 'tiket contoh punya rumah yang menolak');
  const money = game.money;
  const r = persuadeHouse(game, ticket.id, declined);
  assert.ok(r.ok);
  assert.equal(game.money, money - PERSUADE_COST);
  assert.equal(ticket.payload.wishes[declined].tried, true);
  assert.equal(ticket.payload.wishes[declined].wants, r.success);
  assert.equal(persuadeHouse(game, ticket.id, declined).ok, false, 'sekali saja (berhasil: sudah mau; gagal: sudah dicoba)');

  const wanting = ticket.payload.houseIds.find((id) => ticket.payload.wishes[id].wants && id !== declined);
  assert.equal(persuadeHouse(game, ticket.id, wanting).ok, false, 'rumah yang sudah mau tidak perlu dibujuk');

  game.money = PERSUADE_COST - 1;
  const other = ticket.payload.houseIds.find((id) => !ticket.payload.wishes[id].wants && !ticket.payload.wishes[id].tried);
  if (other) assert.equal(persuadeHouse(game, ticket.id, other).ok, false, 'kas kurang');
});

test('tiket selesai saat jumlah rumah yang mau terpenuhi', () => {
  const game = freshGame();
  const { ticket, odp } = readyTicket(game);
  const mine = ticket.payload.houseIds.filter((id) => ticket.payload.wishes[id].wants && game.housesById.get(id).odpId === odp.id);
  let done = false;
  for (const id of mine) {
    const r = installHouse(game, id);
    if (!r.ok) break;
    if (r.done) {
      done = true;
      break;
    }
  }
  if (mine.length >= ticket.payload.need) assert.ok(done, 'need terpenuhi dari rumah yang mau');
  assert.equal(ticket.payload.installed, Math.min(mine.length, ticket.payload.need));
  assert.equal(ticket.state, done ? 'done' : 'open');
});
