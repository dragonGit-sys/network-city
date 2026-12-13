import { SERVICE_REBATE } from './signal.js';

// Warga: identitas tokoh, alur tiket pasang (permintaan → survei → paket → jadwal),
// dan tagihan harian. Tanpa DOM. Identitas diturunkan dari id rumah/tiket lewat
// hash, jadi tidak menarik angka dari game.rng (urutan tiket tetap sama).

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));


/** FNV-1a 32-bit. */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Angka 0..1 yang stabil untuk satu kunci. */
const unit = (key) => hashString(key) / 4294967296;
const choose = (key, list) => list[hashString(key) % list.length];

// ------------------------------------------------------------------ identitas

const MEN = ['Budi Santoso', 'Slamet Riyadi', 'Agus Salim', 'Rahmat Hidayat', 'Hendra Gunawan', 'Joko Susilo', 'Dedi Kurnia', 'Bambang Purnomo', 'Rudi Hartono', 'Yusuf Maulana', 'Asep Saepudin', 'Wahyu Pratama', 'Fajar Nugroho', 'Iwan Setiawan', 'Mamat Sanusi', 'Ucok Siregar'];
const WOMEN = ['Sri Lestari', 'Ani Rahmawati', 'Yanti Susanti', 'Siti Aminah', 'Rina Marlina', 'Dewi Kartika', 'Nur Aini', 'Wati Suryani', 'Mega Puspita', 'Ratna Sari', 'Fitri Handayani', 'Ningsih Rahayu', 'Indah Permata', 'Euis Komariah', 'Tuti Alawiyah', 'Lina Marpaung'];

/** Peran + warna baju + gaya bicara. `young`/`elder` membatasi umur. */
const ROLES = [
  { key: 'ibu', label: 'Ibu rumah tangga', gender: 'f', outfit: ['#c0567a', '#7a5cc2', '#d28a3a'], batik: true },
  { key: 'warung', label: 'Pemilik warung', gender: 'any', outfit: ['#d0683a', '#3a8f6a'], apron: true },
  { key: 'guru', label: 'Guru SD', gender: 'any', outfit: ['#e8e4da', '#9cc0e0'], collar: true },
  { key: 'ojol', label: 'Ojek online', gender: 'm', outfit: ['#1f9d4a'], jacket: true, young: true },
  { key: 'mhs', label: 'Mahasiswa', gender: 'any', outfit: ['#3a5f9a', '#2d2d3a', '#8a3a4a'], young: true },
  { key: 'pensiun', label: 'Pensiunan PNS', gender: 'any', outfit: ['#a8815a', '#6a7a5a'], batik: true, elder: true },
  { key: 'jahit', label: 'Penjahit rumahan', gender: 'f', outfit: ['#2f8f8a', '#b54a5a'] },
  { key: 'kos', label: 'Pemilik kos', gender: 'any', outfit: ['#5a4a8a', '#a33d2c'], batik: true },
  { key: 'kantor', label: 'Karyawan kantor', gender: 'any', outfit: ['#f0f2f4', '#9ab0c8'], collar: true },
];

const SKIN = ['#f1c9a0', '#e0ac7e', '#c98c5e', '#a8693f'];
const HAIR = ['#1b1512', '#2a1d16', '#3b2a1e'];
const HIJAB = ['#2fa39a', '#c45a7a', '#7a6ad0', '#e0a640', '#3a6fb0', '#e9e2d2', '#8a4a3a'];
const BACKDROP = ['#2c4a62', '#4a3a62', '#3a5a4a', '#5a4a3a', '#2a4a5a'];

/**
 * Tokoh untuk satu rumah. Selalu sama untuk id yang sama.
 * @returns {{id, name, title, display, role, roleKey, gender, age, look}}
 */
