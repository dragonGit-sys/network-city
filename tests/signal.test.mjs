import test from 'node:test';
import assert from 'node:assert/strict';
import { tierOf, signalBreakdown, rxDesign, rxEffective, TIER_WEIGHT, tierLosBias } from '../src/state/signal.js';
import { SIGNAL_DEAD } from '../src/state/network.js';
import { odpSignal } from '../src/state/build.js';

test('tierOf mengikuti ambang -20 / -24 / -27', () => {
  assert.equal(tierOf(-10), 'sehat');
  assert.equal(tierOf(-20), 'sehat');
  assert.equal(tierOf(-22), 'tipis');
  assert.equal(tierOf(-24), 'tipis');
  assert.equal(tierOf(-26), 'kritis');
  assert.equal(tierOf(SIGNAL_DEAD), 'kritis');
  assert.equal(tierOf(SIGNAL_DEAD - 0.01), 'mati');
  assert.equal(tierOf(-30), 'mati');
  assert.equal(tierOf(NaN), 'mati');
});

test('tiket lebih sering datang pada ODP bersinyal buruk', () => {
  assert.ok(TIER_WEIGHT.kritis > TIER_WEIGHT.tipis);
  assert.ok(TIER_WEIGHT.tipis > TIER_WEIGHT.sehat);
});

test('rute panjang dan banyak sadapan menurunkan tingkat sinyal', () => {
  const sehat = { feederKm: 0.3, distKm: 0.2, dropKm: 0.05 };
  const sedang = { feederKm: 4, distKm: 2, dropKm: 0.1, taps: 1 };
  const panjang = { feederKm: 8, distKm: 4, dropKm: 0.1 };
  assert.equal(signalBreakdown(sehat).tier, 'sehat');
  assert.equal(signalBreakdown(sedang).tier, 'tipis');
  assert.equal(signalBreakdown({ ...panjang, taps: 1 }).tier, 'kritis');
  assert.equal(signalBreakdown({ ...panjang, taps: 3 }).tier, 'mati');
  const hujan = signalBreakdown({ ...sedang, weather: 'hujan' });
  assert.ok(hujan.effective < hujan.design);
  assert.ok(Math.abs(hujan.effective - (hujan.design - hujan.weatherDb)) < 1e-9);
});

test('kabel galian tidak kena redaman cuaca, kabel udara kena', () => {
  const p = { feederKm: 2, distKm: 1, dropKm: 0.1, weather: 'badai' };
  const udara = signalBreakdown({ ...p, mode: 'udara' });
  const galian = signalBreakdown({ ...p, mode: 'galian' });
  assert.ok(udara.weatherDb > 0);
  assert.equal(galian.weatherDb, 0);
  assert.equal(galian.effective, galian.design);
});

test('setiap sadapan menambah 1,5 dB dan serat menempel menambah 0,06 dB/km', () => {
  const a = signalBreakdown({ feederKm: 1 });
  const b = signalBreakdown({ feederKm: 1, taps: 2 });
  assert.ok(Math.abs(a.design - b.design - 3) < 1e-9);
  const c = signalBreakdown({ feederKm: 1, atticKm: 1 });
  assert.ok(Math.abs(a.design - c.design - 0.06) < 1e-9);
});

test('rxEffective sama dengan design saat cerah', () => {
  assert.equal(rxEffective({ feederKm: 0.5, distKm: 0.4, dropKm: 0.1 }), rxDesign({ feederKm: 0.5, distKm: 0.4, dropKm: 0.1 }));
});

test('rincian redaman berjumlah ke Rx design', () => {
  const b = signalBreakdown({ feederKm: 1.2, distKm: 0.8, dropKm: 0.1, taps: 1 });
  const sum = b.rows.reduce((acc, row) => acc + row.db, 0);
  assert.ok(Math.abs(sum - b.design) < 1e-9);
});

test('tierLosBias: jaringan buruk lebih sering putus total', () => {
  assert.equal(tierLosBias('sehat'), 0);
  assert.ok(tierLosBias('tipis') > tierLosBias('sehat'));
  assert.ok(tierLosBias('kritis') > tierLosBias('tipis'));
});

test('odpSignal memakai feeder berantai dan cuaca, null bila belum tersambung', () => {
  const odc = { id: 'odc-a', kind: 'odc', feeder: { from: 'POP', meters: 400, trunk: 0, mode: 'udara' } };
  const game = { topology: { nodes: new Map([['odc-a', odc]]), odps: [] }, weather: { kind: 'cerah' } };
  const odp = { id: 'ODP-1', fed: true, odcId: 'odc-a', backbone: { meters: 80 } };
  const s = odpSignal(game, odp);
  assert.equal(s.tier, 'sehat');
  const rainy = odpSignal({ ...game, weather: { kind: 'badai' } }, odp);
  assert.ok(rainy.effective <= s.effective);
  assert.equal(odpSignal(game, { ...odp, fed: false }), null);
});
