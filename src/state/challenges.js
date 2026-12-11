/**
 * Tantangan harian. Modul murni (hanya membaca field game).
 *
 * Seed diambil dari tanggal lokal (YYYYMMDD) sehingga semua pemain mendapat tantangan
 * yang sama pada hari yang sama. Tantangan berlangsung satu hari game di atas salinan
 * jaringan mode bebas dan hasilnya dibuang; yang disimpan hanya bintang terbaik per tanggal.
 *
 * Penilaian memakai selisih `game.stats` terhadap baseline yang dicatat saat tantangan mulai.
 */
import { mulberry32 } from '../util/rng.js';
import { rupiahShort } from '../util/format.js';
import { setMode as setWeatherMode } from './weather.js';

// ---------------------------------------------------------------- tanggal

/** 20261209 dari tanggal lokal. */
export function dateSeed(date = new Date()) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function parseSeed(seed) {
  return new Date(Math.floor(seed / 10000), Math.floor((seed % 10000) / 100) - 1, seed % 100);
}

/** Geser tanggal (seed) sebanyak n hari; batas bulan dan tahun ditangani Date. */
export function addDays(seed, n) {
  const d = parseSeed(seed);
  d.setDate(d.getDate() + n);
  return dateSeed(d);
}

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

/** Tujuh hari terakhir (yang terbaru paling kanan) dengan bintang terbaik masing-masing. */
export function calendarDays(results, todaySeed, count = 7) {
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const seed = addDays(todaySeed, -i);
    const date = parseSeed(seed);
    out.push({
      seed,
      label: `${DAY_NAMES[date.getDay()]} ${date.getDate()}`,
      stars: results?.[seed]?.stars ?? null,
      today: i === 0,
    });
  }
  return out;
}

// ---------------------------------------------------------------- hasil tersimpan

const KEEP_DAYS = 45;

export function sanitizeDaily(raw) {
  const out = {};
  const src = raw?.results && typeof raw.results === 'object' ? raw.results : {};
  for (const [key, value] of Object.entries(src)) {
    const seed = Number(key);
    const stars = Number(value?.stars);
    if (!Number.isInteger(seed) || seed < 20000101 || !Number.isInteger(stars) || stars < 0 || stars > 3) continue;
    out[seed] = { stars, id: typeof value.id === 'string' ? value.id : '' };
  }
  const keys = Object.keys(out).sort((a, b) => Number(b) - Number(a)).slice(0, KEEP_DAYS);
  return { results: Object.fromEntries(keys.map((k) => [k, out[k]])) };
}

/** Simpan bintang terbaik per tanggal. `improved` true bila lebih baik dari catatan lama. */
export function recordDaily(daily, seed, stars, id) {
  const old = daily.results[seed]?.stars ?? -1;
  const improved = stars > old;
  if (improved) daily.results[seed] = { stars, id };
  return { daily: sanitizeDaily(daily), improved };
}

// ---------------------------------------------------------------- templat

const d = (game, key) => (game.stats[key] ?? 0) - (game.challenge.base.stats[key] ?? 0);
const ladder = (v, a, b, c) => (v >= c ? 3 : v >= b ? 2 : v >= a ? 1 : 0);
const newNodes = (game, kind) => {
  const base = new Set(game.challenge.base[kind === 'odc' ? 'odcIds' : 'odpIds']);
  return (kind === 'odc' ? game.topology.odcs : game.topology.odps).filter((n) => !base.has(n.id));
};
const homesOn = (game, odpId) => game.topology.houses.filter((h) => h.installed && h.odpId === odpId).length;
const dropAvg = (game) => (d(game, 'installed') ? d(game, 'dropMeters') / d(game, 'installed') : 0);
const dropCost5 = (game) => (d(game, 'installed') ? (d(game, 'dropCost') / d(game, 'installed')) * 5 : 0);

/**
 * Tiap templat: who (penasihat pembuka), mix (komposisi tiket), rules (pengganda tingkat
 * kesulitan), params(r), title/text, starLines (syarat tiap bintang), measure (progres untuk
 * HUD) dan stars (0..3 dari kondisi sekarang).
 */