export function citizenFor(houseId) {
  const role = choose(`${houseId}:role`, ROLES);
  const gender = role.gender === 'any' ? (unit(`${houseId}:g`) < 0.5 ? 'f' : 'm') : role.gender;
  const age = role.young ? 'young' : role.elder ? 'elder' : unit(`${houseId}:age`) < 0.22 ? 'elder' : unit(`${houseId}:age2`) < 0.3 ? 'young' : 'adult';
  const name = choose(`${houseId}:name`, gender === 'f' ? WOMEN : MEN);
  const title = age === 'young' ? (gender === 'f' ? 'Mbak' : 'Mas') : gender === 'f' ? 'Bu' : 'Pak';
  const first = name.split(' ')[0];
  const hijab = gender === 'f' && unit(`${houseId}:hijab`) < 0.6;
  const look = {
    skin: choose(`${houseId}:skin`, SKIN),
    hair: age === 'elder' ? '#b9b4ad' : choose(`${houseId}:hair`, HAIR),
    hairStyle: gender === 'f' ? choose(`${houseId}:hs`, ['long', 'bun', 'bob']) : choose(`${houseId}:hs`, age === 'elder' ? ['thin', 'short'] : ['short', 'side', 'spiky']),
    hijab: hijab ? choose(`${houseId}:hc`, HIJAB) : null,
    peci: gender === 'm' && !role.jacket && unit(`${houseId}:peci`) < (age === 'elder' ? 0.6 : 0.2),
    glasses: unit(`${houseId}:glass`) < (age === 'elder' ? 0.65 : 0.22),
    mustache: gender === 'm' && age !== 'young' && unit(`${houseId}:mus`) < 0.5,
    outfit: choose(`${houseId}:outfit`, role.outfit),
    batik: Boolean(role.batik),
    collar: Boolean(role.collar),
    apron: Boolean(role.apron),
    jacket: Boolean(role.jacket),
    backdrop: choose(`${houseId}:bg`, BACKDROP),
    elder: age === 'elder',
  };
  return {
    id: houseId,
    name,
    first,
    title,
    display: `${title} ${first}`,
    role: role.label,
    roleKey: role.key,
    gender,
    age,
    look,
  };
}

/** Nomor RT/RW dari judul tiket "Pasang baru RT 3/RW 5". */
function rtOf(ticket) {
  const m = /RT (\d+)\/RW (\d+)/.exec(ticket.title ?? '');
  return m ? { rt: m[1].padStart(2, '0'), rw: m[2].padStart(2, '0') } : { rt: '01', rw: '01' };
}

/** Perwakilan warga yang mengajukan tiket pasang. Sepertiga kasus: ketua RT-nya sendiri. */
export function contactFor(ticket) {
  const ids = ticket.payload?.houseIds ?? [];
  const houseId = ids.length ? ids[hashString(ticket.id) % ids.length] : `X-${ticket.id}`;
  const person = citizenFor(houseId);
  const { rt, rw } = rtOf(ticket);
  if (unit(`${ticket.id}:ketua`) < 0.34 && person.age !== 'young') {
    return { ...person, role: `Ketua RT ${rt}/RW ${rw}`, roleKey: 'ketua' };
  }
  return { ...person, role: `${person.role} · RT ${rt}/RW ${rw}` };
}

// ------------------------------------------------------------------ paket & alur tiket

/**
 * Paket langganan. `daily` = tagihan yang masuk kas tiap tutup buku
 * (satu hari permainan dihitung satu periode tagihan). `late` = peluang telat bayar.
 */
export const PLANS = {
  hemat: { key: 'hemat', label: 'Hemat 10 Mbps', monthly: 150_000, daily: 32_000, late: 0.06 },
  keluarga: { key: 'keluarga', label: 'Keluarga 20 Mbps', monthly: 250_000, daily: 45_000, late: 0.12 },
  ngebut: { key: 'ngebut', label: 'Ngebut 50 Mbps', monthly: 400_000, daily: 64_000, late: 0.22 },
};
export const PLAN_ORDER = ['hemat', 'keluarga', 'ngebut'];
/** Rumah tanpa pilihan paket (dipasang tanpa survei / simpanan lama) ditagih paket ini. */
export const DEFAULT_PLAN = 'keluarga';

/** Tahap tiket pasang: request → survey → schedule → install. */
export const STAGES = ['request', 'survey', 'schedule', 'install'];
export const stageOf = (ticket) => ticket.payload?.stage ?? 'request';

// ------------------------------------------------------------------ keinginan tiap rumah

/** Peluang tiap rumah di area tiket mau berlangganan. */
const WANT_CHANCE = 0.7;
/** Sebaran paket yang diminta (hemat, keluarga; sisanya ngebut). */
const PLAN_SHARE = { hemat: 0.38, keluarga: 0.4 };

