import test from 'node:test';
import assert from 'node:assert/strict';
import { kindColor, LANDUSE_COLORS, triangulateRing, pointInRing, unflatten } from '../src/world/landuse-geo.js';

test('kindColor: jenis dikenal dan fallback ke rumput', () => {
  assert.equal(kindColor('water'), LANDUSE_COLORS.water);
  assert.equal(kindColor('park'), LANDUSE_COLORS.park);
  assert.equal(kindColor('tidak-ada'), LANDUSE_COLORS.grass);
});

test('triangulasi menghasilkan indeks kelipatan 3', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const idx = triangulateRing(square);
  assert.equal(idx.length % 3, 0);
  assert.equal(idx.length, 6);
  const lshape = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
  assert.equal(triangulateRing(lshape).length, 12);
  assert.deepEqual(triangulateRing([[0, 0], [1, 1]]), []);
});

test('pointInRing dan unflatten', () => {
  const ring = unflatten([0, 0, 10, 0, 10, 10, 0, 10]);
  assert.equal(ring.length, 4);
  assert.ok(pointInRing(5, 5, ring));
  assert.ok(!pointInRing(15, 5, ring));
});
