/**
 * Pembangunan jaringan oleh pemain: ODC, tiang ODP, tiang biasa, feeder dan
 * kabel distribusi. Modul murni (tanpa Three/DOM); semua perubahan lewat state
 * `game` dan event di `game.outbox`.
 *
 * Alur: data center (sudah ada) → pasang ODC → tarik feeder dari data center
 * → pasang tiang ODP (bisa digeser selama masih rencana) → tarik distribusi
 * dari ODC terdekat → drop ke rumah.
 */
import { findPath, pathToPoints } from '../sim/pathfind.js';
import { regionMods } from './regions.js';
import { workFactor, claimCrew, releaseCrew } from './crew.js';
import { snapToRoad, recomputeCoverage, reachAt } from './topology.js';
import { signalBreakdown } from './signal.js';
import { FOOTPRINT, pathMeters } from './siting.js';
import { cableCenterline, offsetCenterline } from './cable-graph.js';
import { TOWER_COST, TOWER_SECONDS, TOWER_RADIUS, TOWER_REFUND_RATE, TOWER_SPAN_RADIUS, builtTowers } from './power.js';
import {
  OLT_PON_PORTS,
  FEEDER_CORES,
  DIST_CORES,
  ODC_SPLIT,
  ODC_MAX_SPLITTERS,
  ODP_SPLIT,
  ODC_COST,
  SPLITTER_MODULE_COST,
  ODP_COST,
  POLE_COST,
  POLE_SPACING,
  POLE_REUSE_RADIUS,
  POLE_SHARE_RADIUS,
  POLE_MAX_SPAN,
  cableCost,
  cableSeconds,
  FEEDER_CORE_OPTIONS,
  FEEDER_CORE_PRICE,
  SIGNAL_DEAD,
} from './network.js';

export const NODE_COST = { odc: ODC_COST, odp: ODP_COST, pole: POLE_COST, tower: TOWER_COST };

/** Harga tiang baru di wilayah ini (Pusat sempit dan Selatan jauh lebih mahal). */
export const poleCost = (game) => Math.round(POLE_COST * regionMods(game).pole);
/** Waktu bangun (detik game) setelah dibayar: kabinet dicor/dipasang, tiang ditegakkan. */
export const BUILD_SECONDS = { odc: 14, odp: 9, tower: TOWER_SECONDS };
const MODE_NAME = { udara: 'kabel udara', galian: 'galian' };

function pushEvent(game, event) {
  game.outbox.push(event);
}

function spend(game, amount) {
  game.money -= amount;
  game.today.expense += amount;
}

const rupiahText = (n) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;

// ---------------------------------------------------------------- rute

/**
 * Jalur kabel dari titik `from` menyusuri bahu jalan sampai `to`.
 * Garis tengah jalan dari A* digeser ke tepi aspal (sisi tempat `from`
 * berdiri), jadi kabel tidak melintas di tengah jalan atau menembus gedung.
 *
 * Dengan graf kabel (`topology.cableGraph`) ujung rute masuk ke ruas jalan
 * terdekat dan simpang yang hilang di data OSM sudah diperbaiki; tanpa graf
 * itu (topologi lama) dipakai graf kendaraan lewat `fromNodeId`/`toNodeId`.
 */
export function roadsideRoute(topology, from, fromNodeId, to, toNodeId, opts = {}) {
  if (topology.cableGraph) return cableRoute(topology, from, to, opts);
  const graph = topology.graph;
  const ids = findPath(graph, fromNodeId, toNodeId);
  if (!ids) return null;
  const center = ids.length >= 2 ? pathToPoints(graph, ids) : [];
  let side = 1;
  if (center.length >= 2) {
    const a = center[0];
    const b = center[1];
    const cross = (b.x - a.x) * (from.z - a.z) - (b.z - a.z) * (from.x - a.x);
    side = cross >= 0 ? 1 : -1;
  }
  const shoulder = center.length >= 2 && topology.site ? topology.site.offsetPath(center, side, 1.6) : center;
  const raw = [{ x: from.x, z: from.z }, ...shoulder, { x: to.x, z: to.z }];
  const points = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z) > 0.8);
  let meters = 0;
  for (let i = 1; i < points.length; i += 1) {
    meters += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return { meters: Math.round(meters), points, side };
}

/** Sisi jalan (+1/−1) tempat titik `p` berada terhadap ruas a→b. */
function sideOf(a, b, p) {
  return (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) >= 0 ? 1 : -1;
}

/** Garis a→b melintasi aspal kendaraan (dicek tiap 1,5 m). */
export function crossesRoad(site, a, b) {
  if (!site) return false;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.ceil(len / 1.5);
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    if (site.roadClearance(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 20) < -0.3) return true;
  }
  return false;
}

/** Titik jalur bahu yang jatuh di aspal (jalur seberang jalan dua arah, simpang) atau gedung. */
function badShoulder(site, points) {
  if (!site) return 0;
  let bad = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 5));
    for (let s = 0; s < steps; s += 1) {
      const x = a.x + ((b.x - a.x) * s) / steps;
      const z = a.z + ((b.z - a.z) * s) / steps;
      if (site.roadClearance(x, z, 20) < 0.2 || site.inBuilding(x, z, 0)) bad += 1;
    }
  }
  return bad;
}

/**
 * Rute kabel lewat graf kabel. `side` memaksa bahu jalan (+1 kiri arah rute,
 * −1 kanan); tanpa itu dipilih bahu yang paling sedikit menabrak aspal jalan
 * lain atau gedung, seri = bahu tempat sumber berdiri (tidak perlu menyeberang).
 */
function cableRoute(t, from, to, { side: forced = null } = {}) {
  const cg = t.cableGraph;
  const c = cableCenterline(cg, from, to);
  if (!c) return null;
  const [a, b] = c.center;
  const home = sideOf(a, b, from);
  const build = (side) => {
    const raw = [{ x: from.x, z: from.z }, ...offsetCenterline(c.center, side, 1.6), { x: to.x, z: to.z }];
    const points = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1].x, p.z - raw[i - 1].z) > 0.8);
    return { meters: Math.round(pathMeters(points)), points, side };
  };
  if (forced) return { ...build(forced), autoSide: null };
  const options = [home, -home].map((side) => {
    const r = build(side);
    // Bahu seberang berarti kabel menyeberang jalan di awal: sedikit penalti.
    return { r, score: badShoulder(t.site, r.points.slice(1, -1)) + (side === home ? 0 : 2) };
  });
  const best = options[1].score < options[0].score ? options[1].r : options[0].r;
  return { ...best, autoSide: best.side };
}

/** Jalur kabel antar dua simpul topologi; di-cache. `side` memaksa bahu jalan. */
export function routeBetween(game, fromId, toId, { side = null } = {}) {
  const key = `${fromId}>${toId}${side ? `@${side}` : ''}`;
  const cached = game.routeCache.get(key);
  if (cached) return cached;
  const t = game.topology;
  const from = t.nodes.get(fromId);
  const to = t.nodes.get(toId);
  if (!from || !to || !t.graph) return null;
  const r = roadsideRoute(t, from, from.nodeId, to, to.nodeId, { side });
  if (!r) return null;
  const route = { from: fromId, to: toId, ...r };
  game.routeCache.set(key, route);
  return route;
}

/** Rute pratinjau dari simpul sumber ke titik bebas di peta (saat drag kabel). */
export function routeToPoint(game, fromId, x, z) {
  const t = game.topology;
  const from = t.nodes.get(fromId);
  if (!from) return null;
  let r;
  if (t.cableGraph) {
    // Kursor diproyeksikan ke ruas jalan terdekat; garis berhenti di sana.
    const end = t.cableGraph.attach(x, z, 80);
    if (!end) return null;
    r = cableRoute(t, from, { x: end.px, z: end.pz });
  } else {
    const end = t.graph.nearest(x, z, (n) => t.component.ids.has(n.id));
    if (!end || Math.hypot(end.x - x, end.z - z) > 80) return null;
    r = roadsideRoute(t, from, from.nodeId, { x: end.x, z: end.z }, end.id);
  }
  return r ? { from: fromId, to: null, ...r } : null;
}

