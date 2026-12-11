import test from 'node:test';
import assert from 'node:assert/strict';
import { phaseLabel, formatLatLon, unproject, hourLabel } from '../src/ui/geo-format.js';
import { createStreetIndex } from '../src/ui/street-index.js';
import { makeMapTransform } from '../src/ui/minimap-math.js';
import { project, lat0, lon0 } from '../scripts/lib/geo.mjs';

test('phaseLabel', () => {
  assert.equal(phaseLabel(7.7), 'Pagi');
  assert.equal(phaseLabel(12), 'Siang');
  assert.equal(phaseLabel(17), 'Sore');
  assert.equal(phaseLabel(20), 'Malam');
  assert.equal(phaseLabel(2), 'Malam');
  assert.equal(phaseLabel(24 + 7), 'Pagi');
});

test('formatLatLon dan hourLabel', () => {
  assert.equal(formatLatLon(-6.1754, 106.8272), '-6.17540°, 106.82720°');
  assert.equal(hourLabel(18.5), '18:30');
  assert.equal(hourLabel(24), '00:00');
});

test('unproject kebalikan dari proyeksi script OSM', () => {
  const lat = -6.235;
  const lon = 106.802;
  const [x, z] = project(lat, lon);
  const back = unproject(x, z, { lat: lat0, lon: lon0 });
  assert.ok(Math.abs(back.lat - lat) < 1e-9);
  assert.ok(Math.abs(back.lon - lon) < 1e-9);
});

test('street index menemukan jalan terdekat bernama', () => {
  const idx = createStreetIndex([
    { k: 6, p: [0, 0, 200, 0], n: 'Jalan Senopati' },
    { k: 6, p: [0, 100, 200, 100], n: 'Jalan Suryo' },
    { k: 8, p: [0, 40, 200, 40], n: '' },
  ]);
  assert.equal(idx.nearest(50, 20), 'Jalan Senopati');
  assert.equal(idx.nearest(50, 80), 'Jalan Suryo');
  assert.equal(idx.nearest(50, 900), null);
});

test('minimap: dunia ↔ peta bolak-balik', () => {
  const t = makeMapTransform([-1500, -1000, 1500, 2000], 180, 6);
  for (const [x, z] of [[0, 0], [-1500, -1000], [1500, 2000], [321.5, -77.25]]) {
    const [u, v] = t.toMap(x, z);
    assert.ok(u >= 0 && u <= 180 && v >= 0 && v <= 180);
    const [x2, z2] = t.toWorld(u, v);
    assert.ok(Math.abs(x2 - x) < 1e-6 && Math.abs(z2 - z) < 1e-6);
  }
  const [, vNorth] = t.toMap(0, -1000);
  const [, vSouth] = t.toMap(0, 2000);
  assert.ok(vNorth < vSouth, 'utara di atas');
});
