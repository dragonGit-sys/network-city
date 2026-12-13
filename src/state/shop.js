/**
 * Katalog Shop: satu tempat untuk semua yang bisa dipasang pemain. Modul murni
 * (tanpa DOM/Three) supaya harga, kunci level, dan isi tab bisa dites.
 *
 * Harga diambil dari konstanta biaya di `network.js`, `build.js`, dan `power.js`
 * lalu dikalikan `regionMods` — tidak ada angka harga baru di sini. Tab hanya
 * mengelompokkan barang: Jaringan (node), Kabel (tiga jenis kabel), Daya
 * (menara SUTET), Hardware & Software (modul splitter dan upgrade core).
 */
import {
  ODC_COST,
  ODP_COST,
  POLE_COST,
  SPLITTER_MODULE_COST,
  CABLE_COST,
  FIBER_COST_PER_M,
} from './network.js';
import { regionMods } from './regions.js';
import { TOWER_COST, TOWER_RADIUS, GENSET_COST_PER_DAY } from './power.js';
import { rupiah, rupiahShort } from '../util/format.js';

export const SHOP_TABS = [
  { id: 'jaringan', label: 'Jaringan', hint: 'Kabinet ODC, tiang ODP, tiang penyangga.' },
  { id: 'kabel', label: 'Kabel', hint: 'Feeder dari data center, distribusi ke ODP, drop ke rumah.' },
  { id: 'daya', label: 'Daya', hint: 'Menara SUTET menyuplai listrik ke ODC di sekitarnya.' },
  { id: 'sistem', label: 'Hardware & Software', hint: 'Modul splitter dan upgrade core feeder.' },
];

/**
 * `tool` = alat yang aktif setelah barang dipilih. `action` dipakai barang yang
 * tidak memasang apa pun di peta (upgrade).
 */
export const SHOP_ITEMS = [
  {
    id: 'odc',
    tab: 'jaringan',
    name: 'ODC',
    tool: 'odc',
    price: () => ODC_COST,
    unlockLevel: 1,
    specs: ['Kabinet + splitter 1:4', 'Port 1:8 (modul tambahan +4)', 'Feeder masuk dari data center'],
  },
  {
    id: 'odp',
    tab: 'jaringan',
    name: 'Tiang ODP',
    tool: 'odp',
    price: () => ODP_COST,
    unlockLevel: 1,
    specs: ['Splitter 1:8, delapan port', 'Radius layanan 90 m', 'Digantung dari ODC lewat kabel distribusi'],
  },
  {
    id: 'pole',
    tab: 'jaringan',
    name: 'Tiang penyangga',
    tool: 'pole',
    price: (game) => Math.round(POLE_COST * regionMods(game).pole),
    unlockLevel: 1,
    specs: ['Penyangga kabel udara', 'Tiap ±40 m di jalur kabel', 'Dipakai bersama kabel lain bila berdekatan'],
  },
  {
    id: 'feeder',
    tab: 'kabel',
    name: 'Kabel feeder',
    tool: 'feeder',
    price: () => CABLE_COST.feeder.udara,
    priceNote: 'per meter, udara',
    unlockLevel: 1,
    specs: [
      `Data center → ODC, udara ${rupiah(CABLE_COST.feeder.udara)}/m`,
      `Galian ${rupiah(CABLE_COST.feeder.galian)}/m`,
      'Core 8–96, sadapan ODC berantai boleh',
    ],
  },
  {
    id: 'distribusi',
    tab: 'kabel',
    name: 'Kabel distribusi',
    tool: 'distribusi',
    price: () => CABLE_COST.distribusi.udara,
    priceNote: 'per meter, udara',
    unlockLevel: 1,
    specs: [
      `ODC → ODP, udara ${rupiah(CABLE_COST.distribusi.udara)}/m`,
      `Galian ${rupiah(CABLE_COST.distribusi.galian)}/m`,
      'Satu kabel boleh melayani beberapa ODP',
    ],
  },
  {
    id: 'drop',
    tab: 'kabel',
    name: 'Kabel drop',
    tool: 'drop',
    price: () => FIBER_COST_PER_M,
    priceNote: 'per meter',
    unlockLevel: 1,
    specs: [`ODP → rumah, ${rupiah(FIBER_COST_PER_M)}/m`, 'Satu core per pelanggan', 'Titik di rumah pemasangan'],
  },
  {
    id: 'tower',
    tab: 'daya',
    name: 'Menara SUTET',
    tool: 'tower',
    price: () => TOWER_COST,
    unlockLevel: 3,
    specs: [
      `Radius tenaga ${TOWER_RADIUS} m ke ODC`,
      `ODC di luar radius bayar genset ${rupiahShort(GENSET_COST_PER_DAY)}/hari`,
      'Kabel udara di 120 m sekitar menara tak perlu tiang',
    ],
  },
  {
    id: 'module',
    tab: 'sistem',
    name: 'Modul splitter ODC',
    action: 'module',
    price: () => SPLITTER_MODULE_COST,
    unlockLevel: 2,
    specs: ['Menambah empat port output ODC', 'Dipakai untuk ODC berikutnya di jalur feeder'],
  },
  {
    id: 'core',
    tab: 'sistem',
    name: 'Upgrade core feeder',
    action: 'upgrade',
    price: null,
    priceNote: 'dihitung dari panjang feeder yang ada',
    unlockLevel: 3,
    specs: ['Menambah kapasitas core feeder', 'Bisa sekaligus pindah udara → galian'],
  },
];

export function itemById(id) {
  return SHOP_ITEMS.find((item) => item.id === id) ?? null;
}

/** Mode bebas dan tantangan membuka semua barang: tidak ada kampanye yang dirugikan. */
export function itemsAlwaysOpen(game) {
  return game?.mode === 'free' || game?.mode === 'challenge';
}

export function itemUnlocked(game, item) {
  if (!item) return false;
  if (itemsAlwaysOpen(game)) return true;
  const level = Number(game?.level ?? 1);
  return level >= (item.unlockLevel ?? 1);
}

export function itemPrice(game, item) {
  if (!item?.price) return null;
  return Math.round(item.price(game) ?? 0);
}

export function priceLabel(game, item) {
  const price = itemPrice(game, item);
  if (price == null) return item?.priceNote ?? '';
  return item.priceNote ? `${rupiahShort(price)} ${item.priceNote}` : rupiahShort(price);
}

/** Alasan kunci; string kosong kalau terbuka. */
export function lockReason(game, item) {
  if (itemUnlocked(game, item)) return '';
  return `Terbuka di level ${item.unlockLevel} (sekarang level ${game?.level ?? 1}).`;
}

/** Isi Shop siap-render: tab → barang, dengan harga dan kunci. */
export function shopCatalog(game, { tab = null } = {}) {
  return SHOP_TABS
    .filter((t) => !tab || t.id === tab)
    .map((t) => ({
      ...t,
      items: SHOP_ITEMS
        .filter((item) => item.tab === t.id)
        .map((item) => ({
          ...item,
          price: itemPrice(game, item),
          priceLabel: priceLabel(game, item),
          unlocked: itemUnlocked(game, item),
          lockReason: lockReason(game, item),
        })),
    }));
}

/** Jumlah barang terkunci, untuk lencana di tab Shop. */
export function lockedCount(game) {
  return SHOP_ITEMS.filter((item) => !itemUnlocked(game, item)).length;
}
