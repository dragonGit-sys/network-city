import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { stepGuide } from '../src/ui/tutorial-content.js';
import { buildTopology, snapToRoad, ODP_RADIUS } from '../src/state/topology.js';
import {
  createGame,
  startGame,
  stepGame,
  placeNode,
  confirmNode,
  startCable,
  installHouse,
  applyMitigation,
  dispatchTo,
  resolveNoc,
  finishBuilds,
  SOC_PLAYBOOK,
} from '../src/state/game.js';
import {
  beginTutorial,
  stepTutorial,
  tutorialNext,
  skipTutorial,
  noteHouseAttempt,
  currentStep,
  coveringOdp,
  suggestOdcSpot,
  suggestOdpSpot,
  TUTORIAL_STEPS,
  TUTORIAL_BONUS,
} from '../src/state/tutorial.js';
import { serializeGame, restoreGame } from '../src/state/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function tutorialGame() {
  const game = createGame(buildTopology(city));
  startGame(game);
  beginTutorial(game);
  return game;
}

const stepId = (game) => currentStep(game)?.id;
const events = (game, type) => game.outbox.filter((e) => e.type === type);

function run(game, seconds) {
  for (let i = 0; i < seconds * 20; i += 1) stepGame(game, 0.05);
}

function runUntil(game, pred, seconds = 400) {
  for (let i = 0; i < seconds * 20 && !pred(); i += 1) stepGame(game, 0.05);
  assert.ok(pred(), 'kondisi tidak tercapai');
}

/** Jalankan tutorial sampai langkah tertentu lewat API yang sama dengan pemain. */
function playTo(game, target) {
  const tut = game.tutorial;
  const order = TUTORIAL_STEPS.map((s) => s.id);
  const until = order.indexOf(target);
  while (order.indexOf(stepId(game)) < until) {
    const id = stepId(game);
    if (id === 'intro') tutorialNext(game);
    else if (id === 'pemicu') tutorialNext(game);
    else if (id === 'odc') {
      const s = tut.spots.odc;
      const odc = placeNode(game, 'odc', s.x, s.z).node;
      confirmNode(game, odc.id);
      runUntil(game, () => stepId(game) !== 'odc');
    } else if (id === 'feeder') {
      assert.ok(startCable(game, game.topology.odcs[0].id, 'udara').ok);
      runUntil(game, () => stepId(game) !== 'feeder');
    } else if (id === 'ticket') {
      game.activeId = tut.tickets.rtnet;
      stepTutorial(game);
    } else if (id === 'try-far') {
      const ticket = game.tickets.find((t) => t.id === tut.tickets.rtnet);
      noteHouseAttempt(game, installHouse(game, ticket.payload.houseIds[0]));
      stepTutorial(game);
    } else if (id === 'odp') {
      const s = tut.spots.odp;
      const odp = placeNode(game, 'odp', s.x, s.z).node;
      confirmNode(game, odp.id);
      runUntil(game, () => stepId(game) !== 'odp');
    } else if (id === 'dist') {
      assert.ok(startCable(game, coveringOdp(game).id, 'galian').ok);
      runUntil(game, () => stepId(game) !== 'dist');
    } else if (id === 'drop') {
      const ticket = game.tickets.find((t) => t.id === tut.tickets.rtnet);
      for (const hid of ticket.payload.houseIds) {
        if (ticket.state !== 'open') break;
        installHouse(game, hid);
      }
      stepTutorial(game);
    } else if (id === 'noc') {
      const ticket = game.tickets.find((t) => t.id === tut.tickets.noc);
      dispatchTo(game, ticket.payload.odpId);
      resolveNoc(game, ticket.id);
      stepTutorial(game);
    } else if (id === 'soc') {
      const ticket = game.tickets.find((t) => t.id === tut.tickets.soc);
      applyMitigation(game, ticket.id, SOC_PLAYBOOK[ticket.payload.attack].correct);
      stepTutorial(game);
    } else {
      throw new Error(`langkah tak dikenal ${id}`);
    }
  }
  assert.equal(stepId(game), target);
}

