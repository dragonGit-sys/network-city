import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { roofKind, roofColor, wallColor, ROOF_TILE } from '../src/world/city-style.js';
import { buildCity } from '../src/world/city.js';

test('roofKind: sekitar 35% rumah kecil bergenteng, gedung besar selalu dak', () => {
  let tile = 0;
  const n = 4000;
  for (let i = 0; i < n; i += 1) {
    if (roofKind({ id: i, height: 6, area: 120, tone: i % 100 }) === 'tile') tile += 1;
  }
  const ratio = tile / n;
  assert.ok(ratio > 0.3 && ratio < 0.4, `rasio ${ratio}`);
  assert.equal(roofKind({ id: 1, height: 30, area: 120, tone: 3 }), 'flat');
  assert.equal(roofKind({ id: 1, height: 6, area: 2000, tone: 3 }), 'flat');
});

test('warna atap genteng berasal dari palet genteng', () => {
  for (let i = 0; i < 200; i += 1) {
    const b = { id: i, height: 6, area: 100, tone: 1 };
    if (roofKind(b) === 'tile') assert.ok(ROOF_TILE.includes(roofColor(b)));
    assert.ok(Number.isInteger(wallColor(b)));
  }
});

test('buildingOfFace punya satu entri per segitiga dan semua gedung bisa dipilih', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));
  const slice = { ...data, buildings: data.buildings.slice(0, 300), roads: data.roads.slice(0, 50) };
  const city = buildCity(slice);
  const vertices = city.mesh.geometry.attributes.position.count;
  assert.equal(city.buildingOfFace.length, vertices / 3);
  const owner = city.pickBuilding({ faceIndex: city.buildingOfFace.length - 1 });
  assert.ok(owner && owner.id >= 0);
  assert.equal(city.mesh.geometry.attributes.normal.count, vertices);
});
