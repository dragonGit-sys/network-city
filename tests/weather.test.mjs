import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeather, setMode, stepWeather, modifiers, rollKind } from '../src/state/weather.js';
import { pickTicketType, losChance } from '../src/state/game.js';
import { mulberry32 } from '../src/util/rng.js';

test('modifier per mode', () => {
  const w = createWeather(1);
  setMode(w, 'cerah');
  assert.deepEqual(modifiers(w), { nocBias: 0, losBias: 0, vanSpeedMul: 1 });
  setMode(w, 'hujan');
  assert.deepEqual(modifiers(w), { nocBias: 0.15, losBias: 0.1, vanSpeedMul: 0.8 });
  setMode(w, 'badai');
  assert.deepEqual(modifiers(w), { nocBias: 0.3, losBias: 0.25, vanSpeedMul: 0.6 });
  assert.equal(setMode(w, 'salju'), false);
});

test('mode manual tidak berubah sendiri', () => {
  const w = createWeather(3);
  setMode(w, 'hujan');
  for (let i = 0; i < 1000; i += 1) stepWeather(w, 1);
  assert.equal(w.kind, 'hujan');
});

test('auto deterministik untuk seed yang sama dan mencakup beberapa jenis', () => {
  const run = (seed) => {
    const w = createWeather(seed);
    const seen = [];
    for (let i = 0; i < 6000; i += 1) if (stepWeather(w, 1)) seen.push(w.kind);
    return seen;
  };
  assert.deepEqual(run(42), run(42));
  assert.ok(new Set(run(42)).size >= 2);
  assert.equal(rollKind(0.1), 'cerah');
  assert.equal(rollKind(0.97), 'badai');
});

test('badai menaikkan peluang tiket NOC dan LOS', () => {
  const count = (bias, day) => {
    const rng = mulberry32(99);
    let noc = 0;
    for (let i = 0; i < 1000; i += 1) if (pickTicketType(day, rng(), bias) === 'noc') noc += 1;
    return noc;
  };
  for (const day of [1, 3]) {
    const clear = count(0, day);
    const storm = count(modifiers({ kind: 'badai' }).nocBias, day);
    assert.ok(storm > clear + 150, `hari ${day}: ${clear} → ${storm}`);
  }
  assert.ok(losChance(0.25) > losChance(0));
  assert.equal(pickTicketType(1, 0.1, 0), 'rtnet');
});
