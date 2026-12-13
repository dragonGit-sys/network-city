/**
 * Isi data center (POP): ringkasan pelanggan, pemasukan, dan kondisi jaringan
 * untuk dashboard, serta kasus cerita yang muncul saat pemain masuk.
 *
 * Modul murni: hanya membaca state `game` (kecuali `recordDcVisit`,
 * `markDcSeen`, dan `applyDcChoice` yang memang mengubahnya). Tidak ada DOM.
 *
 * Game belum menyimpan beban uplink, listrik, atau suhu. Angka itu diturunkan
 * dari jam, jumlah pelanggan, paket, dan cuaca, jadi selalu cocok dengan state
 * dan tidak perlu disimpan.
 */
import { citizenFor, planOf, PLANS, PLAN_ORDER } from './citizens.js';
import { marketingSnapshot } from './marketing.js';
import { ponUsed, odcCapacity, networkStats, odpSignal, childrenOf, coresCarried, fiberToOdp } from './build.js';
import { isLive, affectedOdps } from './dependency.js';
import { DAILY_OPEX, SOC_PLAYBOOK } from './game.js';
import { rulesFor } from './levels.js';
import { crewDailyCost, crewSnapshot } from './crew.js';
import { WEATHER_NAME } from './weather.js';
import { OLT_PON_PORTS, FEEDER_CORES, ODC_MAX_SPLITTERS } from './network.js';
import { powerSummary } from './power.js';
import { SERVICE_REBATE, SERVICE_STATUS } from './signal.js';
import { clamp, clockLabel, rupiah, rupiahShort, countdown } from '../util/format.js';

/** Kapasitas uplink data center (Mbps). */
export const UPLINK_MBPS = 10_000;
/** Tidak semua pelanggan memakai kecepatan penuh bersamaan. */
const CONCURRENCY = 0.35;
export const REFUEL_COST = 250_000;
export const UPS_SLA_HIT = 2;
export const MILESTONES = [5, 10, 20, 35, 50, 80, 120];

const esc = (text) =>
  String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/** Kecepatan paket (Mbps) dari labelnya, mis. "Keluarga 20 Mbps" → 20. */
export const planMbps = (plan) => Number(/(\d+)\s*Mbps/i.exec(plan.label)?.[1] ?? 10);

// ------------------------------------------------------------------ keadaan cerita

/** Penanda cerita data center; ada di setiap game dan ikut tersimpan. */
export function ensureDc(game) {
  game.dc ??= { visits: 0, seen: {}, lastDay: null };
  game.dc.seen ??= {};
  return game.dc;
}

export function recordDcVisit(game) {
  const dc = ensureDc(game);
  dc.visits += 1;
  dc.lastDay = game.day;
  return dc.visits;
}

export function markDcSeen(game, key) {
  ensureDc(game).seen[key] = true;
}

// ------------------------------------------------------------------ beban turunan

const LOAD_CURVE = [
  [0, 0.12], [5, 0.12], [7, 0.35], [9, 0.3], [16, 0.32], [18, 0.6], [20, 0.88], [22, 0.8], [24, 0.2],
];

/** Faktor pemakaian jaringan (0..1) menurut jam: puncak malam hari. */
export function loadFactor(hour) {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < LOAD_CURVE.length; i += 1) {
    const [h1, v1] = LOAD_CURVE[i];
    const [h0, v0] = LOAD_CURVE[i - 1];
    if (h <= h1) return v0 + ((v1 - v0) * (h - h0)) / (h1 - h0 || 1);
  }
  return LOAD_CURVE.at(-1)[1];
}

const SEVERITY = { putus: 0, lambat: 1, telat: 2, aktif: 3 };

/** Alarm NOC terbuka: id tiket, ODP, gejala, dan sisa waktu. */
function nocAlarms(game) {
  const out = [];
  for (const t of game.tickets) {
    if (t.state !== 'open') continue;
    if (t.type === 'noc') {
      out.push({
        id: t.id,
        odpId: t.payload.odpId,
        symptom: t.payload.symptom,
        tier: t.payload.tier ?? 'sehat',
        cause: t.payload.cause ?? null,
        left: Math.max(0, t.deadline - game.elapsed),
        dispatched: Boolean(t.payload.dispatched),
      });
    } else if (t.type === 'feeder') {
      const odps = affectedOdps(game, t.payload.odcId);
      out.push({
        id: t.id,
        odpId: null,
        odcId: t.payload.odcId,
        odpIds: odps.map((o) => o.id),
        feeder: true,
        symptom: 'los',
        tier: 'mati',
        cause: 'feeder',
        houses: odps.reduce((sum, o) => sum + o.used, 0),
        left: Math.max(0, t.deadline - game.elapsed),
        dispatched: Boolean(t.payload.dispatched),
      });
    }
  }
  return out;
}