/** Geseran porsi paket per saluran promosi (pemicu). */
const CHANNEL_SHIFT = { selebaran: -0.08, sosmed: 0.12, kampanye: 0.04 };
/** Biaya promo pasang gratis untuk membujuk rumah yang belum mau, dan peluang berhasil. */
export const PERSUADE_COST = 100_000;
export const PERSUADE_CHANCE = 0.55;

/**
 * Keinginan tiap rumah untuk tiket pasang: mau atau tidak, dan paket yang diminta. Stabil terhadap id
 * tiket dan rumah (tanpa rng permainan). Selalu ada cukup rumah yang mau untuk memenuhi `need`.
 * `fast` menggeser permintaan ke paket cepat (wilayah). Tiket latihan: semua mau paket Keluarga.
 */
export function makeWishes(ticketId, houseIds, need, { fast = 0, practice = false, interest = 0, channel = null } = {}) {
  const wishes = {};
  const wantChance = Math.min(0.97, WANT_CHANCE + interest);
  // Saluran promosi menggeser porsi paket: selebaran ke hemat, sosmed ke ngebut.
  const shift = CHANNEL_SHIFT[channel] ?? 0;
  const hemat = Math.max(0.05, PLAN_SHARE.hemat - fast);
  const ngebut = Math.max(0.05, Math.min(0.9, 1 - hemat - PLAN_SHARE.keluarga + shift));
  const span = hemat + PLAN_SHARE.keluarga + ngebut;
  for (const id of houseIds) {
    if (practice) {
      wishes[id] = { wants: true, plan: DEFAULT_PLAN, tried: false };
      continue;
    }
    const r = unit(`${ticketId}:${id}:paket`) * span;
    const plan = r < hemat ? 'hemat' : r < hemat + PLAN_SHARE.keluarga ? 'keluarga' : 'ngebut';
    wishes[id] = { wants: unit(`${ticketId}:${id}:mau`) < wantChance, plan, tried: false };
  }
  let wanting = houseIds.filter((id) => wishes[id].wants).length;
  for (const id of houseIds) {
    if (wanting >= need) break;
    if (!wishes[id].wants) {
      wishes[id].wants = true;
      wanting += 1;
    }
  }
  return wishes;
}

/** Keinginan satu rumah. Tiket lama (tanpa `wishes`): semua mau, paket bawaan. */
export function wishOf(ticket, houseId) {
  return ticket?.payload?.wishes?.[houseId] ?? { wants: true, plan: ticket?.payload?.plan ?? DEFAULT_PLAN, tried: true };
}

/** Ringkasan untuk dialog: berapa rumah mau, sebaran paket, dan siapa yang menolak. */
export function wishSummary(ticket) {
  const ids = ticket.payload.houseIds;
  const byPlan = { hemat: 0, keluarga: 0, ngebut: 0 };
  const declined = [];
  let wanting = 0;
  for (const id of ids) {
    const w = wishOf(ticket, id);
    if (w.wants) {
      wanting += 1;
      byPlan[w.plan] += 1;
    } else declined.push(id);
  }
  return { total: ids.length, wanting, byPlan, declined };
}

/** Bujuk rumah yang menolak dengan promo pasang gratis. Sekali per rumah; bisa gagal. */
export function persuadeHouse(game, ticketId, houseId) {
  const ticket = findOpenRtnet(game, ticketId);
  if (!ticket) return { ok: false, reason: 'Tiket tidak aktif.' };
  const wish = ticket.payload.wishes?.[houseId];
  if (!wish || wish.wants) return { ok: false, reason: 'Rumah ini sudah mau berlangganan.' };
  if (wish.tried) return { ok: false, reason: 'Sudah dibujuk sekali, warga tetap menolak.' };
  if (game.money < PERSUADE_COST) return { ok: false, reason: `Kas kurang untuk promo (${PERSUADE_COST.toLocaleString('id-ID')}).` };
  game.money -= PERSUADE_COST;
  game.today.expense += PERSUADE_COST;
  wish.tried = true;
  const success = unit(`${ticketId}:${houseId}:bujuk`) < PERSUADE_CHANCE;
  if (success) wish.wants = true;
  game.outbox.push({ type: 'citizen', step: 'persuade', ticket, houseId, success });
  return { ok: true, success, cost: PERSUADE_COST };
}

