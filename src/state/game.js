import { mulberry32, pick, range, intBetween } from '../util/rng.js';
import {
  linkBudget,
  installCost,
  INSTALL_FEE,
  backboneCost,
  backboneSeconds,
  serverExtendCost,
  SERVER_EXTEND_SECONDS,
  SERVER_EXTEND_PORTS,
} from './network.js';
import { findPath, pathToPoints } from '../sim/pathfind.js';
import { ODP_RADIUS } from './topology.js';
import { clamp } from '../util/format.js';

export const DAYS = 7;
export const DAY_SECONDS = 240;
export const START_MONEY = 6_000_000;
export const TICKET_LIMIT = 3;
export const DAILY_OPEX = 800_000;
export const PASSIVE_PER_SUB = 15_000;

export const SOC_OPTIONS = [
  {
    key: 'block',
    label: 'Blokir IP sumber di firewall',
    detail: 'Tutup akses dari alamat penyerang di edge router.',
  },
  {
    key: 'mfa',
    label: 'Reset kredensial & wajibkan MFA',
    detail: 'Putus sesi admin yang aktif, ganti kata sandi, aktifkan MFA.',
  },
  {
    key: 'scrub',
    label: 'Rate-limit & scrubbing trafik',
    detail: 'Alihkan trafik banjir ke scrubbing center di hulu.',
  },
  {
    key: 'isolate',
    label: 'Isolasi server & restore backup',
    detail: 'Cabut host dari jaringan, pulihkan snapshot terakhir.',
  },
];

export const SOC_PLAYBOOK = {
  scan: {
    label: 'Port scan masif',
    correct: 'block',
    intel:
      'Satu alamat IP mencoba 4.812 port dalam 40 detik. Tidak ada trafik yang masuk ke layanan.',
    reward: 420_000,
  },
  bruteforce: {
    label: 'Brute force SSH',
    correct: 'mfa',
    intel:
      'Ribuan percobaan login ke port 22 dengan daftar kata sandi. Dua akun admin sudah dicoba.',
    reward: 560_000,
  },
  ddos: {
    label: 'Banjir trafik DDoS',
    correct: 'scrub',
    intel:
      'Trafik masuk 12 Gbps dari 900 alamat, link uplink jenuh, pelanggan ikut melambat.',
    reward: 680_000,
  },
  ransomware: {
    label: 'Ransomware menyebar',
    correct: 'isolate',
    intel:
      'File server mulai terenkripsi dan menyebar lewat SMB ke host lain. Backup belum tersentuh.',
    reward: 740_000,
  },
};

const TYPE_DEADLINE = { rtnet: 165, noc: 115, soc: 50 };

export function createGame(topology, seed = 987654) {
  const game = {
    status: 'ready',
    paused: false,
    speed: 1,
    elapsed: 0,
    dayTime: 0,
    day: 1,
    clock: 8 * 60,
    money: START_MONEY,
    sla: 100,
    reputation: 50,
    subscribers: 0,
    tickets: [],
    activeId: null,
    selectedOdpId: null,
    nextSpawn: 5,
    nextTicketId: 1000,
    outbox: [],
    stats: { installed: 0, fixed: 0, mitigated: 0, expired: 0, wrong: 0 },
    today: { income: 0, expense: 0, completed: 0 },
    history: [],
    works: [],
    nextWorkId: 0,
    routeCache: new Map(),
    rng: mulberry32(seed),
    topology,
    housesById: new Map(topology.houses.map((h) => [h.id, h])),
  };
  seedBackbone(game);
  return game;
}

/** ODP yang sudah dilayani dari ODC sejak awal (jalur pendek, sudah ada). */
const PREFED_METERS = 320;