function invalidateRoutes(game, id) {
  for (const key of [...game.routeCache.keys()]) {
    const [a, b] = key.split('@')[0].split('>');
    if (a === id || b === id) game.routeCache.delete(key);
  }
}

export function metersFromPop(game, nodeId) {
  const route = routeBetween(game, 'POP', nodeId);
  return route ? route.meters : Infinity;
}

// ---------------------------------------------------------------- kapasitas

/**
 * Port PON OLT terpakai = jumlah modul splitter 1:4 di semua ODC terbangun.
 * ODC yang sedang dibangun sudah memesan port-nya.
 */
export function ponUsed(game) {
  return game.topology.odcs.filter((o) => o.status !== 'plan').reduce((s, o) => s + o.splitters, 0);
}

export function odcCapacity(odc) {
  return {
    modules: odc.splitters,
    maxModules: ODC_MAX_SPLITTERS,
    outputs: odc.splitters * ODC_SPLIT,
    outputsUsed: odc.outputsUsed,
    feederCores: FEEDER_CORES,
    feederUsed: odc.splitters,
  };
}

/** Ringkasan kapasitas seluruh jaringan untuk panel dan terminal. */
export function networkStats(game) {
  const t = game.topology;
  const odps = t.odps.filter((o) => o.status === 'built');
  return {
    pon: { used: ponUsed(game), total: OLT_PON_PORTS },
    odcs: t.odcs.filter((o) => o.status === 'built').length,
    odcsFed: t.odcs.filter((o) => o.fed).length,
    odps: odps.length,
    odpsFed: odps.filter((o) => o.fed).length,
    ports: { used: odps.reduce((s, o) => s + o.used, 0), total: odps.reduce((s, o) => s + o.ports, 0) },
    poles: t.poles.length,
    polesShared: t.poles.filter((p) => (p.cables ?? 0) > 1).length,
  };
}

// ---------------------------------------------------------------- tempatkan & geser

function nextId(topology, kind) {
  topology.counters[kind] += 1;
  const n = topology.counters[kind];
  if (kind === 'odc') return `ODC-${n}`;
  if (kind === 'odp') return `ODP-${String(n).padStart(2, '0')}`;
  if (kind === 'tower') return `SUTET-${n}`;
  return `TB-${String(n).padStart(3, '0')}`;
}

function registerObstacle(t, node) {
  t.site?.addObstacle(node.id, node.x, node.z, FOOTPRINT[node.kind] ?? 1);
}

/**
 * Taruh ODC atau tiang ODP sebagai rencana (belum bayar, bisa digeser),
 * atau tiang biasa (langsung dibangun dan dibayar). Posisi selalu di bahu
 * jalan, tidak di atas aspal/gedung/lampu/objek lain.
 */
export function placeNode(game, kind, x, z) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const t = game.topology;
  const spot = snapToRoad(t, x, z, kind);
  if (!spot) return { ok: false, reason: 'Tidak ada bahu jalan kosong di sini. Klik di dekat jalan, jauh dari gedung dan objek lain.' };

  if (kind === 'pole') {
    const cost = poleCost(game);
    if (game.money < cost) return { ok: false, reason: `Kas kurang untuk tiang (${rupiahText(cost)}).` };
    spend(game, cost);
    const pole = { id: nextId(t, 'pole'), kind: 'pole', x: spot.x, z: spot.z, used: false };
    t.poles.push(pole);
    registerObstacle(t, pole);
    pushEvent(game, { type: 'pole', pole });
    return { ok: true, node: pole };
  }

  if (kind === 'odc' && t.odcs.some((o) => o.status === 'plan')) {
    return { ok: false, reason: 'Selesaikan atau batalkan rencana ODC yang ada dulu.' };
  }
  if (kind === 'odp' && t.odps.some((o) => o.status === 'plan')) {
    return { ok: false, reason: 'Selesaikan atau batalkan rencana tiang ODP yang ada dulu.' };
  }
  if (kind === 'tower' && t.towers.some((o) => o.status === 'plan')) {
    return { ok: false, reason: 'Selesaikan atau batalkan rencana menara SUTET yang ada dulu.' };
  }

  const base = {
    id: nextId(t, kind), kind, status: 'plan', x: spot.x, z: spot.z, rot: spot.rot, nodeId: spot.nodeId, fed: false,
  };
  const node =
    kind === 'odc'
      ? { ...base, splitters: 1, outputsUsed: 0, feeder: null }
      : kind === 'tower'
        ? { ...base, powered: true }
        : { ...base, ports: ODP_SPLIT, used: 0, houses: [], odcId: null, backbone: null, distCore: null };
  (kind === 'odc' ? t.odcs : kind === 'odp' ? t.odps : t.towers).push(node);
  t.nodes.set(node.id, node);
  registerObstacle(t, node);
  if (kind === 'odp') recomputeCoverage(t);
  pushEvent(game, { type: 'node-added', node });
  return { ok: true, node };
}

/** Geser rencana ODC/ODP atau tiang biasa yang belum menopang kabel. */
export function moveNode(game, id, x, z) {
  const t = game.topology;
  const node = t.nodes.get(id) ?? t.poles.find((p) => p.id === id);
  if (!node) return { ok: false, reason: 'Titik tidak dikenal.' };
  if (node.status === 'building') return { ok: false, reason: `${id} sedang dibangun.` };
  if (node.kind === 'pole' ? node.used : node.status !== 'plan') {
    return { ok: false, reason: `${id} sudah terpasang permanen.` };
  }
  const spot = snapToRoad(t, x, z, node.kind, id);
  if (!spot) return { ok: false, reason: 'Tidak ada bahu jalan kosong di sini.' };
  node.x = spot.x;
  node.z = spot.z;
  node.rot = spot.rot;
  registerObstacle(t, node);
  if (node.kind !== 'pole') {
    node.nodeId = spot.nodeId;
    invalidateRoutes(game, id);
  }
  if (node.kind === 'odp') recomputeCoverage(t);
  return { ok: true, node };
}

export function cancelPlan(game, id) {
  const t = game.topology;
  const node = t.nodes.get(id);
  if (!node || node.status !== 'plan') return { ok: false, reason: 'Bukan rencana.' };
  t.nodes.delete(id);
  t.site?.removeObstacle(id);
  if (node.kind === 'odc') t.odcs = t.odcs.filter((o) => o !== node);
  else if (node.kind === 'tower') t.towers = t.towers.filter((o) => o !== node);
  else t.odps = t.odps.filter((o) => o !== node);
  invalidateRoutes(game, id);
  if (node.kind === 'odp') recomputeCoverage(t);
  pushEvent(game, { type: 'node-removed', node });
  return { ok: true };
}

// ---------------------------------------------------------------- bongkar

/** Bagian biaya node/tiang yang kembali saat dibongkar. Kabel tidak dikembalikan. */
export const REFUND_RATE = 0.4;
const DEMOLISH_SLA_PER_CUSTOMER = 1.5;
const DEMOLISH_SLA_CAP = 12;
const DEMOLISH_REP_PER_CUSTOMER = 2;

/**
 * Tiang hanya `used` bila masih ditunjuk kabel udara yang ada (atau yang sedang
 * dikerjakan). Dihitung ulang setelah kabel ikut hilang bersama ODC/ODP.
 */
function recomputePoleUsage(game) {
  const t = game.topology;
  const used = new Set();
  const cables = new Map();
  const spots = [
    ...t.odcs.map((o) => o.feeder),
    ...t.odps.map((o) => o.backbone),
    ...game.works,
  ].flatMap((info) => info?.poleSpots ?? []);
  for (const s of spots) {
    // Jumlah kabel pemakai tiap tiang: 1 = tiang biasa, 2+ = dipakai bersama.
    const id = s.reuseId ?? t.poles.find((p) => Math.hypot(p.x - s.x, p.z - s.z) < 0.6)?.id ?? null;
    if (!id) continue;
    used.add(id);
    cables.set(id, (cables.get(id) ?? 0) + 1);
  }
  for (const p of t.poles) {
    p.used = used.has(p.id);
    p.cables = cables.get(p.id) ?? 0;
  }
}

