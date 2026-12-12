import { ODP_RADIUS } from './topology.js';
import { LEVEL_FACTOR, SOLO_FACTOR, claimCrew, freeCrew, releaseCrew } from './crew.js';

/**
 * Pemasaran (Humas): kluster rumah yang sudah tercover ODP, pemicu permintaan
 * wilayah berdurasi, dan kesadaran merek yang mempercepat pemicu dan menaikkan
 * minat tiket organik. Murni state (tanpa DOM).
 */

export const AWARENESS_MAX = 100;
/** Kesadaran merek naik +10 per hari game selama Humas menganggur, turun -20 tiap pemicu selesai. */
export const AWARENESS_DAY_GAIN = 10;
export const AWARENESS_LOSS = 20;
/** Kluster butuh minimal 4 rumah tersisa agar layak dijadikan sasaran pemicu. */
export const CLUSTER_MIN = 4;
/** Batas atas tambahan minat tiket organik dari kesadaran merek. */
export const ORGANIC_INTEREST_MAX = 0.08;
/** Sama dengan TICKET_LIMIT di game.js; dijaga lokal supaya modul ini tidak impor melingkar. */
const TICKET_LIMIT = 3;

export const PEMICU_LEVELS = [
  {
    id: 'selebaran',
    label: 'Selebaran',
    detail: 'Sebar selebaran ke RT sasaran; murah dan cepat.',
    seconds: 45,
    cost: 250_000,
    interest: 0.1,
  },
  {
    id: 'sosmed',
    label: 'Sosmed lokal',
    detail: 'Promosi di grup warga dan media sosial lingkungan.',
    seconds: 90,
    cost: 750_000,
    interest: 0.2,
  },
  {
    id: 'kampanye',
    label: 'Kampanye',
    detail: 'Kampanye sehari penuh di pos RW; permintaan paling banyak.',
    seconds: 120,
    cost: 1_500_000,
    interest: 0.25,
    extraNeed: 1,
  },
];

export const PEMICU_ORDER = PEMICU_LEVELS.map((l) => l.id);

/** Tingkat pemicu, atau null bila id tidak dikenal. */
export function pemicuLevel(id) {
  return PEMICU_LEVELS.find((l) => l.id === id) ?? null;
}

export function createMarketing() {
  return {
    awareness: 0,
    active: null,
    pendingArea: null,
    history: [],
    lastDay: null,
  };
}

/** Rumah belum berpasang yang ODP-nya sudah dibangun dan mendapat feeder = kluster tercover. */
export function coveredClusters(game) {
  const t = game.topology;
  const busy = new Set(
    game.tickets
      .filter((tk) => tk.state === 'open' && tk.type === 'rtnet')
      .flatMap((tk) => tk.payload.houseIds),
  );
  const out = [];
  for (const odp of t.odps) {
    if (!odp.fed || odp.status !== 'built') continue;
    const houses = (odp.houses ?? []).filter((h) => !h.installed && !busy.has(h.id));
    const freePorts = Math.max(0, (odp.ports ?? 8) - (odp.used ?? 0));
    const count = Math.min(houses.length, freePorts);
    if (count < CLUSTER_MIN) continue;
    const cx = houses.reduce((s, h) => s + h.x, 0) / houses.length;
    const cz = houses.reduce((s, h) => s + h.z, 0) / houses.length;
    out.push({
      id: odp.id,
      odpId: odp.id,
      label: `Kluster ${odp.id}`,
      cx,
      cz,
      radius: ODP_RADIUS,
      count,
      houses: houses.length,
      freePorts,
      houseIds: houses.map((h) => h.id),
      sector: 'core',
      locked: false,
    });
  }
  out.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  return out;
}

export function clusterById(game, id) {
  return coveredClusters(game).find((c) => c.id === id) ?? null;
}

/** Efek kesadaran merek: pemicu lebih pendek dan tiket organik lebih tertarik. */
export function awarenessEffect(game) {
  const awareness = Math.max(0, Math.min(AWARENESS_MAX, game.marketing?.awareness ?? 0));
  return {
    awareness,
    durationMul: Math.max(0.75, 1 - awareness / 400),
    interest: Math.min(ORGANIC_INTEREST_MAX, awareness / 12.5),
  };
}

/** Tambahan minat untuk tiket organik dari kesadaran merek. */
export const organicInterest = (game) => awarenessEffect(game).interest;

/** Pengali durasi dari Humas menganggur (level tertinggi). Tanpa Humas: kerjakan sendiri. */
export function humasFactor(game) {
  const best = freeCrew(game, 'humas')[0];
  return best ? LEVEL_FACTOR[best.level] ?? 1 : SOLO_FACTOR;
}

/** Durasi pemicu (detik game) setelah pengaruh kesadaran dan kecepatan Humas. */
export function pemicuDuration(game, levelId) {
  const level = pemicuLevel(levelId);
  if (!level) return 0;
  return Math.max(6, Math.round(level.seconds * awarenessEffect(game).durationMul * humasFactor(game)));
}

