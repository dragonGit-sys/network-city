import { mulberry32, pick, range, intBetween } from '../util/rng.js';
import { linkBudget, installCost, INSTALL_FEE } from './network.js';
import { ODP_RADIUS, recomputeCoverage } from './topology.js';
import { clamp } from '../util/format.js';
import { createWeather, stepWeather, modifiers } from './weather.js';
import { completeWork, fiberToOdp, metersFromPop, stepBuilds, odpSignal } from './build.js';
import { TIER_WEIGHT, tierLosBias } from './signal.js';
import { isLive, alarmNodeId, feederCutFor, affectedOdps } from './dependency.js';
import { stepTutorial, practiceExpired, practiceWrongMitigation } from './tutorial.js';
import { rulesFor, levelOutcome } from './levels.js';
import { challengeOutcome, challengeMix, pickByMix } from './challenges.js';
import { createBilling, recordSubscriber, promiseOutcome, billDay, hashString, makeWishes, wishOf } from './citizens.js';
import { regionMods } from './regions.js';
import { gensetDaily, powerSummary } from './power.js';
import { createMarketing, stepMarketing, organicInterest } from './marketing.js';
import {
  createCrew,
  createFinance,
  setPreset,
  runPayroll,
  sweepCrew,
  freeCrew,
  claimCrew,
  releaseCrew,
  LEVEL_FACTOR,
  LEVEL_SUCCESS,
  SKILLS,
  DEFAULT_PRESET,
} from './crew.js';

export {
  placeNode,
  moveNode,
  cancelPlan,
  canDemolish,
  demolishNode,
  demolishPole,
  confirmNode,
  planInfo,
  cablePlan,
  startCable,
  upgradeFeeder,
  flipCableSide,
  moveCablePole,
  resetCableEdit,
  workFor,
  workProgress,
  networkStats,
  odcCapacity,
  ponUsed,
  metersFromPop,
  fiberToOdp,
  buildProgress,
  finishBuilds,
  BUILD_SECONDS,
} from './build.js';

export const DAYS = 7;
export const DAY_SECONDS = 240;
/** Modal awal cukup untuk satu ODC + feeder + beberapa tiang ODP. */
export const START_MONEY = 30_000_000;
export const TICKET_LIMIT = 3;
export const DAILY_OPEX = 1_000_000;
export const PASSIVE_PER_SUB = 45_000;
/** Radius area permintaan pasang di tiket RT/RW net. */
export const AREA_RADIUS = 110;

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

const TYPE_DEADLINE = { rtnet: 300, noc: 115, soc: 50 };

/**
 * @param {{level?:number|null, mode?:'campaign'|'free'|'challenge'}} [opts]
 *   level null = permainan klasik (7 hari, semua tiket, tanpa target): tes lama dan demo.
 */
export function createGame(topology, seed = 987654, { level = null, mode = 'campaign' } = {}) {
  const game = {
    level,
    mode,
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
    nextSpawn: 5,
    nextTicketId: 1000,
    outbox: [],
    stats: { installed: 0, fixed: 0, mitigated: 0, configured: 0, expired: 0, wrong: 0, galian: 0, dropMeters: 0, dropCost: 0, povRides: 0 },
    today: { income: 0, expense: 0, completed: 0 },
    history: [],
    works: [],
    builds: [], // id ODC/ODP yang sedang dibangun
    nextWorkId: 0,
    routeCache: new Map(),
    // Rute kabel yang diatur pemain sebelum ditarik: {targetId: {from, side, spots}}.
    cableEdits: {},
    // Tiket baru mulai masuk setelah ODC pertama mendapat feeder.
    network: { firstOdcReady: false },
    // Pemasaran/Humas: kluster tercover, pemicu permintaan, awareness (marketing.js).
    marketing: createMarketing(),
    // Lab konfigurasi (backend lokal). Tiket `config` hanya muncul bila lab siap.
    lab: { available: false, scenarios: [] },
    // Tutorial awal shift (lihat tutorial.js); null = tidak ada tutorial.
    tutorial: null,
    // Paket per pelanggan dan tunggakan yang menunggu keputusan (citizens.js).
    billing: createBilling(),
    // Penanda cerita data center (jumlah kunjungan, kasus yang sudah tampil).
    dc: { visits: 0, seen: {}, lastDay: null },
    // Wilayah data center (regions.js); terkunci setelah pemain memilih (sekali per kampanye).
    region: 'pusat',
    regionLocked: false,
    rng: mulberry32(seed),
    weather: createWeather(seed ^ 0x5eed),
    topology,
    housesById: new Map(topology.houses.map((h) => [h.id, h])),
    // Kru dan laporan gaji (crew.js). Bawaan Tim Seimbang; pemain memilih paket di awal kampanye.
    crew: createCrew(),
    finance: createFinance(),
  };
  setPreset(game, DEFAULT_PRESET);
  game.outbox = [];
  return game;
}

export function startGame(game) {
  game.status = 'playing';
  game.paused = false;
  game.nextSpawn = 4;
  pushEvent(game, { type: 'start' });
}

function pushEvent(game, event) {
  game.outbox.push(event);
}

