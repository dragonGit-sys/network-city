/**
 * Tata letak ruang POP: satu ruangan dengan dua zona. Sisi barat (x < 0) ruang server/NOC,
 * sisi timur (x > 0) lab splice. Data murni (tanpa Three/DOM) supaya tabrakan dan jarak antar
 * stasiun bisa dites tanpa membangun scene.
 *
 * Satuan meter. +x timur, +z selatan (ke arah pintu), y ke atas. Yaw 0 menghadap -z (utara),
 * sama seperti POV di kota.
 */

export const ROOM = { halfW: 14, halfD: 8.5, height: 4.2 };

/** Titik muncul tepat di dalam pintu, menghadap ke dalam ruangan. */
export const SPAWN = { x: 0, z: 6.4, yaw: 0 };

/**
 * Kotak tabrakan perabot (AABB). `h` dan `kind` dipakai dunia 3D; tabrakan hanya memakai
 * batas minX..maxZ.
 */
export const BOXES = [
  // Zona server: tiga rak di dinding utara.
  { id: 'rackOlt', minX: -11.5, maxX: -10.5, minZ: -8.3, maxZ: -7.4, h: 2.2 },
  { id: 'rackMt', minX: -9.3, maxX: -8.3, minZ: -8.3, maxZ: -7.4, h: 2.2 },
  { id: 'rackOdf', minX: -7.1, maxX: -6.1, minZ: -8.3, maxZ: -7.4, h: 2.2 },
  // Dua meja PC.
  { id: 'deskNoc', minX: -12.0, maxX: -9.6, minZ: 1.6, maxZ: 2.8, h: 0.75 },
  { id: 'deskLab', minX: -8.4, maxX: -6.0, minZ: 1.6, maxZ: 2.8, h: 0.75 },
  // Zona lab: meja kerja panjang di dinding utara.
  { id: 'bench', minX: 1.6, maxX: 13.6, minZ: -8.3, maxZ: -6.9, h: 0.9 },
  // Rak kabel, kabinet ODP, meja ukur.
  { id: 'cableRack', minX: 1.0, maxX: 2.0, minZ: -3.2, maxZ: -1.4, h: 2.0 },
  { id: 'odpCabinet', minX: 12.9, maxX: 13.9, minZ: -3.6, maxZ: -2.4, h: 1.8 },
  { id: 'opmDesk', minX: 8.0, maxX: 10.4, minZ: 1.2, maxZ: 2.4, h: 0.8 },
];

/**
 * Stasiun interaksi. (x,z) adalah tempat BERDIRI pemain; `at` adalah benda yang dihadapi
 * (dipakai untuk arah badan dan penanda). `r` jarak maksimum untuk menekan E.
 * `kind`: 'splice' (tahap lab), 'case' (papan/OPM), 'pc', 'rack', 'door'.
 */
export const STATIONS = [
  // Lab: urutan tahap splicing bergerak dari rak kabel lalu sepanjang meja ke kanan.
  { id: 'rak', kind: 'splice', x: 3.0, z: -2.3, at: { x: 1.5, z: -2.3 }, r: 1.3 },
  { id: 'strip', kind: 'splice', x: 2.8, z: -5.9, at: { x: 2.8, z: -7.6 }, r: 1.2 },
  { id: 'clean', kind: 'splice', x: 4.8, z: -5.9, at: { x: 4.8, z: -7.6 }, r: 1.2 },
  { id: 'cleave', kind: 'splice', x: 6.8, z: -5.9, at: { x: 6.8, z: -7.6 }, r: 1.2 },
  { id: 'sleeve', kind: 'splice', x: 8.8, z: -5.9, at: { x: 8.8, z: -7.6 }, r: 1.2 },
  { id: 'splicer', kind: 'splice', x: 10.8, z: -5.9, at: { x: 10.8, z: -7.6 }, r: 1.2 },
  { id: 'heater', kind: 'splice', x: 12.8, z: -5.9, at: { x: 12.8, z: -7.6 }, r: 1.2 },
  { id: 'tray', kind: 'splice', x: 11.8, z: -3.0, at: { x: 13.4, z: -3.0 }, r: 1.3 },
  // Kasus latihan.
  { id: 'opm', kind: 'case', x: 9.2, z: 3.5, at: { x: 9.2, z: 1.8 }, r: 1.4 },
  { id: 'board', kind: 'case', x: 6.5, z: 7.3, at: { x: 6.5, z: 8.5 }, r: 1.5 },
  // Ruang server.
  { id: 'pcNoc', kind: 'pc', x: -10.8, z: 3.9, at: { x: -10.8, z: 2.2 }, r: 1.4 },
  { id: 'pcLab', kind: 'pc', x: -7.2, z: 3.9, at: { x: -7.2, z: 2.2 }, r: 1.4 },
  { id: 'rackOlt', kind: 'rack', x: -11.0, z: -6.1, at: { x: -11.0, z: -7.8 }, r: 1.3 },
  { id: 'rackMt', kind: 'rack', x: -8.8, z: -6.1, at: { x: -8.8, z: -7.8 }, r: 1.3 },
  { id: 'rackOdf', kind: 'rack', x: -6.6, z: -6.1, at: { x: -6.6, z: -7.8 }, r: 1.3 },
  // Pintu keluar.
  { id: 'door', kind: 'door', x: 0, z: 7.3, at: { x: 0, z: 8.6 }, r: 1.6 },
];

export const stationById = (id) => STATIONS.find((s) => s.id === id) ?? null;

/** Nama tampil untuk stasiun yang bukan tahap splicing. */
export const ROOM_LABELS = {
  pcNoc: 'PC NOC',
  pcLab: 'PC Lab CHR',
  rackOlt: 'Rak OLT',
  rackMt: 'Rak MikroTik',
  rackOdf: 'Rak ODF',
  door: 'Pintu keluar',
};

/** Pembatas tabrakan dengan antarmuka yang sama seperti `site` kota (lihat pov/player.js). */
export function createRoomSite({ boxes = BOXES, room = ROOM } = {}) {
  return {
    /** true bila lingkaran (x,z,r) menyentuh dinding atau perabot. */
    inBuilding(x, z, r = 0) {
      if (Math.abs(x) > room.halfW - r || Math.abs(z) > room.halfD - r) return true;
      return boxes.some((b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r);
    },
    obstacles: new Map(),
    roadClearance: () => 0,
  };
}

/** Stasiun terdekat yang masih dalam jangkauannya dari (x,z), atau null. */
export function nearestStation(x, z, stations = STATIONS) {
  let best = null;
  let bestD = Infinity;
  for (const s of stations) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= s.r && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}
