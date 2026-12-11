/**
 * Cuaca yang ikut memengaruhi permainan. Modul murni: tidak menyentuh Three/DOM.
 *
 * mode  : 'auto' | 'cerah' | 'hujan' | 'badai' (pilihan pemain di dock)
 * kind  : cuaca yang sedang berlaku: 'cerah' | 'berawan' | 'hujan' | 'badai'
 * Hujan dan badai membuat kabel udara lebih sering bermasalah (tiket NOC naik,
 * gejala putus/LOS lebih sering) dan van teknisi melaju lebih pelan.
 */

export const WEATHER_MODES = ['auto', 'cerah', 'hujan', 'badai'];
export const WEATHER_NAME = { cerah: 'Cerah', berawan: 'Berawan', hujan: 'Hujan', badai: 'Badai' };

const MODIFIERS = {
  cerah: { nocBias: 0, losBias: 0, vanSpeedMul: 1 },
  berawan: { nocBias: 0, losBias: 0, vanSpeedMul: 1 },
  hujan: { nocBias: 0.15, losBias: 0.1, vanSpeedMul: 0.8 },
  badai: { nocBias: 0.3, losBias: 0.25, vanSpeedMul: 0.6 },
};

function rng(w) {
  w.seed = (Math.imul(w.seed, 1664525) + 1013904223) >>> 0;
  return w.seed / 4294967296;
}

export function createWeather(seed = 424242) {
  const w = { mode: 'auto', kind: 'cerah', seed: seed >>> 0, clock: 0, next: 0, changed: false };
  w.next = 40 + rng(w) * 60;
  return w;
}

/** Roll cuaca otomatis: mirip sebelumnya (cerah/berawan/hujan) plus badai kecil. */
export function rollKind(roll, wet = 0) {
  // `wet` (0..0.35, dari level/mode bebas) menggeser peluang ke hujan dan badai.
  if (roll < 0.5 - wet) return 'cerah';
  if (roll < 0.8 - wet * 0.8) return 'berawan';
  if (roll < 0.94 - wet * 0.3) return 'hujan';
  return 'badai';
}

export function setMode(w, mode) {
  if (!WEATHER_MODES.includes(mode)) return false;
  w.mode = mode;
  const before = w.kind;
  if (mode !== 'auto') w.kind = mode;
  else w.clock = w.next; // langsung roll baru supaya Auto terasa responsif
  w.changed = w.changed || before !== w.kind;
  return true;
}

/** Maju `dt` detik game. Mengembalikan true kalau cuaca berganti. */
export function stepWeather(w, dt) {
  if (w.mode !== 'auto') return false;
  w.clock += dt;
  if (w.clock < w.next) return false;
  w.clock = 0;
  w.next = 55 + rng(w) * 100;
  const before = w.kind;
  w.kind = rollKind(rng(w), w.wetBias ?? 0);
  if (before !== w.kind) {
    w.changed = true;
    return true;
  }
  return false;
}

export function modifiers(w) {
  return MODIFIERS[w?.kind] ?? MODIFIERS.cerah;
}

/** Tingkat basah 0..1 untuk visual (kabut, hujan, awan). */
export function wetness(kind) {
  return kind === 'badai' ? 1 : kind === 'hujan' ? 0.7 : kind === 'berawan' ? 0.3 : 0;
}

/** Pesan toast saat cuaca berganti; null kalau tidak perlu diumumkan. */
export function weatherNotice(kind) {
  if (kind === 'hujan') return { title: 'Hujan turun', body: 'Risiko gangguan kabel naik, van melambat.', tone: 'warn' };
  if (kind === 'badai') return { title: 'Badai petir', body: 'Gangguan NOC jauh lebih sering, van berjalan pelan.', tone: 'bad' };
  if (kind === 'cerah') return { title: 'Cuaca cerah', body: 'Jaringan kembali normal.', tone: 'ok' };
  return null;
}
