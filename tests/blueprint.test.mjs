import test from 'node:test';
import assert from 'node:assert/strict';
import { blueprintWanted } from '../src/world/blueprint.js';

test('blueprint menyala otomatis hanya untuk alat kabel (5) dan drop (6)', () => {
  assert.equal(blueprintWanted(false, 'fiber'), true);
  assert.equal(blueprintWanted(false, 'cable'), true);
  for (const tool of ['inspect', 'odc', 'odp', 'pole', 'terminal']) {
    assert.equal(blueprintWanted(false, tool), false, tool);
  }
});

test('dikunci dengan B/dock: tetap menyala apa pun alatnya', () => {
  for (const tool of ['inspect', 'odc', 'odp', 'pole', 'fiber', 'cable', 'terminal']) {
    assert.equal(blueprintWanted(true, tool), true, tool);
  }
});

test('nilai kosong atau tidak dikenal tidak menyalakan blueprint', () => {
  assert.equal(blueprintWanted(undefined, undefined), false);
  assert.equal(blueprintWanted(null, 'apa-saja'), false);
  assert.equal(blueprintWanted(0, ''), false);
});