test('lokasi saran: ODC di bahu jalan dekat data center, ODP menjangkau rumah tiket', () => {
  const game = tutorialGame();
  const t = game.topology;
  const odc = suggestOdcSpot(t);
  assert.ok(odc);
  const d = Math.hypot(odc.x - t.pop.x, odc.z - t.pop.z);
  assert.ok(d > 90 && d < 280, `jarak ODC ${d}`);
  assert.ok(snapToRoad(t, odc.x, odc.z, 'odc'), 'lokasi bisa dipasang');
  playTo(game, 'try-far');
  const ticket = game.tickets.find((x) => x.id === game.tutorial.tickets.rtnet);
  const houses = ticket.payload.houseIds.slice(0, 3).map((id) => game.housesById.get(id));
  const odp = suggestOdpSpot(t, houses);
  assert.ok(odp);
  assert.ok(houses.some((h) => Math.hypot(h.x - odp.x, h.z - odp.z) <= ODP_RADIUS), 'saran ODP menjangkau rumah peminta');
});

test('selama tutorial: jam beku, bangunan tetap selesai, tanpa tiket acak dan tanpa kalah', () => {
  const game = tutorialGame();
  tutorialNext(game);
  const clock = game.clock;
  const s = game.tutorial.spots.odc;
  const odc = placeNode(game, 'odc', s.x, s.z).node;
  confirmNode(game, odc.id);
  run(game, 20);
  assert.equal(odc.status, 'built', 'ODC tetap berdiri dalam 14 dtk');
  assert.equal(game.clock, clock, 'jam tidak maju');
  assert.equal(game.dayTime, 0);
  assert.ok(startCable(game, odc.id, 'udara').ok);
  run(game, 300);
  assert.equal(game.tickets.filter((t) => !t.practice).length, 0, 'tidak ada tiket acak');
  game.money = -5;
  run(game, 2);
  assert.equal(game.status, 'playing', 'tidak kalah selama tutorial');
});

test('tiket latihan yang kedaluwarsa tidak memotong apa pun dan diulang', () => {
  const game = tutorialGame();
  playTo(game, 'try-far');
  const ticket = game.tickets.find((t) => t.id === game.tutorial.tickets.rtnet);
  const before = { money: game.money, sla: game.sla, rep: game.reputation };
  game.outbox.length = 0;
  ticket.deadline = game.elapsed + 0.01;
  run(game, 0.2);
  assert.equal(ticket.state, 'open');
  assert.ok(ticket.deadline > game.elapsed + 60, 'tenggat diulang');
  assert.deepEqual({ money: game.money, sla: game.sla, rep: game.reputation }, before);
  const c = events(game, 'practice-consequence');
  assert.equal(c.length, 1);
  assert.equal(c[0].kind, 'rtnet-late');
  assert.ok(c[0].sla > 0 && c[0].money > 0, 'angka contoh disertakan');
});

test('langkah coba: klik rumah sebelum ada ODP memicu modal akibat lalu maju', () => {
  const game = tutorialGame();
  playTo(game, 'try-far');
  game.outbox.length = 0;
  const ticket = game.tickets.find((t) => t.id === game.tutorial.tickets.rtnet);
  const result = installHouse(game, ticket.payload.houseIds[0]);
  assert.equal(result.ok, false);
  assert.ok(result.needsOdp);
  assert.ok(noteHouseAttempt(game, result));
  assert.equal(events(game, 'practice-consequence')[0].kind, 'far');
  stepTutorial(game);
  assert.equal(stepId(game), 'odp');
  assert.equal(noteHouseAttempt(game, result), false, 'hanya sekali');
});