/** Skenario dari backend lab; daftar kosong berarti lab tidak tersedia. */
export function setLabScenarios(game, scenarios) {
  game.lab.scenarios = Array.isArray(scenarios) ? scenarios : [];
  game.lab.available = game.lab.scenarios.length > 0;
}

/** Hadiah turun 15% per petunjuk yang dipakai, minimal 40%. */
export function configRewardFactor(hintsUsed = 0) {
  return clamp(1 - 0.15 * hintsUsed, 0.4, 1);
}

/** Pada hari ke-2 ke atas, satu dari tiga tiket (kira-kira) jadi tiket konfigurasi bila lab siap. */
export const CONFIG_CHANCE = 0.3;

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

/**
 * Jenis tiket dari satu roll. `nocBias` (dari cuaca) melebarkan pita NOC:
 * hujan/badai membuat kabel udara lebih sering bermasalah.
 */
export function pickTicketType(day, roll, nocBias = 0, rules = null) {
  const bias = clamp(nocBias, 0, 0.5);
  const socBias = clamp(rules?.socBias ?? 0, 0, 0.3); // wilayah: serangan lebih sering
  const d = rules?.nocLight ? 1 : day; // level awal: dominan RT/RW seperti hari pertama
  let type;
  if (d <= 1) type = roll < 0.66 - bias ? 'rtnet' : 'noc';
  else if (roll < 0.4 - bias * 0.6) type = 'rtnet';
  else if (roll < 0.74 + bias * 0.4 - socBias) type = 'noc';
  else type = 'soc';
  // Level yang belum membuka SOC menggantinya dengan gangguan NOC.
  if (type === 'soc' && rules && !rules.soc) type = 'noc';
  return type;
}

/** Peluang gejala putus total (LOS) dibanding latensi. */
export function losChance(losBias = 0) {
  return clamp(0.55 + losBias, 0, 0.95);
}

/** Penyebab latensi: redaman kabel dulu, baru perangkat. */
export function latencyCause(tier) {
  return tier === 'kritis' || tier === 'tipis' ? 'redaman' : 'perangkat';
}

function ticketType(game) {
  // Tantangan harian menentukan komposisi tiketnya sendiri (mis. banyak SOC).
  const mix = challengeMix(game);
  if (mix) return pickByMix(mix, game.rng());
  const mods = regionMods(game);
  return pickTicketType(
    game.day,
    game.rng(),
    modifiers(game.weather).nocBias + mods.noc,
    { ...rulesFor(game), socBias: mods.soc },
  );
}

/** Rumah yang sedang diminta oleh tiket terbuka (tidak boleh ditawarkan dua kali). */
function busyHouses(game) {
  const set = new Set();
  for (const t of game.tickets) {
    if (t.state === 'open' && t.type === 'rtnet') for (const id of t.payload.houseIds) set.add(id);
  }
  return set;
}

/**
 * Area permintaan pasang: sekumpulan rumah belum berlangganan di sekitar satu
 * titik. Diutamakan yang dekat ODC aktif (proyek bertahap dari pusat).
 */
export function pickDemandArea(game, rng = game.rng) {
  const t = game.topology;
  const busy = busyHouses(game);
  const hubs = [t.pop, ...t.odcs.filter((o) => o.fed)];
  const pool = t.houses.filter((h) => {
    if (h.installed || busy.has(h.id)) return false;
    const d = Math.min(...hubs.map((n) => Math.hypot(n.x - h.x, n.z - h.z)));
    return d < 520;
  });
  for (let attempt = 0; attempt < 24 && pool.length; attempt += 1) {
    const seed = pick(rng, pool);
    const near = t.housesNear(seed.x, seed.z, AREA_RADIUS).filter((h) => !h.installed && !busy.has(h.id));
    if (near.length < 4) continue;
    const cx = near.reduce((s, h) => s + h.x, 0) / near.length;
    const cz = near.reduce((s, h) => s + h.z, 0) / near.length;
    return { cx, cz, houses: near };
  }
  return null;
}

/** Peluang tiket NOC berubah jadi feeder putus saat jaringan sudah berantai. */
const FEEDER_CUT_CHANCE = 0.4;

function availableNocOdp(game) {
  const busy = new Set(game.tickets.filter((t) => t.state === 'open' && t.payload.odpId).map((t) => t.payload.odpId));
  const list = game.topology.odps.filter((odp) => odp.fed && odp.used > 0 && isLive(game, odp) && !busy.has(odp.id));
  if (!list.length) return null;
  // ODP bersinyal buruk lebih sering jadi sumber gangguan.
  const weights = list.map((odp) => TIER_WEIGHT[odpSignal(game, odp)?.tier ?? 'sehat'] ?? 1);
  const total = weights.reduce((sum, w) => sum + w, 0);
  let roll = game.rng() * total;
  for (let i = 0; i < list.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) return list[i];
  }
  return list[list.length - 1];
}