/** Insiden SOC terbuka yang menyasar data center. */
function socThreats(game) {
  return game.tickets
    .filter((t) => t.state === 'open' && t.type === 'soc' && t.payload.nodeId === 'POP')
    .map((t) => ({
      id: t.id,
      attack: t.payload.attack,
      label: SOC_PLAYBOOK[t.payload.attack]?.label ?? 'Serangan',
      left: Math.max(0, t.deadline - game.elapsed),
    }));
}

// ------------------------------------------------------------------ snapshot

function customersOf(game, alarms) {
  const t = game.topology;
  const lateIds = new Set(game.billing?.pending?.houseIds ?? []);
  const alarmByOdp = new Map();
  for (const alarm of alarms) {
    if (alarm.odpId) alarmByOdp.set(alarm.odpId, alarm);
    for (const odpId of alarm.odpIds ?? []) alarmByOdp.set(odpId, alarm);
  }
  const rows = [];
  const byPlan = { hemat: 0, keluarga: 0, ngebut: 0 };
  let daily = 0;
  let monthly = 0;
  let compensation = 0;
  for (const house of t.houses) {
    if (!house.installed) continue;
    const plan = planOf(game, house.id);
    const person = citizenFor(house.id);
    const odp = house.odpId ? t.nodes.get(house.odpId) : null;
    const alarm = alarmByOdp.get(house.odpId);
    const live = odp ? isLive(game, odp) : false;
    const tier = !live ? 'mati' : (odpSignal(game, odp)?.tier ?? 'sehat');
    // Status pelanggan mengikuti kualitas layanan, bukan cuma ada/tidaknya alarm.
    const signalStatus = SERVICE_STATUS[tier] ?? 'aktif';
    const status = signalStatus !== 'aktif'
      ? signalStatus
      : alarm
        ? alarm.symptom === 'los'
          ? 'putus'
          : 'lambat'
        : lateIds.has(house.id)
          ? 'telat'
          : 'aktif';
    compensation += plan.daily * (SERVICE_REBATE[tier] ?? 0);
    byPlan[plan.key] += 1;
    daily += plan.daily;
    monthly += plan.monthly;
    rows.push({
      id: house.id,
      name: person.display,
      fullName: person.name,
      role: person.role,
      planKey: plan.key,
      plan: plan.label,
      mbps: planMbps(plan),
      daily: plan.daily,
      odpId: house.odpId ?? null,
      odcId: odp?.odcId ?? null,
      status,
    });
  }
  rows.sort(
    (a, b) =>
      SEVERITY[a.status] - SEVERITY[b.status] || String(a.odpId).localeCompare(String(b.odpId)) || a.id.localeCompare(b.id),
  );
  const count = (s) => rows.filter((r) => r.status === s).length;
  return {
    rows,
    total: rows.length,
    byPlan,
    daily,
    monthly,
    arpu: rows.length ? Math.round(daily / rows.length) : 0,
    offline: count('putus'),
    slow: count('lambat'),
    late: count('telat'),
    compensation: Math.round(compensation),
  };
}

function revenueOf(game, customers) {
  const rules = rulesFor(game);
  const perPlan = PLAN_ORDER.map((key) => ({
    key,
    label: PLANS[key].label,
    count: customers.byPlan[key],
    amount: customers.byPlan[key] * PLANS[key].daily,
  }));
  // Perkiraan tunggakan: peluang telat tiap paket × tagihannya (hasil sebenarnya diundi saat tutup buku).
  const expectedLate = Math.round(perPlan.reduce((sum, p) => sum + p.amount * PLANS[p.key].late, 0));
  const carried = Math.round((game.billing?.pending?.amount ?? 0) * 0.6);
  const bill = customers.daily + carried;
  const series = game.history.map((h) => ({
    day: h.day,
    income: h.income,
    expense: h.expense,
    subscribers: h.subscribers,
    open: false,
  }));
  series.push({
    day: game.day,
    income: game.today.income,
    expense: game.today.expense,
    subscribers: game.subscribers,
    open: true,
  });
  const sum = (key) => series.reduce((s, r) => s + r[key], 0);
  const wages = crewDailyCost(game); // gaji pegawai rekrutan, menumpuk harian dan dibayar saat gajian
  return {
    today: {
      income: game.today.income,
      expense: game.today.expense,
      net: game.today.income - game.today.expense,
      tickets: game.today.completed,
    },
    perPlan,
    daily: customers.daily,
    monthly: customers.monthly,
    arpu: customers.arpu,
    expectedLate,
    projected: { bill, opex: DAILY_OPEX + wages, net: bill - DAILY_OPEX - wages, carried, wages },
    series,
    total: { income: sum('income'), expense: sum('expense') },
    arrears: game.billing?.pending
      ? { day: game.billing.pending.day, amount: game.billing.pending.amount, houses: game.billing.pending.houseIds.length }
      : null,
    daysOfCash: Math.floor(Math.max(0, game.money) / (DAILY_OPEX + wages)),
    levelDays: rules.days,
  };
}