function seedBackbone(game) {
  for (const odc of game.topology.odcs) {
    const route = routeBetween(game, 'POP', odc.id);
    if (route) odc.feeder = { from: 'POP', mode: 'udara', meters: route.meters, points: route.points };
  }
  for (const odp of game.topology.odps) {
    const route = odp.odcId ? routeBetween(game, odp.odcId, odp.id) : null;
    if (route && route.meters <= PREFED_METERS) {
      odp.fed = true;
      odp.backbone = { from: odp.odcId, mode: 'udara', meters: route.meters, points: route.points };
    }
  }
}

/** Jarak jalur kabel dari data center (POP) ke sebuah simpul, dalam meter. */
export function metersFromPop(game, nodeId) {
  const route = routeBetween(game, 'POP', nodeId);
  return route ? route.meters : Infinity;
}

/** Kandidat area pemasangan: dekat data center dulu, lalu yang paling banyak rumahnya. */
function candidateOdps(game, limit = 3) {
  const busy = new Set(
    game.tickets.filter((t) => t.state === 'open').flatMap((t) => [
      t.payload.odpId,
      ...(t.payload.candidates ?? []).map((c) => c.odpId),
    ]),
  );
  return game.topology.odps
    .filter((odp) => !busy.has(odp.id) && odp.ports - odp.used >= 2 && odp.houses.filter((h) => !h.installed).length >= 1)
    .map((odp) => ({
      odp,
      meters: metersFromPop(game, odp.id),
      free: odp.houses.filter((h) => !h.installed).length,
    }))
    .sort((a, b) => a.meters - b.meters || b.free - a.free)
    .slice(0, limit);
}

/** Jalur kabel menyusuri jalan kota dari satu titik ke titik lain; hasilnya di-cache. */
function routeBetween(game, fromId, toId) {
  const key = `${fromId}>${toId}`;
  const cached = game.routeCache.get(key);
  if (cached) return cached;
  const from = game.topology.nodes.get(fromId);
  const to = game.topology.nodes.get(toId);
  const graph = game.topology.graph;
  if (!from || !to || !graph) return null;
  const ids = findPath(graph, from.nodeId, to.nodeId);
  if (!ids || ids.length < 2) return null;
  const points = pathToPoints(graph, ids);
  let meters = 0;
  for (let i = 1; i < points.length; i += 1) {
    meters += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  const route = { from: fromId, to: toId, meters: Math.round(meters), points };
  game.routeCache.set(key, route);
  return route;
}

/** POP, ODC, dan ODP yang sudah punya server cabang boleh jadi sumber jalur. */
function feedersOf(game) {
  const list = [game.topology.pop, ...game.topology.odcs];
  for (const odp of game.topology.odps) {
    if (odp.extension && odp.fed) list.push(odp);
  }
  return list;
}

function nearestFeederRoute(game, odpId) {
  let best = null;
  for (const feeder of feedersOf(game)) {
    if (!feeder || feeder.id === odpId) continue;
    const route = routeBetween(game, feeder.id, odpId);
    if (route && (!best || route.meters < best.meters)) best = route;
  }
  return best;
}

export function isFed(game, odpId) {
  return Boolean(game.topology.nodes.get(odpId)?.fed);
}

export function workFor(game, odpId) {
  return game.works.find((work) => work.odpId === odpId) ?? null;
}

/** Rencana jalur untuk ODP yang belum tersambung; null kalau sudah punya backbone. */
export function backbonePlan(game, odpId) {
  const odp = game.topology.nodes.get(odpId);
  if (!odp || odp.kind !== 'odp' || odp.fed) return null;
  const route = nearestFeederRoute(game, odpId);
  if (!route) return null;
  const plan = { from: route.from, meters: route.meters, points: route.points };
  for (const mode of ['udara', 'galian']) {
    plan[mode] = {
      mode,
      cost: backboneCost(route.meters, mode),
      seconds: backboneSeconds(route.meters, mode),
    };
  }
  return plan;
}

/** Rencana menjadikan sebuah ODP server cabang yang melayani tetangganya. */
export function extensionPlan(game, odpId) {
  const odp = game.topology.nodes.get(odpId);
  if (!odp || odp.kind !== 'odp' || odp.extension || !odp.fed) return null;
  const route = nearestFeederRoute(game, odpId);
  if (!route) return null;
  return {
    from: route.from,
    meters: route.meters,
    cost: serverExtendCost(route.meters),
    seconds: SERVER_EXTEND_SECONDS,
  };
}

export function startBackbone(game, odpId, mode) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const plan = backbonePlan(game, odpId);
  if (!plan) {
    return {
      ok: false,
      reason: isFed(game, odpId) ? `${odpId} sudah punya backbone.` : `Tidak ada jalur dari sumber mana pun ke ${odpId}.`,
    };
  }
  if (workFor(game, odpId)) return { ok: false, reason: `Masih ada pekerjaan jalur di ${odpId}.` };
  const option = plan[mode];
  if (!option) return { ok: false, reason: 'Pilih kabel udara atau galian.' };
  if (game.money < option.cost) {
    return { ok: false, reason: `Kas kurang untuk jalur ${mode} (${option.cost.toLocaleString('id-ID')}).` };
  }

  game.money -= option.cost;
  game.today.expense += option.cost;
  const work = {
    id: `BB-${(game.nextWorkId += 1)}`,
    kind: 'backbone',
    odpId,
    from: plan.from,
    mode,
    meters: plan.meters,
    points: plan.points,
    cost: option.cost,
    startAt: game.elapsed,
    doneAt: game.elapsed + option.seconds,
    seconds: option.seconds,
  };
  game.works.push(work);

  // Tiket yang menunggu jalur ini diberi waktu tambahan sepanjang pengerjaan.
  for (const ticket of game.tickets) {
    if (ticket.state === 'open' && ticket.type === 'rtnet' && ticket.payload.odpId === odpId) {
      ticket.deadline += option.seconds + 20;
    }
  }

  pushEvent(game, { type: 'work', work });
  return { ok: true, work };
}

