import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleTrees, createGrid, jitterInRing, makeRng } from '../src/world/vegetation-sampling.js';
import { pointInRing } from '../src/world/landuse-geo.js';

const building = { poly: [[0, 0], [40, 0], [40, 40], [0, 40]] };
const park = { kind: 'park', ring: [[60, 0], [160, 0], [160, 100], [60, 100]] };
const base = {
  buildings: [building],
  roads: [{ k: 6, w: 6, p: [-100, 60, 200, 60] }],
  areas: [park],
  osmTrees: [20, 20, -50, -50],
  bounds: [-200, -200, 200, 200],
};

test('tidak ada pohon di dalam gedung', () => {
  const trees = sampleTrees({ ...base, limit: 5000 });
  assert.ok(trees.length > 50);
  for (const t of trees) assert.ok(!pointInRing(t.x, t.z, building.poly), `pohon di gedung ${t.x},${t.z}`);
});

test('deterministik untuk seed yang sama', () => {
  const a = sampleTrees({ ...base, limit: 3000 });
  const b = sampleTrees({ ...base, limit: 3000 });
  assert.deepEqual(a, b);
  const c = sampleTrees({ ...base, limit: 3000, seed: 7 });
  assert.notDeepEqual(a.slice(0, 20), c.slice(0, 20));
});

test('batas jumlah dipatuhi', () => {
  assert.equal(sampleTrees({ ...base, limit: 40 }).length, 40);
});

test('grid: sel di luar dianggap terisi, markSegment menandai badan jalan', () => {
  const grid = createGrid([0, 0, 100, 100], 4);
  assert.equal(grid.free(-10, 5), false);
  assert.equal(grid.free(50, 50), true);
  grid.markSegment(0, 50, 100, 50, 3);
  assert.equal(grid.free(50, 50), false);
  assert.equal(grid.free(50, 70), true);
});

test('jitterInRing hanya di dalam ring', () => {
  const pts = jitterInRing(park.ring, 8, makeRng(1));
  assert.ok(pts.length > 100);
  for (const [x, z] of pts) assert.ok(pointInRing(x, z, park.ring));
});
