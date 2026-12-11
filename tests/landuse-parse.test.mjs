import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, clipRing, parseLanduse, stitch } from '../scripts/lib/landuse-parse.mjs';
import { lat0, lon0 } from '../scripts/lib/geo.mjs';

const RECT = [-5000, -5000, 5000, 5000];
// Kotak ~110 m di sekitar pusat (0,0).
const d = 0.0005;
const square = [
  { lat: lat0 - d, lon: lon0 - d }, { lat: lat0 - d, lon: lon0 + d },
  { lat: lat0 + d, lon: lon0 + d }, { lat: lat0 + d, lon: lon0 - d },
  { lat: lat0 - d, lon: lon0 - d },
];

test('classify memetakan tag ke jenis', () => {
  assert.equal(classify({ leisure: 'park' }), 'park');
  assert.equal(classify({ natural: 'water' }), 'water');
  assert.equal(classify({ landuse: 'grass' }), 'grass');
  assert.equal(classify({ leisure: 'pitch' }), 'pitch');
  assert.equal(classify({ amenity: 'parking' }), 'parking');
  assert.equal(classify({ amenity: 'parking', parking: 'underground' }), null);
  assert.equal(classify({ landuse: 'retail' }), 'commercial');
  assert.equal(classify({ building: 'yes' }), null);
});

test('parseLanduse: way taman, poligon kecil dibuang, pohon terproyeksi', () => {
  const tiny = square.map((g) => ({ lat: lat0 + (g.lat - lat0) / 100, lon: lon0 + (g.lon - lon0) / 100 }));
  const out = parseLanduse([
    { type: 'way', tags: { leisure: 'park' }, geometry: square },
    { type: 'way', tags: { natural: 'water' }, geometry: tiny },
    { type: 'way', tags: { leisure: 'park' }, geometry: square.slice(0, 2) },
    { type: 'node', tags: { natural: 'tree' }, lat: lat0, lon: lon0 },
    { type: 'node', tags: { natural: 'tree' }, lat: lat0 + 1, lon: lon0 },
  ], RECT);
  assert.equal(out.areas.length, 1);
  assert.equal(out.areas[0].k, 'park');
  assert.equal(out.areas[0].p.length, 8);
  assert.deepEqual(out.trees, [0, 0]);
});

test('relation: potongan outer disambung', () => {
  const half1 = square.slice(0, 3);
  const half2 = square.slice(2);
  const out = parseLanduse([
    { type: 'relation', tags: { landuse: 'grass' }, members: [
      { type: 'way', role: 'outer', geometry: half1 },
      { type: 'way', role: 'outer', geometry: half2.slice().reverse() },
      { type: 'way', role: 'inner', geometry: square },
    ] },
  ], RECT);
  assert.equal(out.areas.length, 1);
  assert.equal(out.areas[0].k, 'grass');
});

test('clipRing memotong ke persegi', () => {
  const ring = clipRing([[-10, -10], [10, -10], [10, 10], [-10, 10]], [0, 0, 5, 5]);
  const xs = ring.map((p) => p[0]);
  assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 5);
  assert.equal(ring.length, 4);
});

test('stitch mengabaikan garis yang tidak menutup', () => {
  assert.equal(stitch([[[0, 0], [1, 0]]]).length, 0);
});

test('urutan area: air digambar terakhir', () => {
  const out = parseLanduse([
    { type: 'way', tags: { natural: 'water' }, geometry: square },
    { type: 'way', tags: { landuse: 'residential' }, geometry: square },
  ], RECT);
  assert.deepEqual(out.areas.map((a) => a.k), ['residential', 'water']);
});