/**
 * Buat tiket. Tanpa opsi: jenis acak sesuai hari/cuaca. Opsi `type` memaksa
 * jenis (tutorial); `practice` menandai tiket latihan yang tidak pernah
 * memotong kas/SLA dan tidak dihitung batas antrean.
 * @param {{type?:string, practice?:boolean, area?:object, need?:number, odpId?:string,
 *   symptom?:'los'|'latency', attack?:string, nodeId?:string, deadline?:number}} [opts]
 */
export function spawnTicket(game, opts = {}) {
  const practice = Boolean(opts.practice);
  if (!practice && openTickets(game).length >= TICKET_LIMIT) return null;
  const rng = game.rng;
  const rules = rulesFor(game);
  let type = opts.type ?? ticketType(game);
  if (!opts.type && rules.config && game.lab.available && game.day >= 2 && !game.tickets.some((t) => t.state === 'open' && t.type === 'config')) {
    if (rng() < CONFIG_CHANCE) type = 'config';
  }
  // NOC butuh ODP yang sudah punya pelanggan; kalau belum ada, warga minta pasang dulu.
  const nocOdp = type === 'noc' ? (opts.odpId ? game.topology.nodes.get(opts.odpId) : availableNocOdp(game)) : null;
  if (type === 'noc' && !nocOdp) {
    if (opts.type) return null;
    type = 'rtnet';
  }
  // Feeder putus hanya muncul kalau ODC punya cabang ODP berpelanggan. Roll
  // tambahan tidak dipakai di jaringan tanpa rantai supaya urutan acak lama sama.
  const feederTarget = type === 'noc' && !opts.type && nocOdp ? feederCutFor(game, nocOdp) : null;
  const feederCut = feederTarget && rng() < FEEDER_CUT_CHANCE ? feederTarget : null;
  const id = `T-${(game.nextTicketId += 1)}`;
  const deadlineFor = (fallback) => game.elapsed + (opts.deadline ?? Math.round(fallback * rules.deadlineMul));
  let ticket = null;

  if (type === 'rtnet') {
    const area = opts.area ?? pickDemandArea(game);
    if (!area) return null;
    const baseNeed = opts.need ?? 2 + (rng() < 0.5 ? 1 : 0) + (game.day >= 3 && rng() < 0.4 ? 1 : 0);
    const need = Math.min(area.houses.length, baseNeed + (area.extraNeed ?? 0));
    ticket = {
      id,
      type,
      title: `${practice ? 'Latihan · ' : ''}Pasang baru RT ${intBetween(rng, 1, 12)}/RW ${intBetween(rng, 1, 9)}`,
      summary: `${area.houses.length} rumah di area ini minta internet. Pasang tiang ODP yang menjangkau mereka, sambungkan distribusi dari ODC, lalu tarik drop ke ${need} rumah.`,
      targetId: 'Area',
      deadline: deadlineFor(TYPE_DEADLINE.rtnet),
      payload: {
        cx: area.cx,
        cz: area.cz,
        radius: AREA_RADIUS,
        houseIds: area.houses.map((h) => h.id),
        need,
        installed: 0,
        // Tiap rumah punya kemauan dan paket sendiri (citizens.js); rumah yang menolak bisa dibujuk.
        wishes: makeWishes(id, area.houses.map((h) => h.id), need, {
          fast: regionMods(game).fast,
          practice,
          interest: area.interest ?? organicInterest(game),
          channel: area.channel ?? null,
        }),
      },
    };
  } else if (type === 'noc') {
    if (feederCut) {
      const odps = affectedOdps(game, feederCut.id);
      ticket = {
        id,
        type: 'feeder',
        title: `${practice ? 'Latihan · ' : ''}Feeder ${feederCut.id} putus`,
        summary: `Kabel feeder dari ${feederCut.feeder.from} ke ${feederCut.id} putus. ${odps.length} ODP dan ${odps.reduce((sum, o) => sum + o.used, 0)} pelanggan ikut padam.`,
        targetId: feederCut.id,
        deadline: deadlineFor(TYPE_DEADLINE.noc),
        payload: {
          odcId: feederCut.id,
          odpId: null,
          odpIds: odps.map((o) => o.id),
          houseCount: odps.reduce((sum, o) => sum + o.used, 0),
          symptom: 'los',
          cause: 'feeder',
          tier: 'mati',
          diagnosed: false,
          dispatched: false,
        },
      };
    } else {
      const odp = nocOdp;
      const tier = odpSignal(game, odp)?.tier ?? 'sehat';
      const symptom =
        opts.symptom ??
        (rng() < losChance(modifiers(game.weather).losBias + tierLosBias(tier)) ? 'los' : 'latency');
      const cause = symptom === 'latency' ? latencyCause(tier) : 'perangkat';
      ticket = {
        id,
        type,
        title: `${practice ? 'Latihan · ' : ''}${symptom === 'los' ? `${odp.id} link down` : `${odp.id} latensi tinggi`}`,
        summary:
          symptom === 'los'
            ? 'ONU hilang dari topologi. Alarm merah di ODP.'
            : 'Paket retransmisi naik, pelanggan mengeluh lag.',
        targetId: odp.id,
        deadline: deadlineFor(TYPE_DEADLINE.noc),
        payload: { odpId: odp.id, symptom, tier, cause, diagnosed: false, dispatched: false },
      };
    }
  } else if (type === 'config') {
    const scenario = pick(rng, game.lab.scenarios);
    ticket = {
      id,
      type,
      title: scenario.title,
      summary: scenario.story,
      targetId: 'Lab',
      deadline: game.elapsed + scenario.deadline,
      payload: {
        scenarioId: scenario.id,
        objectives: scenario.objectives,
        reward: scenario.reward,
        penalty: scenario.penalty,
        hintCount: scenario.hintCount,
        hintsUsed: 0,
        attempts: 0,
        fraction: 0,
        started: false,
      },
    };
  } else {
    const attack = opts.attack ?? pick(rng, Object.keys(SOC_PLAYBOOK));
    const fedOdcs = game.topology.odcs.filter((o) => o.fed);
    const node = opts.nodeId
      ? game.topology.nodes.get(opts.nodeId) ?? game.topology.pop
      : rng() < 0.65 || !fedOdcs.length ? game.topology.pop : pick(rng, fedOdcs);
    const play = SOC_PLAYBOOK[attack];
    ticket = {
      id,
      type,
      title: `${practice ? 'Latihan · ' : ''}${play.label} di ${node.id}`,
      summary: play.intel,
      targetId: node.id,
      deadline: deadlineFor(TYPE_DEADLINE.soc),
      payload: { nodeId: node.id, attack, attempts: 0 },
    };
  }

  if (practice) ticket.practice = true;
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
  const config = ticket.type === 'config' ? ticket.payload.penalty : null;
  const penalty = config ? config.sla : ticket.type === 'soc' ? 10 : ticket.type === 'noc' ? 9 : 7;
  const fine = config ? config.money : 150_000;
  game.sla = clamp(game.sla - penalty, 0, 100);
  game.reputation = clamp(game.reputation - 5, 0, 100);
  game.money -= fine;
  game.today.expense += fine;
  game.stats.expired += 1;
  if (game.activeId === id) game.activeId = null;
  pushEvent(game, { type: 'expired', ticket, reason, penalty });
  if (ticket.type === 'noc' && !ticket.practice) churnOnOutage(game, ticket);
  return ticket;
}

