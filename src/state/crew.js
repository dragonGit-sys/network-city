import { hashString } from './citizens.js';

/**
 * Kru perusahaan. Murni state (tanpa DOM): roster, rekrutmen, gaji, laporan keuangan.
 * Satu "bulan" gajian = MONTH_DAYS hari game. Gaji menumpuk tiap hari dan dibayar penuh saat gajian;
 * pegawai baru hanya dihitung sejak hari dia masuk. Tiga kru awal sudah termasuk DAILY_OPEX.
 */
export const MONTH_DAYS = 5;

export const SKILLS = {
  lapangan: { key: 'lapangan', label: 'Lapangan', detail: 'Tiang, kabel, drop, ODC dan ODP' },
  noc: { key: 'noc', label: 'Teknisi NOC', detail: 'Memperbaiki gangguan jaringan' },
  security: { key: 'security', label: 'Security', detail: 'Menahan serangan SOC' },
  engineer: { key: 'engineer', label: 'Network Engineer', detail: 'Tiket konfigurasi' },
  humas: { key: 'humas', label: 'Humas', detail: 'Pemicu permintaan wilayah dan awareness' },
};
export const SKILL_ORDER = ['lapangan', 'noc', 'security', 'engineer', 'humas'];

/** Pengali durasi kerja: tanpa kru berskill lebih lambat; level 1 = kecepatan permainan sebelum kru ada. */
export const SOLO_FACTOR = 1.6;
export const LEVEL_FACTOR = { 1: 1, 2: 0.75, 3: 0.55 };
/** Gaji per bulan (MONTH_DAYS hari game). */
export const LEVEL_SALARY = { 1: 1_000_000, 2: 1_800_000, 3: 3_000_000 };
/** Peluang sukses saat tugas SOC/konfigurasi diserahkan ke kru, menurut level. */
export const LEVEL_SUCCESS = { 1: 0.6, 2: 0.8, 3: 0.95 };

export const PRESETS = {
  pembangun: {
    key: 'pembangun',
    label: 'Tim Pembangun',
    blurb: 'Fokus kecepatan pasang tiang dan kabel. NOC, SOC, dan konfigurasi kamu tangani sendiri di awal.',
    members: [
      { skill: 'lapangan', level: 2 },
      { skill: 'lapangan', level: 1 },
      { skill: 'lapangan', level: 1 },
    ],
  },
  seimbang: {
    key: 'seimbang',
    label: 'Tim Seimbang',
    blurb: 'Satu orang tiap bidang dasar, semuanya level rendah. Bisa menangani pasang, gangguan, dan serangan.',
    members: [
      { skill: 'lapangan', level: 1 },
      { skill: 'noc', level: 1 },
      { skill: 'security', level: 1 },
    ],
  },
  responder: {
    key: 'responder',
    label: 'Tim Responder',
    blurb: 'Kuat menghadapi gangguan dan serangan. Pembangunan lebih lambat.',
    members: [
      { skill: 'noc', level: 2 },
      { skill: 'security', level: 2 },
      { skill: 'lapangan', level: 1 },
    ],
  },
};
export const PRESET_ORDER = ['pembangun', 'seimbang', 'responder'];
export const DEFAULT_PRESET = 'seimbang';

const NAMES = [
  'Budi', 'Sari', 'Joko', 'Dewi', 'Agus', 'Wati', 'Hendra', 'Lestari', 'Bayu', 'Mega', 'Dimas', 'Putri',
  'Eko', 'Yanti', 'Fajar', 'Citra', 'Irfan', 'Nanda', 'Rudi', 'Maya', 'Tono', 'Siska', 'Gilang', 'Ayu',
];

const nameFor = (key) => NAMES[hashString(`nama:${key}`) % NAMES.length];

export const salaryFor = (level) => LEVEL_SALARY[level] ?? LEVEL_SALARY[1];
export const dailyWage = (member) => (member.free ? 0 : Math.round(member.salary / MONTH_DAYS));

function makeMember(game, { skill, level }, { free }) {
  const crew = game.crew;
  const id = `K-${crew.nextId}`;
  crew.nextId += 1;
  return {
    id,
    name: nameFor(`${id}:${skill}`),
    skill,
    level,
    salary: free ? 0 : salaryFor(level),
    free,
    hiredDay: game.day,
    accrued: 0,
    paidDay: null,
    busy: null,
  };
}

export function createCrew() {
  // picked: pemain sudah memilih paket awal (kartu "Pilih tim"); sebelum itu tim bawaan dipakai.
  return { members: [], nextId: 1, candidates: [], nextCandidate: 1, preset: null, picked: false };
}

export function createFinance() {
  return { ledger: [], paidTotal: 0 };
}