/** Hasil survei lokasi dari kondisi jaringan saat ini. */
export function surveyArea(game, ticket) {
  const t = game.topology;
  const houses = ticket.payload.houseIds.map((id) => game.housesById.get(id)).filter(Boolean);
  let covered = 0;
  let ready = 0;
  let dropSum = 0;
  let dropCount = 0;
  let tall = 0;
  for (const h of houses) {
    if (h.height > 12) tall += 1;
    const odp = h.odpId ? t.nodes.get(h.odpId) : null;
    if (!odp) continue;
    covered += 1;
    if (odp.status === 'built' && odp.fed) ready += 1;
    dropSum += Math.hypot(h.x - odp.x, h.z - odp.z);
    dropCount += 1;
  }
  const hubs = t.odcs.filter((o) => o.fed);
  const { cx, cz } = ticket.payload;
  const nearestOdc = hubs.length
    ? hubs.reduce((best, o) => {
        const d = Math.hypot(o.x - cx, o.z - cz);
        return !best || d < best.meters ? { id: o.id, meters: Math.round(d) } : best;
      }, null)
    : null;
  return {
    total: houses.length,
    need: ticket.payload.need,
    covered,
    ready,
    tall,
    avgDrop: dropCount ? Math.round(dropSum / dropCount) : null,
    nearestOdc,
    wishes: wishSummary(ticket),
  };
}

const findOpenRtnet = (game, id) => game.tickets.find((t) => t.id === id && t.state === 'open' && t.type === 'rtnet') ?? null;

/** Permintaan diterima: tim berangkat survei. */
export function startSurvey(game, ticketId) {
  const ticket = findOpenRtnet(game, ticketId);
  if (!ticket) return { ok: false, reason: 'Tiket tidak aktif.' };
  if (stageOf(ticket) === 'request') ticket.payload.stage = 'survey';
  game.outbox.push({ type: 'citizen', step: 'survey', ticket });
  return { ok: true };
}

/** Hasil survei (daftar rumah dan paketnya) disetujui: lanjut ke jadwal pasang. */
export function confirmSurvey(game, ticketId) {
  const ticket = findOpenRtnet(game, ticketId);
  if (!ticket) return { ok: false, reason: 'Tiket tidak aktif.' };
  if (stageOf(ticket) !== 'install') ticket.payload.stage = 'schedule';
  game.outbox.push({ type: 'citizen', step: 'survey-done', ticket });
  return { ok: true };
}

/**
 * Janji jadwal pasang. Ditepati: hadiah tiket naik + reputasi; meleset: reputasi turun.
 * `seconds` adalah waktu permainan dari sekarang.
 */
export const SCHEDULES = {
  kilat: { key: 'kilat', label: 'Kilat', seconds: 70, bonus: 0.3, rep: 4, miss: -4 },
  hariini: { key: 'hariini', label: 'Hari ini', seconds: 140, bonus: 0.15, rep: 2, miss: -2 },
  antre: { key: 'antre', label: 'Ikut antrean', seconds: null, bonus: 0, rep: 0, miss: 0 },
};

/** Pilihan jadwal yang masih masuk akal sebelum tenggat tiket. */
export function scheduleOptions(game, ticket) {
  const left = ticket.deadline - game.elapsed;
  return Object.values(SCHEDULES).map((s) => ({
    ...s,
    available: s.seconds == null || s.seconds < left - 5,
    at: s.seconds == null ? ticket.deadline : game.elapsed + s.seconds,
    inSeconds: s.seconds ?? left,
  }));
}

export function scheduleInstall(game, ticketId, key) {
  const ticket = findOpenRtnet(game, ticketId);
  if (!ticket) return { ok: false, reason: 'Tiket tidak aktif.' };
  const option = scheduleOptions(game, ticket).find((o) => o.key === key);
  if (!option || !option.available) return { ok: false, reason: 'Jadwal itu sudah tidak sempat.' };
  ticket.payload.promise = option.seconds == null ? null : { key, at: option.at, bonus: option.bonus, rep: option.rep, miss: option.miss };
  ticket.payload.stage = 'install';
  game.outbox.push({ type: 'citizen', step: 'schedule', ticket, schedule: key });
  return { ok: true };
}

