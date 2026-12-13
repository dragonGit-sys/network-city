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
import { TUTORIAL_STEPS } from '../src/state/tutorial.js';
import { TOWER_RADIUS, poweredOdcs } from '../src/state/power.js';
import { advisorLine, advisorFor, ADVISORS, portraitUrl } from '../src/ui/advisor-lines.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function freshGame() {
  const game = createGame(buildTopology(city), 987654, { level: 1 });
  startGame(game);
  game.network.firstOdcReady = true;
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

/** ODC + feeder + ODP (distribusi) + dua pelanggan. */
function networkGame() {
  const game = freshGame();
  const a = roadSpotAway(game, 170);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  confirmNode(game, odc.id);
  finishBuilds(game);
  startCable(game, odc.id, 'udara');
  runUntilIdle(game);
  const ticket = spawnTicket(game, { type: 'rtnet' });
  const house = game.housesById.get(ticket.payload.houseIds[0]);
  const odp = placeNode(game, 'odp', house.x, house.z).node;
  confirmNode(game, odp.id);
  finishBuilds(game);
  startCable(game, odp.id, 'galian');
  runUntilIdle(game);
  let installed = 0;
  for (const id of ticket.payload.houseIds) {
    if (installed >= 2) break;
    if (installHouse(game, id).ok) installed += 1;
  }
  game.tickets = [];
  game.outbox.length = 0;
  return { game, odc, odp };
}

const say = (subject, game) => advisorLine(subject, game);

test('POP: Pak Antok, menyarankan ODC pertama bila belum ada', () => {
  const game = freshGame();
  const l = say({ kind: 'node', node: game.topology.pop }, game);
  assert.equal(l.who, 'antok');
  assert.equal(l.mood, 'senang');
  assert.match(l.text, /ODC pertama/);
});

test('ODC: rencana, belum dapat feeder, dan sehat', () => {
  const game = freshGame();
  const a = roadSpotAway(game, 170);
  const odc = placeNode(game, 'odc', a.x, a.z).node;
  assert.match(say({ kind: 'node', node: odc }, game).text, /belum dibayar/);
  confirmNode(game, odc.id);
  finishBuilds(game);
  const unfed = say({ kind: 'node', node: odc }, game);
  assert.equal(unfed.who, 'antok');
  assert.equal(unfed.mood, 'sedih');
  assert.match(unfed.text, /belum dapat feeder/);
  startCable(game, odc.id, 'udara');
  runUntilIdle(game);
  const ok = say({ kind: 'node', node: odc }, game);
  assert.equal(ok.who, 'antok');
  assert.equal(ok.mood, 'bangga');
  assert.match(ok.text, /sehat/);
});

test('ODP 7/8: Pak Antok sedih menyarankan tiang baru', () => {
  const { game, odp } = networkGame();
  odp.used = 7;
  const l = say({ kind: 'node', node: odp }, game);
  assert.equal(l.who, 'antok');
  assert.equal(l.mood, 'sedih');
  assert.ok(l.text.includes(odp.id));
  assert.match(l.text, /tinggal satu port/);
  assert.match(l.text, /tiang baru/);
});

test('ODP penuh: marah; ODP aman: senang atau bangga', () => {
  const { game, odp } = networkGame();
  odp.used = odp.ports;
  assert.equal(say({ kind: 'node', node: odp }, game).mood, 'marah');
  odp.used = 4;
  assert.ok(['senang', 'bangga'].includes(say({ kind: 'node', node: odp }, game).mood));
});

test('ODP alarm saat badai: Pak Antok marah dan menyebut cuaca', () => {
  const { game, odp } = networkGame();
  game.weather.kind = 'badai';
  spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'los' });
  const l = say({ kind: 'node', node: odp }, game);
  assert.equal(l.who, 'antok');
  assert.equal(l.mood, 'marah');
  assert.match(l.text, /cuaca/);
});

test('ODP rencana menyebut jumlah rumah dalam jangkauan', () => {
  const { game } = networkGame();
  const b = roadSpotAway(game, 330);
  const plan = placeNode(game, 'odp', b.x, b.z).node;
  const l = say({ kind: 'node', node: plan }, game);
  assert.equal(l.who, 'antok');
  assert.match(l.text, /menjangkau \d+ rumah dalam 90 m/);
});