export function startExtension(game, odpId) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const plan = extensionPlan(game, odpId);
  if (!plan) return { ok: false, reason: `${odpId} belum bisa jadi server cabang.` };
  if (workFor(game, odpId)) return { ok: false, reason: `Masih ada pekerjaan di ${odpId}.` };
  if (game.money < plan.cost) {
    return { ok: false, reason: `Kas kurang (${plan.cost.toLocaleString('id-ID')}).` };
  }

  game.money -= plan.cost;
  game.today.expense += plan.cost;
  const work = {
    id: `EX-${(game.nextWorkId += 1)}`,
    kind: 'extension',
    odpId,
    from: plan.from,
    mode: 'udara',
    meters: plan.meters,
    points: plan.points,
    cost: plan.cost,
    startAt: game.elapsed,
    doneAt: game.elapsed + plan.seconds,
    seconds: plan.seconds,
  };
  game.works.push(work);
  pushEvent(game, { type: 'work', work });
  return { ok: true, work };
}

/** Progres pekerjaan jalur untuk panel UI. */
export function workProgress(game, work) {
  if (!work) return null;
  const span = work.doneAt - work.startAt || 1;
  return {
    ...work,
    remaining: Math.max(0, work.doneAt - game.elapsed),
    ratio: Math.max(0, Math.min(1, (game.elapsed - work.startAt) / span)),
  };
}

export function startGame(game) {
  game.status = 'playing';
  game.paused = false;
  // Satu tiket langsung tersedia begitu shift dimulai, jadi antrean tidak kosong.
  spawnTicket(game);
  game.nextSpawn = 20;
  pushEvent(game, { type: 'start' });
}

function pushEvent(game, event) {
  game.outbox.push(event);
}

export function cardOf(game) {
  return {
    money: game.money,
    sla: game.sla,
    reputation: game.reputation,
    subscribers: game.subscribers,
    day: game.day,
    clock: game.clock,
  };
}

