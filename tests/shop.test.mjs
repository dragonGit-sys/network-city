import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOP_TABS,
  SHOP_ITEMS,
  itemById,
  itemPrice,
  itemUnlocked,
  lockReason,
  shopCatalog,
  lockedCount,
} from '../src/state/shop.js';
import {
  ODC_COST,
  ODP_COST,
  POLE_COST,
  SPLITTER_MODULE_COST,
  CABLE_COST,
  FIBER_COST_PER_M,
} from '../src/state/network.js';
import { TOWER_COST, TOWER_RADIUS } from '../src/state/power.js';
import { rupiahShort } from '../src/util/format.js';

const campaign = (level = 1, extra = {}) => ({
  level,
  mode: 'campaign',
  regionLocked: false,
  tutorial: { active: false },
  topology: { odcs: [], odps: [], poles: [], towers: [] },
  ...extra,
});

test('katalog: empat tab berurutan dan tiap barang punya tab yang ada', () => {
  assert.deepEqual(SHOP_TABS.map((t) => t.id), ['jaringan', 'kabel', 'daya', 'sistem']);
  const ids = new Set(SHOP_TABS.map((t) => t.id));
  for (const item of SHOP_ITEMS) assert.ok(ids.has(item.tab), `${item.id} punya tab`);
  const catalog = shopCatalog(campaign());
  assert.equal(catalog.length, 4);
  assert.deepEqual(catalog.map((t) => t.id), ['jaringan', 'kabel', 'daya', 'sistem']);
});

test('harga mengikuti konstanta biaya di kode', () => {
  const game = campaign();
  assert.equal(itemPrice(game, itemById('odc')), ODC_COST);
  assert.equal(itemPrice(game, itemById('odp')), ODP_COST);
  assert.equal(itemPrice(game, itemById('pole')), POLE_COST);
  assert.equal(itemPrice(game, itemById('feeder')), CABLE_COST.feeder.udara);
  assert.equal(itemPrice(game, itemById('distribusi')), CABLE_COST.distribusi.udara);
  assert.equal(itemPrice(game, itemById('drop')), FIBER_COST_PER_M);
  assert.equal(itemPrice(game, itemById('tower')), TOWER_COST);
  assert.equal(itemPrice(game, itemById('module')), SPLITTER_MODULE_COST);
  assert.equal(itemPrice(game, itemById('core')), null, 'upgrade dihitung dari feeder yang ada');
});

test('harga tiang ikut regionMods', () => {
  const pusat = campaign(1, { regionLocked: true, region: 'pusat' });
  const selatan = campaign(1, { regionLocked: true, region: 'selatan' });
  assert.equal(itemPrice(pusat, itemById('pole')), Math.round(POLE_COST * 1.25));
  assert.equal(itemPrice(selatan, itemById('pole')), Math.round(POLE_COST * 1.35));
});

test('kunci level: terbuka sesuai level kampanye', () => {
  const level1 = campaign(1);
  assert.equal(itemUnlocked(level1, itemById('odc')), true);
  assert.equal(itemUnlocked(level1, itemById('tower')), false);
  assert.match(lockReason(level1, itemById('tower')), /level 3/);
  assert.equal(lockedCount(level1), 3);

  const level2 = campaign(2);
  assert.equal(itemUnlocked(level2, itemById('tower')), false, 'menara SUTET baru terbuka di level 3');
  assert.equal(itemUnlocked(level2, itemById('module')), true);

  const level3 = campaign(3);
  assert.equal(itemUnlocked(level3, itemById('tower')), true);
  assert.equal(itemUnlocked(level3, itemById('core')), true);
  assert.equal(lockReason(level3, itemById('core')), '');
  assert.equal(lockedCount(level3), 0);
});

test('mode bebas dan tantangan membuka semua barang', () => {
  for (const mode of ['free', 'challenge']) {
    const game = campaign(1, { mode });
    assert.equal(lockedCount(game), 0, mode);
    assert.equal(itemUnlocked(game, itemById('core')), true, mode);
  }
});

test('barang membawa alat yang dipakai pemain', () => {
  for (const id of ['odc', 'odp', 'pole', 'tower', 'feeder', 'distribusi', 'drop']) {
    assert.equal(itemById(id).tool, id, `${id} memakai alat bernama sama`);
  }
  assert.equal(itemById('module').action, 'module');
  assert.equal(itemById('core').action, 'upgrade');
});

test('filter tab dan label harga siap tampil', () => {
  const kabel = shopCatalog(campaign(), { tab: 'kabel' });
  assert.equal(kabel.length, 1);
  assert.deepEqual(kabel[0].items.map((i) => i.id), ['feeder', 'distribusi', 'drop']);
  for (const item of kabel[0].items) assert.match(item.priceLabel, /Rp/);
  const jaringan = shopCatalog(campaign())[0];
  assert.ok(jaringan.items.every((i) => i.unlocked));
  assert.ok(jaringan.items.every((i) => Array.isArray(i.specs) && i.specs.length > 0));
});

test('kartu Menara SUTET: tab Daya, harga, kunci level, dan angka daya dari konstanta', () => {
  const level3 = shopCatalog(campaign(3)).find((t) => t.id === 'daya');
  const tower = level3.items.find((i) => i.id === 'tower');
  assert.ok(tower, 'menara SUTET tampil di tab Daya');
  assert.equal(tower.priceLabel, rupiahShort(TOWER_COST));
  assert.equal(tower.unlocked, true, 'level 3 membuka menara');
  const specs = tower.specs.join(' ');
  assert.match(specs, new RegExp(`${TOWER_RADIUS} m`), 'radius di kartu ikut konstanta');
  assert.match(specs, /genset .*hari/, 'kartu menyebut biaya genset di luar radius');

  const level1 = shopCatalog(campaign(1)).find((t) => t.id === 'daya');
  const locked = level1.items.find((i) => i.id === 'tower');
  assert.equal(locked.unlocked, false);
  assert.match(locked.lockReason, /level 3/);
});

test('urutan barang di tab tetap, jadi angka 1–9 memilih barang yang sama', () => {
  const a = shopCatalog(campaign()).flatMap((t) => t.items.map((i) => i.id));
  const b = shopCatalog(campaign()).flatMap((t) => t.items.map((i) => i.id));
  assert.deepEqual(a, b, 'urutan katalog deterministik');
  assert.equal(new Set(a).size, a.length, 'tiap barang muncul sekali');
  const kabel = shopCatalog(campaign()).find((t) => t.id === 'kabel').items;
  assert.ok(kabel.length <= 9);
  assert.equal(kabel[0].id, 'feeder', 'tombol 1 di tab Kabel = feeder');
});
