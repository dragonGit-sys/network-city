/**
 * Kampanye: pindah level, ulangi level, dan progres bintang. Modul murni.
 *
 * Jaringan, pelanggan, dan kas terbawa antar-level. Tiap level dimulai dengan
 * `levelSnapshot` (simpanan awal level) supaya level yang gagal bisa diulang
 * dari kondisi awalnya, bukan dari nol.
 */
import { levelRules, LEVEL_COUNT } from './levels.js';
import { serializeGame, restoreGame, isValidSave } from './save.js';

/** Progres kampanye yang disimpan antar sesi (JSON biasa). */
export function createProgress() {
  return { unlocked: 1, stars: Array(LEVEL_COUNT).fill(0), finished: false };
}

/** Pulihkan progres dari data mentah; apa pun yang rusak diganti nilai awal. */
export function sanitizeProgress(raw) {
  const base = createProgress();
  if (!raw || typeof raw !== 'object') return base;
  const stars = Array.isArray(raw.stars) ? raw.stars : [];
  base.stars = base.stars.map((_, i) => {
    const n = Number(stars[i]);
    return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 0;
  });
  const unlocked = Number(raw.unlocked);
  base.unlocked = Number.isInteger(unlocked) ? Math.min(LEVEL_COUNT, Math.max(1, unlocked)) : 1;
  // Level terbuka minimal sampai level berikutnya dari level yang sudah berbintang.
  base.stars.forEach((s, i) => {
    if (s >= 1) base.unlocked = Math.max(base.unlocked, Math.min(LEVEL_COUNT, i + 2));
  });
  base.finished = Boolean(raw.finished) && base.stars[LEVEL_COUNT - 1] >= 1;
  return base;
}

/** Catat hasil level; bintang terbaik yang disimpan. Mengembalikan progres yang sama. */
export function recordLevelResult(progress, level, stars) {
  if (!(level >= 1 && level <= LEVEL_COUNT)) return progress;
  progress.stars[level - 1] = Math.max(progress.stars[level - 1] ?? 0, stars);
  if (stars >= 1) {
    progress.unlocked = Math.max(progress.unlocked, Math.min(LEVEL_COUNT, level + 1));
    if (level === LEVEL_COUNT) progress.finished = true;
  }
  return progress;
}

export function totalStars(progress) {
  return progress.stars.reduce((s, n) => s + n, 0);
}

export const MAX_STARS = LEVEL_COUNT * 3;

export function isUnlocked(progress, level) {
  return level >= 1 && level <= progress.unlocked;
}

/** Simpan keadaan sekarang sebagai awal level (tanpa snapshot bersarang). */
export function snapshotLevel(game) {
  game.levelSnapshot = null;
  game.levelSnapshot = serializeGame(game);
  return game.levelSnapshot;
}

/**
 * Mulai level `n` di jaringan yang sama: hari kembali ke 1, kas bertambah
 * `addCash`, SLA kembali penuh, tiket lama dibuang. Reputasi dan pelanggan terbawa.
 */
export function startLevel(game, n) {
  const rules = levelRules(n);
  if (!rules) return false;
  game.level = n;
  game.mode = 'campaign';
  game.status = 'playing';
  game.paused = false;
  game.day = 1;
  game.dayTime = 0;
  game.clock = 6.5 * 60;
  game.money += rules.addCash;
  game.sla = 100;
  game.today = { income: 0, expense: 0, completed: 0 };
  game.tickets = [];
  game.activeId = null;
  game.nextSpawn = 6;
  if (game.billing) game.billing.pending = null;
  game.weather.wetBias = rules.wetBias;
  game.outbox.push({ type: 'level-start', level: n, name: rules.name });
  snapshotLevel(game);
  return true;
}

// ---------------------------------------------------------------- mode bebas

/** Rekor mode bebas (disimpan antar sesi, tidak terhapus saat kalah atau ulang kampanye). */
export function createRecords() {
  return { bestDay: 0, bestSubs: 0, bestMoney: 0 };
}

export function sanitizeRecords(raw) {
  const out = createRecords();
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(out)) {
    const n = Number(raw[key]);
    out[key] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  return out;
}

/**
 * Catat satu proses mode bebas. `broke` memuat rekor yang terpecahkan:
 * 'day' (hari terlama), 'subs' (pelanggan terbanyak), 'money' (kas tertinggi).
 * Hanya nilai yang lebih besar dari rekor lama yang dihitung memecahkan rekor.
 */
export function recordFreeRun(records, { day = 0, subscribers = 0, money = 0 } = {}) {
  const broke = [];
  if (day > records.bestDay) {
    records.bestDay = day;
    broke.push('day');
  }
  if (subscribers > records.bestSubs) {
    records.bestSubs = subscribers;
    broke.push('subs');
  }
  if (money > records.bestMoney) {
    records.bestMoney = money;
    broke.push('money');
  }
  return { records, broke };
}

/**
 * Mulai mode bebas di jaringan akhir level 5: tanpa batas hari, hari kembali ke 1
 * (kesulitan naik tiap 2 hari dari sana). Mengembalikan simpanan awal mode bebas
 * ("Mulai lagi mode bebas" memakainya), atau null bila belum menamatkan level 5.
 */
export function startFree(game) {
  if (game.mode !== 'campaign' || game.level !== LEVEL_COUNT || game.status !== 'won') return null;
  game.mode = 'free';
  game.status = 'playing';
  game.paused = false;
  game.day = 1;
  game.dayTime = 0;
  game.clock = 6.5 * 60;
  game.sla = 100;
  game.today = { income: 0, expense: 0, completed: 0 };
  game.tickets = [];
  game.activeId = null;
  game.nextSpawn = 6;
  game.levelSnapshot = null;
  if (game.billing) game.billing.pending = null;
  game.weather.wetBias = 0;
  game.outbox.push({ type: 'free-start' });
  return serializeGame(game);
}

/** Pulihkan data mode bebas dari penyimpanan: rekor dan simpanan awal yang sah (atau null). */
export function sanitizeFree(raw) {
  const records = sanitizeRecords(raw?.records);
  const snapshot = raw?.snapshot && isValidSave(raw.snapshot) && raw.snapshot.game.mode === 'free' ? raw.snapshot : null;
  return { records, snapshot };
}

/** Lanjut ke level berikutnya setelah level ini dimenangkan. */
export function nextLevel(game) {
  if (game.mode !== 'campaign' || game.status !== 'won' || game.level == null) return false;
  if (game.level >= LEVEL_COUNT) return false;
  return startLevel(game, game.level + 1);
}

/**
 * Ulangi level dari simpanan awalnya: jaringan dan kas kembali ke saat level
 * dimulai. Mengembalikan null bila snapshot hilang atau tidak cocok.
 */
export function retryLevel(game) {
  const snapshot = game.levelSnapshot;
  if (!snapshot) return null;
  const restored = restoreGame(game, snapshot, { reset: true });
  if (!restored) return null;
  game.levelSnapshot = snapshot;
  game.paused = false;
  game.status = 'playing';
  return game;
}