/** Pratinjau bongkar untuk UI: boleh atau tidak, alasan, pengembalian dan akibatnya. */
export function canDemolish(game, id) {
  const t = game.topology;
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const pole = t.poles.find((p) => p.id === id);
  if (pole) {
    if (pole.used) return { ok: false, reason: `${id} menopang kabel udara. Bongkar ODP/ODC yang memakainya dulu.` };
    return { ok: true, kind: 'pole', refund: Math.round(POLE_COST * REFUND_RATE), customers: 0, sla: 0, reputation: 0 };
  }
  const node = t.nodes.get(id);
  if (!node || (node.kind !== 'odc' && node.kind !== 'odp' && node.kind !== 'tower')) {
    return { ok: false, reason: 'Titik ini tidak bisa dibongkar.' };
  }
  if (node.status === 'plan') return { ok: false, reason: `${id} baru rencana. Pakai Batal.` };
  if (node.status === 'building') return { ok: false, reason: `${id} sedang dibangun.` };
  if (node.kind === 'tower') {
    const dariTower = (t.odcs ?? []).filter(
      (odc) => odc.status === 'built' && Math.hypot(odc.x - node.x, odc.z - node.z) <= TOWER_RADIUS,
    );
    return {
      ok: true,
      kind: 'tower',
      refund: Math.round(NODE_COST.tower * TOWER_REFUND_RATE),
      customers: 0,
      sla: 0,
      reputation: 0,
      powered: dariTower.map((odc) => odc.id),
    };
  }
  if (workFor(game, id) || game.works.some((w) => w.from === id)) {
    return { ok: false, reason: `Ada kabel ke/dari ${id} yang sedang dikerjakan. Tunggu selesai.` };
  }
  if (node.kind === 'odc') {
    const deps = t.odps.filter((o) => o.odcId === id).length;
    if (deps) return { ok: false, reason: `${deps} tiang ODP masih tersambung ke ${id}. Bongkar ODP itu dulu.` };
    const kids = childrenOf(game, id);
    if (kids.length) {
      return { ok: false, reason: `${kids.length} ODC masih menyadap feeder ${id} (${kids.join(', ')}). Bongkar sadapannya dulu.` };
    }
  }
  const customers = node.kind === 'odp' ? node.houses.filter((h) => h.installed).length : 0;
  return {
    ok: true,
    kind: node.kind,
    refund: Math.round(NODE_COST[node.kind] * REFUND_RATE),
    customers,
    sla: Math.min(DEMOLISH_SLA_CAP, customers * DEMOLISH_SLA_PER_CUSTOMER),
    reputation: customers * DEMOLISH_REP_PER_CUSTOMER,
  };
}

function refund(game, amount) {
  game.money += amount;
  game.today.income += amount;
}

export function demolishPole(game, id) {
  const check = canDemolish(game, id);
  if (!check.ok || check.kind !== 'pole') return check.ok ? { ok: false, reason: 'Bukan tiang.' } : check;
  const t = game.topology;
  const pole = t.poles.find((p) => p.id === id);
  t.poles = t.poles.filter((p) => p !== pole);
  t.site?.removeObstacle(id);
  refund(game, check.refund);
  pushEvent(game, { type: 'pole-demolished', pole, refund: check.refund });
  return { ok: true, refund: check.refund };
}

/** Bongkar ODC/ODP yang sudah berdiri. Pelanggan di ODP ikut putus dan memotong SLA/reputasi. */
export function demolishNode(game, id) {
  const check = canDemolish(game, id);
  if (!check.ok || check.kind === 'pole') return check.ok ? { ok: false, reason: 'Gunakan demolishPole.' } : check;
  const t = game.topology;
  const node = t.nodes.get(id);

  const lostHouses = node.kind === 'odp' ? node.houses.filter((h) => h.installed) : [];
  for (const house of lostHouses) {
    house.installed = false;
    delete game.billing?.plans?.[house.id];
  }
  game.subscribers = Math.max(0, game.subscribers - lostHouses.length);
  game.sla = Math.max(0, game.sla - check.sla);
  game.reputation = Math.max(0, game.reputation - check.reputation);

  if (node.kind === 'odp') {
    const odc = t.nodes.get(node.odcId);
    if (odc && odc.outputsUsed > 0) odc.outputsUsed -= 1;
    const gone = game.tickets.filter((tk) => tk.type === 'noc' && tk.payload?.odpId === id);
    if (gone.length) {
      game.tickets = game.tickets.filter((tk) => !gone.includes(tk));
      if (gone.some((tk) => tk.id === game.activeId)) game.activeId = null;
    }
    t.odps = t.odps.filter((o) => o !== node);
  } else if (node.kind === 'tower') {
    t.towers = t.towers.filter((o) => o !== node);
  } else {
    const gone = game.tickets.filter((tk) => tk.payload?.odcId === id);
    if (gone.length) {
      game.tickets = game.tickets.filter((tk) => !gone.includes(tk));
      if (gone.some((tk) => tk.id === game.activeId)) game.activeId = null;
    }
    t.odcs = t.odcs.filter((o) => o !== node);
  }
  t.nodes.delete(id);
  t.site?.removeObstacle(id);
  invalidateRoutes(game, id);
  if (node.kind === 'odp') recomputeCoverage(t);
  recomputePoleUsage(game);
  refund(game, check.refund);
  pushEvent(game, { type: 'node-demolished', node, refund: check.refund, lostHouses });
  return { ok: true, refund: check.refund, customers: lostHouses.length };
}

/** Bayar dan kunci posisi rencana: ODC berdiri, tiang ODP dicor. */
export function confirmNode(game, id) {
  const t = game.topology;
  const node = t.nodes.get(id);
  if (!node || node.status !== 'plan') return { ok: false, reason: 'Bukan rencana.' };
  const cost = NODE_COST[node.kind];
  if (node.kind === 'odc' && ponUsed(game) + 1 > OLT_PON_PORTS) {
    return { ok: false, reason: `Port PON OLT habis (${OLT_PON_PORTS}/${OLT_PON_PORTS}).` };
  }
  if (game.money < cost) return { ok: false, reason: `Kas kurang (${rupiahText(cost)}).` };
  spend(game, cost);
  // Kru Lapangan yang bebas mempercepat; tanpa kru bebas pekerjaan tetap jalan, lebih lambat.
  const seconds = Math.max(1, Math.round(BUILD_SECONDS[node.kind] * workFactor(game, 'lapangan')));
  node.status = 'building';
  node.build = { startAt: game.elapsed, doneAt: game.elapsed + seconds, seconds, crewId: null };
  game.builds.push(node.id);
  node.build.crewId =
    claimCrew(game, 'lapangan', { kind: 'build', ref: node.id, label: `Membangun ${node.id}`, doneAt: node.build.doneAt })?.id ?? null;

  // Tiket pemasangan di jangkauan tiang ini menunggu tiangnya berdiri.
  if (node.kind === 'odp') {
    for (const ticket of game.tickets) {
      if (ticket.state !== 'open' || ticket.type !== 'rtnet') continue;
      if (node.houses.some((h) => ticket.payload.houseIds.includes(h.id))) ticket.deadline += seconds;
    }
  }
  pushEvent(game, { type: 'node-building', node, cost, seconds });
  return { ok: true, node, cost, seconds };
}

/** Progres bangun node: {ratio 0..1, remaining detik} atau null bila tidak sedang dibangun. */
export function buildProgress(game, node) {
  if (!node || node.status !== 'building' || !node.build) return null;
  const { startAt, doneAt } = node.build;
  const span = doneAt - startAt || 1;
  return {
    ratio: Math.max(0, Math.min(1, (game.elapsed - startAt) / span)),
    remaining: Math.max(0, doneAt - game.elapsed),
  };
}

/** Dipanggil stepGame: bangunan yang waktunya habis jadi aktif. */
export function stepBuilds(game) {
  if (!game.builds.length) return;
  const t = game.topology;
  const still = [];
  for (const id of game.builds) {
    const node = t.nodes.get(id);
    if (!node || node.status !== 'building') continue;
    if (game.elapsed < node.build.doneAt) {
      still.push(id);
      continue;
    }
    node.status = 'built';
    node.build = null;
    releaseCrew(game, node.id);
    pushEvent(game, { type: 'node-built', node });
  }
  game.builds = still;
}

