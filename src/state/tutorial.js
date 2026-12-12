/**
 * Tutorial simulasi sebagai awal shift. Modul murni (tanpa DOM/Three).
 *
 * Selama `game.tutorial.active`: bangunan & kabel tetap jalan, tetapi jam/hari,
 * tiket acak, cuaca, dan kondisi kalah ditahan. Tiket latihan (`ticket.practice`)
 * tidak pernah memotong kas/SLA; kesalahan memicu event `practice-consequence`
 * berisi angka yang *seharusnya* dipotong, lalu pemain boleh mencoba lagi.
 * Semua yang dibangun dan dibayar di tutorial tetap terbawa ke shift.
 */
import { spawnTicket, AREA_RADIUS } from './game.js';
import { grantHumas } from './crew.js';
import { snapToRoad } from './topology.js';

export const TUTORIAL_BONUS = 2_000_000;

/** Angka contoh yang ditampilkan saat pemain salah di tiket latihan. */
export const PRACTICE_PENALTY = {
  'noc-late': { sla: 9, reputation: 5, money: 150_000 },
  'rtnet-late': { sla: 7, reputation: 5, money: 150_000 },
  'soc-late': { sla: 10, reputation: 5, money: 150_000 },
  'soc-wrong': { sla: 6, reputation: 3, money: 250_000 },
  far: { sla: 0, reputation: 2, money: 0 },
};

/** Tenggat tiket latihan (detik game); lebih longgar daripada tiket biasa. */
const PRACTICE_DEADLINE = { rtnet: 420, noc: 120, soc: 90 };

/**
 * Urutan langkah. `done(game, tut)` dicek tiap tick; `manual` hanya maju lewat
 * tombol Lanjut. `enter` dijalankan sekali saat langkah dimulai.
 */
export const TUTORIAL_STEPS = [
  { id: 'intro', manual: true },
  { id: 'odc', done: (g) => g.topology.odcs.some((o) => o.status === 'built') },
  { id: 'feeder', done: (g) => g.topology.odcs.some((o) => o.fed) },
  {
    id: 'pemicu',
    manual: true,
    done: (g, tut) => Boolean(tut.flags.pemicu) || (g.marketing?.history.length ?? 0) > 0,
  },
  {
    id: 'ticket',
    enter: (g, tut) => spawnPracticeRtnet(g, tut),
    done: (g, tut) => {
      const t = ticketOf(g, tut, 'rtnet');
      return !t || t.state !== 'open' || g.activeId === t.id;
    },
  },
  { id: 'try-far', manual: true, done: (g, tut) => tut.flags.triedHouse || coveringOdp(g, tut)?.status === 'built' },
  { id: 'odp', done: (g, tut) => coveringOdp(g, tut)?.status === 'built' || rtnetFinished(g, tut) },
  { id: 'dist', done: (g, tut) => Boolean(coveringOdp(g, tut)?.fed) || rtnetFinished(g, tut) },
  { id: 'drop', done: (g, tut) => rtnetFinished(g, tut) },
  {
    id: 'noc',
    enter: (g, tut) => spawnPracticeNoc(g, tut),
    done: (g, tut) => !openTicketOf(g, tut, 'noc'),
  },
  {
    id: 'soc',
    enter: (g, tut) => spawnPracticeSoc(g, tut),
    done: (g, tut) => !openTicketOf(g, tut, 'soc'),
  },
  { id: 'finish', manual: true },
];

export const TUTORIAL_LENGTH = TUTORIAL_STEPS.length;

function pushEvent(game, event) {
  game.outbox.push(event);
}

function ticketOf(game, tut, kind) {
  const id = tut.tickets[kind];
  return id ? game.tickets.find((t) => t.id === id) ?? null : null;
}

function openTicketOf(game, tut, kind) {
  const t = ticketOf(game, tut, kind);
  return t && t.state === 'open' ? t : null;
}

function rtnetFinished(game, tut) {
  if (!tut.tickets.rtnet) return true; // tiket latihan gagal dibuat: langkah RT/RW dilewati
  const t = ticketOf(game, tut, 'rtnet');
  return !t || t.state !== 'open';
}

/** Tiang ODP yang menjangkau rumah tiket latihan (yang paling maju statusnya). */
export function coveringOdp(game, tut = game.tutorial) {
  const t = ticketOf(game, tut, 'rtnet');
  if (!t) return null;
  const rank = { plan: 0, building: 1, built: 2 };
  let best = null;
  for (const id of t.payload.houseIds) {
    const house = game.housesById.get(id);
    const odp = house?.odpId ? game.topology.nodes.get(house.odpId) : null;
    if (!odp) continue;
    const score = rank[odp.status] + (odp.fed ? 1 : 0);
    if (!best || score > best.score) best = { odp, score };
  }
  return best?.odp ?? null;
}

