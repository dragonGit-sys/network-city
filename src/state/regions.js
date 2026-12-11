/**
 * Wilayah data center. Dipilih sekali per kampanye setelah tutorial (tutorial selalu di Pusat Kota).
 * Utara = z negatif (peta utara-di-atas). Rumah calon pelanggan tidak berubah: yang pindah hanya
 * data center, jadi jarak ke rumah dan jalur kabel yang berbeda.
 *
 * `bonus`: kas yang diterima bila memilih wilayah ini setelah tutorial; jaringan tutorial di Pusat
 * dibongkar tanpa pengembalian dana. Pusat Kota tidak dapat bonus karena jaringan tutorialnya dipakai.
 */
export const REGIONS = {
  pusat: {
    id: 'pusat',
    name: 'Pusat Kota',
    at: { x: 0, z: 0 },
    bonus: 0,
    blurb: 'Rumah padat dan tiket banyak. Ruang tiang sempit dan SOC lebih sering.',
    traits: ['Tiket lebih sering', 'Warga cenderung minta paket cepat', 'SOC lebih sering', 'Ruang tiang sempit'],
  },
  utara: {
    id: 'utara',
    name: 'Pinggir Utara',
    at: { x: 0, z: -700 },
    bonus: 5_000_000,
    blurb: 'Lahan lapang tapi jauh dari rumah ramai. Kabel panjang dan mahal.',
    traits: ['Kabel lebih mahal per meter', 'Rumah jarang dekat data center', 'Tiket lebih jarang'],
  },
  selatan: {
    id: 'selatan',
    name: 'Pinggir Selatan',
    at: { x: 0, z: 700 },
    bonus: 6_000_000,
    blurb: 'Kompleks luas dengan jarak antar rumah jauh. Butuh banyak tiang.',
    traits: ['Tiang lebih mahal', 'Jarak antar rumah jauh', 'Bonus awal lebih besar'],
  },
  barat: {
    id: 'barat',
    name: 'Pinggir Barat',
    at: { x: -700, z: 0 },
    bonus: 8_000_000,
    blurb: 'Dekat sungai dan rawan banjir. Badai dan gangguan NOC lebih sering.',
    traits: ['Hujan dan badai lebih sering', 'Gangguan NOC lebih sering', 'Bonus awal terbesar'],
  },
};

/**
 * Pengali tantangan wilayah (1 = netral). cable/pole: harga kabel per meter dan tiang baru; spawn: jeda tiket
 * (kecil = lebih sering); wet: tambahan peluang hujan/badai; noc dan soc: tambahan peluang jenis tiket.
 */
export const NO_MODS = Object.freeze({ cable: 1, pole: 1, spawn: 1, wet: 0, noc: 0, soc: 0, fast: 0 });

// fast: pergeseran permintaan warga ke paket cepat (Pusat Kota banyak yang kerja dari rumah).
const MODS = {
  pusat: { cable: 1, pole: 1.25, spawn: 0.9, wet: 0, noc: 0, soc: 0.08, fast: 0.15 },
  utara: { cable: 1.3, pole: 1, spawn: 1.12, wet: 0, noc: 0, soc: 0, fast: 0 },
  selatan: { cable: 1.1, pole: 1.35, spawn: 1.05, wet: 0, noc: 0, soc: 0, fast: 0 },
  barat: { cable: 1, pole: 1, spawn: 1, wet: 0.2, noc: 0.12, soc: 0, fast: 0 },
};
for (const [id, mods] of Object.entries(MODS)) REGIONS[id].mods = Object.freeze(mods);

export const REGION_ORDER = ['pusat', 'utara', 'selatan', 'barat'];
export const DEFAULT_REGION = 'pusat';

/** Id yang tidak dikenal (simpanan lama, parameter URL salah) jatuh ke Pusat Kota. */
export function sanitizeRegion(id) {
  return Object.hasOwn(REGIONS, id) ? id : DEFAULT_REGION;
}

export const regionOf = (id) => REGIONS[sanitizeRegion(id)];

/**
 * Pengali wilayah yang berlaku sekarang. Baru aktif setelah pemain memilih wilayah, dan tidak berlaku
 * selama tutorial maupun tantangan harian (kesulitannya ditentukan templat).
 */
export function regionMods(game) {
  if (!game?.regionLocked || game.tutorial?.active || game.mode === 'challenge') return NO_MODS;
  return regionOf(game.region).mods;
}
