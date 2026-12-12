import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame } from '../src/state/game.js';
import { dcSnapshot } from '../src/state/datacenter.js';
import {
  TABS,
  ROW_LIMIT,
  tabHtml,
  chipsHtml,
  chartHtml,
  filterCustomers,
  customerRowsHtml,
} from '../src/ui/datacenter.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
const city = buildCity(data);

function populated(n = 12) {
  const game = createGame(buildTopology(city));
  startGame(game);
  const t = game.topology;
  const odc = { id: 'ODC-1', kind: 'odc', status: 'built', fed: true, x: 0, z: 0, splitters: 2, outputsUsed: 1, feeder: { from: 'POP', mode: 'udara', meters: 150 } };
  const odp = { id: 'ODP-01', kind: 'odp', status: 'built', fed: true, x: 0, z: 0, ports: 8, used: 0, odcId: 'ODC-1', houses: [] };
  t.odcs.push(odc);
  t.odps.push(odp);
  t.nodes.set(odc.id, odc);
  t.nodes.set(odp.id, odp);
  const keys = ['hemat', 'keluarga', 'ngebut'];
  t.houses.slice(0, n).forEach((h, i) => {
    h.installed = true;
    h.odpId = odp.id;
    game.billing.plans[h.id] = keys[i % 3];
  });
  game.subscribers = n;
  game.history.push({ day: 1, income: 400_000, expense: 900_000, completed: 1, subscribers: 4, sla: 100 });
  game.today.income = 600_000;
  game.today.expense = 100_000;
  return game;
}

test('setiap tab menghasilkan HTML dengan isi yang diharapkan', () => {
  const snap = dcSnapshot(populated());
  assert.deepEqual(TABS.map((t) => t.id), ['dashboard', 'pelanggan', 'pemasukan', 'monitoring', 'tim', 'pemasaran', 'keuangan']);
  const expect = {
    dashboard: ['Perlu perhatian', 'Paket pelanggan', 'Pemasukan harian', 'Kapasitas'],
    pelanggan: ['Telat bayar', 'Cari pelanggan', 'data-dc-rows', '12 dari 12 pelanggan'],
    pemasukan: ['Proyeksi tutup buku', 'Pendapatan per paket', 'Masuk dan keluar per hari'],
    monitoring: ['Port PON OLT', 'Alarm NOC', 'Navigasi jaringan', 'data-dc-go="node:ODC-1"', 'data-dc-go="node:POP"'],
    tim: ['Kru perusahaan', 'Kandidat', 'data-dc-act="hire:C-', 'Termasuk opex', 'Gajian berikutnya'],
    pemasaran: ['Kesadaran merek', 'Pemicu permintaan wilayah', 'Tim Humas', 'Belum ada kluster tercover'],
    keuangan: ['Slip gaji', 'Riwayat gajian', 'Gaji terutang', 'Belum ada gajian'],
  };
  for (const tab of TABS) {
    const html = tabHtml(snap, tab.id);
    assert.ok(html.length > 400, `${tab.id} terlalu pendek`);
    for (const text of expect[tab.id]) assert.ok(html.includes(text), `${tab.id}: tidak ada "${text}"`);
    assert.ok(!/undefined|NaN|\[object/.test(html), `${tab.id}: ada nilai rusak`);
  }
  assert.ok(chipsHtml(snap).includes('Hari 1'));
});

test('dashboard kosong (belum ada pelanggan) tetap rapi', () => {
  const game = createGame(buildTopology(city));
  startGame(game);
  const snap = dcSnapshot(game);
  for (const tab of TABS) {
    const html = tabHtml(snap, tab.id);
    assert.ok(!/undefined|NaN|Infinity/.test(html), `${tab.id}: ${html.match(/undefined|NaN|Infinity/)}`);
  }
  assert.ok(tabHtml(snap, 'pelanggan').includes('Belum ada pelanggan'));
  assert.ok(tabHtml(snap, 'monitoring').includes('Belum ada ODC'));
  assert.ok(tabHtml(snap, 'dashboard').includes('Tidak ada yang mendesak'));
});

test('filter dan pencarian pelanggan', () => {
  const snap = dcSnapshot(populated(9));
  const rows = snap.customers.rows;
  assert.equal(filterCustomers(rows, 'semua', '').length, 9);
  assert.equal(filterCustomers(rows, 'aktif', '').length, 9);
  assert.equal(filterCustomers(rows, 'masalah', '').length, 0);
  assert.equal(filterCustomers(rows, 'telat', '').length, 0);
  assert.equal(filterCustomers(rows, 'semua', 'ngebut').length, 3);
  assert.equal(filterCustomers(rows, 'semua', '  HEMAT ').length, 3);
  assert.equal(filterCustomers(rows, 'semua', 'ODP-01').length, 9);
  assert.equal(filterCustomers(rows, 'semua', 'tidak-ada-orang-ini').length, 0);
  const name = rows[0].fullName.split(' ')[0].toLowerCase();
  assert.ok(filterCustomers(rows, 'semua', name).some((r) => r.id === rows[0].id));
  assert.ok(customerRowsHtml([]).includes('Tidak ada pelanggan'));
});

test('daftar pelanggan dibatasi dan memberi tahu sisanya', () => {
  const rows = Array.from({ length: ROW_LIMIT + 7 }, (_, i) => ({
    id: `R-${i}`, name: `Pak ${i}`, fullName: `Pak ${i}`, role: 'warga', planKey: 'hemat', plan: 'Hemat 10 Mbps',
    odpId: 'ODP-01', daily: 32_000, status: 'aktif',
  }));
  const html = customerRowsHtml(rows);
  assert.equal((html.match(/class="dc-row"/g) ?? []).length, ROW_LIMIT);
  assert.ok(html.includes('dan 7 pelanggan lain'));
});

test('teks dari state di-escape (tidak ada HTML mentah)', () => {
  const game = populated(3);
  game.tickets.push({
    id: 'T-"x"', type: 'noc', state: 'open', deadline: game.elapsed + 60, createdAt: 0, resolvedAt: null,
    payload: { odpId: 'ODP-<script>', symptom: 'los', dispatched: false },
  });
  game.topology.odps[0].id = 'ODP-<img src=x>';
  const html = ['dashboard', 'pelanggan', 'monitoring'].map((t) => tabHtml(dcSnapshot(game), t)).join('\n');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x>'));
  assert.ok(html.includes('&lt;script&gt;'));
  const row = customerRowsHtml([{ id: 'R-1', name: '<b>x</b>', fullName: 'x', role: '<i>r</i>', planKey: 'hemat', plan: 'P', odpId: '<u>', daily: 1, status: 'aktif' }]);
  assert.ok(!row.includes('<b>x</b>') && !row.includes('<i>r</i>') && !row.includes('<u>'));
});

test('grafik: tinggi batang proporsional dan hari berjalan ditandai', () => {
  const html = chartHtml([
    { day: 1, income: 1000, expense: 500, open: false },
    { day: 2, income: 200, expense: 0, open: true },
  ]);
  assert.ok(html.includes('height:100.0%'));
  assert.ok(html.includes('height:50.0%'));
  assert.ok(html.includes('height:20.0%'));
  assert.ok(html.includes('H2*'));
  assert.ok(chartHtml([]).includes('Belum ada riwayat'));
});
