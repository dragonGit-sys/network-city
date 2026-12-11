import { ShapeUtils, Vector2 } from 'three';

/**
 * Helper murni untuk landuse: warna per jenis dan triangulasi poligon datar.
 * Dipisah dari landuse.js supaya bisa dites dengan node --test.
 */

export const LANDUSE_COLORS = {
  residential: 0x8e9874,
  commercial: 0xa4a596,
  grass: 0x76a24c,
  park: 0x67993f,
  wood: 0x4f8433,
  pitch: 0x5fa548,
  parking: 0x8d8f8a,
  water: 0x3f7d8f,
};

/** Tinggi lapisan: jenis yang digambar belakangan sedikit lebih tinggi. */
export const LANDUSE_Y = {
  residential: 0.03,
  commercial: 0.035,
  grass: 0.05,
  park: 0.055,
  wood: 0.06,
  pitch: 0.07,
  parking: 0.075,
  water: 0.09,
};

export function kindColor(kind) {
  return LANDUSE_COLORS[kind] ?? LANDUSE_COLORS.grass;
}

/** Flat [x,z,...] → array titik [[x,z],...]. */
export function unflatten(p) {
  const out = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i], p[i + 1]]);
  return out;
}

/** Triangulasi satu ring; hasil berupa indeks segitiga datar (kelipatan 3). */
export function triangulateRing(ring) {
  if (ring.length < 3) return [];
  const contour = ring.map(([x, z]) => new Vector2(x, z));
  const faces = ShapeUtils.triangulateShape(contour, []);
  const out = [];
  for (const f of faces) out.push(f[0], f[1], f[2]);
  return out;
}

/** Uji titik di dalam poligon (ray casting). */
export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function ringBounds(ring) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}
