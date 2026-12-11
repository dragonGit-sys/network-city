/**
 * Geometri bersama untuk script OSM: BBOX Kebayoran Baru, proyeksi ke meter
 * lokal, dan penyederhanaan garis. city.json dan landuse.json memakai proyeksi
 * yang sama persis supaya keduanya pas ditumpuk.
 */

// Kebayoran Baru: kampung gang padat di utara, blok komersial & kantor di selatan.
export const BBOX = { south: -6.2494, west: 106.7878, north: -6.2298, east: 106.8108 };

export const lat0 = (BBOX.south + BBOX.north) / 2;
export const lon0 = (BBOX.west + BBOX.east) / 2;
export const M_LAT = 110574;
export const M_LON = 111320 * Math.cos((lat0 * Math.PI) / 180);

export const project = (lat, lon) => [
  (lon - lon0) * M_LON,
  (lat0 - lat) * M_LAT, // sumbu Z: utara negatif
];

export function perpDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}

/** Douglas-Peucker sederhana; titik pertama & terakhir selalu dipertahankan. */
export function simplify(points, tolerance) {
  if (points.length < 3) return points;
  let worst = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpDistance(points[i], first, last);
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [first, last];
  return [
    ...simplify(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...simplify(points.slice(index), tolerance),
  ];
}

export function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

/** Buang titik yang terlalu rapat supaya geometri ringan. */
export function decimate(points, minDist) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = out[out.length - 1];
    if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) >= minDist) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export const round1 = (n) => Math.round(n * 10) / 10;
export const flat = (points) => points.flatMap(([x, z]) => [round1(x), round1(z)]);
