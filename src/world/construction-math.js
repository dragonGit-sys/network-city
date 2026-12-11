/**
 * Matematika animasi pembangunan. Murni (tanpa Three/DOM) supaya bisa dites.
 * Semua fungsi menerima `ratio` 0..1 yang berasal dari waktu game, jadi
 * animasi ikut jeda dan kecepatan 2×/3×.
 */

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Tahap bangun node. Batas tahap dalam ratio. */
export const BUILD_STAGES = {
  odp: [
    { until: 0.2, label: 'Menggali dan mengecor pondasi tiang' },
    { until: 0.72, label: 'Menegakkan tiang beton' },
    { until: 1, label: 'Memasang kotak ODP dan splitter 1:8' },
  ],
  odc: [
    { until: 0.22, label: 'Mengecor alas kabinet' },
    { until: 0.7, label: 'Memasang kabinet besi' },
    { until: 1, label: 'Memasang modul splitter 1:4 dan pintu' },
  ],
};

/**
 * @returns {{index:number, local:number, rise:number, label:string}}
 *   rise = tinggi badan yang sudah terlihat (0..1), local = progres di tahap ini.
 */
export function buildStage(kind, ratio) {
  const stages = BUILD_STAGES[kind] ?? BUILD_STAGES.odp;
  const r = clamp01(ratio);
  let start = 0;
  for (let i = 0; i < stages.length; i += 1) {
    const s = stages[i];
    if (r <= s.until || i === stages.length - 1) {
      const local = clamp01((r - start) / (s.until - start || 1));
      const riseStart = stages[0].until;
      const riseEnd = stages[1]?.until ?? 1;
      // Pondasi tampak sedikit (8%), lalu badan naik sampai penuh di akhir tahap 2.
      const rise = r <= riseStart ? 0.08 * (r / riseStart) : clamp01(0.08 + 0.92 * ((r - riseStart) / (riseEnd - riseStart)));
      return { index: i, local, rise, label: s.label };
    }
    start = s.until;
  }
  return { index: stages.length - 1, local: 1, rise: 1, label: stages.at(-1).label };
}

export function buildStageLabel(kind, ratio) {
  return buildStage(kind, ratio).label;
}

/** Panjang kumulatif polyline {x,z}. */
export function cumulative(points) {
  const out = [0];
  for (let i = 1; i < points.length; i += 1) {
    out.push(out[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  return out;
}

/**
 * Titik pada jarak `dist` di sepanjang polyline, dengan arah hadap (radian, sumbu Y Three:
 * atan2(dx, dz)).
 */
export function samplePolyline(points, dist, cum = cumulative(points)) {
  if (!points.length) return null;
  if (points.length === 1) return { x: points[0].x, z: points[0].z, heading: 0, index: 0 };
  const total = cum[cum.length - 1];
  const d = Math.max(0, Math.min(total, dist));
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i += 1;
  const a = points[i - 1];
  const b = points[i];
  const seg = cum[i] - cum[i - 1] || 1;
  const t = (d - cum[i - 1]) / seg;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: Math.atan2(b.x - a.x, b.z - a.z), index: i - 1 };
}

export function pointAtRatio(points, ratio, cum = cumulative(points)) {
  return samplePolyline(points, clamp01(ratio) * cum[cum.length - 1], cum);
}

/** Posisi (ratio 0..1) tiap titik tiang di sepanjang rute, lewat proyeksi ke segmen terdekat. */
export function spotRatios(points, spots, cum = cumulative(points)) {
  const total = cum[cum.length - 1] || 1;
  return spots.map((s) => {
    let best = { d: Infinity, at: 0 };
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp01(((s.x - a.x) * dx + (s.z - a.z) * dz) / len2);
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d = Math.hypot(s.x - px, s.z - pz);
      if (d < best.d) best = { d, at: cum[i - 1] + Math.sqrt(len2) * t };
    }
    return best.at / total;
  });
}

/**
 * Jumlah indeks yang digambar untuk geometri yang tumbuh di sepanjang panjangnya.
 * `stride` = indeks per irisan (mis. 6 untuk pita dua segitiga), dibulatkan ke bawah.
 */
export function drawCount(totalIndices, ratio, stride = 6) {
  const slices = Math.floor(totalIndices / stride);
  return Math.floor(slices * clamp01(ratio)) * stride;
}

/**
 * Galian: parit terbuka di depan kru, ditutup kembali `lag` di belakangnya.
 * @returns {{open:[number,number], closed:number}} rentang ratio.
 */
export function trenchRange(ratio, lag = 0.18) {
  const head = clamp01(ratio);
  const closed = head >= 1 ? 1 : Math.max(0, head - lag);
  return { open: [closed, head], closed };
}

/** Tinggi tiang yang tumbuh (0..1) dengan sedikit lentingan di akhir. */
export function growEase(t) {
  const x = clamp01(t);
  const c = 1.7;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
}

/** Progres visual singkat (detik nyata) untuk benda yang mekaniknya instan. */
export function flashProgress(age, duration) {
  return clamp01(age / (duration || 1));
}

/**
 * Rentang verteks pita (6 verteks per segmen, non-indexed) antara dua ratio jarak.
 * `along` = jarak kumulatif tiap titik pita. Segmen parsial ikut digambar supaya
 * kepala pita tidak melompat.
 * @returns {{start:number, count:number}}
 */
export function ribbonRange(along, from, to) {
  const segs = Math.max(0, (along?.length ?? 0) - 1);
  if (!segs) return { start: 0, count: 0 };
  const total = along[along.length - 1] || 1;
  const a = clamp01(Math.min(from, to)) * total;
  const b = clamp01(Math.max(from, to)) * total;
  if (b <= a) return { start: 0, count: 0 };
  let first = 0;
  while (first < segs - 1 && along[first + 1] <= a) first += 1;
  let last = first;
  while (last < segs - 1 && along[last + 1] < b) last += 1;
  return { start: first * 6, count: (last - first + 1) * 6 };
}
