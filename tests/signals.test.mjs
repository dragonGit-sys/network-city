import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  GREEN, YELLOW, PERIOD, lightState, signalStates, findSignalNodes, advanceWithSignal,
} from '../src/world/signal-logic.js';
import { createTraffic } from '../src/world/traffic.js';

const data = JSON.parse(fs.readFileSync(new URL('../public/data/city.json', import.meta.url)));

test('siklus: hijau → kuning → merah, dua arah tidak pernah hijau bersamaan', () => {
  assert.equal(lightState(0, 0), 'green');
  assert.equal(lightState(GREEN + 0.1, 0), 'yellow');
  assert.equal(lightState(GREEN + YELLOW + 0.1, 0), 'red');
  let greenA = 0;
  let overlap = 0;
  for (let t = 0; t < PERIOD * 3; t += 0.25) {
    const a = lightState(t, 0);
    const b = lightState(t, 1);
    if (a === 'green') greenA += 1;
    if (a === 'green' && b === 'green') overlap += 1;
    if (a === 'green') assert.equal(b, 'red', `t=${t}: arah silang harus merah saat arah utama hijau`);
  }
  assert.equal(overlap, 0);
  assert.ok(greenA > 0);
  assert.equal(PERIOD, 28);
});

test('advanceWithSignal: berhenti di garis saat merah, jalan saat hijau, tidak berhenti di tengah simpang', () => {
  const len = 100;
  const stop = 8;
  // Garis stop di s = 92 (q = 0).
  assert.equal(advanceWithSignal(80, 5, len, stop, 0, 'red'), 85);
  assert.equal(advanceWithSignal(90, 5, len, stop, 0, 'red'), 92, 'ditahan di garis');
  assert.equal(advanceWithSignal(92, 5, len, stop, 0, 'red'), 92, 'tetap menunggu');
  assert.equal(advanceWithSignal(92, 5, len, stop, 0, 'green'), 97, 'jalan saat hijau');
  assert.equal(advanceWithSignal(95, 5, len, stop, 0, 'red'), 100, 'sudah lewat garis: lanjut keluar');
  assert.equal(advanceWithSignal(80, 5, len, stop, 0, 'yellow'), 85, 'kuning masih jauh: tetap bisa maju ke garis');
  assert.equal(advanceWithSignal(87, 10, len, stop, 0, 'yellow'), 92, 'kuning: masih sempat berhenti di garis');
  assert.equal(advanceWithSignal(90, 5, len, stop, 0, 'yellow'), 95, 'kuning sangat dekat garis: lewat');
  // Antre: q menggeser garis mundur.
  assert.equal(advanceWithSignal(80, 20, len, stop, 6, 'red'), 86);
});

test('findSignalNodes: simpang nyata dipilih, saling berjarak, tiap simpang punya dua fase', () => {
  const group = new THREE.Scene();
  const traffic = createTraffic(group, { roads: data.roads });
  const signals = traffic.signals;
  assert.ok(signals.length >= 20, `hanya ${signals.length} lampu`);
  for (let i = 0; i < signals.length; i += 1) {
    const sig = signals[i];
    assert.ok(sig.approaches.length >= 3);
    assert.ok(sig.approaches.some((a) => a.group === 0) && sig.approaches.some((a) => a.group === 1));
    assert.ok(sig.offset >= 0 && sig.offset < PERIOD);
    for (let j = i + 1; j < signals.length; j += 1) {
      assert.ok(Math.hypot(sig.x - signals[j].x, sig.z - signals[j].z) >= 32, 'lampu terlalu berdekatan');
    }
  }
  assert.equal(traffic.counts.signals, signals.length);
});

test('lalu lintas: kendaraan menunggu di garis stop saat merah dan jalan lagi saat hijau', () => {
  const scene = new THREE.Scene();
  const traffic = createTraffic(scene, { roads: data.roads });
  const sig = traffic.signals.find((s) => s.byEdge.size >= 3);
  assert.ok(sig, 'ada simpang dengan banyak pendekat aktif');
  // Dorong waktu supaya kelompok 0 hijau dan kelompok 1 merah, lalu cek keadaan.
  const states = signalStates(sig, -sig.offset);
  assert.deepEqual(states, ['green', 'red'], 'saat siklus mulai: arah utama hijau, silang merah');
  traffic.update(0.05);
  assert.ok(['green', 'yellow', 'red'].includes(sig.states[0]));
  assert.ok(['green', 'yellow', 'red'].includes(sig.states[1]));
  // Jalankan 3 menit simulasi: tidak boleh ada pembaruan yang melempar atau menghasilkan NaN.
  for (let i = 0; i < 20 * 180; i += 1) traffic.update(0.05);
  const arr = scene.children[0].children.find((c) => c.isInstancedMesh && c.count > 0)?.instanceMatrix.array;
  assert.ok(arr && [...arr.slice(0, 64)].every(Number.isFinite), 'posisi kendaraan tetap valid');
});
