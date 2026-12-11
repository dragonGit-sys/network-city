/**
 * Aturan level kampanye, mode bebas, dan bintang. Modul murni.
 *
 * Angka di LEVELS sengaja dikumpulkan di sini supaya mudah disetel.
 * `game.level == null` = permainan klasik (7 hari, semua jenis tiket, tanpa target):
 * dipakai tes lama dan demo.
 */

export const CLASSIC_DAYS = 7;
export const LEVEL_COUNT = 5;
export const SLA_FOR_STAR2 = 85;

/**
 * days       : panjang level (hari)
 * addCash    : kas tambahan saat level dimulai (level 1 memakai kas awal game)
 * targetSubs : pelanggan total yang harus dicapai di akhir level
 * targetCash : kas akhir untuk bintang 3
 * soc/config : jenis tiket yang dibuka
 * nocLight   : tiket NOC ringan (seperti hari pertama: dominan RT/RW)
 * spawnMul   : pengali jeda antar tiket (kecil = lebih sering)
 * deadlineMul: pengali tenggat tiket (kecil = lebih ketat)
 * wetBias    : tambahan peluang hujan/badai saat cuaca otomatis
 */
export const LEVELS = [
  { id: 1, name: 'Gang Pertama', days: 3, addCash: 0, targetSubs: 8, targetCash: 20_000_000, soc: false, config: false, nocLight: true, spawnMul: 1, deadlineMul: 1, wetBias: 0 },
  { id: 2, name: 'Kebayoran Utara', days: 4, addCash: 10_000_000, targetSubs: 20, targetCash: 28_000_000, soc: false, config: false, nocLight: false, spawnMul: 0.95, deadlineMul: 1, wetBias: 0 },
  { id: 3, name: 'Pusat Kota', days: 5, addCash: 8_000_000, targetSubs: 35, targetCash: 34_000_000, soc: true, config: false, nocLight: false, spawnMul: 0.9, deadlineMul: 0.95, wetBias: 0.05 },
  { id: 4, name: 'Musim Hujan', days: 6, addCash: 6_000_000, targetSubs: 55, targetCash: 40_000_000, soc: true, config: true, nocLight: false, spawnMul: 0.85, deadlineMul: 0.92, wetBias: 0.2 },
  { id: 5, name: 'Kota Penuh', days: 7, addCash: 5_000_000, targetSubs: 80, targetCash: 50_000_000, soc: true, config: true, nocLight: false, spawnMul: 0.8, deadlineMul: 0.85, wetBias: 0.3 },
];

const CLASSIC = {
  id: 0, name: 'Klasik', days: CLASSIC_DAYS, addCash: 0, targetSubs: 0, targetCash: 0,
  soc: true, config: true, nocLight: false, spawnMul: 1, deadlineMul: 1, wetBias: 0,
};

/** Mode bebas/tantangan: kesulitan naik tiap 2 hari. */
export function freeTier(day) {
  return Math.max(0, Math.floor((Math.max(1, day) - 1) / 2));
}

export function freeRules(day) {
  const tier = freeTier(day);
  return {
    id: 0, name: 'Mode bebas', days: Infinity, addCash: 0, targetSubs: 0, targetCash: 0,
    soc: true, config: true, nocLight: false,
    spawnMul: Math.max(0.45, 1 - 0.08 * tier),
    deadlineMul: Math.max(0.6, 1 - 0.06 * tier),
    wetBias: Math.min(0.35, 0.05 * tier),
    tier,
  };
}

export function levelRules(level) {
  return LEVELS[level - 1] ?? null;
}

/** Aturan yang berlaku sekarang untuk `game`. */
export function rulesFor(game) {
  if (game.level == null) return CLASSIC;
  if (game.mode === 'challenge') {
    // Tantangan: aturan mode bebas hari pertama, disesuaikan templat (jeda tiket, cuaca, tenggat).
    return { ...freeRules(game.day), ...(game.challenge?.rules ?? {}) };
  }
  if (game.mode === 'free') return freeRules(game.day);
  return levelRules(game.level) ?? CLASSIC;
}

/** Cek kondisi bintang saat ini. Bintang bersifat bertingkat. */
export function starConditions(game) {
  const r = rulesFor(game);
  const target = r.targetSubs > 0 && game.subscribers >= r.targetSubs;
  const sla = game.sla >= SLA_FOR_STAR2;
  const cash = r.targetCash > 0 && game.money >= r.targetCash;
  return { target, sla, cash };
}

/** 0..3 bintang: target → + SLA ≥ 85% → + kas ≥ target kas. */
export function starsFor(game) {
  const c = starConditions(game);
  if (!c.target) return 0;
  if (!c.sla) return 1;
  return c.cash ? 3 : 2;
}

/** Hasil akhir level kampanye yang baru selesai (dipanggil di akhir hari terakhir). */
export function levelOutcome(game) {
  const r = rulesFor(game);
  const stars = starsFor(game);
  const won = stars >= 1;
  return {
    level: game.level,
    status: won ? 'won' : 'failed',
    stars,
    reason: won ? null : `Target ${r.targetSubs} pelanggan belum tercapai (${game.subscribers}).`,
    subscribers: game.subscribers,
    sla: Math.round(game.sla),
    money: game.money,
  };
}

/** Teks untuk chip target di HUD. */
export function targetLabel(game) {
  if (game.level == null) return '';
  if (game.mode === 'free') return `Mode bebas · Hari ${game.day} · ${game.subscribers} pelanggan`;
  if (game.mode === 'challenge') return '';
  const r = levelRules(game.level);
  if (!r) return '';
  return `Level ${r.id} · ${Math.min(game.subscribers, 9999)}/${r.targetSubs} pelanggan · Hari ${Math.min(game.day, r.days)}/${r.days}`;
}

/** Penjelasan syarat tiap bintang (tooltip). */
export function starHints(game) {
  const r = rulesFor(game);
  if (!r.targetSubs) return ['', '', ''];
  const rp = (n) => `Rp ${(n / 1_000_000).toLocaleString('id-ID')} jt`;
  return [
    `★ ${r.targetSubs} pelanggan di akhir level`,
    `★★ SLA ${SLA_FOR_STAR2}% atau lebih`,
    `★★★ kas akhir ${rp(r.targetCash)} atau lebih`,
  ];
}
