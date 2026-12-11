import * as THREE from 'three';
import { createSiteIndex } from '../state/siting.js';

/**
 * Lampu jalan: tiang + kepala lampu (emissive, ikut bloom) + genangan cahaya
 * di aspal (decal aditif). Cahaya asli per lampu terlalu mahal untuk ribuan
 * titik, jadi genangan cahaya dipalsukan dengan tekstur radial.
 */
function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Titik lampu di bahu jalan, berselang-seling kiri-kanan. Murni dan deterministik.
 * `clear(x, z)` opsional: titik yang ditolak (di aspal jalan lain, misalnya jalur
 * seberang jalan dua arah atau simpang, atau di dalam gedung) dicoba di sisi
 * seberang; kalau dua-duanya ditolak, lampu itu tidak dipasang.
 */
export function sampleLamps(roads, { spacing = 32, maxRadius = 1500, limit = 5000, clear = null } = {}) {
  const out = [];
  for (const road of roads) {
    if (road.k > 7 || out.length >= limit) continue;
    const gap = road.k <= 3 ? spacing * 0.85 : spacing * 1.25;
    const offset = road.w / 2 + 0.9;
    let carry = gap * 0.5;
    let side = 1;
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const ax = road.p[i];
      const az = road.p[i + 1];
      const bx = road.p[i + 2];
      const bz = road.p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      let t = carry;
      while (t < len) {
        const cx = ax + ((bx - ax) * t) / len;
        const cz = az + ((bz - az) * t) / len;
        for (const sd of [side, -side]) {
          const x = cx + nx * offset * sd;
          const z = cz + nz * offset * sd;
          if (Math.abs(x) >= maxRadius || Math.abs(z) >= maxRadius) break;
          if (clear && !clear(x, z)) continue;
          // Lengan lampu menghadap ke tengah jalan.
          out.push({ x, z, dx: -nx * sd, dz: -nz * sd, big: road.k <= 3 });
          break;
        }
        if (road.k <= 3) side = -side;
        t += gap;
      }
      carry = t - len;
    }
  }
  return out.slice(0, limit);
}

/** Lampu tidak boleh berdiri di aspal jalan mana pun atau di dalam gedung. */
export function lampClearance(roads, buildings = []) {
  const site = createSiteIndex({ roads, buildings });
  return (x, z) => site.roadClearance(x, z, 25) >= LAMP_CLEARANCE && !site.inBuilding(x, z, 0.3);
}

/** Jarak minimum tiang lampu dari tepi aspal (m). */
export const LAMP_CLEARANCE = 0.45;

export function buildStreetLights(roads, { buildings = [] } = {}) {
  const lamps = sampleLamps(roads, { clear: lampClearance(roads, buildings) });
  const group = new THREE.Group();
  group.name = 'lampu-jalan';
  const n = lamps.length;
  if (!n) return { group, setNight() {}, hideNear() {}, lamps, count: 0 };

  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 1, 5);
  poleGeo.translate(0, 0.5, 0);
  const poles = new THREE.InstancedMesh(
    poleGeo,
    new THREE.MeshStandardMaterial({ color: 0x5d6366, roughness: 0.6, metalness: 0.4 }),
    n,
  );
  const headMat = new THREE.MeshBasicMaterial({ color: 0x3a3a34, toneMapped: false });
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.35, 0.7), headMat, n);
  const poolMat = new THREE.MeshBasicMaterial({
    map: glowTexture(),
    color: 0xff9a45,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -8,
    polygonOffsetUnits: -8,
  });
  const poolGeo = new THREE.PlaneGeometry(1, 1);
  poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, n);
  pools.renderOrder = 2;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  lamps.forEach((lamp, i) => {
    const h = lamp.big ? 9 : 7;
    const yaw = Math.atan2(lamp.dx, lamp.dz) - Math.PI / 2;
    q.setFromAxisAngle(up, 0);
    m.compose(p.set(lamp.x, 0, lamp.z), q, s.set(1, h, 1));
    poles.setMatrixAt(i, m);
    q.setFromAxisAngle(up, -yaw);
    m.compose(p.set(lamp.x + lamp.dx * 0.6, h - 0.1, lamp.z + lamp.dz * 0.6), q, s.set(1, 1, 1));
    heads.setMatrixAt(i, m);
    const r = lamp.big ? 26 : 19;
    q.identity();
    m.compose(p.set(lamp.x + lamp.dx * 2.2, 0.75, lamp.z + lamp.dz * 2.2), q, s.set(r, 1, r));
    pools.setMatrixAt(i, m);
  });
  for (const mesh of [poles, heads, pools]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  poles.castShadow = false;
  poles.receiveShadow = true;
  pools.visible = false;
  group.add(poles, heads, pools);

  const off = new THREE.Color(0x3a3a34);
  const on = new THREE.Color(3.2, 2.3, 1.3);
  return {
    group,
    count: n,
    lamps,
    /** Lampu di bawah tapak bangunan (data center) disembunyikan. */
    hideNear(x, z, r) {
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      lamps.forEach((lamp, i) => {
        if (Math.hypot(lamp.x - x, lamp.z - z) > r) return;
        lamp.hidden = true;
        for (const mesh of [poles, heads, pools]) mesh.setMatrixAt(i, zero);
      });
      for (const mesh of [poles, heads, pools]) mesh.instanceMatrix.needsUpdate = true;
    },
    /** 0 siang … 1 malam: lampu menyala mulai senja. */
    setNight(value) {
      const k = Math.min(1, Math.max(0, (value - 0.15) / 0.5));
      headMat.color.copy(off).lerp(on, k);
      poolMat.opacity = k * 0.32;
      pools.visible = k > 0.01;
    },
  };
}