const TEMPLATES = [
  {
    id: 'no-galian',
    who: 'antok',
    mix: { rtnet: 0.8, noc: 0.2 },
    rules: { spawnMul: 0.55 },
    params: (r) => ({ n: 4 + Math.floor(r() * 3) }),
    title: (p) => `Pasang ${p.n} rumah tanpa galian`,
    text: (p) => `Pasang ${p.n} rumah dalam satu hari tanpa menarik satu pun kabel galian. Pakai kabel udara dan tiang yang sudah ada.`,
    starLines: (p) => [`${p.n} rumah terpasang`, `${p.n + 2} rumah`, `${p.n + 4} rumah`],
    measure: (g, p) => ({ value: d(g, 'installed'), target: p.n, label: `${d(g, 'installed')}/${p.n} rumah${d(g, 'galian') ? ' · galian terpakai!' : ''}`, broken: d(g, 'galian') > 0 }),
    stars: (g, p) => (d(g, 'galian') > 0 ? 0 : ladder(d(g, 'installed'), p.n, p.n + 2, p.n + 4)),
  },
  {
    id: 'soc-streak',
    who: 'rina',
    mix: { soc: 0.65, rtnet: 0.25, noc: 0.1 },
    rules: { spawnMul: 0.45 },
    params: () => ({}),
    title: () => 'Tahan 3 serangan tanpa salah',
    text: () => 'Serangan masuk bertubi-tubi hari ini. Tahan tiga serangan SOC berturut-turut tanpa satu pun mitigasi yang salah.',
    starLines: () => ['3 serangan ditahan', '4 serangan', '5 serangan'],
    measure: (g) => ({ value: d(g, 'mitigated'), target: 3, label: `${d(g, 'mitigated')}/3 serangan${d(g, 'wrong') ? ' · ada yang salah!' : ''}`, broken: d(g, 'wrong') > 0 }),
    stars: (g) => (d(g, 'wrong') > 0 ? 0 : ladder(d(g, 'mitigated'), 3, 4, 5)),
  },
  {
    id: 'noc-sla',
    who: 'antok',
    mix: { noc: 0.75, rtnet: 0.25 },
    rules: { spawnMul: 0.5 },
    params: () => ({}),
    title: () => 'Perbaiki 4 gangguan, SLA tetap 90%',
    text: () => 'Banyak ODP bermasalah hari ini. Selesaikan empat gangguan NOC dan jaga SLA di akhir hari tetap 90% atau lebih.',
    starLines: () => ['4 gangguan, SLA ≥ 90%', '5 gangguan', '6 gangguan'],
    measure: (g) => ({ value: d(g, 'fixed'), target: 4, label: `${d(g, 'fixed')}/4 gangguan · SLA ${Math.round(g.sla)}%`, broken: g.sla < 90 }),
    stars: (g) => (g.sla < 90 ? 0 : ladder(d(g, 'fixed'), 4, 5, 6)),
  },
  {
    id: 'short-drop',
    who: 'antok',
    mix: { rtnet: 0.9, noc: 0.1 },
    rules: { spawnMul: 0.5 },
    params: () => ({}),
    title: () => 'Drop pendek: rata-rata di bawah 40 m',
    text: () => 'Pasang enam rumah dengan kabel drop rata-rata tidak lebih dari 40 m. Taruh tiang ODP di tengah kelompok rumah.',
    starLines: () => ['6 rumah, rata-rata ≤ 40 m', 'rata-rata ≤ 32 m', 'rata-rata ≤ 25 m'],
    measure: (g) => ({ value: d(g, 'installed'), target: 6, label: `${d(g, 'installed')}/6 rumah · rata-rata ${Math.round(dropAvg(g))} m`, broken: false }),
    stars: (g) => (d(g, 'installed') < 6 ? 0 : dropAvg(g) <= 25 ? 3 : dropAvg(g) <= 32 ? 2 : dropAvg(g) <= 40 ? 1 : 0),
  },
  {
    id: 'two-odp',
    who: 'antok',
    mix: { rtnet: 0.9, noc: 0.1 },
    rules: { spawnMul: 0.45 },
    params: () => ({}),
    title: () => 'Dua tiang ODP baru, penuh pelanggan',
    text: () => 'Bangun dua tiang ODP baru, sambungkan dari ODC, lalu isi dengan pelanggan: minimal empat rumah di tiap tiang untuk bintang penuh.',
    starLines: () => ['2 tiang ODP baru tersambung', 'masing-masing ≥ 3 rumah', 'masing-masing ≥ 4 rumah'],
    measure: (g) => {
      const fed = newNodes(g, 'odp').filter((o) => o.fed);
      return { value: fed.length, target: 2, label: `${fed.length}/2 tiang · rumah ${fed.map((o) => homesOn(g, o.id)).join('+') || 0}`, broken: false };
    },
    stars: (g) => {
      const fed = newNodes(g, 'odp').filter((o) => o.fed);
      if (fed.length < 2) return 0;
      const homes = fed.map((o) => homesOn(g, o.id)).sort((a, b) => b - a);
      return homes[1] >= 4 ? 3 : homes[1] >= 3 ? 2 : 1;
    },
  },
  {
    id: 'storm-cash',
    who: 'antok',
    weather: 'badai',
    mix: { noc: 0.6, rtnet: 0.4 },
    rules: { spawnMul: 0.6, wetBias: 0.35 },
    params: () => ({}),
    title: () => 'Badai: kas jangan turun',
    text: () => 'Badai sepanjang hari, kabel udara rawan putus. Tutup hari dengan kas tidak lebih kecil dari saat mulai.',
    starLines: () => ['kas tidak turun', 'kas naik ≥ Rp 1 jt', 'kas naik ≥ Rp 3 jt'],
    measure: (g) => {
      const delta = g.money - g.challenge.base.money;
      return { value: Math.max(0, delta), target: 0, label: `kas ${delta >= 0 ? '+' : '−'}${rupiahShort(Math.abs(delta))}`, broken: delta < 0 };
    },
    stars: (g) => {
      const delta = g.money - g.challenge.base.money;
      return delta >= 3_000_000 ? 3 : delta >= 1_000_000 ? 2 : delta >= 0 ? 1 : 0;
    },
  },
  {
    id: 'new-odc',
    who: 'antok',
    mix: { rtnet: 0.9, noc: 0.1 },
    rules: { spawnMul: 1 },
    params: () => ({}),
    title: () => 'ODC baru dengan 3 tiang ODP',
    text: () => 'Bangun satu ODC baru, tarik feeder-nya, lalu sambungkan tiga tiang ODP ke ODC itu, semuanya dalam satu hari.',
    starLines: () => ['ODC baru tersambung', '+ 2 tiang ODP', '+ 3 tiang ODP'],
    measure: (g) => {
      const odcs = newNodes(g, 'odc').filter((o) => o.fed);
      const ids = new Set(odcs.map((o) => o.id));
      const odps = newNodes(g, 'odp').filter((o) => o.fed && ids.has(o.odcId));
      return { value: odps.length, target: 3, label: `ODC ${odcs.length ? 'aktif' : 'belum'} · ${odps.length}/3 tiang ODP`, broken: false };
    },
    stars: (g) => {
      const odcs = newNodes(g, 'odc').filter((o) => o.fed);
      if (!odcs.length) return 0;
      const ids = new Set(odcs.map((o) => o.id));
      const odps = newNodes(g, 'odp').filter((o) => o.fed && ids.has(o.odcId)).length;
      return odps >= 3 ? 3 : odps >= 2 ? 2 : 1;
    },
  },
  {
    id: 'thrifty',
    who: 'rina',
    mix: { rtnet: 0.9, noc: 0.1 },
    rules: { spawnMul: 0.5 },
    params: () => ({}),
    title: () => 'Hemat: 5 rumah di bawah Rp 900 rb',
    text: () => 'Pasang lima rumah dengan biaya material drop total tidak lebih dari Rp 900 ribu. Drop pendek itu hemat.',
    starLines: () => ['5 rumah ≤ Rp 900 rb', '≤ Rp 800 rb', '≤ Rp 720 rb'],
    measure: (g) => ({ value: d(g, 'installed'), target: 5, label: `${d(g, 'installed')}/5 rumah · per 5 rumah ${rupiahShort(dropCost5(g))}`, broken: false }),
    stars: (g) => (d(g, 'installed') < 5 ? 0 : dropCost5(g) <= 720_000 ? 3 : dropCost5(g) <= 800_000 ? 2 : dropCost5(g) <= 900_000 ? 1 : 0),
  },
  {
    id: 'zero-expired',
    who: 'rina',
    mix: { rtnet: 0.45, noc: 0.35, soc: 0.2 },
    rules: { spawnMul: 0.5 },
    params: () => ({}),
    title: () => 'Nol tiket gagal',
    text: () => 'Selesaikan lima tiket tanpa satu pun yang kedaluwarsa. Satu tiket gagal dan tantangan ini batal.',
    starLines: () => ['5 tiket selesai', '7 tiket', '9 tiket'],
    measure: (g) => ({ value: g.today.completed, target: 5, label: `${g.today.completed}/5 tiket${d(g, 'expired') ? ' · ada yang gagal!' : ''}`, broken: d(g, 'expired') > 0 }),
    stars: (g) => (d(g, 'expired') > 0 ? 0 : ladder(g.today.completed, 5, 7, 9)),
  },
  {
    id: 'rich-day',
    who: 'rina',
    mix: { rtnet: 0.5, noc: 0.3, soc: 0.2 },
    rules: { spawnMul: 0.5 },
    params: () => ({}),
    title: () => 'Hari panen: pemasukan Rp 7 jt',
    text: () => 'Kumpulkan pemasukan Rp 7 juta dalam sehari: biaya pasang, hadiah tiket, dan tagihan pelanggan semuanya dihitung.',
    starLines: () => ['pemasukan ≥ Rp 7 jt', '≥ Rp 9 jt', '≥ Rp 12 jt'],
    measure: (g) => ({ value: g.today.income, target: 7_000_000, label: `pemasukan ${rupiahShort(g.today.income)} / Rp 7,0 jt`, broken: false }),
    stars: (g) => ladder(g.today.income, 7_000_000, 9_000_000, 12_000_000),
  },
];

