import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMapTransform } from '../src/ui/minimap-math.js';
import { sanitizeMapSize, MAP_SIZES } from '../src/ui/map-dock.js';

const view = [-1500, -1300, 1500, 1300];

test('klik di peta besar dan kecil menunjuk titik dunia yang sama', () => {
  const small = makeMapTransform(view, 168, 6);
  const large = makeMapTransform(view, 300, 6);
  for (const [x, z] of [[0, 0], [700, -400], [-1200, 900]]) {
    const [su, sv] = small.toMap(x, z);
    const [lu, lv] = large.toMap(x, z);
    const [sx, sz] = small.toWorld(su, sv);
    const [lx, lz] = large.toWorld(lu, lv);
    assert.ok(Math.abs(sx - x) < 1e-6 && Math.abs(sz - z) < 1e-6);
    assert.ok(Math.abs(lx - x) < 1e-6 && Math.abs(lz - z) < 1e-6);
    // posisi relatif di dalam kanvas sama (untuk menerima klik pada persentase yang sama)
    assert.ok(Math.abs(su / 168 - lu / 300) < 0.05);
  }
});

test('ukuran peta yang tidak dikenal kembali ke kecil', () => {
  assert.equal(sanitizeMapSize('large'), 'large');
  assert.equal(sanitizeMapSize('min'), 'min');
  assert.equal(sanitizeMapSize('raksasa'), 'small');
  assert.equal(sanitizeMapSize(null), 'small');
  assert.ok(MAP_SIZES.large > MAP_SIZES.small && MAP_SIZES.min === 0);
});