function monitorOf(game, customers, alarms) {
  const t = game.topology;
  const stats = networkStats(game);
  const hour = (game.clock / 60) % 24;
  const load = loadFactor(hour);
  const mbps = Math.round(
    customers.rows.reduce((sum, r) => sum + (r.status === 'putus' ? 0 : r.mbps), 0) * load * CONCURRENCY,
  );

  // Slot PON: tiap modul splitter 1:4 di ODC memakai satu port PON OLT.
  const taken = [];
  for (const odc of t.odcs) {
    if (odc.status === 'plan') continue;
    for (let i = 0; i < odc.splitters && taken.length < OLT_PON_PORTS; i += 1) taken.push(odc.id);
  }
  const slots = Array.from({ length: OLT_PON_PORTS }, (_, i) => ({ slot: i + 1, odcId: taken[i] ?? null }));

  const alarmOdps = new Set(alarms.map((a) => a.odpId));
  const odcs = t.odcs
    .filter((o) => o.status !== 'plan')
    .map((odc) => {
      const cap = odcCapacity(odc);
      const odps = t.odps.filter((p) => p.odcId === odc.id && p.status !== 'plan');
      const branches = childrenOf(game, odc.id);
      const dead = odc.fed && !isLive(game, odc);
      return {
        id: odc.id,
        status: odc.status,
        fed: Boolean(odc.fed),
        live: !dead,
        feederCut: alarms.find((a) => a.feeder && a.odcId === odc.id) ?? null,
        upstream: odc.feeder?.from ?? null,
        tap: odc.feeder?.tap ?? null,
        branches: branches.length,
        branchIds: branches.map((b) => b.id),
        feederMeters: odc.feeder?.meters ?? 0,
        feederMode: odc.feeder?.mode ?? null,
        modules: cap.modules,
        maxModules: ODC_MAX_SPLITTERS,
        outputs: cap.outputs,
        outputsUsed: cap.outputsUsed,
        coresUsed: cap.feederUsed,
        cores: FEEDER_CORES,
        carried: odc.fed ? coresCarried(game, odc.id) : 0,
        odps: odps.map((p) => ({ id: p.id, fed: Boolean(p.fed), used: p.used, ports: p.ports, alarm: alarmOdps.has(p.id) })),
        customers: customers.rows.filter((r) => r.odcId === odc.id).length,
      };
    });

  // Kualitas sinyal tiap ODP terpasang: redaman rencana, tingkat, dan pelanggan.
  const signal = t.odps
    .filter((p) => p.status !== 'plan' && p.fed)
    .map((odp) => {
      const sig = odpSignal(game, odp);
      const fiber = fiberToOdp(game, odp);
      return {
        odpId: odp.id,
        odcId: odp.odcId ?? null,
        tier: isLive(game, odp) ? (sig?.tier ?? 'sehat') : 'mati',
        rx: sig ? Math.round(sig.design * 10) / 10 : null,
        meters: Math.round(fiber.feeder + fiber.dist),
        customers: customers.rows.filter((r) => r.odpId === odp.id).length,
      };
    })
    .sort(
      (a, b) =>
        SEVERITY[SERVICE_STATUS[b.tier]] - SEVERITY[SERVICE_STATUS[a.tier]] ||
        (a.rx ?? 0) - (b.rx ?? 0) ||
        a.odpId.localeCompare(b.odpId),
    );

  const storm = game.weather.kind === 'badai';
  const hot = hour >= 11 && hour <= 15 && game.weather.kind === 'cerah';
  const ponTotal = ponUsed(game);
  const kw = 6 + ponTotal * 0.7 + stats.odcs * 0.25 + customers.total * 0.012;
  const tempC = clamp(21.5 + load * 2.5 + (kw - 6) * 0.1 + (hot ? 1.2 : 0), 20, 31);

  const threats = socThreats(game);
  const deadCount = odcs.filter((o) => !o.live).length;
  return {
    level: threats.length || deadCount ? 'insiden' : alarms.length ? 'waspada' : 'normal',
    hour,
    load,
    pon: { used: ponTotal, total: OLT_PON_PORTS, slots },
    uplink: { mbps, capacity: UPLINK_MBPS, pct: Math.min(100, (mbps / UPLINK_MBPS) * 100) },
    power: {
      kw: Math.round(kw * 10) / 10,
      source: storm ? 'Genset' : 'PLN',
      tempC: Math.round(tempC * 10) / 10,
      hot: tempC >= 28,
    },
    weather: { kind: game.weather.kind, name: WEATHER_NAME[game.weather.kind] ?? 'Cerah' },
    odcs,
    signal,
    deadOdcs: deadCount,
    odps: { count: stats.odps, fed: stats.odpsFed, ports: stats.ports },
    poles: stats.poles,
    alarms,
    threats,
  };
}