export function activeTicket(game) {
  return game.tickets.find((t) => t.id === game.activeId && t.state === 'open') ?? null;
}

export function openTickets(game) {
  return game.tickets.filter((t) => t.state === 'open');
}

function ticketType(game) {
  const rng = game.rng;
  const roll = rng();
  if (game.day <= 1) return roll < 0.66 ? 'rtnet' : 'noc';
  if (roll < 0.4) return 'rtnet';
  if (roll < 0.74) return 'noc';
  return 'soc';
}

function availableOdp(game, type) {
  const busy = new Set(
    game.tickets
      .filter((t) => t.state === 'open' && t.payload.odpId)
      .map((t) => t.payload.odpId),
  );
  const list = game.topology.odps.filter((odp) => {
    if (busy.has(odp.id)) return false;
    if (type === 'noc' && !odp.fed) return false;
    if (type === 'rtnet' && odp.ports - odp.used < 2) return false;
    return odp.houses.length >= 3;
  });
  if (!list.length) return null;
  return pick(game.rng, list);
}

export function spawnTicket(game) {
  if (openTickets(game).length >= TICKET_LIMIT) return null;
  const rng = game.rng;
  const type = ticketType(game);
  const id = `T-${(game.nextTicketId += 1)}`;
  let ticket = null;

  if (type === 'rtnet') {
    const options = candidateOdps(game);
    if (!options.length) return null;
    const candidates = options.map((o) => ({ odpId: o.odp.id, meters: o.meters, houses: o.free }));
    const first = candidates[0];
    const free = Math.min(first.houses, options[0].odp.ports - options[0].odp.used);
    const need = Math.max(1, Math.min(3 + (rng() < 0.45 ? 1 : 0), free));
    ticket = {
      id,
      type,
      title: `Pasang baru RT ${intBetween(rng, 1, 12)}/RW ${intBetween(rng, 1, 9)}`,
      summary: `Calon pelanggan tersebar di ${candidates.length} area. Pilih yang paling dekat ke data center.`,
      targetId: first.odpId,
      deadline: game.elapsed + TYPE_DEADLINE.rtnet,
      payload: { odpId: first.odpId, candidates, need, installed: 0 },
    };
  } else if (type === 'noc') {
    const odp = availableOdp(game, 'noc');
    if (!odp) return null;
    const symptom = rng() < 0.55 ? 'los' : 'latency';
    ticket = {
      id,
      type,
      title: symptom === 'los' ? `${odp.id} link down` : `${odp.id} latensi tinggi`,
      summary:
        symptom === 'los'
          ? 'ONU hilang dari topologi. Alarm merah di ODP.'
          : 'Paket retransmisi naik, pelanggan mengeluh lag.',
      targetId: odp.id,
      deadline: game.elapsed + TYPE_DEADLINE.noc,
      payload: { odpId: odp.id, symptom, diagnosed: false, dispatched: false },
    };
  } else {
    const attack = pick(rng, Object.keys(SOC_PLAYBOOK));
    const node = rng() < 0.65 ? game.topology.pop : pick(rng, game.topology.odcs);
    const play = SOC_PLAYBOOK[attack];
    ticket = {
      id,
      type,
      title: `${play.label} di ${node.id}`,
      summary: play.intel,
      targetId: node.id,
      deadline: game.elapsed + TYPE_DEADLINE.soc,
      payload: { nodeId: node.id, attack, attempts: 0 },
    };
  }

  game.tickets.push({ ...ticket, state: 'open', createdAt: game.elapsed, resolvedAt: null });
  pushEvent(game, { type: 'ticket', ticket: game.tickets[game.tickets.length - 1] });
  return ticket;
}