test('tiang penyangga: Pak Antok', () => {
  const game = freshGame();
  const l = say({ kind: 'pole', pole: { id: 'TB-001', used: false } }, game);
  assert.equal(l.who, 'antok');
  assert.match(l.text, /belum dipakai/);
  assert.match(say({ kind: 'pole', pole: { id: 'TB-002', used: true } }, game).text, /menopang/);
});

test('rumah peminta yang siap: Bu Rina menyebut jarak drop dan untung', () => {
  const { game, odp } = networkGame();
  const near = game.topology.housesNear(odp.x, odp.z, 90).filter((h) => !h.installed);
  assert.ok(near.length, 'ada rumah belum berlangganan di dekat ODP');
  const area = { cx: odp.x, cz: odp.z, houses: near };
  assert.ok(spawnTicket(game, { type: 'rtnet', area }));
  const house = near[0];
  const l = say({ kind: 'house', house }, game);
  assert.equal(l.who, 'rina');
  assert.equal(l.mood, 'senang');
  assert.match(l.text, new RegExp(`Warga ${house.id} sudah menunggu\\. Drop \\d+ m, untung Rp \\d+ rb\\.`));
});

test('rumah: belum ada ODP → serius, sudah berlangganan → bangga, offline → khawatir', () => {
  const { game, odp } = networkGame();
  const far = game.topology.houses.find((h) => !h.installed && !h.odpId);
  const area = { cx: far.x, cz: far.z, houses: [far] };
  area.houses = game.topology.housesNear(far.x, far.z, 90).filter((h) => !h.installed && !h.odpId);
  spawnTicket(game, { type: 'rtnet', area });
  const noOdp = say({ kind: 'house', house: far }, game);
  assert.equal(noOdp.who, 'rina');
  assert.equal(noOdp.mood, 'serius');
  assert.match(noOdp.text, /belum ada tiang ODP/);

  const sub = game.topology.houses.find((h) => h.installed);
  assert.equal(say({ kind: 'house', house: sub }, game).mood, 'bangga');
  spawnTicket(game, { type: 'noc', odpId: sub.odpId, symptom: 'los' });
  const off = say({ kind: 'house', house: sub }, game);
  assert.equal(off.who, 'rina');
  assert.equal(off.mood, 'khawatir');
  assert.match(off.text, /offline/);

  const idle = game.topology.houses.find((h) => !h.installed && h.odpId === odp.id && !game.tickets.some((t) => t.payload?.houseIds?.includes(h.id)));
  if (idle) assert.match(say({ kind: 'house', house: idle }, game).text, /belum minta pasang/);
});

test('tiket: NOC → Antok, SOC dan pasang baru → Rina', () => {
  const { game, odp } = networkGame();
  const noc = spawnTicket(game, { type: 'noc', odpId: odp.id, symptom: 'latency' });
  assert.equal(say({ kind: 'ticket', ticket: noc }, game).who, 'antok');
  const soc = spawnTicket(game, { type: 'soc', attack: 'ddos' });
  const s = say({ kind: 'ticket', ticket: soc }, game);
  assert.equal(s.who, 'rina');
  assert.equal(s.mood, 'khawatir');
  assert.match(s.text, /DDoS/);
  const rt = spawnTicket(game, { type: 'rtnet' });
  assert.equal(say({ kind: 'ticket', ticket: rt }, game).who, 'rina');
  assert.equal(say({ kind: 'expired', ticket: noc }, game).who, 'antok');
  assert.equal(say({ kind: 'expired', ticket: soc }, game).who, 'rina');
});

test('hasil level dan tutup buku: Bu Rina', () => {
  const game = freshGame();
  const won3 = say({ kind: 'level', outcome: { status: 'won', stars: 3 } }, game);
  assert.deepEqual([won3.who, won3.mood], ['rina', 'bangga']);
  assert.equal(say({ kind: 'level', outcome: { status: 'won', stars: 1 } }, game).mood, 'senang');
  const lost = say({ kind: 'level', outcome: { status: 'failed', reason: 'Kas habis.' } }, game);
  assert.deepEqual([lost.who, lost.mood], ['rina', 'khawatir']);
  assert.match(lost.text, /Kas habis\./);
  assert.doesNotMatch(lost.text, / {2}/);
  game.sla = 100;
  assert.equal(say({ kind: 'day', event: { day: 1, passive: 900_000, opex: 1_000_000 } }, game).mood, 'serius');
  assert.equal(say({ kind: 'day', event: { day: 1, passive: 3_000_000, opex: 1_000_000 } }, game).mood, 'senang');
  game.sla = 60;
  assert.equal(say({ kind: 'day', event: { day: 1, passive: 3_000_000, opex: 1_000_000 } }, game).mood, 'khawatir');
});