/** Semua yang ditampilkan dashboard, dihitung dari state game saat ini. */
export function dcSnapshot(game) {
  const alarms = nocAlarms(game);
  const customers = customersOf(game, alarms);
  const rules = rulesFor(game);
  return {
    clock: clockLabel(game.clock),
    day: game.day,
    days: Number.isFinite(rules.days) ? rules.days : null,
    money: game.money,
    sla: game.sla,
    reputation: game.reputation,
    subscribers: game.subscribers,
    targetSubs: rules.targetSubs || null,
    customers,
    revenue: revenueOf(game, customers),
    monitor: monitorOf(game, customers, alarms),
    crew: crewSnapshot(game),
    marketing: marketingSnapshot(game),
    stats: networkStats(game),
    power: powerSummary(game),
  };
}

// ------------------------------------------------------------------ kasus cerita

const fact = (label, value, tone = '', wide = false) => [label, value, tone, wide];

/**
 * Kasus unik yang berlaku sekarang, urut dari yang paling mendesak.
 * Tiap kasus: {key, priority, who, mood, tone, kicker, title, lines[], facts[], choices[]}.
 * `lines` berisi HTML yang sudah di-escape; `go` pada pilihan = tujuan setelah memilih:
 * 'dashboard:<tab>' | 'ticket:<id>' | 'terminal'.
 */
