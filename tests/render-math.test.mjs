import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, samplePalette, wrapHour } from '../src/render/palette.js';
import { nextQuality } from '../src/render/quality.js';
import { orthoHalfHeight, metersPerPixel, effectiveHour, niceScale } from '../src/render/view-math.js';

test('samplePalette(12) sama dengan keyframe jam 12', () => {
  const key = PALETTE.find((p) => p.h === 12);
  const s = samplePalette(12);
  assert.equal(s.fog.getHex(), key.fog);
  assert.equal(s.sunI, key.sunI);
});

test('interpolasi tengah dua keyframe', () => {
  const a = PALETTE.find((p) => p.h === 12);
  const b = PALETTE.find((p) => p.h === 16);
  const s = samplePalette(14);
  assert.ok(Math.abs(s.sunI - (a.sunI + b.sunI) / 2) < 1e-9);
  assert.ok(Math.abs(s.t - 0.5) < 1e-9);
});

test('jam 24 dibungkus ke 0', () => {
  assert.equal(wrapHour(24), 0);
  assert.equal(wrapHour(-1), 23);
  assert.equal(samplePalette(24).sunI, samplePalette(0).sunI);
});

test('nextQuality turun satu tingkat dan tidak naik sendiri', () => {
  assert.equal(nextQuality(40, 'high'), 'mid');
  assert.equal(nextQuality(20, 'high'), 'high');
  assert.equal(nextQuality(40, 'mid'), 'low');
  assert.equal(nextQuality(30, 'mid'), 'mid');
  assert.equal(nextQuality(80, 'low'), 'low');
  assert.equal(nextQuality(5, 'low'), 'low');
  assert.equal(nextQuality(NaN, 'high'), 'high');
});

test('ortho setara perspektif di titik fokus', () => {
  assert.ok(Math.abs(orthoHalfHeight(100, 90) - 100) < 1e-9);
  assert.ok(Math.abs(metersPerPixel(100, 90, 200) - 1) < 1e-9);
});

test('effectiveHour: preview menang, null kembali ke jam game', () => {
  assert.equal(effectiveHour(8 * 60, null), 8);
  assert.equal(effectiveHour(8 * 60, 18), 18);
  assert.equal(effectiveHour(8 * 60, 25), 1);
  assert.equal(effectiveHour(21.5 * 60, undefined), 21.5);
});

test('niceScale memilih panjang bulat', () => {
  const s = niceScale(1.3, 90);
  assert.equal(s.meters, 100);
  assert.ok(Math.abs(s.px - 100 / 1.3) < 1e-9);
});