test('subjek tidak dikenal tidak menghasilkan saran', () => {
  const game = freshGame();
  assert.equal(say({ kind: 'apa-saja' }, game), null);
  assert.equal(say(null, game), null);
  assert.equal(say({ kind: 'node', node: { kind: 'aneh' } }, game), null);
});

test('semua potret ada di disk dan tiap tokoh punya empat ekspresi', () => {
  for (const [who, a] of Object.entries(ADVISORS)) {
    assert.equal(a.moods.length, 4);
    for (const mood of a.moods) {
      const file = new URL(`../public/${portraitUrl(who, mood)}`, import.meta.url);
      assert.ok(fs.existsSync(file), `${who}-${mood}.svg hilang`);
      assert.match(fs.readFileSync(file, 'utf8'), /^<svg /);
    }
  }
});

test('tiap langkah tutorial punya pendamping dengan ekspresi yang sah', () => {
  for (const step of TUTORIAL_STEPS) {
    const { who, mood } = advisorFor(step.id);
    assert.ok(ADVISORS[who].moods.includes(mood), `${step.id}: ${who}/${mood}`);
  }
  // Langkah teknik didampingi Antok, langkah warga dan bisnis oleh Rina.
  for (const id of ['odc', 'feeder', 'odp', 'dist', 'noc']) assert.equal(advisorFor(id).who, 'antok', id);
  for (const id of ['intro', 'ticket', 'try-far', 'drop', 'soc', 'finish']) assert.equal(advisorFor(id).who, 'rina', id);
});

test('uji menyeluruh: setiap node dan rumah menghasilkan saran yang sah', () => {
  const { game } = networkGame();
  const t = game.topology;
  const subjects = [
    { kind: 'node', node: t.pop },
    ...t.odcs.map((node) => ({ kind: 'node', node })),
    ...t.odps.map((node) => ({ kind: 'node', node })),
    ...t.poles.map((pole) => ({ kind: 'pole', pole })),
    ...t.houses.slice(0, 250).map((house) => ({ kind: 'house', house })),
  ];
  assert.ok(subjects.length > 250);
  for (const subject of subjects) {
    const l = say(subject, game);
    assert.ok(l, JSON.stringify(subject.kind));
    assert.ok(ADVISORS[l.who].moods.includes(l.mood), `${l.who}/${l.mood}`);
    assert.ok(typeof l.text === 'string' && l.text.length > 8);
    assert.equal(l.img, portraitUrl(l.who, l.mood));
    const technical = subject.kind === 'node' || subject.kind === 'pole';
    assert.equal(l.who, technical ? 'antok' : 'rina', `${subject.kind} → ${l.who}`);
  }
});

test('kartu tamat: Bu Rina dan Pak Antok masing-masing punya ucapan', () => {
  const game = freshGame();
  const perfect = say({ kind: 'campaign', who: 'rina', total: 15 }, game);
  assert.deepEqual([perfect.who, perfect.mood], ['rina', 'bangga']);
  assert.match(perfect.text, /15 dari 15/);
  const partial = say({ kind: 'campaign', who: 'rina', total: 11 }, game);
  assert.equal(partial.mood, 'senang');
  assert.match(partial.text, /11 dari 15/);
  const antok = say({ kind: 'campaign', who: 'antok', total: 11 }, game);
  assert.deepEqual([antok.who, antok.mood], ['antok', 'bangga']);
  assert.match(antok.text, /mode bebas/i);
});

