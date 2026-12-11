/**
 * Aturan gaya kota yang murni (tanpa Three): palet dinding, jenis atap, tona jalan.
 * Kebayoran Baru dari udara: beton putih/krem, atap dak abu terang, sebagian
 * rumah lama masih genteng.
 */

export const WALL_PALETTE = [0xdcd6ca, 0xd2ccbf, 0xc8c5bc, 0xd8cfbb, 0xc3c7c5, 0xe2dcd0, 0xcfc4ae, 0xd6cfc4];
export const TOWER_PALETTE = [0xc9d3d9, 0xbfc9cf, 0xd6dadb, 0xb8c4cc];
export const ROOF_TILE = [0xa8644a, 0x94604f, 0xa3745c];
export const ROOF_FLAT = [0xaeaca4, 0xa2a49f, 0xb8b4aa, 0x979994];

export const ROAD_TONE = [
  0x5f6366, // motorway
  0x5d6164, // trunk
  0x5a5e62, // primary
  0x5c6064, // secondary
  0x5f6366, // tertiary
  0x63676a, // unclassified
  0x66696c, // residential
  0x6a6d6f, // living street
  0x6d7072, // service
  0xa19f96, // footway (paving block)
  0xa69d87, // path
];
export const SIDEWALK = 0xbdbab0;
export const MARKING = 0xece9df;

/** Hash bilangan bulat → [0,1). */
export function hash01(n) {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Rumah kecil kena genteng sekitar 35%; sisanya dak beton. */
export function roofKind(b) {
  const small = b.height <= 11 && b.area < 900;
  if (!small) return 'flat';
  return hash01(b.id * 7919 + b.tone) < 0.35 ? 'tile' : 'flat';
}

export function roofColor(b) {
  const h = hash01(b.id * 31 + 5);
  if (roofKind(b) === 'tile') return ROOF_TILE[Math.floor(h * ROOF_TILE.length)];
  return ROOF_FLAT[Math.floor(h * ROOF_FLAT.length)];
}

export function wallColor(b) {
  const h = hash01(b.id * 131 + b.tone);
  if (b.height >= 30) return TOWER_PALETTE[Math.floor(h * TOWER_PALETTE.length)];
  return WALL_PALETTE[Math.floor(h * WALL_PALETTE.length)];
}