/** Selesaikan semua bangunan seketika (demo dan tes). */
export function finishBuilds(game) {
  for (const id of game.builds) {
    const node = game.topology.nodes.get(id);
    if (node?.build) node.build.doneAt = Math.min(node.build.doneAt, game.elapsed);
  }
  stepBuilds(game);
}

/** Info untuk rencana yang sedang digeser: rumah terjangkau, jarak ke sumber. */
export function planInfo(game, id) {
  const node = game.topology.nodes.get(id);
  if (!node) return null;
  const reach = node.kind === 'odp' ? reachAt(game.topology, node.x, node.z) : null;
  const source = node.kind === 'odc' ? routeBetween(game, 'POP', id) : nearestOdcRoute(game, id);
  return { node, reach, source, cost: NODE_COST[node.kind] };
}

// ---------------------------------------------------------------- kabel

/** ODC terbangun & sudah dapat feeder yang jalurnya paling pendek ke ODP ini. */
function nearestOdcRoute(game, odpId, { needFed = true } = {}) {
  let best = null;
  for (const odc of game.topology.odcs) {
    if (odc.status !== 'built' || (needFed && !odc.fed)) continue;
    const route = routeBetween(game, odc.id, odpId);
    if (route && (!best || route.meters < best.meters)) best = route;
  }
  return best;
}

/**
 * Titik tiang penyangga sepanjang jalur bahu jalan: satu di tiap tikungan
 * (> 25°) dan selebihnya tiap `spacing` meter. Jalur sudah berada di bahu,
 * jadi tiang berdiri di tepi aspal, bukan di tengah jalan.
 */
export function poleSpotsAlong(points, spacing = POLE_SPACING) {
  const spots = [];
  let since = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.01) continue;
    // tx,tz: arah rute di titik tiang, untuk mencari bahu di sisi yang sama.
    const tx = (b.x - a.x) / len;
    const tz = (b.z - a.z) / len;
    let t = spacing - since;
    while (t < len) {
      spots.push({ x: a.x + ((b.x - a.x) * t) / len, z: a.z + ((b.z - a.z) * t) / len, tx, tz });
      t += spacing;
    }
    since = len - (t - spacing);
    const c = points[i + 1];
    if (c && i < points.length - 1) {
      const lenC = Math.hypot(c.x - b.x, c.z - b.z);
      if (lenC > 0.01) {
        const cos = ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (len * lenC);
        if (cos < Math.cos((25 * Math.PI) / 180) && since > 6) {
          const mx = tx + (c.x - b.x) / lenC;
          const mz = tz + (c.z - b.z) / lenC;
          const ml = Math.hypot(mx, mz) || 1;
          spots.push({ x: b.x, z: b.z, corner: true, tx: mx / ml, tz: mz / ml });
          since = 0;
        }
      }
    }
  }
  // Ujung rute sudah ditopang node; buang tiang yang terlalu dekat ujung.
  const start = points[0];
  const end = points[points.length - 1];
  return spots.filter(
    (s) => Math.hypot(s.x - end.x, s.z - end.z) > 8 && Math.hypot(s.x - start.x, s.z - start.z) > 8,
  );
}

/**
 * Paksa tiang ke bahu jalan yang bebas: bukan di aspal, bukan di gedung, tidak
 * menumpuk lampu atau objek jaringan. Titik di perempatan (aspal) dipindah ke
 * bahu jalan terdekat. Null kalau tidak ada tempat; tiang itu dibuang.
 */
function snapPoleToShoulder(site, spot, side = 0) {
  if (!site) return spot;
  const opts = { margin: 0.5 };
  if (site.isClear(spot.x, spot.z, FOOTPRINT.pole, opts)) return spot;
  // Cari dulu di bahu yang sama: geser menjauh dari aspal dan maju/mundur sejajar
  // rute. Tiang tidak loncat ke seberang jalan (kabel zig-zag kanan-kiri).
  if (side && spot.tx !== undefined) {
    const nx = -spot.tz * side;
    const nz = spot.tx * side;
    for (const out of [0, 1, 2, 3.5, 5]) {
      for (const slide of [0, 2, -2, 4, -4, 7, -7, 10, -10, 14, -14]) {
        const x = spot.x + spot.tx * slide + nx * out;
        const z = spot.z + spot.tz * slide + nz * out;
        if (site.isClear(x, z, FOOTPRINT.pole, opts)) return { x, z, corner: spot.corner };
      }
    }
  }
  const hit = site.roadsideSpot(spot.x, spot.z, { radius: FOOTPRINT.pole, margin: 0.5, maxSnap: 30 });
  if (!hit) return null;
  // Bahu terdekat ada di seberang jalan: buang tiang ini (bentang lebih panjang) daripada zig-zag.
  if (side && crossesRoad(site, spot, hit)) return null;
  return { x: hit.x, z: hit.z, corner: spot.corner };
}

/**
 * Tiang penyangga untuk jalur `points`. `side` = bahu jalan rute (tiang dijaga
 * di bahu itu). `spots` = titik hasil edit pemain; dipakai apa adanya selain
 * dicocokkan ke tiang yang sudah berdiri.
 */
export function polePlan(game, points, { side = 0, spots: edited = null } = {}) {
  const site = game.topology.site;
  const spots = [];
  if (edited) {
    for (const s of edited) spots.push({ x: s.x, z: s.z, reuseId: s.reuseId ?? null });
  } else {
    for (const s of poleSpotsAlong(points)) {
      const snapped = snapPoleToShoulder(site, s, side);
      if (!snapped) continue;
      // Dua tiang tidak boleh berimpit setelah digeser ke bahu yang sama.
      const last = spots[spots.length - 1];
      if (last && Math.hypot(last.x - snapped.x, last.z - snapped.z) < 7) continue;
      spots.push(snapped);
    }
  }
  const taken = new Set();
  const plan = spots.map((spot) => {
    if (spot.reuseId) {
      taken.add(spot.reuseId);
      return { x: spot.x, z: spot.z, reuseId: spot.reuseId };
    }
    let reuse = null;
    let bestD = POLE_REUSE_RADIUS;
    for (const pole of game.topology.poles) {
      if (taken.has(pole.id)) continue;
      const d = Math.hypot(pole.x - spot.x, pole.z - spot.z);
      // Tiang di seberang jalan tidak dipakai ulang walau dekat.
      if (d <= bestD && !crossesRoad(site, spot, pole)) {
        bestD = d;
        reuse = pole;
      }
    }
    if (reuse) taken.add(reuse.id);
    return reuse ? { x: reuse.x, z: reuse.z, reuseId: reuse.id } : { x: spot.x, z: spot.z, reuseId: null };
  });
  // Penguat backbone: kabel udara di dekat menara SUTET menggantung pada menara,
  // jadi tiangnya tidak perlu dibangun dan tidak dibayar.
  const towers = builtTowers(game.topology);
  for (const p of plan) {
    if (p.reuseId) continue;
    if (towers.some((tower) => Math.hypot(tower.x - p.x, tower.z - p.z) <= TOWER_SPAN_RADIUS)) p.free = true;
  }
  const fresh = plan.filter((p) => !p.reuseId && !p.free).length;
  // "Dipakai bersama" = tiang milik kabel lain yang sudah ada, bukan tiang kosong.
  const carriers = new Map(game.topology.poles.map((p) => [p.id, p.cables ?? 0]));
  const shared = plan.filter((p) => p.reuseId && (carriers.get(p.reuseId) ?? 0) > 0).length;
  const onTower = plan.filter((p) => p.free).length;
  return {
    spots: plan,
    total: plan.length,
    reused: plan.length - fresh,
    fresh,
    shared,
    onTower,
    saved: (plan.length - fresh) * poleCost(game),
    cost: fresh * poleCost(game),
  };
}

/**
 * Sumber yang sah untuk target: data center → ODC (feeder), ODC aktif → ODP
 * (distribusi). Null kalau tidak cocok.
 */
