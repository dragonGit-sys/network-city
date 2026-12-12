import test from 'node:test';
import assert from 'node:assert/strict';
import { clampToCircle } from '../src/render/view-math.js';
import { VIEW_RADIUS } from '../src/world/fog.js';

test('clampToCircle membiarkan titik di dalam radius', () => {
  assert.deepEqual(clampToCircle(100, -200, 1250), [100, -200]);
  assert.deepEqual(clampToCircle(0, 0, 1250), [0, 0]);
});

test('clampToCircle menarik titik luar ke tepi lingkaran, arah tetap', () => {
  const [x, z] = clampToCircle(3000, 4000, 1000);
  assert.ok(Math.abs(Math.hypot(x, z) - 1000) < 1e-9);
  assert.ok(Math.abs(x / z - 3000 / 4000) < 1e-9);
});

test('clampToCircle tanpa radius tidak mengubah apa pun', () => {
  assert.deepEqual(clampToCircle(9000, -9000, null), [9000, -9000]);
  assert.deepEqual(clampToCircle(9000, -9000, 0), [9000, -9000]);
});

test('VIEW_RADIUS default masuk akal untuk Zona Inti', () => {
  assert.equal(VIEW_RADIUS, 1250);
});
