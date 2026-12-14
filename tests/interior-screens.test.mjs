import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCity } from '../src/world/city.js';
import { buildTopology } from '../src/state/topology.js';
import { createGame, startGame } from '../src/state/game.js';
import { interiorScreenData } from '../src/interior/screens-data.js';

const city = buildCity(JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url))));
const fresh = () => {
  const g = createGame(buildTopology(city));
  startGame(g);
  return g;
};
const text = (d) => d.wall.lines.map((l) => l.text).join('\n');

test('layar NOC: tanpa alarm tampil normal', () => {
  const d = interiorScreenData(fresh());
  assert.match(text(d), /NORMAL/);
  assert.match(text(d), /Tidak ada alarm/);
  assert.equal(d.pcNoc.title, 'PC NOC');
});

test('layar NOC: alarm tiket nyata muncul dan menandai WASPADA', () => {
  const g = fresh();
  g.tickets.push({
    id: 'T-7001', type: 'noc', state: 'open', deadline: g.elapsed + 90, createdAt: 0, resolvedAt: null,
    payload: { odpId: 'ODP-09', symptom: 'los', dispatched: false },
  });
  const d = interiorScreenData(g);
  assert.match(text(d), /WASPADA/);
  assert.match(text(d), /T-7001 ODP-09 PUTUS/);
  assert.doesNotMatch(text(d), /Tidak ada alarm/);
  assert.equal(d.pcNoc.lines[0].tone, 'warn');
});

test('layar NOC: banyak alarm dipangkas dengan penanda sisa', () => {
  const g = fresh();
  for (let i = 0; i < 6; i += 1) {
    g.tickets.push({
      id: `T-${i}`, type: 'noc', state: 'open', deadline: g.elapsed + 90, createdAt: 0, resolvedAt: null,
      payload: { odpId: `ODP-${i}`, symptom: 'latency', dispatched: false },
    });
  }
  assert.match(text(interiorScreenData(g)), /\+2 alarm lain/);
});

test('tanpa topologi tidak melempar', () => {
  assert.deepEqual(interiorScreenData(null), {});
});