export const CHALLENGE_IDS = TEMPLATES.map((t) => t.id);
const byId = (id) => TEMPLATES.find((t) => t.id === id);

/** Tantangan untuk satu tanggal (atau templat tertentu untuk uji). Deterministik. */
export function dailyChallenge(seed, templateId = null) {
  const r = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const index = Math.floor(r() * TEMPLATES.length);
  const tpl = templateId ? byId(templateId) : TEMPLATES[index];
  const params = tpl.params(r);
  return {
    id: tpl.id,
    seed,
    who: tpl.who,
    params,
    title: tpl.title(params),
    text: tpl.text(params),
    starLines: tpl.starLines(params),
    mix: tpl.mix,
    rules: tpl.rules,
    weather: tpl.weather ?? null,
  };
}

/** Pilih jenis tiket dari komposisi {rtnet, noc, soc} dan satu roll 0..1. */
export function pickByMix(mix, roll) {
  const entries = Object.entries(mix);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let acc = 0;
  for (const [type, weight] of entries) {
    acc += weight / total;
    if (roll < acc) return type;
  }
  return entries[entries.length - 1][0];
}

/**
 * Mulai tantangan di game yang sedang menjalankan salinan jaringan mode bebas.
 * Hari kembali ke 1; yang dihitung hanya yang terjadi sesudah ini (baseline).
 */
