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
import { FOOTPRINT, pathMeters } from './siting.js';
import { cableCenterline, offsetCenterline } from './cable-graph.js';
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
  cableCost,
  cableSeconds,
} from './network.js';

export const NODE_COST = { odc: ODC_COST, odp: ODP_COST, pole: POLE_COST };

/** Harga tiang baru di wilayah ini (Pusat sempit dan Selatan jauh lebih mahal). */
export const poleCost = (game) => Math.round(POLE_COST * regionMods(game).pole);
/** Waktu bangun (detik game) setelah dibayar: kabinet dicor/dipasang, tiang ditegakkan. */
export const BUILD_SECONDS = { odc: 14, odp: 9 };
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
  };
}

// ---------------------------------------------------------------- tempatkan & geser

function nextId(topology, kind) {
  topology.counters[kind] += 1;
  const n = topology.counters[kind];
  if (kind === 'odc') return `ODC-${n}`;
  if (kind === 'odp') return `ODP-${String(n).padStart(2, '0')}`;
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

  const base = {
    id: nextId(t, kind), kind, status: 'plan', x: spot.x, z: spot.z, rot: spot.rot, nodeId: spot.nodeId, fed: false,
  };
  const node =
    kind === 'odc'
      ? { ...base, splitters: 1, outputsUsed: 0, feeder: null }
      : { ...base, ports: ODP_SPLIT, used: 0, houses: [], odcId: null, backbone: null, distCore: null };
  (kind === 'odc' ? t.odcs : t.odps).push(node);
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
  const spots = [
    ...t.odcs.map((o) => o.feeder),
    ...t.odps.map((o) => o.backbone),
    ...game.works,
  ].flatMap((info) => info?.poleSpots ?? []);
  for (const s of spots) {
    if (s.reuseId) {
      used.add(s.reuseId);
      continue;
    }
    const near = t.poles.find((p) => Math.hypot(p.x - s.x, p.z - s.z) < 0.6);
    if (near) used.add(near.id);
  }
  for (const p of t.poles) p.used = used.has(p.id);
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
  if (!node || (node.kind !== 'odc' && node.kind !== 'odp')) return { ok: false, reason: 'Titik ini tidak bisa dibongkar.' };
  if (node.status === 'plan') return { ok: false, reason: `${id} baru rencana. Pakai Batal.` };
  if (node.status === 'building') return { ok: false, reason: `${id} sedang dibangun.` };
  if (workFor(game, id) || game.works.some((w) => w.from === id)) {
    return { ok: false, reason: `Ada kabel ke/dari ${id} yang sedang dikerjakan. Tunggu selesai.` };
  }
  if (node.kind === 'odc') {
    const deps = t.odps.filter((o) => o.odcId === id).length;
    if (deps) return { ok: false, reason: `${deps} tiang ODP masih tersambung ke ${id}. Bongkar ODP itu dulu.` };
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
  } else {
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
    for (const s of edited) spots.push({ x: s.x, z: s.z });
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
  const fresh = plan.filter((p) => !p.reuseId).length;
  return { spots: plan, total: plan.length, reused: plan.length - fresh, fresh, cost: fresh * poleCost(game) };
}

/**
 * Sumber yang sah untuk target: data center → ODC (feeder), ODC aktif → ODP
 * (distribusi). Null kalau tidak cocok.
 */
export function sourceAllowed(game, fromId, targetId) {
  const from = game.topology.nodes.get(fromId);
  const target = game.topology.nodes.get(targetId);
  if (!from || !target) return false;
  if (target.kind === 'odc') return from.kind === 'pop';
  if (target.kind === 'odp') return from.kind === 'odc' && from.status === 'built' && from.fed;
  return false;
}

/**
 * Rencana kabel ke ODC (feeder dari data center) atau ke ODP (distribusi dari
 * ODC). `from` opsional: sumber yang dipilih pemain lewat drag; tanpa itu
 * dipilih ODC aktif terdekat. Null kalau target tidak butuh kabel.
 */
export function cablePlan(game, targetId, { from = null } = {}) {
  const target = game.topology.nodes.get(targetId);
  if (!target || target.status !== 'built' || target.fed || target.kind === 'pop') return null;
  if (workFor(game, targetId)) return null;
  const isOdc = target.kind === 'odc';
  if (from && !sourceAllowed(game, from, targetId)) {
    return {
      blocked: isOdc
        ? 'Feeder ODC harus ditarik dari data center.'
        : `${from} belum bisa jadi sumber: distribusi ditarik dari ODC yang feeder-nya sudah aktif.`,
    };
  }
  // Rute yang sudah diedit pemain (sisi jalan / posisi tiang) dipakai selama sumbernya sama.
  const edit = game.cableEdits?.[targetId] ?? null;
  const source = from ?? (edit && sourceAllowed(game, edit.from, targetId) ? edit.from : null);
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
  const plan = {
    kind,
    from: route.from,
    to: targetId,
    meters: route.meters,
    points: route.points,
    side: route.side ?? 0,
    autoSide,
    edited: Boolean(useEdit && (useEdit.spots || useEdit.side !== autoSide)),
  };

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

  const poles = polePlan(game, route.points, { side: plan.side, spots: useEdit?.spots ?? null });
  const extra = plan.module?.cost ?? 0;
  for (const mode of ['udara', 'galian']) {
    const cable = Math.round(cableCost(kind, route.meters, mode) * regionMods(game).cable);
    const poleCost = mode === 'udara' ? poles.cost : 0;
    plan[mode] = {
      mode,
      cable,
      poles: mode === 'udara' ? poles : null,
      cost: cable + poleCost + extra,
      seconds: Math.max(1, Math.round((cableSeconds(route.meters, mode) + (mode === 'udara' ? poles.fresh * 2 : 0)) * crewFactor)),
    };
  }
  return plan;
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
  game.cableEdits[targetId] = { from: plan.from, side: plan.side, spots };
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

export function startCable(game, targetId, mode, { from = null } = {}) {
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
  const plan = cablePlan(game, targetId, { from });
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

/** Dipanggil game.js saat pekerjaan kabel selesai. */
export function completeWork(game, work) {
  const t = game.topology;
  releaseCrew(game, work.id);
  const target = t.nodes.get(work.targetId);
  const newPoles = [];
  for (const spot of work.poleSpots) {
    if (spot.reuseId) continue;
    const pole = { id: nextId(t, 'pole'), kind: 'pole', x: spot.x, z: spot.z, used: true };
    t.poles.push(pole);
    registerObstacle(t, pole);
    newPoles.push(pole);
  }
  if (target) {
    target.fed = true;
    // poleSpots ikut disimpan: tampilan kabel udara dibangun ulang darinya setelah muat simpanan.
    const info = {
      from: work.from,
      mode: work.mode,
      meters: work.meters,
      points: work.points,
      poles: work.poleSpots.length,
      poleSpots: work.poleSpots.map((s) => ({ x: s.x, z: s.z, reuseId: s.reuseId ?? null })),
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
 * Meter fiber dari OLT sampai ODP (feeder + distribusi), untuk anggaran daya.
 * Rumah menambah drop-nya sendiri.
 */
export function fiberToOdp(game, odp) {
  const odc = game.topology.nodes.get(odp?.odcId);
  return { feeder: odc?.feeder?.meters ?? 0, dist: odp?.backbone?.meters ?? 0 };
}

export { DIST_CORES, FEEDER_CORES, ODC_SPLIT, ODP_SPLIT, OLT_PON_PORTS };