function complete(game, id, { reward = 0, sla = 0, reputation = 0, note = '' }) {
  const ticket = game.tickets.find((t) => t.id === id);
  if (!ticket || ticket.state !== 'open') return null;
  ticket.state = 'done';
  ticket.resolvedAt = game.elapsed;
  game.money += reward;
  game.sla = clamp(game.sla + sla, 0, 100);
  game.reputation = clamp(game.reputation + reputation, 0, 100);
  game.today.income += reward;
  game.today.completed += 1;
  if (game.activeId === id) game.activeId = null;
  pushEvent(game, { type: 'resolved', ticket, reward, note });
  return ticket;
}

function fail(game, id, reason) {
  const ticket = game.tickets.find((t) => t.id === id);
  if (!ticket || ticket.state !== 'open') return null;
  ticket.state = 'failed';
  ticket.resolvedAt = game.elapsed;
  const penalty = ticket.type === 'soc' ? 10 : ticket.type === 'noc' ? 9 : 7;
  game.sla = clamp(game.sla - penalty, 0, 100);
  game.reputation = clamp(game.reputation - 5, 0, 100);
  game.money -= 150_000;
  game.today.expense += 150_000;
  game.stats.expired += 1;
  if (game.activeId === id) game.activeId = null;
  pushEvent(game, { type: 'expired', ticket, reason, penalty });
  return ticket;
}

export function pickCandidate(game, ticketId, odpId) {
  const ticket = game.tickets.find((t) => t.id === ticketId && t.state === 'open');
  if (!ticket || ticket.type !== 'rtnet') return { ok: false, reason: 'Tiket pemasangan tidak aktif.' };
  if (ticket.payload.installed > 0) {
    return { ok: false, reason: 'Pemasangan sudah jalan, area tidak bisa diganti.' };
  }
  const cand = (ticket.payload.candidates ?? []).find((c) => c.odpId === odpId);
  const odp = game.topology.nodes.get(odpId);
  if (!cand || !odp) return { ok: false, reason: `${odpId} bukan calon area tiket ini.` };
  ticket.payload.odpId = odpId;
  ticket.targetId = odpId;
  const free = Math.min(cand.houses, odp.ports - odp.used);
  ticket.payload.need = clamp(ticket.payload.need, 1, Math.max(1, free));
  return { ok: true, odp, need: ticket.payload.need };
}

export function adjustNeed(game, ticketId, delta) {
  const ticket = game.tickets.find((t) => t.id === ticketId && t.state === 'open');
  if (!ticket || ticket.type !== 'rtnet') return { ok: false, reason: 'Tiket pemasangan tidak aktif.' };
  const odp = game.topology.nodes.get(ticket.payload.odpId);
  if (!odp) return { ok: false, reason: 'Area belum dipilih.' };
  const freeHouses = odp.houses.filter((h) => !h.installed).length;
  const max = Math.max(1, Math.min(freeHouses, odp.ports - odp.used));
  const min = Math.max(1, ticket.payload.installed);
  ticket.payload.need = clamp(ticket.payload.need + delta, min, max);
  return { ok: true, need: ticket.payload.need, max };
}