export function startChallenge(game, challenge) {
  game.mode = 'challenge';
  game.status = 'playing';
  game.paused = false;
  game.day = 1;
  game.dayTime = 0;
  game.clock = 6.5 * 60;
  game.sla = 100;
  game.today = { income: 0, expense: 0, completed: 0 };
  game.tickets = [];
  game.activeId = null;
  game.nextSpawn = 4;
  game.levelSnapshot = null;
  if (game.billing) game.billing.pending = null;
  game.challenge = {
    id: challenge.id,
    seed: challenge.seed,
    params: challenge.params,
    title: challenge.title,
    mix: challenge.mix,
    rules: challenge.rules,
    base: {
      stats: { ...game.stats },
      money: game.money,
      odcIds: game.topology.odcs.map((n) => n.id),
      odpIds: game.topology.odps.map((n) => n.id),
    },
  };
  if (challenge.weather) setWeatherMode(game.weather, challenge.weather);
  game.outbox.push({ type: 'challenge-start', challenge: { id: challenge.id, title: challenge.title, seed: challenge.seed } });
  return game.challenge;
}

function current(game) {
  const c = game.mode === 'challenge' ? game.challenge : null;
  const tpl = c ? byId(c.id) : null;
  return tpl ? { c, tpl } : null;
}

/** Progres untuk HUD: {value, target, label, broken} atau null di luar tantangan. */
export function challengeProgress(game) {
  const cur = current(game);
  return cur ? cur.tpl.measure(game, cur.c.params) : null;
}

/** 0..3 bintang dari kondisi sekarang. */
export function challengeStars(game) {
  const cur = current(game);
  return cur ? cur.tpl.stars(game, cur.c.params) : 0;
}

/** Syarat tiap bintang (untuk tooltip dan kartu hasil). */
export function challengeStarLines(game) {
  const cur = current(game);
  return cur ? cur.tpl.starLines(cur.c.params) : ['', '', ''];
}

/** Hasil akhir satu hari tantangan. */
export function challengeOutcome(game) {
  const cur = current(game);
  const stars = challengeStars(game);
  const progress = challengeProgress(game);
  return {
    id: cur?.c.id ?? null,
    seed: cur?.c.seed ?? null,
    title: cur?.c.title ?? '',
    status: stars >= 1 ? 'won' : 'failed',
    passed: stars >= 1,
    stars,
    progress: progress?.label ?? '',
    reason: stars >= 1 ? null : progress?.broken ? `Syarat dilanggar: ${progress.label}.` : `Belum memenuhi syarat: ${progress?.label ?? ''}.`,
    lines: challengeStarLines(game).map((text, i) => ({ text, ok: stars > i })),
    subscribers: game.subscribers,
    money: game.money,
    sla: Math.round(game.sla),
  };
}

/** Komposisi tiket dan penyesuaian aturan untuk tantangan yang sedang berjalan (atau null). */
export function challengeMix(game) {
  return game.mode === 'challenge' ? game.challenge?.mix ?? null : null;
}