export function createTutorialState() {
  return {
    active: true,
    step: 0,
    done: false,
    skipped: false,
    bonusPaid: false,
    humasPaid: false,
    flags: { triedHouse: false, pemicu: false },
    tickets: { rtnet: null, noc: null, soc: null },
    spots: { odc: null, odp: null },
    mistakes: 0,
  };
}

/** Mulai tutorial pada shift yang baru dimulai. */
export function beginTutorial(game) {
  game.tutorial = createTutorialState();
  // Jam beku di awal shift (06:30), sama dengan jam saat shift mulai berjalan.
  game.clock = 6.5 * 60 + (game.dayTime / 240) * 900;
  game.tutorial.spots.odc = suggestOdcSpot(game.topology);
  pushEvent(game, { type: 'tutorial-step', step: 0, id: TUTORIAL_STEPS[0].id });
  return game.tutorial;
}

export function tutorialActive(game) {
  return Boolean(game.tutorial?.active);
}

export function currentStep(game) {
  const tut = game.tutorial;
  if (!tut?.active) return null;
  return TUTORIAL_STEPS[tut.step] ?? null;
}

function enterStep(game, index) {
  const tut = game.tutorial;
  tut.step = index;
  const step = TUTORIAL_STEPS[index];
  step?.enter?.(game, tut);
  pushEvent(game, { type: 'tutorial-step', step: index, id: step?.id });
}

/** Dipanggil stepGame: majukan langkah yang syaratnya sudah terpenuhi. */
export function stepTutorial(game) {
  const tut = game.tutorial;
  if (!tut?.active) return;
  for (let guard = 0; guard < TUTORIAL_STEPS.length; guard += 1) {
    const step = TUTORIAL_STEPS[tut.step];
    if (!step?.done || !step.done(game, tut)) return;
    if (tut.step >= TUTORIAL_STEPS.length - 1) return;
    enterStep(game, tut.step + 1);
  }
}

/** Tombol Lanjut pada langkah manual. Langkah terakhir menutup tutorial. */
export function tutorialNext(game) {
  const tut = game.tutorial;
  if (!tut?.active) return false;
  const step = TUTORIAL_STEPS[tut.step];
  if (!step?.manual) return false;
  if (tut.step >= TUTORIAL_STEPS.length - 1) {
    finishTutorial(game);
    return true;
  }
  enterStep(game, tut.step + 1);
  stepTutorial(game);
  return true;
}

function dropPracticeTickets(game) {
  const removed = game.tickets.filter((t) => t.practice && t.state === 'open');
  game.tickets = game.tickets.filter((t) => !(t.practice && t.state === 'open'));
  if (removed.some((t) => t.id === game.activeId)) game.activeId = null;
  return removed;
}

function endTutorial(game, skipped) {
  const tut = game.tutorial;
  const removed = dropPracticeTickets(game);
  tut.active = false;
  tut.done = true;
  tut.skipped = skipped;
  let bonus = 0;
  if (!skipped && !tut.bonusPaid) {
    tut.bonusPaid = true;
    bonus = TUTORIAL_BONUS;
    game.money += bonus;
    game.today.income += bonus;
  }
  let humas = null;
  if (!skipped && !tut.humasPaid) {
    tut.humasPaid = true;
    humas = grantHumas(game);
  }
  // Shift berjalan: tiket acak mulai datang (bila ODC sudah aktif).
  game.nextSpawn = Math.min(game.nextSpawn, 8);
  pushEvent(game, { type: 'tutorial-end', skipped, bonus, removed, humas: humas?.id ?? null });
}

export function finishTutorial(game) {
  if (!game.tutorial?.active) return false;
  endTutorial(game, false);
  return true;
}

/** Lewati: semua yang sudah dibangun tetap ada, tiket latihan dibuang, tanpa bonus. */
export function skipTutorial(game) {
  if (!game.tutorial?.active) return false;
  endTutorial(game, true);
  return true;
}

/**
 * Pemain mencoba klik rumah peminta. Di langkah "coba" kegagalan dicatat dan
 * menjadi pelajaran (modal akibat), bukan sekadar toast.
 */
export function noteHouseAttempt(game, result) {
  const tut = game.tutorial;
  if (!tut?.active) return false;
  const step = TUTORIAL_STEPS[tut.step];
  if (step?.id !== 'try-far' || tut.flags.triedHouse) return false;
  tut.flags.triedHouse = true;
  if (!result.ok) {
    pushEvent(game, {
      type: 'practice-consequence',
      kind: 'far',
      reason: result.reason,
      needsOdp: Boolean(result.needsOdp),
      ...PRACTICE_PENALTY.far,
    });
  }
  return true;
}

/**
 * Tiket latihan melewati tenggat: tidak ada potongan, tenggat diulang, dan
 * pemain melihat berapa yang seharusnya hilang.
 */
