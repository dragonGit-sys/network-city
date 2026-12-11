import test from 'node:test';
import assert from 'node:assert/strict';
import { advisorLine } from '../src/ui/advisor-lines.js';

test('penasihat membahas gajian, pelanggan berhenti, dan wilayah data center', () => {
  const payday = advisorLine({ kind: 'payday', event: { day: 5, total: 1_800_000, lines: [{ name: 'Budi' }, { name: 'Sari' }] } }, null);
  assert.equal(payday.who, 'rina');
  assert.match(payday.text, /Gajian hari 5/);
  assert.match(payday.text, /2 pegawai/);
  assert.match(payday.text, /Keuangan/);

  const churn = advisorLine({ kind: 'churn', event: { odpId: 'ODP-03', houses: [{ id: 'R-1' }, { id: 'R-2' }] } }, null);
  assert.equal(churn.who, 'rina');
  assert.equal(churn.mood, 'khawatir');
  assert.match(churn.text, /2 pelanggan berhenti/);
  assert.match(churn.text, /ODP-03/);

  const region = advisorLine({ kind: 'region', id: 'barat' }, null);
  assert.equal(region.who, 'antok');
  assert.match(region.text, /Pinggir Barat/);
  assert.match(advisorLine({ kind: 'region', id: 'tidak-ada' }, null).text, /Pusat Kota/, 'id tidak dikenal = Pusat Kota');
});