/** Dipanggil saat tiket pasang selesai: pengaruh janji jadwal pada hadiah & reputasi. */
export function promiseOutcome(game, ticket) {
  const p = ticket.payload.promise;
  if (!p) return { mul: 1, rep: 0, met: null };
  const met = game.elapsed <= p.at;
  p.met = met;
  return met ? { mul: 1 + p.bonus, rep: p.rep, met } : { mul: 1, rep: p.miss, met };
}

// ------------------------------------------------------------------ tagihan

export function createBilling() {
  return { plans: {}, pending: null };
}

/** Rumah baru berlangganan: catat paketnya untuk tagihan. */
export function recordSubscriber(game, house, ticket) {
  game.billing ??= createBilling();
  game.billing.plans[house.id] = ticket ? wishOf(ticket, house.id).plan : DEFAULT_PLAN;
}

export const planOf = (game, houseId) => PLANS[game.billing?.plans?.[houseId]] ?? PLANS[DEFAULT_PLAN];

/** Pilihan untuk tunggakan. `collect` = porsi tunggakan yang masuk kas. */
export const ARREARS = {
  ingatkan: { key: 'ingatkan', label: 'Kirim pengingat WA', collect: 0.6, rep: 0 },
  keringanan: { key: 'keringanan', label: 'Beri keringanan', collect: 0, rep: 2 },
  isolir: { key: 'isolir', label: 'Isolir sementara', collect: 1, rep: -4 },
};

/**
 * Tutup buku: tagih semua pelanggan. Sebagian telat bayar (stabil per rumah+hari).
 * Tunggakan hari sebelumnya yang belum diputuskan otomatis dianggap "pengingat".
 * Mengubah kas lewat nilai kembali; pemanggil (endDay) yang menambahkannya.
 */
export function billDay(game, service = null) {
  game.billing ??= createBilling();
  let carried = 0;
  if (game.billing.pending) carried = Math.round(game.billing.pending.amount * ARREARS.ingatkan.collect);
  game.billing.pending = null;

  let total = 0;
  let lateAmount = 0;
  let compensation = 0;
  let compensated = 0;
  const late = [];
  const byPlan = { hemat: 0, keluarga: 0, ngebut: 0 };
  for (const house of game.topology.houses) {
    if (!house.installed) continue;
    const plan = planOf(game, house.id);
    byPlan[plan.key] += 1;
    // Kualitas layanan memotong tagihan: redaman kritis dapat keringanan, putus tidak ditagih.
    const rebate = SERVICE_REBATE[service?.get?.(house.id) ?? 'sehat'] ?? 0;
    const billed = Math.round(plan.daily * (1 - rebate));
    if (rebate > 0) {
      compensation += plan.daily - billed;
      compensated += 1;
    }
    total += billed;
    if (unit(`${house.id}:bill:${game.day}`) < plan.late) {
      late.push(house.id);
      lateAmount += billed;
    }
  }
  if (late.length) {
    // Yang mewakili tunggakan: pelanggan telat dengan tagihan terbesar.
    const contactId = late.reduce((a, b) => (planOf(game, b).daily > planOf(game, a).daily ? b : a));
    game.billing.pending = { day: game.day, houseIds: late, amount: lateAmount, contactId };
  }
  return { day: game.day, total, paid: total - lateAmount, carried, late, lateAmount, byPlan, compensation, compensated };
}

/** Pemain memutuskan nasib tunggakan. */
export function resolveArrears(game, key) {
  const pending = game.billing?.pending;
  const option = ARREARS[key];
  if (!pending) return { ok: false, reason: 'Tidak ada tunggakan.' };
  if (!option) return { ok: false, reason: 'Pilihan tidak dikenal.' };
  const amount = Math.round(pending.amount * option.collect);
  game.money += amount;
  game.today.income += amount;
  game.reputation = clamp(game.reputation + option.rep, 0, 100);
  game.billing.pending = null;
  game.outbox.push({ type: 'arrears', choice: key, amount, rep: option.rep, count: pending.houseIds.length });
  return { ok: true, amount };
}