export function practiceExpired(game, ticket) {
  const kind = `${ticket.type}-late`;
  const penalty = PRACTICE_PENALTY[kind] ?? PRACTICE_PENALTY['rtnet-late'];
  ticket.deadline = game.elapsed + (PRACTICE_DEADLINE[ticket.type] ?? 120);
  if (ticket.type === 'noc') ticket.payload.dispatched = false;
  if (game.tutorial) game.tutorial.mistakes += 1;
  pushEvent(game, { type: 'practice-consequence', kind, ticket, ...penalty });
}

/** Mitigasi SOC salah pada tiket latihan. */
export function practiceWrongMitigation(game, ticket, optionKey) {
  if (game.tutorial) game.tutorial.mistakes += 1;
  pushEvent(game, { type: 'practice-consequence', kind: 'soc-wrong', ticket, optionKey, ...PRACTICE_PENALTY['soc-wrong'] });
}

// ---------------------------------------------------------------- lokasi yang disarankan

/** Simpul jalan komponen utama yang jaraknya paling dekat `d` meter dari titik. */
function roadNodeAt(topology, cx, cz, d) {
  let best = null;
  for (const id of topology.component.ids) {
    const n = topology.graph.nodes[id];
    const err = Math.abs(Math.hypot(n.x - cx, n.z - cz) - d);
    if (!best || err < best.err) best = { n, err };
  }
  return best?.n ?? null;
}

/**
 * Lokasi ODC yang disarankan: bahu jalan ±170 m dari data center. Dekat supaya
 * feeder murah, tetapi tidak menempel supaya ODC melayani area baru.
 */
export function suggestOdcSpot(topology) {
  const pop = topology.pop;
  for (const d of [170, 150, 200, 130, 230]) {
    const n = roadNodeAt(topology, pop.x, pop.z, d);
    if (!n) continue;
    const spot = snapToRoad(topology, n.x, n.z, 'odc');
    if (spot) return { x: spot.x, z: spot.z };
  }
  return null;
}

/**
 * Area latihan: kelompok rumah belum berlangganan ±110–220 m dari ODC aktif,
 * dengan minimal 4 rumah dalam radius area. Deterministik (tanpa rng).
 */
export function practiceArea(game, odc) {
  const t = game.topology;
  const candidates = t.houses
    .filter((h) => !h.installed)
    .map((h) => ({ h, d: Math.hypot(h.x - odc.x, h.z - odc.z) }))
    .filter((c) => c.d >= 110 && c.d <= 260)
    .sort((a, b) => Math.abs(a.d - 160) - Math.abs(b.d - 160));
  for (const { h } of candidates.slice(0, 400)) {
    const near = t.housesNear(h.x, h.z, AREA_RADIUS).filter((x) => !x.installed);
    if (near.length < 4) continue;
    const cx = near.reduce((s, x) => s + x.x, 0) / near.length;
    const cz = near.reduce((s, x) => s + x.z, 0) / near.length;
    return { cx, cz, houses: near };
  }
  return null;
}

/** Lokasi tiang ODP yang disarankan: bahu jalan terdekat dari pusat kelompok rumah peminta. */
export function suggestOdpSpot(topology, houses) {
  if (!houses.length) return null;
  const cx = houses.reduce((s, h) => s + h.x, 0) / houses.length;
  const cz = houses.reduce((s, h) => s + h.z, 0) / houses.length;
  const tries = [{ x: cx, z: cz }, ...houses.map((h) => ({ x: h.x, z: h.z }))];
  for (const p of tries) {
    const spot = snapToRoad(topology, p.x, p.z, 'odp');
    if (spot) return { x: spot.x, z: spot.z };
  }
  return null;
}

function spawnPracticeRtnet(game, tut) {
  const odc = game.topology.odcs.find((o) => o.fed) ?? game.topology.odcs[0];
  const area = odc ? practiceArea(game, odc) : null;
  const ticket = spawnTicket(game, { type: 'rtnet', practice: true, area, need: 2, deadline: PRACTICE_DEADLINE.rtnet });
  if (!ticket) return;
  tut.tickets.rtnet = ticket.id;
  // Saran tiang: dekat dua rumah pertama (yang wajib dipasang), bukan pusat seluruh area.
  const houses = ticket.payload.houseIds.map((id) => game.housesById.get(id)).filter(Boolean);
  tut.spots.odp = suggestOdpSpot(game.topology, houses.slice(0, 3));
}

function spawnPracticeNoc(game, tut) {
  const odp = game.topology.odps.find((o) => o.fed && o.used > 0);
  if (!odp) return;
  const ticket = spawnTicket(game, { type: 'noc', practice: true, odpId: odp.id, symptom: 'los', deadline: PRACTICE_DEADLINE.noc });
  if (ticket) tut.tickets.noc = ticket.id;
}

function spawnPracticeSoc(game, tut) {
  const ticket = spawnTicket(game, { type: 'soc', practice: true, attack: 'bruteforce', nodeId: 'POP', deadline: PRACTICE_DEADLINE.soc });
  if (ticket) tut.tickets.soc = ticket.id;
}