function openRealTickets(game) {
  return game.tickets.filter((t) => t.state === 'open' && !t.practice).length;
}

/**
 * Mulai pemicu pada satu kluster. Mengembalikan { ok, reason } agar UI bisa
 * memberi pesan jelas tanpa melempar error.
 */
export function startPemicu(game, clusterId, levelId, { now = game.elapsed } = {}) {
  const m = game.marketing;
  if (!m) return { ok: false, reason: 'Pemasaran tidak tersedia.' };
  if (m.active) return { ok: false, reason: 'Masih ada pemicu yang berjalan.' };
  const level = pemicuLevel(levelId);
  if (!level) return { ok: false, reason: 'Paket pemicu tidak dikenal.' };
  const cluster = clusterById(game, clusterId);
  if (!cluster) return { ok: false, reason: 'Belum ada kluster tercover di tiang itu.' };
  if (game.money < level.cost) return { ok: false, reason: 'Kas tidak cukup untuk pemicu ini.' };
  if (openRealTickets(game) >= TICKET_LIMIT) return { ok: false, reason: 'Antrean tiket penuh. Selesaikan dulu tiket yang ada.' };

  const total = pemicuDuration(game, level.id);
  const ref = `pemicu:${cluster.id}`;
  const member = claimCrew(game, 'humas', {
    kind: 'pemicu',
    ref,
    label: `Pemicu ${level.label} · ${cluster.label}`,
    doneAt: now + total,
  });
  game.money -= level.cost;
  game.today.expense += level.cost;
  m.active = {
    clusterId: cluster.id,
    levelId: level.id,
    label: level.label,
    ref,
    crew: member ? { id: member.id, name: member.name } : null,
    startedAt: now,
    total,
    remaining: total,
    cx: cluster.cx,
    cz: cluster.cz,
    interest: level.interest,
    extraNeed: level.extraNeed ?? 0,
  };
  game.outbox.push({ type: 'pemicu-start', cluster: cluster.id, level: level.id, seconds: total, crew: member?.name ?? null });
  return { ok: true, active: m.active };
}

/** Selesaikan pemicu: Humas bebas, kesadaran turun, permintaan warga menunggu spawn berikutnya. */
export function finishPemicu(game, { now = game.elapsed } = {}) {
  const m = game.marketing;
  const a = m?.active;
  if (!a) return null;
  m.active = null;
  releaseCrew(game, a.ref);
  m.awareness = Math.max(0, m.awareness - AWARENESS_LOSS);
  const cluster = clusterById(game, a.clusterId);
  const area = cluster
    ? {
        cx: cluster.cx,
        cz: cluster.cz,
        houseIds: cluster.houseIds,
        interest: a.interest,
        extraNeed: a.extraNeed ?? 0,
        channel: a.levelId,
        label: cluster.label,
      }
    : null;
  m.pendingArea = area;
  m.history.push({ at: now, cluster: a.clusterId, level: a.levelId, houses: area?.houseIds.length ?? 0 });
  if (m.history.length > 30) m.history.shift();
  game.outbox.push({ type: 'pemicu-done', cluster: a.clusterId, level: a.levelId, houses: area?.houseIds.length ?? 0 });
  return area;
}

/** Tick pemasaran: hitung mundur pemicu dan kenaikan kesadaran harian saat Humas menganggur. */
export function stepMarketing(game, delta) {
  const m = game.marketing;
  if (!m) return;
  if (m.active) {
    m.active.remaining -= delta;
    if (m.active.remaining <= 0) finishPemicu(game);
  }
  if (m.lastDay == null) m.lastDay = game.day;
  else if (game.day !== m.lastDay) {
    m.lastDay = game.day;
    const idle = freeCrew(game, 'humas')[0];
    if (idle) {
      const factor = idle.level >= 3 ? 2 : idle.level === 2 ? 1.5 : 1;
      m.awareness = Math.min(AWARENESS_MAX, m.awareness + Math.round(AWARENESS_DAY_GAIN * factor));
    }
  }
}

/** Rangkuman untuk tab Pemasaran. */
export function marketingSnapshot(game) {
  const m = game.marketing ?? createMarketing();
  const humas = (game.crew?.members ?? []).filter((mem) => mem.skill === 'humas');
  return {
    awareness: m.awareness ?? 0,
    active: m.active
      ? {
          ...m.active,
          progress: m.active.total > 0 ? Math.max(0, Math.min(1, 1 - m.active.remaining / m.active.total)) : 1,
        }
      : null,
    pending: m.pendingArea ? { ...m.pendingArea } : null,
    clusters: coveredClusters(game),
    history: (m.history ?? []).slice(-5).reverse(),
    levels: PEMICU_LEVELS.map((level) => ({
      ...level,
      duration: pemicuDuration(game, level.id),
      affordable: game.money >= level.cost,
    })),
    humas: humas.map((mem) => ({ id: mem.id, name: mem.name, level: mem.level, free: !mem.busy })),
    humasFactor: humasFactor(game),
    effect: awarenessEffect(game),
  };
}
