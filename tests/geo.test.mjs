import test from 'node:test';
import assert from 'node:assert/strict';
import { BBOX, lat0, lon0, project, simplify, ringArea, decimate } from '../scripts/lib/geo.mjs';

test('pusat BBOX diproyeksikan ke (0,0)', () => {
  const [x, z] = project(lat0, lon0);
  assert.ok(Math.abs(x) < 1e-9);
  assert.ok(Math.abs(z) < 1e-9);
});

test('utara bernilai z negatif, timur x positif', () => {
  const [, zN] = project(BBOX.north, lon0);
  const [xE] = project(lat0, BBOX.east);
  assert.ok(zN < 0);
  assert.ok(xE > 0);
});

test('simplify mempertahankan ujung garis', () => {
  const line = [[0, 0], [1, 0.01], [2, -0.01], [3, 0], [10, 0]];
  const out = simplify(line, 0.5);
  assert.deepEqual(out[0], [0, 0]);
  assert.deepEqual(out.at(-1), [10, 0]);
  assert.equal(out.length, 2);
});

test('ringArea persegi 10x10 = 100', () => {
  assert.equal(ringArea([[0, 0], [10, 0], [10, 10], [0, 10]]), 100);
});

test('decimate membuang titik rapat', () => {
  const out = decimate([[0, 0], [0.5, 0], [1, 0], [5, 0]], 2);
  assert.deepEqual(out, [[0, 0], [5, 0]]);
});