test('mode bebas berakhir: rekor baru membuat Bu Rina bangga, tanpa rekor khawatir', () => {
  const game = freshGame();
  const record = say({ kind: 'free-end', day: 12, broke: ['day'], reason: 'Kas habis.' }, game);
  assert.deepEqual([record.who, record.mood], ['rina', 'bangga']);
  assert.match(record.text, /hari 12/);
  const plain = say({ kind: 'free-end', day: 5, broke: [], reason: 'SLA jatuh.' }, game);
  assert.deepEqual([plain.who, plain.mood], ['rina', 'khawatir']);
  assert.match(plain.text, /SLA jatuh\./);
  assert.doesNotMatch(plain.text, / {2}/);
});

import { dailyChallenge, CHALLENGE_IDS } from '../src/state/challenges.js';

test('tantangan harian: pembuka dibacakan tokoh sesuai topik dengan ekspresi sah', () => {
  const game = freshGame();
  for (const id of CHALLENGE_IDS) {
    const challenge = dailyChallenge(1, id);
    const l = say({ kind: 'challenge', challenge }, game);
    assert.equal(l.who, challenge.who, id);
    assert.ok(ADVISORS[l.who].moods.includes(l.mood), `${id}: ${l.who}/${l.mood}`);
    assert.ok(l.text.includes(challenge.text));
  }
  // Topik teknis dibawakan Pak Antok, topik biaya dan tiket oleh Bu Rina.
  assert.equal(dailyChallenge(1, 'no-galian').who, 'antok');
  assert.equal(dailyChallenge(1, 'new-odc').who, 'antok');
  assert.equal(dailyChallenge(1, 'thrifty').who, 'rina');
  assert.equal(dailyChallenge(1, 'zero-expired').who, 'rina');
});

test('hasil tantangan: bintang menentukan ekspresi kedua tokoh', () => {
  const game = freshGame();
  const r = (who, stars, reason = '') => say({ kind: 'challenge-result', who, outcome: { stars, reason } }, game);
  assert.equal(r('rina', 3).mood, 'bangga');
  assert.equal(r('rina', 1).mood, 'senang');
  assert.equal(r('rina', 0, 'SLA jatuh.').mood, 'khawatir');
  assert.equal(r('antok', 3).mood, 'bangga');
  assert.equal(r('antok', 2).mood, 'senang');
  assert.equal(r('antok', 0).mood, 'sedih');
  assert.match(r('rina', 0, 'SLA jatuh.').text, /SLA jatuh\./);
  assert.doesNotMatch(r('rina', 0, 'SLA jatuh.').text, / {2}/);
});

test('menara SUTET: Pak Antok menjelaskan daya, radius, dan genset', () => {
  const game = freshGame();
  const a = roadSpotAway(game, 200);
  const node = placeNode(game, 'tower', a.x, a.z).node;
  const plan = say({ kind: 'node', node }, game);
  assert.equal(plan.who, 'antok');
  assert.match(plan.text, new RegExp(`${TOWER_RADIUS} m`), 'rencana menyebut radius tenaga');

  const paid = confirmNode(game, node.id);
  assert.equal(paid.ok, true, paid.reason);
  const building = say({ kind: 'node', node: game.topology.nodes.get(node.id) }, game);
  assert.match(building.text, /rangka baja/);

  finishBuilds(game);
  const standing = game.topology.nodes.get(node.id);
  const alone = say({ kind: 'node', node: standing }, game);
  assert.equal(alone.mood, 'sedih');
  assert.match(alone.text, /genset/);

  const t = game.topology;
  const near = [...t.component.ids]
    .map((id) => t.graph.nodes[id])
    .filter((n) => n !== a && Math.hypot(n.x - standing.x, n.z - standing.z) < 120)
    .sort((p, q) => Math.hypot(p.x - standing.x, p.z - standing.z) - Math.hypot(q.x - standing.x, q.z - standing.z))[0];
  assert.ok(near, 'ada titik jalan dekat menara');
  const odc = placeNode(game, 'odc', near.x, near.z).node;
  assert.equal(confirmNode(game, odc.id).ok, true, 'ODC di dalam radius dibangun');
  finishBuilds(game);
  assert.ok(poweredOdcs(game).size >= 1, 'ODC menyala dari menara');
  const fed = say({ kind: 'node', node: game.topology.nodes.get(node.id) }, game);
  assert.equal(fed.mood, 'bangga');
  assert.match(fed.text, /1 ODC/, 'menyebut jumlah ODC yang disuplai');
});