/** Peluang tiap pelanggan di ODP bermasalah berhenti langganan saat gangguannya dibiarkan sampai gagal. */
const CHURN_CHANCE = 0.5;
const CHURN_REPUTATION = 2;

/**
 * Tahap 3 keluhan: gangguan NOC dibiarkan sampai tiketnya gagal, sebagian pelanggan di ODP itu berhenti
 * (minimal satu bila ada pelanggan). Rumahnya kembali jadi calon pelanggan, tagihannya hilang.
 */
function churnOnOutage(game, ticket) {
  const odp = game.topology.nodes.get(ticket.payload.odpId);
  if (!odp) return;
  const customers = game.topology.houses.filter((h) => h.installed && h.odpId === odp.id);
  if (!customers.length) return;
  let leaving = customers.filter((h) => hashString(`${ticket.id}:${h.id}:pergi`) / 4294967296 < CHURN_CHANCE);
  if (!leaving.length) leaving = [customers[0]];
  for (const house of leaving) {
    house.installed = false;
    delete game.billing?.plans?.[house.id];
    odp.used = Math.max(0, odp.used - 1);
  }
  game.subscribers = Math.max(0, game.subscribers - leaving.length);
  game.reputation = clamp(game.reputation - CHURN_REPUTATION * leaving.length, 0, 100);
  recomputeCoverage(game.topology);
  pushEvent(game, { type: 'churn', ticket, odpId: odp.id, houses: leaving });
}

/** Tiket pasang baru yang meminta rumah ini (utamakan tiket aktif). */
export function ticketForHouse(game, houseId) {
  const open = game.tickets.filter((t) => t.state === 'open' && t.type === 'rtnet' && t.payload.houseIds.includes(houseId));
  return open.find((t) => t.id === game.activeId) ?? open[0] ?? null;
}

/** Hitungan drop untuk rumah: meter, anggaran daya OLT→ONT, biaya, ODP-nya. */
export function dropPreview(game, house) {
  const odp = house?.odpId ? game.topology.nodes.get(house.odpId) : null;
  if (!odp) return null;
  const meters = Math.hypot(house.x - odp.x, house.z - odp.z);
  const fiber = fiberToOdp(game, odp);
  return { odp, meters, budget: linkBudget({ ...fiber, drop: meters }), cost: installCost(meters), houseId: house.id };
}