export function sourceAllowed(game, fromId, targetId, { tap = false } = {}) {
  const from = game.topology.nodes.get(fromId);
  const target = game.topology.nodes.get(targetId);
  if (!from || !target) return false;
  if (target.kind === 'odc') {
    if (from.kind === 'pop') return true;
    // Feeder sadapan: ODC baru boleh menempel ke feeder ODC lain yang sudah aktif.
    return tap && from.kind === 'odc' && from.status === 'built' && from.fed;
  }
  if (target.kind === 'odp') return from.kind === 'odc' && from.status === 'built' && from.fed;
  return false;
}

/**
 * Rencana kabel ke ODC (feeder dari data center) atau ke ODP (distribusi dari
 * ODC). `from` opsional: sumber yang dipilih pemain lewat drag; tanpa itu
 * dipilih ODC aktif terdekat. Null kalau target tidak butuh kabel.
 */
export function cablePlan(game, targetId, { from = null, tap = null, direct = false, cores = null } = {}) {
  const target = game.topology.nodes.get(targetId);
  if (!target || target.status !== 'built' || target.fed || target.kind === 'pop') return null;
  if (workFor(game, targetId)) return null;
  const isOdc = target.kind === 'odc';
  // Pilihan pemain di panel penawaran (sumber / core) berlaku untuk pratinjau,
  // tombol bangun, dan pratinjau 3D sekaligus.
  const choice = game.cableChoice?.[targetId] ?? null;
  from = from ?? choice?.from ?? null;
  tap = tap ?? choice?.tap ?? null;
  cores = cores ?? choice?.cores ?? null;
  // Suntingan rute menyimpan titik sadapan; rencana ulang harus tetap di tiang itu.
  // `direct` menghitung rute penuh dari data center tanpa sadapan (dipakai
  // untuk pembanding hemat), jadi suntingan rute tidak boleh ikut terbaca.
  tap = direct ? null : (tap ?? game.cableEdits?.[targetId]?.tap ?? null);
  if (from && !sourceAllowed(game, from, targetId, { tap: Boolean(tap) })) {
    return {
      blocked: isOdc
        ? 'Feeder ODC harus ditarik dari data center.'
        : `${from} belum bisa jadi sumber: distribusi ditarik dari ODC yang feeder-nya sudah aktif.`,
    };
  }
  // Rute yang sudah diedit pemain (sisi jalan / posisi tiang) dipakai selama sumbernya sama.
  const edit = game.cableEdits?.[targetId] ?? null;
  const source = from ?? (edit && sourceAllowed(game, edit.from, targetId, { tap: Boolean(tap) }) ? edit.from : null);
  let route = source
    ? routeBetween(game, source, targetId)
    : isOdc
      ? routeBetween(game, 'POP', targetId)
      : nearestOdcRoute(game, targetId);
  const useEdit = edit && route && edit.from === route.from ? edit : null;
  const autoSide = route?.autoSide ?? route?.side ?? 0;
  if (useEdit?.side && useEdit.side !== route.side) route = routeBetween(game, route.from, targetId, { side: useEdit.side }) ?? route;
  if (!route) {
    return {
      blocked: isOdc
        ? 'Tidak ada jalur jalan dari data center.'
        : 'Belum ada ODC yang aktif. Bangun ODC dan tarik feeder dari data center dulu.',
    };
  }
  const kind = isOdc ? 'feeder' : 'distribusi';
  const crewFactor = workFactor(game, 'lapangan');
  const coresPicked = isOdc && FEEDER_CORE_OPTIONS.includes(cores) ? cores : null;
  const plan = {
    kind,
    from: route.from,
    to: targetId,
    meters: route.meters,
    trunk: 0,
    tap: null,
    cores: isOdc ? (coresPicked ?? FEEDER_CORES) : DIST_CORES,
    points: route.points,
    side: route.side ?? 0,
    autoSide,
    edited: Boolean(useEdit && (useEdit.spots || useEdit.side !== autoSide)),
  };
  // Kabel feeder 8 core tidak muat pohon ODC yang sudah besar.
  if (isOdc) {
    const carried = coresCarried(game, targetId);
    if (carried > plan.cores) {
      return { ...plan, blocked: `${targetId} butuh ${carried} core, kabel ${plan.cores} core tidak cukup. Pilih core lebih besar.` };
    }
  }

  // Sadapan: kabel baru menempel ke feeder induk di satu tiang, jadi hanya
  // bentang dari tiang itu ke ODC baru yang dibayar dan dibangun.
  if (tap && isOdc) {
    if (wouldCycle(game, route.from, targetId)) {
      return { ...plan, blocked: `${targetId} ada di hulu ${route.from}; sadapan seperti itu membentuk siklus.` };
    }
    const parent = game.topology.nodes.get(route.from);
    const spot = route.from === 'POP' ? null : tapPoint(game, route.from, tap.poleId);
    if (!spot) return { ...plan, blocked: `Tiang ${tap.poleId ?? '-'} bukan bagian feeder ${route.from}.` };
    const proj = alongPolyline(route.points, spot);
    plan.trunk = Math.round(feederLength(game, route.from) - (parent.feeder.meters ?? 0) + feederOffset(parent, spot));
    plan.meters = Math.max(30, Math.round(route.meters - proj.meters));
    plan.points = sliceFrom(route.points, proj);
    plan.tap = { poleId: spot.poleId, x: spot.x, z: spot.z };
  }
  // Pilihan core feeder berlaku untuk rute langsung maupun sadapan.
  if (isOdc) {
    plan.coreOptions = FEEDER_CORE_OPTIONS.map((c) => ({
      cores: c,
      price: FEEDER_CORE_PRICE[c],
      enough: coresCarried(game, targetId) <= c,
      selected: c === plan.cores,
    }));
  }

  // Kapasitas core: core yang dipakai pohon di bawah target tidak boleh
  // melebihi core kabel feeder yang menuju target.
  {
    const parent = game.topology.nodes.get(route.from);
    const available = isOdc ? (parent?.feeder?.cores ?? FEEDER_CORES) : FEEDER_CORES;
    const need = Math.max(1, target.splitters ?? 1);
    if (isOdc && route.from !== 'POP') {
      const used = coresCarried(game, route.from);
      if (used + need > available) {
        return { ...plan, blocked: `Core feeder ${route.from} habis: ${used}/${available} terpakai, butuh ${need}.` };
      }
    }
  }

  // Kapasitas: ODP memakai 1 output splitter 1:4 di ODC (1 core distribusi).
  if (!isOdc) {
    const odc = game.topology.nodes.get(route.from);
    const cap = odcCapacity(odc);
    plan.odc = cap;
    plan.module = null;
    if (cap.outputsUsed >= cap.outputs) {
      if (cap.modules >= ODC_MAX_SPLITTERS) return { ...plan, blocked: `${odc.id} penuh (${cap.modules} modul splitter).` };
      if (ponUsed(game) >= OLT_PON_PORTS) return { ...plan, blocked: `Port PON OLT habis (${OLT_PON_PORTS}).` };
      plan.module = { cost: SPLITTER_MODULE_COST };
    }
  }

  const poles = polePlan(game, plan.points, { side: plan.side, spots: tap ? null : (useEdit?.spots ?? null) });
  const extra = plan.module?.cost ?? 0;
  for (const mode of ['udara', 'galian']) {
    const cable = Math.round(cableCost(kind, plan.meters, mode, plan.cores) * regionMods(game).cable);
    const poleCost = mode === 'udara' ? poles.cost : 0;
    plan[mode] = {
      mode,
      cable,
      poles: mode === 'udara' ? poles : null,
      cost: cable + poleCost + extra,
      seconds: Math.max(1, Math.round((cableSeconds(plan.meters, mode) + (mode === 'udara' ? poles.fresh * 2 : 0)) * crewFactor)),
    };
  }
  // Penjaga Rx: rute yang bahkan dengan galian sudah di bawah ambang mati
  // tidak boleh dibangun; pilih sumber yang lebih dekat.
  const guard = signalBreakdown({
    feederKm: (plan.trunk + plan.meters) / 1000,
    taps: tapsOnPath(game, targetId) + (plan.tap ? 1 : 0),
    mode: 'galian',
    weather: 'cerah',
  });
  if (guard.design < SIGNAL_DEAD) {
    return { ...plan, blocked: `Rute ke ${targetId} terlalu panjang: Rx ${guard.design.toFixed(1)} dBm, di bawah ambang mati. Pilih sumber yang lebih dekat.` };
  }
  // Angka Rx terbaik (galian, cuaca cerah) supaya panel bisa membandingkan sumber.
  plan.signal = { design: guard.design, weather: guard.effective, tier: guard.tier, designTier: guard.designTier };

  // Hemat dibanding menarik feeder baru langsung dari data center.
  if (plan.tap) {
    const straight = cablePlan(game, targetId, { direct: true, cores: plan.cores });
    if (straight && !straight.blocked && straight.udara) {
      plan.savings = {
        meters: Math.max(0, straight.meters - plan.meters),
        cost: Math.max(0, straight.udara.cost - plan.udara.cost),
      };
    }
  }
  return plan;
}

