import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sampleTrees, TREE_LIMIT, makeRng } from './vegetation-sampling.js';

/** Tajuk bulat bergelombang: icosahedron yang verteksnya digeser noise halus. */
function canopyGeometry(seed) {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position;
  const rand = makeRng(seed);
  const bumps = Array.from({ length: 6 }, () => [
    new THREE.Vector3(rand() - 0.5, rand() * 0.6, rand() - 0.5).normalize(),
    0.12 + rand() * 0.16,
  ]);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    let k = 1;
    for (const [dir, amp] of bumps) k += Math.max(0, n.dot(dir)) ** 3 * amp;
    // Bawah tajuk sedikit rata, seperti pohon trembesi/angsana.
    if (n.y < -0.2) k *= 0.86 + (n.y + 1) * 0.12;
    v.copy(n).multiplyScalar(k);
    pos.setXYZ(i, v.x, v.y * 0.82, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function palmCrownGeometry() {
  const parts = [];
  for (let i = 0; i < 8; i += 1) {
    const frond = new THREE.ConeGeometry(0.55, 3.6, 4, 1);
    frond.translate(0, 1.8, 0);
    frond.rotateZ(Math.PI / 2 + 0.38);
    frond.rotateY((i / 8) * Math.PI * 2);
    parts.push(frond);
  }
  const crown = mergeGeometries(parts);
  crown.computeVertexNormals();
  return crown;
}

/**
 * Pohon kota: satu InstancedMesh per bagian (batang, tajuk besar, tajuk kecil,
 * mahkota palem, cemara tiang). Total 5 draw call untuk belasan ribu pohon.
 */
export function buildVegetation(city, landuse, quality = 'high') {
  const limit = TREE_LIMIT[quality] ?? TREE_LIMIT.high;
  const bounds = [
    Math.max(city.bounds[0], -1600),
    Math.max(city.bounds[1], -1400),
    Math.min(city.bounds[2], 1600),
    Math.min(city.bounds[3], 1400),
  ];
  const spots = sampleTrees({
    buildings: city.buildings,
    roads: city.roads,
    areas: landuse?.areas ?? [],
    osmTrees: landuse?.trees ?? [],
    bounds,
    limit,
  });

  const group = new THREE.Group();
  group.name = 'vegetasi';

  const broad = spots.filter((s) => s.kind === 'broad');
  const palm = spots.filter((s) => s.kind === 'palm');
  const slim = spots.filter((s) => s.kind === 'slim');

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const tint = new THREE.Color();
  const compose = (x, y, z, sx, sy, sz, ry = 0, rx = 0) => {
    e.set(rx, ry, 0);
    q.setFromEuler(e);
    p.set(x, y, z);
    sc.set(sx, sy, sz);
    return m.compose(p, q, sc);
  };

  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5644, roughness: 1, metalness: 0 });

  const tracked = [];
  const make = (geometry, material, list, fill, shadow = true) => {
    const count = list.length;
    if (!count) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    for (let i = 0; i < count; i += 1) fill(i, mesh);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    tracked.push({ mesh, list });
    return mesh;
  };

  const leafTone = (t, out) => out.setHSL(0.24 + t * 0.07, 0.45 + t * 0.15, 0.27 + ((t * 7.3) % 1) * 0.13);

  // Batang per jenis, supaya pengurangan jumlah (mode rendah) tetap memasangkan
  // batang dengan tajuknya.
  const trunkGeo = new THREE.CylinderGeometry(0.32, 0.5, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const plantTrunks = (list, kind) =>
    make(trunkGeo, trunkMat, list, (i, mesh) => {
      const s = list[i];
      const h = kind === 'p' ? 9.5 * s.s : kind === 's' ? 7 * s.s : 3.6 * s.s;
      const w = kind === 'p' ? 0.75 * s.s : s.s;
      mesh.setMatrixAt(i, compose(s.x, 0, s.z, w, h, w, s.r, kind === 'p' ? (s.tone - 0.5) * 0.12 : 0));
    }, false);
  plantTrunks(broad, 'b');
  plantTrunks(palm, 'p');
  plantTrunks(slim, 's');

  make(canopyGeometry(11), leafMat, broad, (i, mesh) => {
    const s = broad[i];
    const r = (3.4 + s.tone * 1.6) * s.s;
    mesh.setMatrixAt(i, compose(s.x, 3.2 * s.s + r * 0.62, s.z, r, r, r, s.r));
    mesh.setColorAt(i, leafTone(s.tone, tint));
  });

  // Tajuk kedua yang lebih kecil membuat siluet tidak seragam.
  make(canopyGeometry(29), leafMat, broad, (i, mesh) => {
    const s = broad[i];
    const r = (2.1 + s.tone * 1.1) * s.s;
    const off = 1.6 * s.s;
    mesh.setMatrixAt(
      i,
      compose(s.x + Math.cos(s.r) * off, 4.6 * s.s + r, s.z + Math.sin(s.r) * off, r, r * 0.9, r, s.r + 1),
    );
    mesh.setColorAt(i, leafTone((s.tone + 0.18) % 1, tint).offsetHSL(0, 0, 0.03));
  });

  make(palmCrownGeometry(), leafMat, palm, (i, mesh) => {
    const s = palm[i];
    mesh.setMatrixAt(i, compose(s.x, 9.4 * s.s, s.z, s.s, s.s, s.s, s.r));
    mesh.setColorAt(i, leafTone(s.tone * 0.6, tint).offsetHSL(0.02, 0, 0.02));
  });

  const slimGeo = new THREE.IcosahedronGeometry(1, 1);
  slimGeo.scale(1, 2.6, 1);
  make(slimGeo, leafMat, slim, (i, mesh) => {
    const s = slim[i];
    mesh.setMatrixAt(i, compose(s.x, 6.6 * s.s, s.z, 1.5 * s.s, 1.5 * s.s, 1.5 * s.s, s.r));
    mesh.setColorAt(i, leafTone(s.tone * 0.5, tint).offsetHSL(0, 0, -0.04));
  });

  // Simpan jumlah penuh tiap mesh; setDensity memotong ujung daftar (pohon
  // lahan kosong ada di belakang, jadi itu yang hilang lebih dulu).
  const meshes = group.children.map((mesh) => ({ mesh, full: mesh.count }));

  return {
    group,
    count: spots.length,
    setDensity(fraction) {
      const f = Math.max(0.05, Math.min(1, fraction));
      for (const { mesh, full } of meshes) mesh.count = Math.max(1, Math.floor(full * f));
    },
    /** Sembunyikan pohon yang menumpuk objek jaringan (skala 0). */
    clearAround(x, z, r) {
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const { mesh, list } of tracked) {
        let dirty = false;
        list.forEach((s, i) => {
          if (Math.hypot(s.x - x, s.z - z) < r + 1.5 * s.s) {
            mesh.setMatrixAt(i, zero);
            dirty = true;
          }
        });
        if (dirty) mesh.instanceMatrix.needsUpdate = true;
      }
    },
    setShadows(on) {
      for (const { mesh } of meshes) if (mesh.material !== trunkMat) mesh.castShadow = on;
    },
  };
}