export function installHouse(game, houseId) {
  const house = game.housesById.get(houseId);
  if (!house) return { ok: false, reason: 'Rumah tidak dikenal.' };
  if (house.installed) return { ok: false, reason: `${house.id} sudah berlangganan.` };
  const ticket = ticketForHouse(game, houseId);
  if (!ticket) return { ok: false, reason: 'Rumah ini tidak sedang minta pasang. Lihat area di tiket RT/RW net.' };
  if (!wishOf(ticket, houseId).wants) {
    return {
      ok: false,
      declined: true,
      ticketId: ticket.id,
      reason: `${house.id} belum mau berlangganan. Bujuk dengan promo pasang gratis, atau pilih rumah lain.`,
    };
  }
  const odp = house.odpId ? game.topology.nodes.get(house.odpId) : null;
  if (!odp) return { ok: false, reason: `Belum ada tiang ODP dalam ${ODP_RADIUS} m dari ${house.id}. Pasang tiang ODP dulu.`, needsOdp: true };
  if (odp.status === 'plan') return { ok: false, reason: `${odp.id} masih rencana. Klik "Pasang tiang" dulu.` };
  if (odp.status === 'building') return { ok: false, reason: `${odp.id} masih dibangun. Tunggu tiangnya berdiri.` };
  if (!odp.fed) {
    return { ok: false, reason: `${odp.id} belum dapat kabel distribusi dari ODC.`, needsBackbone: true };
  }
  if (!isLive(game, odp)) {
    return {
      ok: false,
      reason: `Uplink ${odp.id} padam: feeder ODC di atasnya putus. Pulihkan feeder dulu sebelum pasang baru.`,
      needsFeeder: true,
    };
  }

  const preview = dropPreview(game, house);
  const { meters, budget, cost } = preview;
  if (odp.used >= odp.ports) {
    return { ok: false, reason: `Port ${odp.id} habis (${odp.ports}/${odp.ports}). Pasang tiang ODP baru di dekatnya.`, meters };
  }
  if (!budget.ok) {
    return { ok: false, reason: `Redaman ${budget.ont.toFixed(1)} dBm di luar batas ONT (−27 dBm).`, meters };
  }
  if (game.money < cost) {
    return { ok: false, reason: `Kas tidak cukup untuk material ${cost.toLocaleString('id-ID')}.`, meters };
  }

  game.money -= cost;
  game.money += INSTALL_FEE;
  game.today.expense += cost;
  game.today.income += INSTALL_FEE;
  house.installed = true;
  odp.used += 1;
  game.subscribers += 1;
  game.stats.installed += 1;
  game.stats.dropMeters += meters;
  game.stats.dropCost += cost;
  ticket.payload.installed += 1;
  recordSubscriber(game, house, ticket);

  const done = ticket.payload.installed >= ticket.payload.need;
  if (done) {
    // Janji jadwal ke warga: ditepati menaikkan hadiah, meleset menurunkan reputasi.
    const promise = promiseOutcome(game, ticket);
    const note =
      promise.met === true ? ' · janji jadwal ditepati' : promise.met === false ? ' · janji jadwal meleset' : '';
    complete(game, ticket.id, {
      reward: Math.round((380_000 + ticket.payload.need * 120_000) * promise.mul),
      sla: 2,
      reputation: 5 + promise.rep,
      note: `${ticket.payload.installed} rumah tersambung${note}`,
    });
  }

  pushEvent(game, { type: 'install', house, odp, meters, cost, fee: INSTALL_FEE, budget, ticketDone: done });
  return { ok: true, meters, cost, budget, done };
}

export function dispatchTo(game, nodeId) {
  const ticket = game.tickets.find(
    (t) =>
      t.state === 'open' &&
      ((t.type === 'noc' && t.payload.odpId === nodeId) || (t.type === 'feeder' && t.payload.odcId === nodeId)),
  );
  if (!ticket) return { ok: false, reason: `Tidak ada alarm NOC aktif di ${nodeId}.` };
  if (ticket.payload.dispatched) return { ok: false, reason: 'Teknisi sudah di jalan.' };
  ticket.payload.dispatched = true;
  pushEvent(game, { type: 'dispatch', ticket, odpId: nodeId });
  return { ok: true, ticket };
}

export function resolveNoc(game, ticketId) {
  const ticket = game.tickets.find((t) => t.id === ticketId);
  if (!ticket || ticket.state !== 'open') return null;
  game.stats.fixed += 1;
  if (ticket.type === 'feeder') {
    const odps = affectedOdps(game, ticket.payload.odcId);
    return complete(game, ticketId, {
      reward: 520_000 + 140_000 * odps.length,
      sla: 5,
      reputation: 6,
      note: `Feeder ${ticket.payload.odcId} dipulihkan, ${odps.length} ODP menyala lagi`,
    });
  }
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

  if (ticket.practice) {
    // Latihan: tidak ada potongan, pemain melihat angka yang seharusnya hilang lalu mencoba lagi.
    practiceWrongMitigation(game, ticket, optionKey);
    pushEvent(game, { type: 'soc', ticket, correct: false, optionKey, practice: true });
    return { ok: false, correct: false, play, practice: true };
  }
  game.stats.wrong += 1;
  game.money -= 250_000;
  game.sla = clamp(game.sla - 6, 0, 100);
  game.reputation = clamp(game.reputation - 3, 0, 100);
  game.today.expense += 250_000;
  pushEvent(game, { type: 'soc', ticket, correct: false, optionKey });
  return { ok: false, correct: false, play };
}

function openConfigTicket(game, scenarioId) {
  return (
    game.tickets.find((t) => t.state === 'open' && t.type === 'config' && t.payload.scenarioId === scenarioId) ?? null
  );
}

