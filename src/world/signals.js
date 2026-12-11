import * as THREE from 'three';

/**
 * Tiang & kepala lampu lalu lintas. Satu tiang per arah datang, berdiri di
 * bahu kiri jalan tepat di depan garis stop, kepala lampu menghadap pengemudi.
 * Tiang, kepala, dan lampu masing-masing satu InstancedMesh; warna lampu
 * hanya diperbarui saat fasenya berganti.
 */

const SCALE_ON = 1;
const COLORS = {
  red: { on: new THREE.Color(2.8, 0.25, 0.2), off: new THREE.Color(0.2, 0.035, 0.035) },
  yellow: { on: new THREE.Color(3, 2.0, 0.2), off: new THREE.Color(0.2, 0.14, 0.02) },
  green: { on: new THREE.Color(0.2, 2.6, 0.75), off: new THREE.Color(0.02, 0.15, 0.05) },
};
const LAMP_Y = { red: 5.75, yellow: 5.05, green: 4.35 };

export function createSignalMeshes(parent, signals) {
  const posts = [];
  for (const sig of signals) {
    for (const ap of sig.approaches) {
      if (!ap.active) continue;
      // Kiri pengemudi yang mendekat: arah datang = -out, kiri = (-out.z, out.x).
      const left = { x: -ap.out.z, z: ap.out.x };
      const side = ap.w / 2 + 0.8;
      posts.push({
        sig,
        group: ap.group,
        x: sig.x + ap.out.x * (ap.stop + 0.4) + left.x * side,
        z: sig.z + ap.out.z * (ap.stop + 0.4) + left.z * side,
        yaw: Math.atan2(ap.out.x, ap.out.z),
      });
    }
  }

  const group = new THREE.Group();
  group.name = 'lampu-lalu-lintas';
  parent.add(group);
  const n = posts.length;
  if (!n) return { group, count: 0, update() {} };

  const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 1, 6);
  poleGeo.translate(0, 0.5, 0);
  const metal = new THREE.MeshStandardMaterial({ color: 0x4a5054, roughness: 0.55, metalness: 0.5 });
  const poles = new THREE.InstancedMesh(poleGeo, metal, n);
  const heads = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.55, 2.0, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x1b1f22, roughness: 0.6, metalness: 0.3 }),
    n,
  );
  const lampGeo = new THREE.SphereGeometry(0.19, 8, 6);
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n * 3);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  posts.forEach((post, i) => {
    q.identity();
    m.compose(p.set(post.x, 0, post.z), q, s.set(1, 5.2, 1));
    poles.setMatrixAt(i, m);
    q.setFromAxisAngle(up, post.yaw);
    m.compose(p.set(post.x, 5.05, post.z), q, s.set(1, 1, 1));
    heads.setMatrixAt(i, m);
    const fx = Math.sin(post.yaw) * 0.26;
    const fz = Math.cos(post.yaw) * 0.26;
    ['red', 'yellow', 'green'].forEach((name, k) => {
      m.compose(p.set(post.x + fx, LAMP_Y[name] - 0.05, post.z + fz), q.identity(), s.set(SCALE_ON, SCALE_ON, SCALE_ON));
      lamps.setMatrixAt(i * 3 + k, m);
      lamps.setColorAt(i * 3 + k, COLORS[name].off);
    });
  });
  for (const mesh of [poles, heads, lamps]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  poles.castShadow = true;
  heads.castShadow = true;
  group.add(poles, heads, lamps);

  const lastKey = new Array(n).fill('');

  /** Warnai lampu sesuai fase tiap simpang; hanya tiang yang fasenya berubah yang ditulis ulang. */
  function update() {
    let dirty = false;
    posts.forEach((post, i) => {
      const state = post.sig.states[post.group];
      if (lastKey[i] === state) return;
      lastKey[i] = state;
      for (const [k, name] of ['red', 'yellow', 'green'].entries()) {
        lamps.setColorAt(i * 3 + k, state === name ? COLORS[name].on : COLORS[name].off);
      }
      dirty = true;
    });
    if (dirty && lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }

  update();
  return { group, count: n, update };
}
