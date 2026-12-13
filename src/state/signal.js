/**
 * Model kualitas sinyal (redaman) dari OLT sampai ONT. Modul murni tanpa
 * Three/DOM supaya bisa diuji langsung.
 *
 * Dua angka Rx:
 *  - `design`   tanpa cuaca, dipakai untuk izin pemasangan.
 *  - `effective` dengan cuaca (hanya kabel udara), dipakai efek operasional.
 */
import {
  ATTIC_DB_PER_KM,
  CONNECTOR_LOSS,
  FIBER_DB_PER_KM,
  ODC_SPLIT,
  ODP_SPLIT,
  OLT_TX,
  SIGNAL_DEAD,
  SIGNAL_TIERS,
  SPLICE_EVERY_M,
  SPLICE_LOSS,
  SPLITTER_LOSS,
  TAP_LOSS,
  WEATHER_DB_PER_KM,
} from './network.js';

/** Tingkat kualitas dari Rx efektif: sehat / tipis / kritis / mati. */
export function tierOf(rx) {
  if (typeof rx !== 'number' || Number.isNaN(rx)) return 'mati';
  if (rx < SIGNAL_DEAD) return 'mati';
  for (const tier of SIGNAL_TIERS) if (rx >= tier.min) return tier.id;
  return 'mati';
}

export const TIER_LABEL = { sehat: 'Sehat', tipis: 'Tipis', kritis: 'Kritis', mati: 'Mati' };

/** Bobot pemilihan tiket NOC menurut tingkat sinyal ODP. */
export const TIER_WEIGHT = { sehat: 1, tipis: 2.5, kritis: 5, mati: 5 };
/** Tambahan peluang LOS: jaringan buruk lebih sering putus total. */
export const TIER_LOS_BIAS = { sehat: 0, tipis: 0.1, kritis: 0.3, mati: 0.3 };
export const tierLosBias = (tier) => TIER_LOS_BIAS[tier] ?? 0;
/** Pengali kompensasi tagihan saat tutup buku. */
export const TIER_BILL = { sehat: 1, tipis: 0.9, kritis: 0.7, mati: 0.7 };

/**
 * Rincian anggaran redaman.
 * @param {object} p
 * @param {number} [p.feederKm] panjang feeder OLT→ODC (km)
 * @param {number} [p.distKm] panjang distribusi ODC→ODP (km)
 * @param {number} [p.dropKm] panjang drop ODP→rumah (km)
 * @param {number} [p.atticKm] panjang serat yang menempel di tiang (km)
 * @param {number} [p.taps] jumlah sadapan feeder di jalur
 * @param {'udara'|'galian'} [p.mode] mode kabel feeder
 * @param {string} [p.weather] cuaca saat ini
 */
export function signalBreakdown({
  feederKm = 0,
  distKm = 0,
  dropKm = 0,
  atticKm = 0,
  taps = 0,
  mode = 'udara',
  weather = 'cerah',
} = {}) {
  const cableKm = Math.max(0, feederKm) + Math.max(0, distKm) + Math.max(0, dropKm);
  const atticKm2 = Math.max(0, atticKm);
  const trunkKm = cableKm + atticKm2;
  const fiber = cableKm * FIBER_DB_PER_KM;
  const attic = atticKm2 * ATTIC_DB_PER_KM;
  const spliceKm = Math.max(0, feederKm) + Math.max(0, distKm) + Math.max(0, dropKm);
  const splices = Math.ceil(spliceKm * 1000 / SPLICE_EVERY_M) * SPLICE_LOSS;
  const tapLoss = Math.max(0, taps) * TAP_LOSS;
  const splitLoss = SPLITTER_LOSS[ODC_SPLIT] + SPLITTER_LOSS[ODP_SPLIT];
  const connector = CONNECTOR_LOSS;
  const weatherDb = mode === 'udara' ? trunkKm * (WEATHER_DB_PER_KM[weather] ?? 0) : 0;

  const rows = [
    { key: 'olt', label: 'OLT', db: OLT_TX },
    { key: 'feeder', label: 'Serat feeder', db: -(Math.max(0, feederKm) * FIBER_DB_PER_KM + splices / 2) },
    { key: 'taps', label: `Sadapan ×${Math.max(0, taps)}`, db: -tapLoss },
    { key: 'splitter', label: `Splitter 1:${ODC_SPLIT} + 1:${ODP_SPLIT}`, db: -splitLoss },
    { key: 'dist', label: 'Serat distribusi', db: -(Math.max(0, distKm) * FIBER_DB_PER_KM + splices / 2) },
    { key: 'drop', label: 'Drop + konektor', db: -(Math.max(0, dropKm) * FIBER_DB_PER_KM + connector + attic) },
    { key: 'cuaca', label: 'Cuaca', db: -weatherDb },
  ];
  const design = OLT_TX - (fiber + splices + tapLoss + splitLoss + connector + attic);
  const effective = design - weatherDb;
  return {
    rows,
    trunkKm,
    fiber,
    splices,
    taps: Math.max(0, taps),
    weatherDb,
    design,
    effective,
    tier: tierOf(effective),
    designTier: tierOf(design),
  };
}

export const rxDesign = (p) => signalBreakdown(p).design;

/**
 * Keringanan tagihan harian menurut kualitas layanan. Pelanggan yang link-nya
 * mati tidak ditagih; yang redamannya kritis dapat potongan.
 */
export const SERVICE_REBATE = { sehat: 0, tipis: 0, kritis: 0.35, mati: 1 };

/** Status pelanggan yang dipakai UI dan tagihan. */
export const SERVICE_STATUS = { sehat: 'aktif', tipis: 'aktif', kritis: 'lambat', mati: 'putus' };
export const rxEffective = (p) => signalBreakdown(p).effective;