export function dcCases(game) {
  const dc = ensureDc(game);
  const out = [];
  const alarms = nocAlarms(game);
  const threats = socThreats(game);
  const used = ponUsed(game);

  if (dc.visits === 0) {
    out.push({
      key: 'first',
      priority: 200,
      who: 'antok',
      mood: 'senang',
      kicker: 'Pertama kali masuk',
      title: 'Selamat datang di ruang server',
      lines: [
        'Ini jantung jaringanmu, Bos. Semua feeder berangkat dari sini, dan semua pelanggan akhirnya ditagih dari sini.',
        'Dashboard di depanmu merangkum pelanggan, pemasukan, dan kondisi OLT. Mampir tiap kali ada yang janggal.',
      ],
      facts: [fact('Port PON OLT', `${used}/${OLT_PON_PORTS}`), fact('Pelanggan', String(game.subscribers))],
      choices: [{ key: 'tour', label: 'Lihat dashboard', detail: 'Pelanggan, pemasukan, dan monitoring', go: 'dashboard:dashboard' }],
    });
  }

  for (const t of threats) {
    out.push({
      key: `soc:${t.id}`,
      priority: 100,
      who: 'rina',
      mood: 'khawatir',
      tone: 'warn',
      kicker: 'Peringatan keamanan',
      title: `${t.label} sedang menyasar data center`,
      lines: [
        `Bos, firewall baru saja menandai <b>${esc(t.label)}</b> ke data center kita. Sisa waktu <b>${countdown(t.left)}</b> sebelum pelanggan ikut terdampak.`,
        'Pilih mitigasi yang tepat di panel insiden, bukan sekadar yang tercepat.',
      ],
      facts: [fact('Tiket', esc(t.id)), fact('Sisa waktu', countdown(t.left), t.left < 20 ? 'bad' : 'warn')],
      choices: [
        { key: 'handle', label: 'Tangani insidennya sekarang', detail: `Buka tiket ${esc(t.id)}`, go: `ticket:${t.id}` },
        { key: 'look', label: 'Lihat dashboard dulu', detail: 'Cek beban uplink dan alarm', go: 'dashboard:monitoring', escape: true },
      ],
    });
  }

  if (game.weather.kind === 'badai') {
    const canPay = game.money >= REFUEL_COST;
    out.push({
      key: `storm:${game.day}`,
      priority: 90,
      who: 'antok',
      mood: 'marah',
      tone: 'warn',
      kicker: 'Badai di atas data center',
      title: 'Listrik PLN berkedip, genset menyala',
      lines: [
        'Petir menyambar trafo di ujung jalan, Bos. Genset sudah hidup sendiri, tapi solarnya tinggal sedikit.',
        'Kalau habis di tengah badai, OLT bisa mati sebentar dan pelanggan kena putus-nyambung.',
      ],
      facts: [
        fact('Sumber listrik', 'Genset', 'warn'),
        fact('Kas', rupiahShort(game.money)),
        fact('Biaya isi solar', rupiah(REFUEL_COST), canPay ? '' : 'bad'),
      ],
      choices: [
        {
          key: 'refuel',
          label: `Isi solar genset (${rupiah(REFUEL_COST)})`,
          detail: canPay ? 'Aman sepanjang badai, reputasi +1' : 'Kas belum cukup',
          disabled: !canPay,
          go: 'dashboard:monitoring',
        },
        {
          key: 'ups',
          label: 'Andalkan baterai UPS',
          detail: `Gratis, tapi SLA turun ${UPS_SLA_HIT} poin karena putus singkat`,
          tone: 'bad',
          go: 'dashboard:monitoring',
        },
      ],
    });
  }

  if (alarms.length) {
    const first = [...alarms].sort((a, b) => a.id.localeCompare(b.id))[0];
    const odpIds = new Set(alarms.map((a) => a.odpId));
    const affected = game.topology.houses.filter((h) => h.installed && odpIds.has(h.odpId)).length;
    const list = alarms
      .slice(0, 3)
      .map((a) => `${esc(a.odpId)} ${a.symptom === 'los' ? 'putus' : 'lambat'}`)
      .join(', ');
    out.push({
      key: `noc:${first.id}`,
      priority: 80,
      who: 'antok',
      mood: 'marah',
      tone: 'warn',
      kicker: 'Dari ruang NOC',
      title: alarms.length > 1 ? `${alarms.length} alarm menyala di lapangan` : 'Ada alarm di lapangan',
      lines: [
        `Layar alarm di ruang ini merah, Bos: ${list}.`,
        affected
          ? `Ada <b>${affected} pelanggan</b> yang terdampak. Diagnosa dari terminal, lalu kirim van.`
          : 'Belum ada pelanggan di ODP itu, tapi alarmnya tetap harus dibereskan sebelum tenggat.',
      ],
      facts: [
        fact('Alarm aktif', String(alarms.length), 'warn'),
        fact('Pelanggan terdampak', String(affected), affected ? 'bad' : ''),
        fact('Sisa waktu terdekat', countdown(Math.min(...alarms.map((a) => a.left))), 'warn'),
      ],
      choices: [
        { key: 'ticket', label: `Buka alarm ${esc(first.odpId)}`, detail: 'Panel tiket dan terminal NOC', go: `ticket:${first.id}` },
        { key: 'look', label: 'Lihat dashboard dulu', detail: 'Pelanggan yang terdampak', go: 'dashboard:pelanggan', escape: true },
      ],
    });
  }

  if (used >= OLT_PON_PORTS) {
    out.push({
      key: `pon-full:${used}`,
      priority: 60,
      who: 'antok',
      mood: 'sedih',
      kicker: 'Kapasitas OLT',
      title: 'Semua port PON sudah terpakai',
      lines: [
        `Port PON OLT sudah <b>${used}/${OLT_PON_PORTS}</b>, Bos. ODC baru atau modul splitter tambahan tidak bisa dipasang lagi.`,
        'Padatkan dulu tiang ODP di ODC yang sudah ada sebelum pelanggan baru berikutnya.',
      ],
      facts: [fact('Port PON', `${used}/${OLT_PON_PORTS}`, 'bad'), fact('ODC aktif', String(networkStats(game).odcs))],
      choices: [{ key: 'look', label: 'Lihat kapasitas', detail: 'Slot PON dan ODC', go: 'dashboard:monitoring', escape: true }],
    });
  }

  if (game.money < DAILY_OPEX * 2) {
    const rev = revenueOf(game, customersOf(game, alarms));
    out.push({
      key: `cash-low:${game.day}`,
      priority: 50,
      who: 'rina',
      mood: 'khawatir',
      tone: 'warn',
      kicker: 'Keuangan',
      title: 'Kas tinggal tipis',
      lines: [
        `Kas kita <b>${rupiahShort(game.money)}</b>, sedangkan opex harian <b>${rupiahShort(DAILY_OPEX)}</b>, Bos. Cukup untuk sekitar ${rev.daysOfCash} hari.`,
        `Tagihan yang diharapkan masuk saat tutup buku: <b>${rupiahShort(rev.projected.bill)}</b>.`,
      ],
      facts: [
        fact('Kas', rupiahShort(game.money), 'bad'),
        fact('Opex harian', rupiahShort(DAILY_OPEX)),
        fact('Proyeksi tutup buku', rupiahShort(rev.projected.net), rev.projected.net < 0 ? 'bad' : 'ok'),
      ],
      choices: [{ key: 'look', label: 'Lihat pemasukan', detail: 'Tagihan per paket dan proyeksi', go: 'dashboard:pemasukan', escape: true }],
    });
  }

  if (game.billing?.pending) {
    const p = game.billing.pending;
    out.push({
      key: `arrears:${p.day}`,
      priority: 45,
      who: 'rina',
      mood: 'serius',
      kicker: 'Tagihan',
      title: `${p.houseIds.length} pelanggan belum membayar`,
      lines: [
        `Tunggakan <b>${rupiahShort(p.amount)}</b> dari ${p.houseIds.length} rumah masih menggantung, Bos. Keputusannya ada di tanganmu.`,
      ],
      facts: [fact('Tunggakan', rupiahShort(p.amount), 'warn'), fact('Rumah', String(p.houseIds.length))],
      choices: [{ key: 'look', label: 'Lihat pemasukan', detail: 'Rincian tagihan', go: 'dashboard:pemasukan', escape: true }],
    });
  }

  const reached = [...MILESTONES].reverse().find((n) => game.subscribers >= n);
  if (reached) {
    const rev = revenueOf(game, customersOf(game, alarms));
    out.push({
      key: `milestone:${reached}`,
      priority: 30,
      who: 'rina',
      mood: 'bangga',
      kicker: 'Pencapaian',
      title: `${reached} pelanggan tersambung`,
      lines: [
        `Kita tembus <b>${reached} pelanggan</b>, Bos. Tagihan harian sekarang sekitar <b>${rupiahShort(rev.daily)}</b>.`,
        'Rapikan juga alarm dan kapasitas supaya angka ini terus naik.',
      ],
      facts: [fact('Pelanggan', String(game.subscribers), 'ok'), fact('Tagihan harian', rupiahShort(rev.daily), 'ok')],
      choices: [{ key: 'look', label: 'Lihat pelanggan', detail: 'Daftar dan paket', go: 'dashboard:pelanggan', escape: true }],
    });
  }

  return out.sort((a, b) => b.priority - a.priority);
}

