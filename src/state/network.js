/**
 * Model FTTH/GPON sederhana tapi mengikuti praktik lapangan.
 *
 *   OLT (data center) ── feeder 96 core ──▶ ODC ── splitter 1:4 ──▶
 *   distribusi 12 core ──▶ ODP (tiang) ── splitter 1:8 ──▶ drop 1 core ──▶ rumah
 *
 * 1 port PON OLT = 1 core feeder = 1 modul splitter 1:4 di ODC
 *   = 4 output distribusi = 4 ODP × 8 port = 32 rumah (rasio 1:32).
 */

// ---- Kapasitas ----
export const OLT_PON_PORTS = 16;
export const FEEDER_CORES = 96;
export const DIST_CORES = 12;
export const ODC_SPLIT = 4; // splitter 1:4
export const ODC_MAX_SPLITTERS = 12; // slot modul di kabinet ODC
export const ODP_SPLIT = 8; // splitter 1:8 = port ODP
export const DROP_CORES = 1;
/** Pilihan kabel feeder. 96 core = kabel default lama. */
export const FEEDER_CORE_OPTIONS = [8, 16, 48, 96];
/** Pengali harga kabel feeder per jumlah core (96 = harga lama). */
export const FEEDER_CORE_PRICE = { 8: 0.3, 16: 0.45, 48: 0.7, 96: 1 };

// ---- Redaman optik ----
export const OLT_TX = 3;
export const SPLITTER_LOSS = { 4: 7.2, 8: 10.5 };
export const CONNECTOR_LOSS = 2;
export const SPLICE_EVERY_M = 500;
export const SPLICE_LOSS = 0.1;
export const FIBER_DB_PER_KM = 0.35;
export const ONT_MIN = -27;
export const ONT_MAX = -8;
/** Tiap sadapan feeder menambah redaman (konektor + splitter tap). */
export const TAP_LOSS = 1.5;
/** Redaman cuaca hanya untuk kabel udara; galian kebal cuaca. */
export const WEATHER_DB_PER_KM = { cerah: 0, berawan: 0, hujan: 0.5, badai: 1.2 };
/** Tambahan redaman per km serat yang menempel di tiang (attic/ADSS). */
export const ATTIC_DB_PER_KM = 0.06;
/** Tingkat kualitas sinyal dari Rx efektif (dBm). Di bawah ambang terakhir = mati. */
export const SIGNAL_TIERS = [
  { id: 'sehat', min: -20, label: 'Sehat' },
  { id: 'tipis', min: -24, label: 'Tipis' },
  { id: 'kritis', min: -27, label: 'Kritis' },
];
export const SIGNAL_DEAD = -27;

// ---- Biaya (tuning permainan, bukan harga pasar) ----
export const ODC_COST = 2_500_000; // kabinet + modul splitter pertama
export const SPLITTER_MODULE_COST = 450_000;
export const ODP_COST = 900_000; // tiang ODP + kotak + splitter 1:8
export const POLE_COST = 300_000; // tiang biasa penyangga kabel udara
export const POLE_SPACING = 40; // kabel udara butuh tiang tiap ±40 m
export const POLE_REUSE_RADIUS = 18; // tiang buatan pemain dalam radius ini dipakai ulang
export const POLE_SHARE_RADIUS = 30; // tiang kabel lain dalam radius ini boleh ditumpangi
export const POLE_MAX_SPAN = 60; // bentang tiang terpanjang yang masih aman
export const FIBER_COST_PER_M = 2500; // drop 1 core
export const ACTIVATION_COST = 90_000;
export const INSTALL_FEE = 300_000;

export const CABLE_COST = {
  feeder: { udara: 6_000, galian: 11_000 },
  distribusi: { udara: 3_500, galian: 6_500 },
};
export const CABLE_SPEED = { udara: 12, galian: 7 }; // meter per detik simulasi

/**
 * Anggaran daya dari OLT sampai ONT rumah.
 * `taps` = jumlah sadapan feeder di jalur, `weather` = redaman cuaca (dB).
 * Panggilan lama tanpa opsi menghasilkan angka yang sama.
 * @param {{feeder?:number, dist?:number, drop?:number}|number} meters
 * @param {{taps?:number, weather?:number}} [opts]
 */
export function linkBudget(meters, { taps = 0, weather = 0 } = {}) {
  const m = typeof meters === 'number' ? { feeder: 0, dist: 0, drop: meters } : meters;
  const total = (m.feeder ?? 0) + (m.dist ?? 0) + (m.drop ?? 0);
  const fiber = (total / 1000) * FIBER_DB_PER_KM;
  const splices = Math.ceil(total / SPLICE_EVERY_M) * SPLICE_LOSS;
  const loss = fiber + SPLITTER_LOSS[ODC_SPLIT] + SPLITTER_LOSS[ODP_SPLIT] + CONNECTOR_LOSS + splices + taps * TAP_LOSS + weather;
  const ont = OLT_TX - loss;
  return { loss, ont, total, taps, weather, ok: ont >= ONT_MIN && ont <= ONT_MAX };
}

export function installCost(meters) {
  return Math.round(FIBER_COST_PER_M * meters + ACTIVATION_COST);
}

/**
 * Harga kabel. Feeder dihargai menurut jumlah core (`FEEDER_CORE_PRICE`);
 * tanpa `cores` dipakai 96 core, jadi harga lama tidak berubah.
 */
export function cableCost(kind, meters, mode, cores = FEEDER_CORES) {
  const base = meters * CABLE_COST[kind][mode];
  const factor = kind === 'feeder' ? (FEEDER_CORE_PRICE[cores] ?? 1) : 1;
  return Math.round(base * factor);
}

export function cableSeconds(meters, mode) {
  return Math.max(8, Math.round(meters / CABLE_SPEED[mode]));
}

/** Jumlah tiang penyangga yang dibutuhkan kabel udara sepanjang `meters`. */
export function polesNeeded(meters) {
  return Math.max(0, Math.ceil(meters / POLE_SPACING) - 1);
}