/** Pemain memulai skenario di lab: tiket yang cocok ditandai sudah dikerjakan. */
export function markConfigStarted(game, scenarioId) {
  const ticket = openConfigTicket(game, scenarioId);
  if (!ticket) return null;
  ticket.payload.started = true;
  ticket.payload.attempts = 0;
  ticket.payload.hintsUsed = 0;
  ticket.payload.fraction = 0;
  return ticket;
}

export function noteConfigHint(game, scenarioId, hintsUsed) {
  const ticket = openConfigTicket(game, scenarioId);
  if (ticket) ticket.payload.hintsUsed = hintsUsed;
  return ticket;
}

/**
 * Hasil `lab submit`. Lulus menutup tiket dengan hadiah (dikurangi petunjuk);
 * gagal hanya mencatat percobaan, pemain boleh memperbaiki sampai tenggat.
 * @param {{scenarioId:string, passed:boolean, fraction:number, hintsUsed?:number, attempts?:number}} result
 */
export function applyConfigResult(game, result) {
  const ticket = openConfigTicket(game, result.scenarioId);
  if (!ticket) return { ok: false, reason: 'Tidak ada tiket konfigurasi aktif untuk skenario ini.' };
  const p = ticket.payload;
  p.attempts = result.attempts ?? p.attempts + 1;
  p.hintsUsed = result.hintsUsed ?? p.hintsUsed;
  p.fraction = result.fraction;
  if (result.results) p.results = result.results.map((r) => ({ id: r.id, ok: r.ok }));

  if (!result.passed) {
    pushEvent(game, { type: 'config', ticket, passed: false, fraction: result.fraction });
    return { ok: true, passed: false };
  }
  const factor = configRewardFactor(p.hintsUsed);
  const reward = Math.round((p.reward.money * factor) / 1000) * 1000;
  game.stats.configured += 1;
  complete(game, ticket.id, {
    reward,
    sla: p.reward.sla,
    reputation: 5,
    note: p.hintsUsed ? `Konfigurasi benar, ${p.hintsUsed} petunjuk dipakai` : 'Konfigurasi benar tanpa petunjuk',
  });
  pushEvent(game, { type: 'config', ticket, passed: true, fraction: 1, reward });
  return { ok: true, passed: true, reward };
}

// ------------------------------------------------------------------ delegasi ke kru

const TICKET_SKILL = { noc: 'noc', feeder: 'noc', soc: 'security', config: 'engineer' };
/** Lama kerja dasar (detik game) sebelum dikali faktor level kru. NOC ditambah waktu jalan van. */
const DELEGATE_BASE = { noc: 15, feeder: 18, soc: 12, config: 40 };
/** Hadiah tiket konfigurasi yang diselesaikan kru (tanpa lab, jadi sedikit lebih kecil). */
const DELEGATE_CONFIG_REWARD = 0.8;
const VAN_SPEED = 26;

/** Perkiraan waktu jalan van dari data center ke node tiket (garis lurus x 1,4 untuk belokan jalan). */
function travelSeconds(game, ticket) {
  const node = game.topology.nodes.get(alarmNodeId(ticket));
  if (!node) return 10;
  const d = Math.hypot(node.x - game.topology.pop.x, node.z - game.topology.pop.z) * 1.4;
  return Math.max(8, Math.round(d / (VAN_SPEED * modifiers(game.weather).vanSpeedMul)));
}

/**
 * Pratinjau penyerahan tiket ke kru: kru yang akan bertugas, lama, peluang sukses.
 * @returns {{ok:boolean, reason?:string, member?:object, seconds?:number, travel?:number, work?:number, success?:number, late?:boolean}}
 */
export function delegationInfo(game, ticketId) {
  const ticket = game.tickets.find((t) => t.id === ticketId);
  if (!ticket || ticket.state !== 'open') return { ok: false, reason: 'Tiket tidak aktif.' };
  const skill = TICKET_SKILL[ticket.type];
  if (!skill) return { ok: false, reason: 'Tiket ini kamu tangani sendiri.' };
  if (game.tutorial?.active || ticket.practice) return { ok: false, reason: 'Latihan tutorial dikerjakan sendiri.' };
  if (ticket.payload.delegate) return { ok: false, reason: 'Sudah diserahkan ke kru.' };
  if (ticket.type === 'noc' && ticket.payload.dispatched) return { ok: false, reason: 'Teknisi sudah di jalan.' };
  if (ticket.type === 'feeder' && ticket.payload.dispatched) return { ok: false, reason: 'Teknisi sudah di jalan.' };
  const member = freeCrew(game, skill)[0];
  if (!member) return { ok: false, reason: `Belum ada ${SKILLS[skill].label} yang bebas.`, skill };
  const field = ticket.type === 'noc' || ticket.type === 'feeder';
  const travel = field ? travelSeconds(game, ticket) : 0;
  const work = Math.max(3, Math.round(DELEGATE_BASE[ticket.type] * LEVEL_FACTOR[member.level]));
  const success = field ? 1 : LEVEL_SUCCESS[member.level];
  const seconds = travel + work;
  return { ok: true, member, skill, travel, work, seconds, success, late: game.elapsed + seconds >= ticket.deadline };
}