/**
 * Semua sumber yang sah untuk target, terdekat dulu: data center langsung atau
 * sadapan di tiang feeder milik ODC aktif lain. Dipakai panel penawaran supaya
 * pemain bisa memilih sumber sebelum membayar.
 */
export function cableSources(game, targetId, { cores = null } = {}) {
  const target = game.topology.nodes.get(targetId);
  if (!target || target.kind !== 'odc') return [];
  const list = [];
  const push = (plan, label) => {
    if (!plan) return;
    list.push({
      from: plan.from,
      label,
      tap: plan.tap,
      meters: plan.meters,
      trunk: plan.trunk,
      blocked: plan.blocked ?? null,
      cost: plan.udara?.cost ?? null,
      galian: plan.galian?.cost ?? null,
      savings: plan.savings ?? null,
      design: plan.signal?.design ?? null,
      weather: plan.signal?.weather ?? null,
      tier: plan.signal?.tier ?? null,
    });
  };
  push(cablePlan(game, targetId, { from: 'POP', cores }), 'Data center langsung');
  for (const odc of game.topology.odcs) {
    if (odc.id === targetId || odc.status !== 'built' || !odc.fed) continue;
    const spots = [...(odc.feeder?.poleSpots ?? [])]
      .map((spot) => ({ spot, d: Math.hypot(spot.x - target.x, spot.z - target.z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    for (const { spot, d } of spots) {
      push(
        cablePlan(game, targetId, { from: odc.id, tap: spot, cores }),
        `Sadap feeder ${odc.id} (tiang ${Math.round(d)} m)`,
      );
    }
  }
  list.sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || (a.cost ?? 1e12) - (b.cost ?? 1e12));
  return list;
}

/**
 * Pakai tiang milik kabel lain sepanjang bentang baru bila jaraknya wajar:
 * tiang lama ≤30 m dari titik rencana, bentang antar tiang ≤ POLE_MAX_SPAN, dan
 * tidak menyeberang jalan. Hasilnya disimpan sebagai suntingan rute.
 */
export function shareExistingPoles(game, targetId) {
  const { plan, reason } = editablePlan(game, targetId);
  if (!plan) return { ok: false, reason };
  if (!plan.udara?.poles) return { ok: false, reason: 'Rute ini tidak memakai tiang.' };
  if (plan.tap) return { ok: false, reason: 'Sadapan tidak memakai tiang baru: kabelnya menempel di tiang induk.' };
  const site = game.topology.site;
  const spots = plan.udara.poles.spots.map((s) => ({ x: s.x, z: s.z }));
  const taken = new Set();
  let shared = 0;
  for (let i = 0; i < spots.length; i += 1) {
    const prev = i > 0 ? spots[i - 1] : null;
    let best = null;
    let bestD = POLE_SHARE_RADIUS;
    for (const pole of game.topology.poles) {
      if (taken.has(pole.id)) continue;
      const d = Math.hypot(pole.x - spots[i].x, pole.z - spots[i].z);
      if (d > bestD) continue;
      if (prev && Math.hypot(pole.x - prev.x, pole.z - prev.z) > POLE_MAX_SPAN) continue;
      if (crossesRoad(site, pole, spots[i])) continue;
      bestD = d;
      best = pole;
    }
    if (!best) continue;
    taken.add(best.id);
    spots[i] = { x: best.x, z: best.z, reuseId: best.id };
    shared += 1;
  }
  if (!shared) return { ok: false, reason: 'Tidak ada tiang lain di dekat rute ini. Tarik kabel udara dulu atau bangun tiang sendiri.' };
  game.cableEdits ??= {};
  game.cableEdits[targetId] = { from: plan.from, side: plan.side, spots, tap: null };
  pushEvent(game, { type: 'cable-edit', targetId });
  return { ok: true, shared, plan: cablePlan(game, targetId) };
}

// ---------------------------------------------------------------- edit rute

function editablePlan(game, targetId) {
  const plan = cablePlan(game, targetId);
  if (!plan || !plan.udara) return { plan: null, reason: plan?.blocked ?? 'Belum ada rencana kabel untuk diatur.' };
  return { plan };
}

/** Pindahkan seluruh rute ke bahu jalan seberang. Posisi tiang hasil geser direset. */
export function flipCableSide(game, targetId) {
  const { plan, reason } = editablePlan(game, targetId);
  if (!plan) return { ok: false, reason };
  if (!plan.side) return { ok: false, reason: 'Rute ini tidak punya sisi jalan.' };
  game.cableEdits ??= {};
  game.cableEdits[targetId] = { from: plan.from, side: -plan.side, spots: null };
  pushEvent(game, { type: 'cable-edit', targetId });
  return { ok: true, plan: cablePlan(game, targetId) };
}

/**
 * Geser satu tiang rencana (index di `plan.udara.poles.spots`) ke bahu jalan
 * terdekat dari (x,z). Tiang lain tetap di tempatnya.
 */
export function moveCablePole(game, targetId, index, x, z) {
  const { plan, reason } = editablePlan(game, targetId);
  if (!plan) return { ok: false, reason };
  const spots = plan.udara.poles.spots.map((s) => ({ x: s.x, z: s.z }));
  if (!spots[index]) return { ok: false, reason: 'Tiang rencana tidak dikenal.' };
  const spot = snapToRoad(game.topology, x, z, 'pole');
  if (!spot) return { ok: false, reason: 'Tidak ada bahu jalan kosong di sini.' };
  spots[index] = { x: spot.x, z: spot.z };
  game.cableEdits ??= {};
  game.cableEdits[targetId] = { from: plan.from, side: plan.side, spots, tap: plan.tap ?? null };
  pushEvent(game, { type: 'cable-edit', targetId });
  return { ok: true, spot, plan: cablePlan(game, targetId) };
}

/** Kembalikan rute ke hasil otomatis. */
export function resetCableEdit(game, targetId) {
  if (!game.cableEdits?.[targetId]) return { ok: false, reason: 'Rute belum diubah.' };
  delete game.cableEdits[targetId];
  pushEvent(game, { type: 'cable-edit', targetId });
  return { ok: true };
}

export function workFor(game, targetId) {
  return game.works.find((w) => w.targetId === targetId) ?? null;
}

export function workProgress(game, work) {
  if (!work) return null;
  const span = work.doneAt - work.startAt || 1;
  return {
    ...work,
    remaining: Math.max(0, work.doneAt - game.elapsed),
    ratio: Math.max(0, Math.min(1, (game.elapsed - work.startAt) / span)),
  };
}

export function startCable(game, targetId, mode, { from = null, tap = null, cores = null } = {}) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  if (mode !== 'udara' && mode !== 'galian') return { ok: false, reason: 'Pilih kabel udara atau galian.' };
  const target = game.topology.nodes.get(targetId);
  if (!target) return { ok: false, reason: `${targetId} tidak ada.` };
  if (target.status === 'plan') return { ok: false, reason: `${targetId} masih rencana. Pasang dulu.` };
  if (target.status === 'building') {
    const p = buildProgress(game, target);
    return { ok: false, reason: `${targetId} masih dibangun (${Math.ceil(p?.remaining ?? 0)} dtk lagi).` };
  }
  if (target.fed) return { ok: false, reason: `${targetId} sudah tersambung.` };
  if (workFor(game, targetId)) return { ok: false, reason: `Kabel ke ${targetId} sedang dikerjakan.` };
  const plan = cablePlan(game, targetId, { from, tap, cores });
  if (!plan || plan.blocked) return { ok: false, reason: plan?.blocked ?? 'Tidak ada rencana kabel.' };
  const option = plan[mode];
  if (game.money < option.cost) {
    return { ok: false, reason: `Kas kurang untuk ${MODE_NAME[mode]} (${rupiahText(option.cost)}).` };
  }
  spend(game, option.cost);
  if (mode === 'galian') game.stats.galian = (game.stats.galian ?? 0) + 1;

  if (plan.kind === 'distribusi') {
    const odc = game.topology.nodes.get(plan.from);
    if (plan.module) odc.splitters += 1;
    odc.outputsUsed += 1;
    target.odcId = odc.id;
    target.distCore = odc.outputsUsed; // nomor core distribusi / output splitter
  }
  // Tiang yang dipakai ulang langsung dikunci supaya tidak bisa digeser.
  const poleSpots = mode === 'udara' ? option.poles.spots : [];
  for (const spot of poleSpots) {
    if (!spot.reuseId) continue;
    const pole = game.topology.poles.find((p) => p.id === spot.reuseId);
    if (pole) pole.used = true;
  }

  const work = {
    id: `KB-${(game.nextWorkId += 1)}`,
    kind: plan.kind,
    targetId,
    from: plan.from,
    mode,
    meters: plan.meters,
    trunk: plan.trunk ?? 0,
    cores: plan.kind === 'feeder' ? plan.cores : null,
    tap: plan.tap ?? null,
    points: plan.points,
    poleSpots,
    cost: option.cost,
    startAt: game.elapsed,
    doneAt: game.elapsed + option.seconds,
    seconds: option.seconds,
    crewId: null,
  };
  game.works.push(work);
  work.crewId =
    claimCrew(game, 'lapangan', { kind: 'kabel', ref: work.id, label: `Menarik kabel ke ${targetId}`, doneAt: work.doneAt })?.id ?? null;
  if (game.cableEdits) delete game.cableEdits[targetId];

  // Tiket pemasangan yang menunggu area ini diberi waktu tambahan.
  if (plan.kind === 'distribusi') {
    for (const ticket of game.tickets) {
      if (ticket.state !== 'open' || ticket.type !== 'rtnet') continue;
      if (target.houses.some((h) => ticket.payload.houseIds.includes(h.id))) ticket.deadline += option.seconds + 20;
    }
  }
  pushEvent(game, { type: 'work', work });
  return { ok: true, work };
}

/**
 * Naikkan core feeder dan/atau ubah mode udara → galian pada ODC yang sudah
 * tersambung. Rute, tiang, dan sadapan lama dipakai ulang.
 */
export function upgradeFeeder(game, odcId, { cores, mode } = {}) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const odc = game.topology.nodes.get(odcId);
  if (odc?.kind !== 'odc') return { ok: false, reason: `${odcId} bukan ODC.` };
  if (!odc.feeder) return { ok: false, reason: `${odcId} belum punya feeder.` };
  const current = { cores: odc.feeder.cores ?? FEEDER_CORES, mode: odc.feeder.mode };
  const next = {
    cores: FEEDER_CORE_OPTIONS.includes(cores) ? cores : current.cores,
    mode: mode ?? current.mode,
  };
  if (next.cores < current.cores) return { ok: false, reason: 'Core hanya bisa dinaikkan, tidak diturunkan.' };
  if (next.mode !== current.mode && !(current.mode === 'udara' && next.mode === 'galian')) {
    return { ok: false, reason: 'Mode hanya bisa berubah dari udara ke galian.' };
  }
  if (next.cores === current.cores && next.mode === current.mode) {
    return { ok: false, reason: 'Tidak ada yang perlu ditingkatkan.' };
  }
  if (workFor(game, odcId) || game.works.some((w) => w.from === odcId)) {
    return { ok: false, reason: `Ada pekerjaan kabel aktif di ${odcId}.` };
  }
  const cable = Math.max(
    0,
    cableCost('feeder', odc.feeder.meters, next.mode, next.cores) - cableCost('feeder', odc.feeder.meters, current.mode, current.cores),
  );
  const dig = next.mode === 'galian' && current.mode === 'udara' ? odc.feeder.meters * 4000 : 0;
  const cost = Math.round((cable + dig) * regionMods(game).cable);
  if (game.money < cost) return { ok: false, reason: `Kas kurang untuk upgrade feeder (${rupiahText(cost)}).` };
  spend(game, cost);
  const seconds = Math.max(20, Math.round(cableSeconds(odc.feeder.meters, next.mode) * workFactor(game, 'lapangan')));
  const work = {
    id: `KB-${(game.nextWorkId += 1)}`,
    kind: 'upgrade',
    targetId: odcId,
    from: odc.feeder.from,
    mode: next.mode,
    meters: odc.feeder.meters,
    trunk: odc.feeder.trunk ?? 0,
    cores: next.cores,
    tap: odc.feeder.tap ?? null,
    points: odc.feeder.points,
    poleSpots: [],
    cost,
    startAt: game.elapsed,
    doneAt: game.elapsed + seconds,
    seconds,
    crewId: null,
  };
  game.works.push(work);
  work.crewId =
    claimCrew(game, 'lapangan', { kind: 'kabel', ref: work.id, label: `Upgrade feeder ${odcId}`, doneAt: work.doneAt })?.id ?? null;
  pushEvent(game, { type: 'work', work });
  return { ok: true, work, cost };
}

/** Harga dan waktu upgrade feeder tanpa membelanjakan uang. */
export function feederUpgradeQuote(game, odcId, { cores, mode } = {}) {
  const odc = game.topology.nodes.get(odcId);
  if (odc?.kind !== 'odc' || !odc.feeder) return null;
  const current = { cores: odc.feeder.cores ?? FEEDER_CORES, mode: odc.feeder.mode };
  const next = {
    cores: FEEDER_CORE_OPTIONS.includes(cores) ? cores : current.cores,
    mode: mode ?? current.mode,
  };
  const cable = Math.max(
    0,
    cableCost('feeder', odc.feeder.meters, next.mode, next.cores) -
      cableCost('feeder', odc.feeder.meters, current.mode, current.cores),
  );
  const dig = next.mode === 'galian' && current.mode === 'udara' ? odc.feeder.meters * 4000 : 0;
  const cost = Math.round((cable + dig) * regionMods(game).cable);
  const seconds = Math.max(20, Math.round(cableSeconds(odc.feeder.meters, next.mode) * workFactor(game, 'lapangan')));
  return { current, next, cost, seconds, changed: next.cores > current.cores || next.mode !== current.mode };
}

/** Semua peningkatan feeder yang masuk akal: core lebih besar, atau udara → galian. */
export function upgradeOffers(game, odcId) {
  const base = feederUpgradeQuote(game, odcId);
  if (!base) return [];
  const list = [];
  for (const cores of FEEDER_CORE_OPTIONS) {
    if (cores <= base.current.cores) continue;
    const quote = feederUpgradeQuote(game, odcId, { cores });
    list.push({ cores, mode: quote.current.mode, cost: quote.cost, seconds: quote.seconds, label: `Naik ke ${cores} core` });
  }
  if (base.current.mode === 'udara') {
    const quote = feederUpgradeQuote(game, odcId, { mode: 'galian' });
    list.push({ cores: quote.current.cores, mode: 'galian', cost: quote.cost, seconds: quote.seconds, label: 'Pindah ke galian' });
  }
  return list;
}

/** Dipanggil game.js saat pekerjaan kabel selesai. */
export function completeWork(game, work) {
  const t = game.topology;
  releaseCrew(game, work.id);
  const target = t.nodes.get(work.targetId);

  // Upgrade mengganti kabel yang sudah ada di rute yang sama: tidak ada tiang
  // baru dan pelanggan tidak kehilangan layanan.
  if (work.kind === 'upgrade') {
    if (target?.feeder) {
      target.feeder.cores = work.cores;
      target.feeder.mode = work.mode;
    }
    pushEvent(game, { type: 'cable-upgrade', work, node: target });
    return;
  }
  const newPoles = [];
  const poleIds = work.poleSpots.map((spot) => spot.reuseId ?? null);
  work.poleSpots.forEach((spot, index) => {
    if (spot.reuseId || spot.free) return;
    const pole = { id: nextId(t, 'pole'), kind: 'pole', x: spot.x, z: spot.z, used: true };
    t.poles.push(pole);
    registerObstacle(t, pole);
    newPoles.push(pole);
    poleIds[index] = pole.id;
  });
  if (target) {
    target.fed = true;
    for (const poleId of poleIds) {
      const pole = poleId ? t.poles.find((p) => p.id === poleId) : null;
      if (pole) pole.cables = (pole.cables ?? 0) + 1;
    }
    // poleSpots ikut disimpan: tampilan kabel udara dibangun ulang darinya setelah muat simpanan.
    const info = {
      from: work.from,
      mode: work.mode,
      meters: work.meters,
      trunk: work.trunk ?? 0,
      cores: work.cores ?? FEEDER_CORES,
      tap: work.tap ?? null,
      points: work.points,
      poles: work.poleSpots.length,
      poleSpots: work.poleSpots.map((s, i) => ({ x: s.x, z: s.z, reuseId: s.reuseId ?? null, free: s.free ?? false, poleId: poleIds[i] })),
    };
    if (work.kind === 'feeder') target.feeder = info;
    else target.backbone = info;
  }
  pushEvent(game, { type: 'cable', work, node: target, poles: newPoles });
  if (work.kind === 'feeder' && !game.network.firstOdcReady) {
    game.network.firstOdcReady = true;
    pushEvent(game, { type: 'first-odc', node: target });
  }
}

/**
 * Meter fiber dari OLT ke sebuah ODC, termasuk trunk di atas ODC induknya.
 * ODC tanpa induk (feeder langsung dari data center) = panjang feedernya.
 */
export function feederLength(game, odcId, seen = new Set()) {
  if (!odcId || odcId === 'POP' || seen.has(odcId)) return 0;
  seen.add(odcId);
  const odc = game.topology.nodes.get(odcId);
  if (!odc?.feeder) return 0;
  // `trunk` sadapan sudah mengukur dari OLT ke titik sadap, jadi jangan
  // menambahkan panjang induk sekali lagi.
  const base = (odc.feeder.trunk ?? 0) > 0 ? odc.feeder.trunk : feederLength(game, odc.feeder.from, seen);
  return base + (odc.feeder.meters ?? 0);
}

/** ODC anak (feeder.from) ditambah feeder yang sedang ditarik dari ODC ini. */
export function childrenOf(game, id) {
  const out = new Set();
  for (const odc of game.topology.odcs) if (odc.feeder?.from === id) out.add(odc.id);
  for (const work of game.works) if (work.kind === 'feeder' && work.from === id) out.add(work.targetId);
  return [...out];
}

/** Rantai ODC → induk → … sampai data center. */
export function chainOf(game, id, seen = new Set()) {
  const chain = [];
  let cur = id;
  while (cur && cur !== 'POP' && !seen.has(cur) && chain.length < 32) {
    seen.add(cur);
    chain.push(cur);
    cur = game.topology.nodes.get(cur)?.feeder?.from ?? null;
  }
  return chain;
}

/** Sadapan akan membentuk siklus bila sumbernya berada di hilir target. */
export function wouldCycle(game, fromId, targetId) {
  return chainOf(game, fromId).includes(targetId);
}

/** Sinyal efektif sebuah ODP (null bila belum tersambung). */
export function odpSignal(game, odp) {
  if (!odp?.fed) return null;
  const fiber = fiberToOdp(game, odp);
  const odcId = odp.odcId;
  return signalBreakdown({
    feederKm: fiber.feeder / 1000,
    distKm: fiber.dist / 1000,
    dropKm: 0,
    taps: odcId ? tapsOnPath(game, odcId) : 0,
    mode: odcId ? pathMode(game, odcId) : 'udara',
    weather: game.weather?.kind ?? 'cerah',
  });
}

/** Jumlah sadapan di rantai feeder sebuah ODC. */
export function tapsOnPath(game, odcId) {
  return chainOf(game, odcId).filter((id) => game.topology.nodes.get(id)?.feeder?.tap).length;
}

/** Mode kabel jalur: galian bila ada satu segmen galian, karena cuaca tidak lagi relevan. */
export function pathMode(game, odcId) {
  const segments = chainOf(game, odcId).map((id) => game.topology.nodes.get(id)?.feeder?.mode);
  return segments.includes('galian') ? 'galian' : 'udara';
}

/**
 * Core feeder yang dipakai di bawah satu ODC: modul splitter ODC ini + semua
 * turunannya (satu modul splitter = satu core/PON).
 */
export function coresCarried(game, id, seen = new Set()) {
  if (!id || seen.has(id)) return 0;
  seen.add(id);
  const node = game.topology.nodes.get(id);
  if (!node) return 0;
  let cores = node.kind === 'odc' ? (node.splitters ?? 0) : 0;
  for (const child of childrenOf(game, id)) cores += Math.max(1, coresCarried(game, child, seen));
  return cores;
}

/** Tiang nyata di balik satu titik rencana (dipakai ulang atau baru). */
export function poleOfSpot(game, spot) {
  if (!spot) return null;
  if (spot.reuseId) return game.topology.poles.find((p) => p.id === spot.reuseId) ?? null;
  let best = null;
  let bestD = 3;
  for (const pole of game.topology.poles) {
    const d = Math.hypot(pole.x - spot.x, pole.z - spot.z);
    if (d <= bestD) {
      bestD = d;
      best = pole;
    }
  }
  return best;
}

/**
 * Proyeksi satu titik ke polyline rute: indeks segmen, t (0..1), jarak ke
 * garis, dan meter dari ujung awal rute.
 */
export function alongPolyline(points = [], point) {
  let best = { index: 0, t: 0, distance: Infinity, meters: 0 };
  let run = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const len = Math.sqrt(len2);
    let t = len2 ? ((point.x - a.x) * dx + (point.z - a.z) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(point.x - (a.x + dx * t), point.z - (a.z + dz * t));
    if (d < best.distance) best = { index: i, t, distance: d, meters: run + len * t };
    run += len;
  }
  return best;
}

/** Panjang geometri polyline. */
export function polylineLength(points = []) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return total;
}

