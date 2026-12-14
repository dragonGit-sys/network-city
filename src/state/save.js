/**
 * Simpan & muat progres. Modul murni (tanpa DOM/Three): mengubah state game
 * menjadi JSON biasa dan menyusunnya kembali di atas topologi baru yang
 * dibangun dari data kota yang sama.
 *
 * Yang disimpan hanya bagian dinamis. Graf jalan, indeks lahan, rumah calon
 * pelanggan dan posisi data center diturunkan ulang dari city.json saat boot.
 */
import { mulberry32 } from '../util/rng.js';
import { recomputeCoverage, relocatePop } from './topology.js';
import { createMarketing } from './marketing.js';
import { FOOTPRINT } from './siting.js';
import { REGIONS, DEFAULT_REGION, sanitizeRegion } from './regions.js';

export const SAVE_VERSION = 2;

/** Field game yang berupa data biasa dan disalin apa adanya. */
const GAME_FIELDS = [
  'status', 'speed', 'elapsed', 'dayTime', 'day', 'clock', 'money', 'sla', 'reputation', 'subscribers',
  'activeId', 'nextSpawn', 'nextTicketId', 'stats', 'today', 'history', 'works', 'builds', 'nextWorkId',
  'network', 'weather', 'tutorial', 'billing', 'level', 'mode', 'cableEdits', 'dc', 'region', 'regionLocked',
  'crew', 'finance', 'marketing',
];

/** Field node yang tidak ikut disimpan: objek Three.js dan referensi rumah (diturunkan ulang). */
const NODE_SKIP = new Set(['mesh', 'houses']);

const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function plainNode(node) {
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (NODE_SKIP.has(key) || typeof value === 'function') continue;
    out[key] = plain(value);
  }
  return out;
}

/** Sidik data kota: simpanan dari dataset lain tidak boleh dimuat. */
export function cityFingerprint(topology) {
  // Titik Pusat Kota tetap (bukan posisi data center sekarang): data center bisa pindah wilayah.
  const base = topology.basePop ?? topology.pop;
  return `${topology.houses.length}:${topology.component.ids.size}:${Math.round(base.x)},${Math.round(base.z)}`;
}

/**
 * State game → objek JSON biasa. `levelSnapshot` (simpanan awal level, untuk
 * "Ulangi level") ikut di tingkat atas; snapshot itu sendiri tidak membawa
 * snapshot lain supaya ukurannya tidak menumpuk.
 */
export function serializeGame(game, { now = Date.now() } = {}) {
  const t = game.topology;
  const data = {
    version: SAVE_VERSION,
    savedAt: now,
    city: cityFingerprint(t),
    rng: game.rng.getState?.() ?? null,
    levelSnapshot: game.levelSnapshot ?? null,
    game: {},
    tickets: plain(game.tickets),
    topology: {
      counters: plain(t.counters),
      odcs: t.odcs.map(plainNode),
      odps: t.odps.map(plainNode),
      poles: t.poles.map(plainNode),
      towers: (t.towers ?? []).map(plainNode),
      installed: t.houses.filter((h) => h.installed).map((h) => [h.id, h.odpId]),
    },
  };
  for (const key of GAME_FIELDS) {
    if (game[key] !== undefined) data.game[key] = plain(game[key]);
  }
  return data;
}

/** Ringkasan untuk kartu "Lanjutkan". Null kalau data tidak bisa dipakai. */
export function saveSummary(data) {
  if (!isValidSave(data)) return null;
  const g = data.game;
  return {
    day: g.day,
    clock: g.clock,
    money: g.money,
    subscribers: g.subscribers,
    savedAt: data.savedAt,
    tutorial: Boolean(g.tutorial?.active),
    level: g.level ?? null,
    mode: g.mode ?? 'campaign',
  };
}

/**
 * Kenapa simpanan tidak bisa dipakai: 'versi-lama' (format sebelum level),
 * 'rusak', atau null bila baik-baik saja. Untuk pesan yang jelas ke pemain.
 */
export function saveProblem(data, topology = null) {
  if (!data || typeof data !== 'object') return 'rusak';
  if (Number.isInteger(data.version) && data.version < SAVE_VERSION) return 'versi-lama';
  return isValidSave(data, topology) ? null : 'rusak';
}

