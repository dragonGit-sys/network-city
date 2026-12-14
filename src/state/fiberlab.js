/**
 * Data edukasi lab splice (fusion splicing): kode warna serat, 8 tahap kerja, nama alat dan
 * stasiun, serta kasus gangguan lapangan. Data murni (tanpa DOM/Three) supaya bisa dites.
 *
 * Diadaptasi dari github.com/alfiiinur/fo-website (`lib/fiber-data.ts`, milik proyek yang
 * sama). Topologi dan spesifikasi kabel tidak dibawa; itu bahan Fase 4.
 */

/** TIA-598-E, urutan 1..12 lalu berulang dengan penanda gelang untuk 13..24 dst. */
export const FIBER_COLORS = [
  { no: 1, id: 'Biru', en: 'Blue', hex: '#2563eb', textDark: false },
  { no: 2, id: 'Oranye', en: 'Orange', hex: '#f97316', textDark: false },
  { no: 3, id: 'Hijau', en: 'Green', hex: '#16a34a', textDark: false },
  { no: 4, id: 'Cokelat', en: 'Brown', hex: '#92400e', textDark: false },
  { no: 5, id: 'Abu-abu', en: 'Slate', hex: '#64748b', textDark: false },
  { no: 6, id: 'Putih', en: 'White', hex: '#f1f5f9', textDark: true },
  { no: 7, id: 'Merah', en: 'Red', hex: '#dc2626', textDark: false },
  { no: 8, id: 'Hitam', en: 'Black', hex: '#1f2937', textDark: false },
  { no: 9, id: 'Kuning', en: 'Yellow', hex: '#facc15', textDark: true },
  { no: 10, id: 'Ungu', en: 'Violet', hex: '#9333ea', textDark: false },
  { no: 11, id: 'Pink', en: 'Rose', hex: '#f472b6', textDark: true },
  { no: 12, id: 'Aqua', en: 'Aqua', hex: '#22d3ee', textDark: true },
];

/** Warna serat ke-n (1-based); berulang tiap 12. */
export function fiberColorAt(index1Based) {
  const i = (((Math.trunc(index1Based) - 1) % 12) + 12) % 12;
  return FIBER_COLORS[i];
}

/** Serat yang dikerjakan di semua stasiun meja (konsisten di tiap tahap). */
export const ACTIVE_FIBER = {
  coreNo: 1,
  colorId: 'Biru',
  hex: '#2563eb',
  kind: 'Single-mode OS2',
};

/**
 * 8 tahap splicing. `needTool` = alat yang harus sudah dipegang; `takeTool` = alat yang
 * diambil di stasiun itu pada tahap ini; `seconds` = lama animasi kerja.
 */
export const SPLICE_STEPS = [
  {
    no: 1,
    station: 'rak',
    needTool: null,
    takeTool: 'kabel',
    title: 'Siapkan kabel',
    action: 'Ambil kabel dropcore',
    desc: 'Ambil satu kabel dropcore SINGLE-MODE (jaket kuning, core 1 biru) dari rak dan bawa ke meja kerja. Periksa jaket tidak retak atau tertekuk tajam.',
    tip: 'Kuning = single-mode (jarak jauh). Biru/aqua = multi-mode (jarak pendek). Jangan tertukar!',
    seconds: 1.2,
  },
  {
    no: 2,
    station: 'strip',
    needTool: 'kabel',
    takeTool: 'stripper',
    title: 'Kupas coating (stripping)',
    action: 'Kupas coating',
    desc: 'Jepit serat dengan stripper dan tarik pelan untuk mengupas coating akrilat ±3 cm hingga kaca telanjang terlihat.',
    tip: 'Jangan sampai menggores kaca. Goresan bikin serat mudah patah.',
    seconds: 2.6,
  },
  {
    no: 3,
    station: 'clean',
    needTool: 'kabel',
    takeTool: 'wipe',
    title: 'Bersihkan serat',
    action: 'Bersihkan dengan alkohol',
    desc: 'Usap kaca telanjang sekali tarik dengan tisu alkohol 99%. Debu sekecil apa pun bisa menggagalkan sambungan.',
    tip: 'Sekali usap, satu arah. Jangan bolak-balik.',
    seconds: 2.4,
  },
  {
    no: 4,
    station: 'cleave',
    needTool: 'kabel',
    takeTool: 'cleaver',
    title: 'Potong presisi (cleaving)',
    action: 'Potong dengan cleaver',
    desc: 'Jepit serat di cleaver lalu tekan bilah untuk memotong rata 90°. Hasil potongan menentukan kualitas sambungan.',
    tip: 'Sudut potong ideal 90° ±1°. Serat patah = ulangi dari kupas.',
    seconds: 2.6,
  },
  {
    no: 5,
    station: 'sleeve',
    needTool: 'kabel',
    takeTool: 'sleeve',
    title: 'Pasang protection sleeve',
    action: 'Selongsongkan sleeve',
    desc: 'Masukkan protection sleeve ke salah satu sisi serat SEBELUM splicing. Kalau lupa, sambungan harus diputus lagi.',
    tip: 'Urutan paling sering dilupakan teknisi pemula!',
    seconds: 2.0,
  },
  {
    no: 6,
    station: 'splicer',
    needTool: 'kabel',
    takeTool: null,
    title: 'Fusion splicing',
    action: 'Jalankan fusion splicer',
    desc: 'Sejajarkan kedua ujung serat di V-groove, tutup lid, lalu jalankan. Busur listrik melelehkan dan menyatukan kaca.',
    tip: 'Target redaman sambungan ≤ 0,05 dB untuk single-mode.',
    seconds: 4.2,
  },
  {
    no: 7,
    station: 'heater',
    needTool: 'kabel',
    takeTool: null,
    title: 'Heat shrink',
    action: 'Panaskan sleeve',
    desc: 'Geser sleeve menutupi titik sambungan lalu masukkan ke heater. Sleeve menyusut dan melindungi sambungan rapuh.',
    tip: 'Tunggu dingin sebelum ditekuk. Kaca panas sangat rapuh.',
    seconds: 3.2,
  },
  {
    no: 8,
    station: 'tray',
    needTool: 'kabel',
    takeTool: null,
    title: 'Rapikan & uji',
    action: 'Susun ke tray & uji',
    desc: 'Lingkarkan kelebihan serat di splice tray ODP dengan radius aman. Alur di dalam ODP: splice tray → splitter 1:8 → adapter SC → ONT. Tutup kaset, lalu uji; lampu LOS harus hijau.',
    tip: 'Ukur dengan OPM: daya terima ideal −14 s.d. −25 dBm.',
    seconds: 2.8,
  },
];