export function installHouse(game, odpId, houseId) {
  const odp = game.topology.nodes.get(odpId);
  const house = game.housesById.get(houseId);
  const ticket =
    game.tickets.find(
      (t) => t.state === 'open' && t.type === 'rtnet' && t.payload.odpId === odpId,
    ) ?? activeTicket(game);
  if (!odp || !house) return { ok: false, reason: 'Titik tidak dikenal.' };
  if (!ticket || ticket.type !== 'rtnet') {
    return { ok: false, reason: 'Tidak ada tiket pemasangan yang aktif.' };
  }
  if (ticket.payload.odpId !== odpId) {
    return { ok: false, reason: `Tiket ini untuk ${ticket.payload.odpId}, bukan ${odpId}.` };
  }
  if (house.installed) return { ok: false, reason: `${house.id} sudah berlangganan.` };
  if (!odp.fed) {
    return {
      ok: false,
      reason: `${odp.id} belum punya backbone. Bangun jalur dari ${odp.odcId ?? 'ODC'} dulu.`,
      needsBackbone: true,
    };
  }

  const meters = Math.hypot(house.x - odp.x, house.z - odp.z);
  const budget = linkBudget(meters);
  const cost = installCost(meters);

  if (meters > ODP_RADIUS) {
    return {
      ok: false,
      reason: `Jarak ${Math.round(meters)} m melewati jangkauan drop ${ODP_RADIUS} m.`,
      meters,
    };
  }
  if (odp.used >= odp.ports) {
    return { ok: false, reason: `Port ${odp.id} habis (${odp.ports}/${odp.ports}).`, meters };
  }
  if (!budget.ok) {
    return { ok: false, reason: `Redaman ${budget.ont.toFixed(1)} dBm di luar batas ONT.`, meters };
  }
  if (game.money < cost) {
    return { ok: false, reason: `Kas tidak cukup untuk material ${cost.toLocaleString('id-ID')}.`, meters };
  }

  game.money -= cost;
  game.money += INSTALL_FEE;
  game.today.expense += cost;
  game.today.income += INSTALL_FEE;
  house.installed = true;
  house.odpId = odp.id;
  odp.used += 1;
  game.subscribers += 1;
  game.stats.installed += 1;
  ticket.payload.installed += 1;

  const done = ticket.payload.installed >= ticket.payload.need;
  if (done) {
    complete(game, ticket.id, {
      reward: 380_000,
      sla: 2,
      reputation: 5,
      note: `${ticket.payload.installed} rumah tersambung`,
    });
  }

  pushEvent(game, {
    type: 'install',
    house,
    odp,
    meters,
    cost,
    fee: INSTALL_FEE,
    budget,
    ticketDone: done,
  });

  return { ok: true, meters, cost, budget, done };
}

export function dispatchTo(game, odpId) {
  const ticket = game.tickets.find(
    (t) => t.state === 'open' && t.type === 'noc' && t.payload.odpId === odpId,
  );
  if (!ticket) return { ok: false, reason: `Tidak ada alarm NOC aktif di ${odpId}.` };
  if (ticket.payload.dispatched) return { ok: false, reason: 'Teknisi sudah di jalan.' };
  ticket.payload.dispatched = true;
  pushEvent(game, { type: 'dispatch', ticket, odpId });
  return { ok: true, ticket };
}

export function resolveNoc(game, ticketId) {
  const ticket = game.tickets.find((t) => t.id === ticketId);
  if (!ticket || ticket.state !== 'open') return null;
  game.stats.fixed += 1;
  return complete(game, ticketId, {
    reward: 520_000,
    sla: 3,
    reputation: 4,
    note: 'Link pulih, pelanggan tersambung lagi',
  });
}

export function applyMitigation(game, ticketId, optionKey) {
  const ticket = game.tickets.find((t) => t.id === ticketId);
  if (!ticket || ticket.state !== 'open' || ticket.type !== 'soc') {
    return { ok: false, reason: 'Tidak ada insiden SOC aktif.' };
  }
  const play = SOC_PLAYBOOK[ticket.payload.attack];
  const correct = play.correct === optionKey;
  ticket.payload.attempts += 1;

  if (correct) {
    game.stats.mitigated += 1;
    complete(game, ticketId, {
      reward: play.reward,
      sla: 4,
      reputation: 6,
      note: 'Serangan ditahan',
    });
    pushEvent(game, { type: 'soc', ticket, correct: true, optionKey });
    return { ok: true, correct: true, play };
  }

  game.stats.wrong += 1;
  game.money -= 250_000;
  game.sla = clamp(game.sla - 6, 0, 100);
  game.reputation = clamp(game.reputation - 3, 0, 100);
  game.today.expense += 250_000;
  pushEvent(game, { type: 'soc', ticket, correct: false, optionKey });
  return { ok: false, correct: false, play };
}