/** Hadiah tutorial: satu kru Humas level 1 gratis. Null bila sudah punya Humas gratis. */
export function grantHumas(game) {
  if (game.crew.members.some((m) => m.skill === 'humas' && m.free)) return null;
  const member = makeMember(game, { skill: 'humas', level: 1 }, { free: true });
  game.crew.members.push(member);
  game.outbox.push({ type: 'crew', change: 'join', member: member.id });
  return member;
}

/** Pasang tiga kru awal dari paket. Dipanggil saat game dibuat (bawaan Seimbang) dan saat pemain memilih. */
export function setPreset(game, key, { picked = false } = {}) {
  const preset = PRESETS[key] ?? PRESETS[DEFAULT_PRESET];
  game.crew.members = [];
  game.crew.preset = preset.key;
  game.crew.picked = picked;
  for (const spec of preset.members) game.crew.members.push(makeMember(game, spec, { free: true }));
  if (!game.crew.candidates.length) rollCandidates(game);
  game.outbox.push({ type: 'crew', change: 'preset', preset: preset.key });
  return preset;
}

/** Tiga kandidat baru, stabil terhadap hari dan hitungan kandidat (tidak memakai rng permainan). */
export function rollCandidates(game) {
  const crew = game.crew;
  const day = game.day;
  crew.candidates = [];
  for (let i = 0; i < 3; i += 1) {
    const key = `kandidat:${crew.nextCandidate}:${day}:${i}`;
    const h = hashString(key);
    const skill = SKILL_ORDER[h % SKILL_ORDER.length];
    // Level tinggi makin sering seiring hari berjalan.
    const roll = (hashString(`${key}:lv`) % 1000) / 1000;
    const level = roll < 0.55 - Math.min(0.3, day * 0.02) ? 1 : roll < 0.88 - Math.min(0.15, day * 0.01) ? 2 : 3;
    const id = `C-${crew.nextCandidate}`;
    crew.nextCandidate += 1;
    crew.candidates.push({ id, name: nameFor(`${id}:${skill}`), skill, level, salary: salaryFor(level) });
  }
}

/** Rekrut kandidat. Butuh kas minimal satu gaji bulanan; `warn` bila kas kurang dari dua kali gaji. */
export function hireCrew(game, candidateId) {
  if (game.status !== 'playing') return { ok: false, reason: 'Shift belum berjalan.' };
  const crew = game.crew;
  const cand = crew.candidates.find((c) => c.id === candidateId);
  if (!cand) return { ok: false, reason: 'Kandidat sudah tidak ada.' };
  if (game.money < cand.salary) {
    return { ok: false, reason: `Kas kurang dari satu gaji bulanan (${Math.round(cand.salary / 1000)} rb).` };
  }
  const member = makeMember(game, cand, { free: false });
  member.name = cand.name;
  crew.members.push(member);
  crew.candidates = crew.candidates.filter((c) => c.id !== candidateId);
  game.outbox.push({ type: 'crew', change: 'hired', member });
  return { ok: true, member, warn: game.money < cand.salary * 2 };
}

/** Berhentikan pegawai. Gaji yang sudah menumpuk dibayar saat itu juga. */
export function fireCrew(game, memberId) {
  const crew = game.crew;
  const member = crew.members.find((m) => m.id === memberId);
  if (!member) return { ok: false, reason: 'Pegawai tidak ditemukan.' };
  if (member.busy) return { ok: false, reason: `${member.name} sedang bertugas.` };
  const paid = member.accrued;
  if (paid > 0) {
    game.money -= paid;
    game.today.expense += paid;
    game.finance.paidTotal += paid;
    game.finance.ledger.push({ day: game.day, kind: 'berhenti', total: paid, lines: [{ id: member.id, name: member.name, amount: paid }] });
    trimLedger(game);
  }
  crew.members = crew.members.filter((m) => m !== member);
  game.outbox.push({ type: 'crew', change: 'fired', member, paid });
  return { ok: true, paid };
}

function trimLedger(game) {
  if (game.finance.ledger.length > 12) game.finance.ledger = game.finance.ledger.slice(-12);
}

/** Gaji harian semua pegawai berbayar (untuk proyeksi kas). */
export function crewDailyCost(game) {
  return game.crew.members.reduce((sum, m) => sum + dailyWage(m), 0);
}

/** Gaji yang sudah menumpuk dan belum dibayar. */
export function crewOwed(game) {
  return game.crew.members.reduce((sum, m) => sum + (m.accrued ?? 0), 0);
}

/** Hari gajian berikutnya (kelipatan MONTH_DAYS) dihitung dari `game.day`. */
export function nextPayday(game) {
  return Math.ceil(game.day / MONTH_DAYS) * MONTH_DAYS;
}

/**
 * Dipanggil di akhir hari (sebelum hitungan hari naik): tambah gaji harian, lalu bayar penuh bila
 * hari ini gajian. Kandidat diperbarui tiap gajian.
 * @returns {{accrued:number, paid:number}}
 */