test('SOC latihan: pilihan salah tidak memotong, pilihan benar menutup langkah', () => {
  const game = tutorialGame();
  playTo(game, 'soc');
  const ticket = game.tickets.find((t) => t.id === game.tutorial.tickets.soc);
  assert.ok(ticket.practice);
  const wrong = ['block', 'mfa', 'scrub', 'isolate'].find((k) => k !== SOC_PLAYBOOK[ticket.payload.attack].correct);
  const before = { money: game.money, sla: game.sla };
  game.outbox.length = 0;
  const res = applyMitigation(game, ticket.id, wrong);
  assert.equal(res.correct, false);
  assert.deepEqual({ money: game.money, sla: game.sla }, before);
  assert.equal(events(game, 'practice-consequence')[0].kind, 'soc-wrong');
  stepTutorial(game);
  assert.equal(stepId(game), 'soc');
  applyMitigation(game, ticket.id, SOC_PLAYBOOK[ticket.payload.attack].correct);
  stepTutorial(game);
  assert.equal(stepId(game), 'finish');
});

test('alur penuh: pelanggan terpasang, selesai memberi bonus sekali, jam mulai jalan', () => {
  const game = tutorialGame();
  playTo(game, 'finish');
  assert.ok(game.subscribers >= 2, 'pelanggan latihan tetap jadi pelanggan');
  assert.ok(game.tutorial.tickets.noc, 'alarm NOC latihan dibuat');
  const money = game.money;
  game.outbox.length = 0;
  assert.ok(tutorialNext(game));
  assert.equal(game.money, money + TUTORIAL_BONUS);
  assert.equal(game.tutorial.active, false);
  assert.equal(events(game, 'tutorial-end')[0].bonus, TUTORIAL_BONUS);
  assert.equal(tutorialNext(game), false);
  const clock = game.clock;
  run(game, 60);
  assert.ok(game.clock > clock, 'jam berjalan setelah tutorial');
  assert.ok(game.tickets.some((t) => !t.practice), 'tiket acak mulai datang');
});

test('lewati: bangunan tetap, tiket latihan dibuang, tanpa bonus', () => {
  const game = tutorialGame();
  playTo(game, 'odp');
  const money = game.money;
  const odcs = game.topology.odcs.length;
  game.outbox.length = 0;
  assert.ok(skipTutorial(game));
  assert.equal(game.money, money);
  assert.equal(game.topology.odcs.length, odcs);
  assert.equal(game.tickets.filter((t) => t.practice && t.state === 'open').length, 0);
  assert.equal(game.tutorial.skipped, true);
  assert.equal(events(game, 'tutorial-end')[0].removed.length, 1);
});

test('simpan di tengah tutorial lalu muat: langkah dan tiket latihan berlanjut', () => {
  const game = tutorialGame();
  playTo(game, 'dist');
  const saved = JSON.parse(JSON.stringify(serializeGame(game)));
  const copy = restoreGame(createGame(buildTopology(city)), saved);
  copy.paused = false;
  assert.equal(stepId(copy), 'dist');
  assert.equal(copy.tutorial.tickets.rtnet, game.tutorial.tickets.rtnet);
  assert.ok(copy.tickets.find((t) => t.id === copy.tutorial.tickets.rtnet).practice);
  assert.ok(startCable(copy, coveringOdp(copy).id, 'galian').ok);
  runUntil(copy, () => stepId(copy) !== 'dist');
  assert.equal(stepId(copy), 'drop');
  finishBuilds(copy);
});

test('langkah tutorial menuntun lewat Shop: sorot tombol Bangun dan kartu barangnya', () => {
  const game = tutorialGame();
  const odc = stepGuide('odc', { game, tool: 'inspect' });
  assert.match(odc.text, /Shop<\/kbd>|Shop/);
  assert.match(odc.text, /ODC/);
  assert.ok(odc.highlight.includes('.tool[data-tool="shop"]'), 'tombol Shop disorot');
  assert.ok(odc.highlight.includes('[data-action="shop:pick:odc"]'), 'kartu ODC disorot');
  assert.deepEqual(stepGuide('odc', { game, tool: 'odc' }).highlight, [], 'alat sudah aktif: tanpa sorotan');

  const feat = stepGuide('feeder', { game, tool: 'inspect' });
  assert.ok(feat.highlight.includes('[data-action="shop:pick:feeder"]'), 'kartu kabel feeder disorot');
  const drop = stepGuide('drop', { game, tool: 'inspect' });
  assert.ok(drop.highlight.includes('[data-action="shop:pick:drop"]'), 'kartu kabel drop disorot');
});
