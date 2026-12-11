import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createConstruction } from '../src/world/construction.js';
import { ribbonGeometry, cableTube, sagPoints } from '../src/world/cable-geo.js';

/** Node palsu dengan mesh kotak setinggi `h` dan jadwal bangun 0..10 dtk. */
function fakeNode(id, kind = 'odp', h = 8) {
  const mesh = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, h, 1), new THREE.MeshStandardMaterial());
  body.position.y = h / 2;
  mesh.add(body);
  mesh.updateMatrixWorld(true);
  return { id, kind, x: 0, z: 0, rot: 0, status: 'building', mesh, build: { startAt: 0, doneAt: 10 } };
}

const progress = (elapsed) => (node) =>
  node.status === 'building' ? { ratio: Math.min(1, elapsed / (node.build.doneAt - node.build.startAt)) } : null;

test('node: material diklon dengan bidang potong yang naik, lalu dibersihkan', () => {
  const parent = new THREE.Group();
  const c = createConstruction(parent);
  const node = fakeNode('ODP-01');
  const shared = node.mesh.children[0].material;
  c.startNode(node);
  const clipped = node.mesh.children[0].material;
  assert.notEqual(clipped, shared, 'material bersama tidak diubah');
  assert.equal(shared.clippingPlanes, null);
  assert.equal(clipped.clippingPlanes.length, 1);

  c.update(0, progress(0));
  c.update(1, progress(1));
  const low = clipped.clippingPlanes[0].constant;
  c.update(6, progress(6));
  const high = clipped.clippingPlanes[0].constant;
  assert.ok(high > low, `potongan naik ${low} → ${high}`);
  assert.equal(c.activeCrews, 1);

  c.finishNode(node);
  assert.equal(c.busy > 0, true, 'kru masih pergi');
  for (let t = 6; t < 12; t += 0.1) c.update(t, progress(t));
  assert.equal(c.busy, 0, 'semua efek selesai');
  assert.equal(c.group.children.length, 0, 'tidak ada sisa objek');
});

test('kru dibatasi, mode lite tanpa kru dan tanpa potongan', () => {
  const c = createConstruction(new THREE.Group());
  for (let i = 0; i < 7; i += 1) c.startNode(fakeNode(`N${i}`));
  assert.equal(c.activeCrews, 4);

  c.setLite(true);
  assert.equal(c.activeCrews, 0);
  const node = fakeNode('L');
  c.startNode(node);
  assert.equal(node.mesh.children[0].material.clippingPlanes, null, 'lite tidak memotong mesh');
});

test('kabel udara tumbuh mengikuti progres pekerjaan, tiang berdiri berurutan', () => {
  const c = createConstruction(new THREE.Group());
  const route = [{ x: 0, z: 0 }, { x: 100, z: 0 }];
  const tube = new THREE.Mesh(
    cableTube(sagPoints([{ x: 0, y: 7, z: 0 }, { x: 50, y: 7, z: 0 }, { x: 100, y: 7, z: 0 }]), 0.1),
    new THREE.MeshStandardMaterial(),
  );
  const overlay = new THREE.Mesh(ribbonGeometry(route, 2, 0.3), new THREE.MeshBasicMaterial());
  const work = { id: 'KB-1', mode: 'udara', kind: 'feeder', startAt: 0, doneAt: 20 };
  c.startWork(work, { route, tube, overlay, poles: [{ x: 25, z: 0 }, { x: 75, z: 0 }, { x: 50, z: 0, reuseId: 'TB-1' }] });

  const total = tube.geometry.index.count;
  c.update(0, progress(0));
  assert.equal(tube.geometry.drawRange.count, 0);
  c.update(10, progress(10));
  const half = tube.geometry.drawRange.count;
  assert.ok(half > total * 0.4 && half < total * 0.6, `setengah: ${half}/${total}`);

  const holder = c.group.children[0];
  const poles = holder.children.filter((o) => o.isGroup && o.children.length === 2 && o.position.y === 0 && o.scale.x === 1);
  const visible = poles.filter((p) => p.visible).map((p) => p.position.x);
  assert.deepEqual(visible, [25], 'hanya tiang di 25 m yang sudah dilewati; tiang pakai ulang tidak dibuat');

  c.update(20, progress(20));
  assert.equal(tube.geometry.drawRange.count, total);
  c.finishWork(work);
  assert.equal(c.group.children.length, 0);
});

test('galian: parit terbuka di depan, tambalan di belakang', () => {
  const c = createConstruction(new THREE.Group());
  const route = [{ x: 0, z: 0 }, { x: 25, z: 0 }, { x: 50, z: 0 }, { x: 75, z: 0 }, { x: 100, z: 0 }];
  const trench = c.trenchMesh(ribbonGeometry(route, 0.6, 0.2), 'trench');
  const patch = c.trenchMesh(ribbonGeometry(route, 0.45, 0.2), 'patch');
  const work = { id: 'KB-2', mode: 'galian', kind: 'distribusi', startAt: 0, doneAt: 10 };
  c.startWork(work, { route, trench, patch });
  c.update(0, progress(0));
  c.update(6, progress(6));
  assert.ok(trench.geometry.drawRange.count > 0, 'parit terbuka');
  assert.ok(patch.geometry.drawRange.count > 0, 'sebagian sudah ditambal');
  assert.ok(trench.geometry.drawRange.start >= patch.geometry.drawRange.start);
  c.update(10, progress(10));
  assert.equal(trench.geometry.drawRange.count, 0, 'selesai: parit tertutup');
  assert.equal(patch.geometry.drawRange.count, 24, 'tambalan sepanjang rute');
});

test('drop ke rumah tumbuh lalu memanggil onDone sekali', () => {
  const c = createConstruction(new THREE.Group());
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 6, 0), new THREE.Vector3(5, 8, 0), new THREE.Vector3(10, 4, 0));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.2, 4, false), new THREE.MeshBasicMaterial());
  let done = 0;
  c.growDrop(mesh, () => { done += 1; });
  assert.equal(mesh.geometry.drawRange.count, 0);
  c.update(0, progress(0));
  c.update(0.6, progress(0.6));
  assert.ok(mesh.geometry.drawRange.count > 0 && mesh.geometry.drawRange.count < mesh.geometry.index.count);
  c.update(1.3, progress(1.3));
  c.update(2, progress(2));
  assert.equal(done, 1);
  assert.equal(mesh.geometry.drawRange.count, Infinity);
});

test('tiang alat 4 tumbuh singkat lalu kembali skala penuh', () => {
  const c = createConstruction(new THREE.Group());
  const pole = { id: 'TB-1', x: 0, z: 0 };
  assert.equal(c.poleScale(pole), 1);
  c.growPole(pole);
  c.update(0, progress(0));
  assert.ok(c.poleScale(pole) < 0.01);
  assert.equal(c.update(0.4, progress(0.4)), true, 'instance perlu diperbarui');
  assert.ok(c.poleScale(pole) > 0 && c.poleScale(pole) !== 1);
  c.update(1.2, progress(1.2));
  assert.equal(c.poleScale(pole), 1);
});