export function runPayroll(game) {
  let accrued = 0;
  for (const m of game.crew.members) {
    const wage = dailyWage(m);
    m.accrued = (m.accrued ?? 0) + wage;
    accrued += wage;
  }
  if (game.day % MONTH_DAYS !== 0) return { accrued, paid: 0 };

  const lines = game.crew.members.filter((m) => m.accrued > 0).map((m) => ({ id: m.id, name: m.name, amount: m.accrued }));
  const total = lines.reduce((s, l) => s + l.amount, 0);
  for (const m of game.crew.members) {
    if (!m.free) m.paidDay = game.day;
    m.accrued = 0;
  }
  if (total > 0) {
    game.money -= total;
    game.today.expense += total;
    game.finance.paidTotal += total;
    game.finance.ledger.push({ day: game.day, kind: 'gaji', total, lines });
    trimLedger(game);
  }
  game.crew.nextCandidate = game.crew.nextCandidate ?? 1;
  rollCandidates(game);
  game.outbox.push({ type: 'payday', day: game.day, total, lines });
  return { accrued, paid: total };
}

/**
 * Tugaskan kru bebas terbaik untuk `skill` pada pekerjaan `ref` sampai `doneAt` (detik game). Null bila
 * tidak ada kru bebas: pekerjaan tetap jalan, hanya lebih lambat (lihat workFactor).
 */
export function claimCrew(game, skill, { kind, ref, label, doneAt }) {
  const member = freeCrew(game, skill)[0] ?? null;
  if (!member) return null;
  member.busy = { kind, ref, label, startAt: game.elapsed, doneAt };
  game.outbox.push({ type: 'crew', change: 'assigned', member, ref });
  return member;
}

/** Bebaskan kru yang bertugas pada pekerjaan `ref` (selesai atau dibatalkan). */
export function releaseCrew(game, ref) {
  for (const m of game.crew.members) {
    if (m.busy?.ref === ref) {
      m.busy = null;
      game.outbox.push({ type: 'crew', change: 'released', member: m, ref });
    }
  }
}

/** Jaring pengaman: kru yang tugasnya sudah lewat batas tidak boleh macet "bertugas" (mis. pekerjaan dibatalkan). */
export function sweepCrew(game) {
  for (const m of game.crew.members) {
    if (m.busy && game.elapsed > m.busy.doneAt + 1) {
      const ref = m.busy.ref;
      m.busy = null;
      game.outbox.push({ type: 'crew', change: 'released', member: m, ref });
    }
  }
}

export function releaseAllCrew(game) {
  for (const m of game.crew.members) m.busy = null;
}

/** Kru yang sedang mengerjakan `ref`, atau null. */
export const crewOn = (game, ref) => game.crew.members.find((m) => m.busy?.ref === ref) ?? null;

/** Kru berskill yang sedang bebas, level tertinggi dulu. */
export function freeCrew(game, skill) {
  return game.crew.members.filter((m) => m.skill === skill && !m.busy).sort((a, b) => b.level - a.level);
}

/** Pengali durasi untuk pekerjaan `skill`: kru bebas terbaik, atau SOLO_FACTOR bila tidak ada. Tutorial tidak terpengaruh. */
export function workFactor(game, skill) {
  if (game.tutorial?.active) return 1;
  const best = freeCrew(game, skill)[0];
  return best ? LEVEL_FACTOR[best.level] : SOLO_FACTOR;
}

/** Data untuk tab Tim dan Keuangan di data center. */
export function crewSnapshot(game) {
  const crew = game.crew;
  const lastPay = game.finance.ledger.filter((r) => r.kind === 'gaji').at(-1)?.day ?? null;
  return {
    preset: crew.preset,
    monthDays: MONTH_DAYS,
    members: crew.members.map((m) => ({
      id: m.id,
      name: m.name,
      skill: m.skill,
      skillLabel: SKILLS[m.skill].label,
      level: m.level,
      salary: m.salary,
      free: m.free,
      wage: dailyWage(m),
      accrued: m.accrued ?? 0,
      paidDay: m.paidDay,
      busy: m.busy
        ? {
            ...m.busy,
            ratio: Math.max(0, Math.min(1, (game.elapsed - m.busy.startAt) / Math.max(1, m.busy.doneAt - m.busy.startAt))),
          }
        : null,
    })),
    candidates: crew.candidates.map((c) => ({
      ...c,
      skillLabel: SKILLS[c.skill].label,
      affordable: game.money >= c.salary,
      tight: game.money < c.salary * 2,
    })),
    owed: crewOwed(game),
    dailyCost: crewDailyCost(game),
    nextPayday: nextPayday(game),
    daysToPayday: nextPayday(game) - game.day + 1,
    lastPayday: lastPay,
    paidTotal: game.finance.paidTotal,
    ledger: game.finance.ledger.slice(-8).reverse(),
  };
}