export function delegateTicket(game, ticketId) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const info = delegationInfo(game, ticketId);
  if (!info.ok) return info;
  const ticket = game.tickets.find((t) => t.id === ticketId);
  const doneAt = game.elapsed + info.seconds;
  ticket.payload.delegate = {
    memberId: info.member.id,
    startAt: game.elapsed,
    travelUntil: game.elapsed + info.travel,
    doneAt,
    success: info.success,
  };
  if (ticket.type === 'noc' || ticket.type === 'feeder') ticket.payload.dispatched = true; // pemain tidak bisa mengirim van kedua
  claimCrew(game, info.skill, { kind: 'tiket', ref: ticket.id, label: `Menangani ${ticket.targetId}`, doneAt });
  pushEvent(game, { type: 'delegated', ticket, member: info.member, travel: info.travel, work: info.work });
  return { ok: true, ...info };
}

function delegateFailed(game, ticket, member, why) {
  ticket.payload.delegate = null;
  ticket.payload.attempts = (ticket.payload.attempts ?? 0) + 1;
  pushEvent(game, { type: 'delegation-failed', ticket, member, why });
}

function finishDelegation(game, ticket) {
  const d = ticket.payload.delegate;
  const member = game.crew.members.find((m) => m.id === d.memberId) ?? null;
  releaseCrew(game, ticket.id);
  ticket.payload.delegate = null;
  const roll = (hashString(`${ticket.id}:${d.memberId}:${ticket.payload.attempts ?? 0}`) % 1000) / 1000;
  const ok = roll < d.success;

  if (ticket.type === 'noc' || ticket.type === 'feeder') {
    resolveNoc(game, ticket.id);
    return;
  }
  if (ticket.type === 'soc') {
    if (ok) {
      applyMitigation(game, ticket.id, SOC_PLAYBOOK[ticket.payload.attack].correct);
    } else {
      // Kru salah memilih playbook: sama seperti salah mitigasi, tiket tetap terbuka.
      ticket.payload.attempts = (ticket.payload.attempts ?? 0) + 1;
      game.stats.wrong += 1;
      game.money -= 250_000;
      game.today.expense += 250_000;
      game.sla = clamp(game.sla - 6, 0, 100);
      game.reputation = clamp(game.reputation - 3, 0, 100);
      pushEvent(game, { type: 'delegation-failed', ticket, member, why: 'soc' });
    }
    return;
  }
  // Konfigurasi: berhasil menutup tiket dengan hadiah lebih kecil; gagal hanya memakan waktu.
  if (ok) {
    const p = ticket.payload;
    const reward = Math.round((p.reward.money * DELEGATE_CONFIG_REWARD) / 1000) * 1000;
    game.stats.configured += 1;
    complete(game, ticket.id, { reward, sla: p.reward.sla, reputation: 5, note: `Dikerjakan ${member?.name ?? 'kru'} tanpa lab` });
  } else {
    delegateFailed(game, ticket, member, 'config');
  }
}

/** Selesaikan penyerahan yang waktunya habis; bebaskan kru bila tiketnya sudah ditutup (mis. kedaluwarsa). */
export function stepDelegations(game) {
  for (const ticket of game.tickets) {
    if (ticket.state === 'open' && ticket.payload?.delegate && game.elapsed >= ticket.payload.delegate.doneAt) {
      finishDelegation(game, ticket);
    }
  }
  for (const m of game.crew.members) {
    if (m.busy?.kind !== 'tiket') continue;
    const ticket = game.tickets.find((t) => t.id === m.busy.ref);
    if (!ticket || ticket.state !== 'open') releaseCrew(game, m.busy.ref);
  }
}

/** Kualitas layanan tiap pelanggan terpasang: ODP mati = putus, selain itu tingkat redaman. */
function serviceTiers(game) {
  const tiers = new Map();
  for (const house of game.topology.houses) {
    if (!house.installed) continue;
    const odp = game.topology.nodes.get(house.odpId);
    if (!odp) continue;
    tiers.set(house.id, isLive(game, odp) ? (odpSignal(game, odp)?.tier ?? 'sehat') : 'mati');
  }
  return tiers;
}