function endDay(game) {
  const passive = game.subscribers * PASSIVE_PER_SUB;
  const opex = DAILY_OPEX;
  game.money += passive - opex;
  game.today.expense += opex;
  game.today.income += passive;
  game.history.push({
    day: game.day,
    ...game.today,
    subscribers: game.subscribers,
    sla: Math.round(game.sla),
  });
  pushEvent(game, {
    type: 'day',
    day: game.day,
    passive,
    opex,
    tickets: game.today.completed,
    subscribers: game.subscribers,
  });

  game.today = { income: 0, expense: 0, completed: 0 };
  game.day += 1;

  if (game.day > DAYS) {
    game.status = 'won';
    pushEvent(game, { type: 'end', status: 'won' });
    return;
  }

  game.dayTime = 0;
  game.nextSpawn = 6;
  game.sla = clamp(game.sla + 2, 0, 100);
  game.tickets = game.tickets.filter((t) => t.state === 'open');
  checkDefeat(game);
}

function checkDefeat(game) {
  if (game.status !== 'playing') return;
  let reason = null;
  if (game.sla < 55) reason = 'SLA jatuh di bawah 55%, kontrak diputus pelanggan.';
  else if (game.money < 0) reason = 'Kas habis. Perusahaan tidak bisa bayar sewa uplink.';
  if (reason) {
    game.status = 'lost';
    pushEvent(game, { type: 'end', status: 'lost', reason });
  }
}

export function stepGame(game, dt) {
  if (game.status !== 'playing' || game.paused) return;
  const delta = dt * game.speed;

  game.elapsed += delta;
  game.dayTime += delta;
  // Shift berjalan dari fajar 06:30 sampai malam 21:30 supaya pergantian
  // langit, matahari terbenam dan lampu malam ikut terlihat.
  game.clock = 6.5 * 60 + (game.dayTime / DAY_SECONDS) * 900;

  // Pekerjaan jalur/serve cabang yang selesai langsung aktif.
  for (const work of game.works) {
    if (game.elapsed < work.doneAt) continue;
    work.done = true;
    const odp = game.topology.nodes.get(work.odpId);
    if (odp) {
      if (work.kind === 'backbone') {
        odp.fed = true;
        odp.backbone = { from: work.from, mode: work.mode, meters: work.meters, points: work.points };
      } else {
        odp.extension = true;
        odp.ports += SERVER_EXTEND_PORTS;
      }
    }
    pushEvent(game, { type: work.kind === 'backbone' ? 'backbone' : 'extension', work, odp });
  }
  game.works = game.works.filter((work) => !work.done);

  for (const ticket of game.tickets) {
    if (ticket.state === 'open' && game.elapsed >= ticket.deadline) {
      const play = ticket.type === 'soc' ? SOC_PLAYBOOK[ticket.payload.attack] : null;
      fail(game, ticket.id, play ? `Serangan ${play.label} tidak tertangani.` : 'Tiket melewati tenggat.');
    }
  }

  game.tickets = game.tickets.filter(
    (t) => t.state === 'open' || (t.resolvedAt != null && game.elapsed - t.resolvedAt < 9),
  );

  game.nextSpawn -= delta;
  if (game.nextSpawn <= 0) {
    if (game.dayTime > 4 && openTickets(game).length < TICKET_LIMIT) {
      spawnTicket(game);
      game.nextSpawn = range(game.rng, 22, 36);
    } else {
      game.nextSpawn = 4;
    }
  }

  if (game.dayTime >= DAY_SECONDS) {
    endDay(game);
    return;
  }

  checkDefeat(game);
}

export function gradeOf(game) {
  const score = game.sla * 0.6 + Math.min(100, game.subscribers * 2) * 0.2 + game.reputation * 0.2;
  if (score >= 85) return 'A';
  if (score >= 72) return 'B';
  if (score >= 60) return 'C';
  return 'D';
}