export const STEP_COUNT = SPLICE_STEPS.length;

/** Stasiun yang dipakai tahap splicing, plus titik ukur kasus. */
export const STATION_NAMES = {
  rak: 'Rak kabel',
  strip: 'Area stripping',
  clean: 'Area cleaning',
  cleave: 'Cleaver',
  sleeve: 'Sleeve',
  splicer: 'Fusion splicer',
  heater: 'Heater',
  tray: 'ODP / splice tray',
  board: 'Papan kasus',
  opm: 'Meja ukur (OPM)',
};

export const TOOL_NAMES = {
  kabel: 'Kabel dropcore',
  stripper: 'Stripper',
  wipe: 'Tisu alkohol',
  cleaver: 'Cleaver',
  sleeve: 'Protection sleeve',
  opm: 'Power meter (OPM)',
};

/** Id stasiun yang dipakai tahap splicing (untuk menghitung kesalahan). */
export const STEP_STATIONS = SPLICE_STEPS.map((s) => s.station);

/**
 * Kasus gangguan: diagnosa (OPM) → splice ulang → verifikasi. Tidak memberi uang;
 * ini latihan, sama seperti di repo asal.
 */
export const FIELD_CASES = [
  {
    id: 'drop-putus',
    title: 'Internet mati total: ONT-C',
    client: 'Rumah C',
    desc: 'Pelanggan lapor internet mati sejak pagi. Lampu LOS di ONT-C merah.',
    point: 'Rumah C',
    diagnoseHint: 'Ukur OPM di titik pelanggan, lalu perbaiki sambungan di ODP-2.',
    badReading: '−40,0 dBm ✗ PUTUS',
    goodReading: '−19,4 dBm ✓',
  },
  {
    id: 'odp-loss',
    title: 'Redaman tinggi: ODP-2',
    client: 'Area ODP-2',
    desc: 'Semua pelanggan di ODP-2 lemot. Indikasi splice uplink jelek di tray ODP-2.',
    point: 'ODP-2',
    diagnoseHint: 'Ukur OPM di ODP-2 (batas aman −28 dBm), lalu splice ulang uplink.',
    badReading: '−29,6 dBm ✗ MARGINAL',
    goodReading: '−19,2 dBm ✓',
  },
  {
    id: 'mm-core',
    title: 'Kantor putus-putus: MM Core 3',
    client: 'Kantor (MM 4-core)',
    desc: 'Jaringan kantor naik-turun. Kabel MM 4-core, satu core putus di joint closure.',
    point: 'Joint Closure',
    diagnoseHint: 'Ukur OPM per core di Joint Closure, lalu splice ulang core yang putus.',
    badReading: 'Core1 −18,2 ✓ • Core2 −18,7 ✓ • Core3 −40,0 ✗ PUTUS • Core4 −18,5 ✓',
    goodReading: 'Core1 −18,2 ✓ • Core2 −18,7 ✓ • Core3 −18,4 ✓ • Core4 −18,5 ✓',
  },
];

export const caseById = (id) => FIELD_CASES.find((c) => c.id === id) ?? null;
