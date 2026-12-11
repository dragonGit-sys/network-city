import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStage,
  buildStageLabel,
  cumulative,
  samplePolyline,
  pointAtRatio,
  spotRatios,
  drawCount,
  trenchRange,
  growEase,
} from '../src/world/construction-math.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('buildStage: tahap berurutan dan tinggi naik monoton sampai penuh', () => {
  assert.equal(buildStage('odp', 0).index, 0);
  assert.equal(buildStage('odp', 0.5).index, 1);
  assert.equal(buildStage('odp', 0.9).index, 2);
  assert.equal(buildStage('odp', 1).rise, 1);
  assert.ok(buildStage('odp', 0.1).rise < 0.1);
  let prev = -1;
  for (let r = 0; r <= 1.0001; r += 0.05) {
    const { rise } = buildStage('odc', r);
    assert.ok(rise >= prev - 1e-9, `rise turun di ${r}`);
    prev = rise;
  }
  assert.match(buildStageLabel('odc', 0.95), /splitter/);
  assert.equal(buildStage('odc', 2).rise, 1, 'ratio di luar 0..1 dijepit');
});

test('samplePolyline dan pointAtRatio', () => {
  const pts = [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }];
  assert.deepEqual(cumulative(pts), [0, 10, 20]);
  const mid = samplePolyline(pts, 15);
  close(mid.x, 10);
  close(mid.z, 5);
  close(mid.heading, 0); // menghadap +z
  const start = pointAtRatio(pts, 0);
  close(start.x, 0);
  close(start.heading, Math.PI / 2); // menghadap +x
  const end = pointAtRatio(pts, 5);
  close(end.z, 10);
});

test('spotRatios: urutan tiang mengikuti rute', () => {
  const pts = [{ x: 0, z: 0 }, { x: 100, z: 0 }];
  const r = spotRatios(pts, [{ x: 75, z: 1 }, { x: 25, z: -1 }, { x: 50, z: 0 }]);
  close(r[0], 0.75);
  close(r[1], 0.25);
  close(r[2], 0.5);
});

test('drawCount kelipatan stride dan dijepit', () => {
  assert.equal(drawCount(600, 0.5, 6), 300);
  assert.equal(drawCount(600, 0.51, 6), 306);
  assert.equal(drawCount(600, 0, 6), 0);
  assert.equal(drawCount(600, 1.4, 6), 600);
  assert.equal(drawCount(100, 0.5, 6) % 6, 0);
});

test('trenchRange: parit terbuka di depan, ditutup di belakang, selesai tertutup penuh', () => {
  const mid = trenchRange(0.5, 0.2);
  close(mid.closed, 0.3);
  assert.deepEqual(mid.open, [mid.closed, 0.5]);
  assert.equal(trenchRange(0.1, 0.2).closed, 0);
  assert.equal(trenchRange(1, 0.2).closed, 1);
});

test('growEase mulai 0, berakhir 1, sempat melewati 1', () => {
  close(growEase(0), 0);
  close(growEase(1), 1);
  assert.ok(Math.max(...[0.7, 0.8, 0.9].map(growEase)) > 1);
});

test('ribbonRange: segmen menurut jarak, termasuk segmen parsial', async () => {
  const { ribbonRange } = await import('../src/world/construction-math.js');
  const along = [0, 10, 20, 100]; // 3 segmen, yang terakhir panjang
  assert.deepEqual(ribbonRange(along, 0, 0), { start: 0, count: 0 });
  assert.deepEqual(ribbonRange(along, 0, 0.05), { start: 0, count: 6 });
  assert.deepEqual(ribbonRange(along, 0, 0.15), { start: 0, count: 12 });
  assert.deepEqual(ribbonRange(along, 0, 1), { start: 0, count: 18 });
  assert.deepEqual(ribbonRange(along, 0.15, 0.5), { start: 6, count: 12 });
  assert.deepEqual(ribbonRange([0], 0, 1), { start: 0, count: 0 });
});