/**
 * Meter kabel dari pangkal feeder ke satu titik di badannya. Polyline bisa
 * sedikit lebih panjang dari `meters` (offset bahu jalan), jadi diskalakan
 * supaya tidak pernah melebihi panjang feeder.
 */
export function feederOffset(odc, spot) {
  const feeder = odc?.feeder;
  if (!feeder?.points?.length) return 0;
  const length = polylineLength(feeder.points);
  if (length < 1) return 0;
  const at = alongPolyline(feeder.points, spot).meters;
  return Math.round((feeder.meters ?? 0) * Math.max(0, Math.min(1, at / length)));
}

/** Tiang pemilik satu titik sadapan di feeder sebuah ODC. */
export function tapPoint(game, odcId, poleId) {
  const odc = game.topology.nodes.get(odcId);
  const spots = odc?.feeder?.poleSpots;
  if (!spots?.length) return null;
  for (const spot of spots) {
    const pole = poleOfSpot(game, spot);
    const id = pole?.id ?? spot.poleId ?? null;
    if (!poleId || id === poleId) return { ...spot, poleId: id };
  }
  return null;
}

/** Potong polyline mulai dari titik proyeksi ke ujungnya. */
export function sliceFrom(points = [], proj) {
  const at = { ...proj };
  const index = Math.max(1, Math.min(points.length - 1, at.index));
  const a = points[index - 1];
  const b = points[index];
  const t = Math.max(0, Math.min(1, at.t ?? 0));
  const head = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  return [head, ...points.slice(index)];
}

/**
 * Meter fiber dari OLT sampai ODP (feeder berantai + distribusi), untuk
 * anggaran daya. Rumah menambah drop-nya sendiri.
 */
export function fiberToOdp(game, odp) {
  const odc = game.topology.nodes.get(odp?.odcId);
  return { feeder: odc ? feederLength(game, odc.id) : 0, dist: odp?.backbone?.meters ?? 0 };
}

export { DIST_CORES, FEEDER_CORES, ODC_SPLIT, ODP_SPLIT, OLT_PON_PORTS };