/** Kasus tertinggi yang belum pernah tampil, atau null kalau tidak ada yang unik. */
export function pickDcCase(game) {
  const { seen } = ensureDc(game);
  return dcCases(game).find((c) => !seen[c.key]) ?? null;
}

/**
 * Terapkan efek pilihan pada state. Kasus tanpa efek selalu berhasil.
 * @returns {{ok:boolean, reason?:string, note?:string}}
 */
export function applyDcChoice(game, caseKey, choiceKey) {
  const kind = String(caseKey).split(':')[0];
  if (kind === 'storm' && choiceKey === 'refuel') {
    if (game.money < REFUEL_COST) return { ok: false, reason: `Kas kurang (${rupiah(REFUEL_COST)}).` };
    game.money -= REFUEL_COST;
    game.today.expense += REFUEL_COST;
    game.reputation = clamp(game.reputation + 1, 0, 100);
    return { ok: true, note: `Solar genset terisi · −${rupiah(REFUEL_COST)}` };
  }
  if (kind === 'storm' && choiceKey === 'ups') {
    game.sla = clamp(game.sla - UPS_SLA_HIT, 0, 100);
    return { ok: true, note: `UPS menahan, tapi ada putus singkat · SLA −${UPS_SLA_HIT}` };
  }
  return { ok: true };
}
