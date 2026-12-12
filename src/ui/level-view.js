/**
 * Teks dan data tampilan untuk level kampanye. Modul murni (tanpa DOM) supaya
 * bisa dites; hud.js hanya merangkainya menjadi HTML.
 */
import { LEVELS, SLA_FOR_STAR2, levelRules } from '../state/levels.js';
import { isUnlocked, totalStars, MAX_STARS } from '../state/campaign.js';
import { rupiahShort } from '../util/format.js';
import { starIcon } from './icons.js';

export const starGlyphs = (n, max = 3) => '★'.repeat(n) + '☆'.repeat(Math.max(0, max - n));

/** Sama dengan starGlyphs, tapi ikon SVG: bintang kosong digambar garis tipis. */
export const starHtml = (n, max = 3) =>
  Array.from({ length: max }, (_, i) =>
    `<i class="star" data-lit="${i < n}">${starIcon(i < n)}</i>`).join('');

/** Satu baris per level untuk peta level di kartu awal. */
export function levelMap(progress) {
  return LEVELS.map((l) => {
    const stars = progress.stars[l.id - 1] ?? 0;
    const locked = !isUnlocked(progress, l.id);
    return {
      id: l.id,
      name: l.name,
      days: l.days,
      targetSubs: l.targetSubs,
      stars,
      locked,
      state: locked ? 'terkunci' : stars > 0 ? 'selesai' : 'terbuka',
    };
  });
}

export function progressLine(progress) {
  return `${totalStars(progress)}/${MAX_STARS} bintang`;
}

/**
 * Isi kartu akhir level dari event `level-end`.
 * @param {{level:number,status:string,stars:number,reason?:string,subscribers:number,sla:number,money:number}} outcome
 */
export function levelResultView(outcome, progress) {
  const rules = levelRules(outcome.level);
  const won = outcome.status === 'won';
  const last = outcome.level >= LEVELS.length;
  const lines = [
    { text: `${rules.targetSubs} pelanggan (kamu ${outcome.subscribers})`, ok: outcome.subscribers >= rules.targetSubs },
    { text: `SLA ${SLA_FOR_STAR2}% atau lebih (kamu ${outcome.sla}%)`, ok: outcome.sla >= SLA_FOR_STAR2 },
    { text: `Kas ${rupiahShort(rules.targetCash)} atau lebih (kamu ${rupiahShort(outcome.money)})`, ok: outcome.money >= rules.targetCash },
  ];
  let lede;
  if (!won) lede = outcome.reason ?? 'Level belum berhasil.';
  else if (outcome.stars === 1) lede = 'Target tercapai. Jaga SLA di atas 85% untuk bintang kedua.';
  else if (outcome.stars === 2) lede = 'SLA terjaga. Tambah kas akhir untuk bintang ketiga.';
  else lede = 'Sempurna: target, SLA, dan kas semuanya terlampaui.';
  return {
    won,
    level: outcome.level,
    name: rules.name,
    title: won ? `Level ${outcome.level} selesai` : `Level ${outcome.level} belum berhasil`,
    lede,
    stars: won ? outcome.stars : 0,
    lines,
    stats: [
      { label: 'Pelanggan', value: `${outcome.subscribers}/${rules.targetSubs}` },
      { label: 'SLA', value: `${outcome.sla}%` },
      { label: 'Kas akhir', value: rupiahShort(outcome.money) },
      { label: 'Total bintang', value: progressLine(progress) },
    ],
    action: won ? (last ? 'finish' : 'next') : 'retry',
    nextName: won && !last ? LEVELS[outcome.level].name : null,
  };
}

/** Rekap kampanye untuk kartu tamat. */
export function campaignSummary(progress) {
  const total = totalStars(progress);
  return {
    total,
    max: MAX_STARS,
    perfect: total === MAX_STARS,
    lines: LEVELS.map((l) => ({ id: l.id, name: l.name, stars: progress.stars[l.id - 1] ?? 0 })),
  };
}

/**
 * Isi kartu "mode bebas berakhir". `broke` = rekor yang terpecahkan proses ini
 * (dari recordFreeRun); `records` sudah memuat nilai terbarunya.
 */
export function freeEndView(run, records, broke = []) {
  return {
    title: `Mode bebas berakhir di hari ${run.day}`,
    reason: run.reason ?? '',
    newRecord: broke.length > 0,
    stats: [
      { label: 'Hari bertahan', value: String(run.day), best: `rekor ${records.bestDay}`, record: broke.includes('day') },
      { label: 'Pelanggan', value: String(run.subscribers), best: `rekor ${records.bestSubs}`, record: broke.includes('subs') },
      { label: 'Kas', value: rupiahShort(run.money), best: `rekor ${rupiahShort(records.bestMoney)}`, record: broke.includes('money') },
    ],
  };
}

export function recordsLine(records) {
  if (!records || (!records.bestDay && !records.bestSubs)) return '';
  return `Rekor mode bebas: hari ${records.bestDay} · ${records.bestSubs} pelanggan · kas ${rupiahShort(records.bestMoney)}`;
}