function endDay(game) {
  // Tagihan pelanggan per paket; yang telat bayar menunggu keputusan pemain.
  const bill = billDay(game, serviceTiers(game));
  const passive = bill.paid + bill.carried;
  const opex = DAILY_OPEX + gensetDaily(game);
  game.money += passive - opex;
  game.today.expense += opex;
  // Gaji kru rekrutan menumpuk tiap hari dan dibayar saat gajian (tidak berlaku di tantangan satu hari).
  if (game.mode !== 'challenge') runPayroll(game);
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
    genset: gensetDaily(game),
    power: powerSummary(game),
    tickets: game.today.completed,
    subscribers: game.subscribers,
    bill,
  });

  // Tantangan harian: satu hari game. Dinilai sebelum hitungan hari direset, lalu berhenti.
  if (game.mode === 'challenge' && game.challenge) {
    game.billing.pending = null;
    const outcome = challengeOutcome(game);
    game.status = outcome.passed ? 'won' : 'lost';
    pushEvent(game, { type: 'challenge-end', ...outcome });
    return;
  }

  game.today = { income: 0, expense: 0, completed: 0 };
  game.day += 1;

  const rules = rulesFor(game);
  if (game.day > rules.days) {
    game.billing.pending = null; // kontrak selesai, tidak ada keputusan tersisa
    if (game.level == null) {
      game.status = 'won';
      pushEvent(game, { type: 'end', status: 'won' });
      return;
    }
    // Level kampanye selesai: tampilkan hari terakhir, bintang dihitung dari kondisi akhir.
    game.day = rules.days;
    const outcome = levelOutcome(game);
    game.status = outcome.status === 'won' ? 'won' : 'lost';
    pushEvent(game, { type: 'level-end', ...outcome });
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
    if (game.level == null) {
      pushEvent(game, { type: 'end', status: 'lost', reason });
      return;
    }
    if (game.mode === 'challenge' && game.challenge) {
      // Kalah di tengah tantangan: bintang 0, tetapi kartu hasil tetap butuh judul dan syaratnya.
      const out = challengeOutcome(game);
      pushEvent(game, {
        type: 'challenge-end',
        ...out,
        status: 'failed',
        passed: false,
        stars: 0,
        reason,
        lines: out.lines.map((l) => ({ ...l, ok: false })),
      });
      return;
    }
    const type = game.mode === 'free' ? 'free-end' : game.mode === 'challenge' ? 'challenge-end' : 'level-end';
    pushEvent(game, {
      type,
      status: 'failed',
      passed: false,
      level: game.level,
      stars: 0,
      reason,
      day: game.day,
      subscribers: game.subscribers,
      money: game.money,
      sla: Math.round(game.sla),
    });
  }
}

export function stepGame(game, dt) {
  if (game.status !== 'playing' || game.paused) return;
  const delta = dt * game.speed;

  // Tutorial: bangunan dan kabel tetap jalan, tetapi jam, hari dan cuaca ditahan.
  const tutorial = Boolean(game.tutorial?.active);
  game.elapsed += delta;
  if (!tutorial) {
    game.dayTime += delta;
    // Shift berjalan dari fajar 06:30 sampai malam 21:30 supaya pergantian
    // langit, matahari terbenam dan lampu malam ikut terlihat.
    game.clock = 6.5 * 60 + (game.dayTime / DAY_SECONDS) * 900;
    game.weather.wetBias = rulesFor(game).wetBias + regionMods(game).wet;
    if (stepWeather(game.weather, delta)) pushEvent(game, { type: 'weather', kind: game.weather.kind });
  }

  stepBuilds(game);
  stepDelegations(game);
  sweepCrew(game);

  // Pekerjaan kabel yang selesai langsung aktif.
  const finished = game.works.filter((work) => game.elapsed >= work.doneAt);
  if (finished.length) {
    game.works = game.works.filter((work) => game.elapsed < work.doneAt);
    for (const work of finished) completeWork(game, work);
    // ODC pertama baru aktif: tiket pertama langsung datang.
    if (game.network.firstOdcReady && !game.tickets.length) game.nextSpawn = Math.min(game.nextSpawn, 3);
  }

  for (const ticket of game.tickets) {
    if (ticket.state === 'open' && game.elapsed >= ticket.deadline) {
      if (ticket.practice) {
        practiceExpired(game, ticket);
        continue;
      }
      const play = ticket.type === 'soc' ? SOC_PLAYBOOK[ticket.payload.attack] : null;
      fail(
        game,
        ticket.id,
        play
          ? `Serangan ${play.label} tidak tertangani.`
          : ticket.type === 'config'
            ? 'Konfigurasi tidak selesai sebelum tenggat.'
            : 'Tiket melewati tenggat.',
      );
    }
  }

  game.tickets = game.tickets.filter(
    (t) => t.state === 'open' || (t.resolvedAt != null && game.elapsed - t.resolvedAt < 9),
  );

  if (tutorial) {
    stepMarketing(game, delta);
    stepTutorial(game);
    return; // tanpa tiket acak, pergantian hari, atau kalah selama tutorial
  }

  game.nextSpawn -= delta;
  stepMarketing(game, delta);
  if (game.marketing?.pendingArea) {
    const area = game.marketing.pendingArea;
    game.marketing.pendingArea = null;
    const wanted = new Set(area.houseIds);
    const houses = game.topology.houses.filter((h) => wanted.has(h.id) && !h.installed);
    if (openTickets(game).length < TICKET_LIMIT && houses.length >= 4) {
      spawnTicket(game, {
        type: 'rtnet',
        area: {
          cx: area.cx,
          cz: area.cz,
          houses,
          interest: area.interest,
          extraNeed: area.extraNeed ?? 0,
          channel: area.channel ?? null,
        },
      });
      game.nextSpawn = Math.max(game.nextSpawn, 12);
    }
  }
  if (game.nextSpawn <= 0) {
    if (game.network.firstOdcReady && openTickets(game).length < TICKET_LIMIT) {
      spawnTicket(game);
      game.nextSpawn = range(game.rng, 26, 40) * rulesFor(game).spawnMul * regionMods(game).spawn;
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