/** Bentuk dasar simpanan benar, versinya sama, dan (bila diberi topologi) kotanya sama. */
export function isValidSave(data, topology = null) {
  if (!data || typeof data !== 'object') return false;
  if (data.version !== SAVE_VERSION) return false;
  const g = data.game;
  if (!g || typeof g !== 'object' || g.status !== 'playing') return false;
  if (!Number.isFinite(g.money) || !Number.isFinite(g.elapsed) || !Number.isFinite(g.day)) return false;
  if (g.level != null && !(Number.isInteger(g.level) && g.level >= 1 && g.level <= 5)) return false;
  if (g.mode != null && !['campaign', 'free', 'challenge'].includes(g.mode)) return false;
  const t = data.topology;
  if (!t || !Array.isArray(t.odcs) || !Array.isArray(t.odps) || !Array.isArray(t.poles) || !Array.isArray(t.installed)) {
    return false;
  }
  if (!Array.isArray(data.tickets)) return false;
  if (topology && data.city !== cityFingerprint(topology)) return false;
  return true;
}

/**
 * Kembalikan topologi ke keadaan awal: tanpa ODC, ODP, tiang, dan rumah
 * berlangganan (data statis kota tidak disentuh). Dipakai "Ulangi level".
 */
export function resetTopology(t) {
  for (const n of [...t.odcs, ...t.odps, ...(t.towers ?? [])]) {
    t.nodes.delete(n.id);
    t.site?.removeObstacle(n.id);
  }
  for (const p of t.poles) t.site?.removeObstacle(p.id);
  t.odcs = [];
  t.odps = [];
  t.poles = [];
  t.towers = [];
  t.counters = { odc: 0, odp: 0, pole: 0, tower: 0 };
  for (const h of t.houses) {
    h.installed = false;
    h.odpId = null;
    h.distance = Infinity;
  }
}

/**
 * Susun ulang game dari simpanan di atas `game` baru (hasil createGame dengan
 * topologi segar). Mengembalikan game yang sama, atau null bila data ditolak.
 */
export function restoreGame(game, data, { reset = false } = {}) {
  const t = game.topology;
  if (!isValidSave(data, t)) return null;
  if (reset) resetTopology(t);
  if (t.odcs.length || t.odps.length || t.poles.length || (t.towers ?? []).length) return null; // harus topologi segar
  game.levelSnapshot = data.levelSnapshot ? plain(data.levelSnapshot) : null;

  for (const key of GAME_FIELDS) {
    if (data.game[key] !== undefined) game[key] = plain(data.game[key]);
  }
  game.paused = true; // permainan yang dilanjutkan dibuka dalam keadaan dijeda
  // Simpanan lama belum punya pemasaran: pakai nilai awal yang aman.
  game.marketing = { ...createMarketing(), ...(game.marketing ?? {}) };
  game.tickets = plain(data.tickets);
  // Penanda sesi POV (naik van, sudah di lokasi) tidak berlaku setelah muat: van dikirim
  // ulang dari data center, jadi pemain belum menumpang dan belum berada di lokasi.
  for (const ticket of game.tickets) {
    if (ticket?.payload) {
      delete ticket.payload.ride;
      delete ticket.payload.onSite;
    }
  }
  game.outbox = [];
  game.routeCache = new Map();
  if (Number.isFinite(data.rng)) game.rng = mulberry32(data.rng);

  // Simpanan lama tanpa wilayah = Pusat Kota. Data center ikut dipindah sebelum node lain dipasang.
  game.region = sanitizeRegion(game.region);
  if (game.region !== DEFAULT_REGION) relocatePop(t, REGIONS[game.region].at);

  t.counters = { ...t.counters, tower: 0, ...plain(data.topology.counters) };
  t.odcs = data.topology.odcs.map((n) => ({ ...plain(n) }));
  t.odps = data.topology.odps.map((n) => ({ ...plain(n), houses: [] }));
  t.poles = data.topology.poles.map((n) => ({ ...plain(n) }));
  // Menara SUTET ditambahkan belakangan: simpanan lama tidak punya daftarnya.
  t.towers = (data.topology.towers ?? []).map((n) => ({ ...plain(n) }));
  for (const node of [...t.odcs, ...t.odps, ...t.towers]) {
    t.nodes.set(node.id, node);
    t.site?.addObstacle(node.id, node.x, node.z, FOOTPRINT[node.kind] ?? 1);
  }
  for (const pole of t.poles) t.site?.addObstacle(pole.id, pole.x, pole.z, FOOTPRINT.pole ?? 1);

  for (const [id, odpId] of data.topology.installed) {
    const house = game.housesById.get(id);
    if (!house) continue;
    house.installed = true;
    house.odpId = odpId;
  }
  recomputeCoverage(t);
  return game;
}
