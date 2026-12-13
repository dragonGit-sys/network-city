import * as THREE from 'three';
import { ODP_RADIUS } from '../state/topology.js';
import { ribbonGeometry, sagPoints, cableTube, flowMaterial } from './cable-geo.js';
import { createConstruction } from './construction.js';

const ACCENT = 0x2fd4c4;
const AMBER = 0xf2a63f;
const DANGER = 0xf2675f;
const FEEDER = 0x5aa9ff;
const POLE_CAPACITY = 4000;
/** Tinggi puncak tiang telekomunikasi di atas menara data center (meter). */
export const POP_HEIGHT = 60;

const CABLE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CABLE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uActive;
  varying vec2 vUv;
  void main() {
    float flow = fract(vUv.x * 1.7 - uTime * 0.45);
    float pulse = smoothstep(0.72, 1.0, flow);
    float id = 0.30 + 0.10 * sin(vUv.x * 24.0);
    vec3 color = uColor * (id + pulse * (1.5 + uActive));
    gl_FragColor = vec4(color, 1.0);
  }
`;

/**
 * Lapisan jaringan 3D. Node (ODC/ODP) ditambah saat pemain membangunnya;
 * rencana digambar transparan, tiang penyangga sebagai InstancedMesh.
 */
export function createNetworkView(scene, topology) {
  const group = new THREE.Group();
  group.name = 'jaringan';
  scene.add(group);

  const layer = document.getElementById('label-layer');
  const pickables = [];
  const labels = new Map();
  const labelRank = { pop: 0, odc: 1, odp: 2 };
  let labelOrder = null;
  const alarms = new Set();
  const timeUniform = { value: 0 };
  const cableMaterials = [];
  let blueprintOn = false;

  const ringGeo = new THREE.RingGeometry(5.2, 6.4, 40);
  const selectionRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.6;
  selectionRing.visible = false;
  group.add(selectionRing);

  const coverage = new THREE.Mesh(
    new THREE.RingGeometry(ODP_RADIUS - 1.4, ODP_RADIUS, 128),
    new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
  );
  coverage.rotation.x = -Math.PI / 2;
  coverage.position.y = 0.5;
  coverage.visible = false;
  group.add(coverage);

  const coverageFill = new THREE.Mesh(
    new THREE.CircleGeometry(ODP_RADIUS, 64),
    new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.08, depthWrite: false }),
  );
  coverageFill.rotation.x = -Math.PI / 2;
  coverageFill.position.y = 0.45;
  coverageFill.visible = false;
  group.add(coverageFill);

  // Lingkar area permintaan tiket RT/RW net (amber).
  const areaRing = new THREE.Mesh(
    new THREE.RingGeometry(0.97, 1, 96),
    new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  );
  areaRing.rotation.x = -Math.PI / 2;
  areaRing.position.y = 0.55;
  areaRing.visible = false;
  group.add(areaRing);

  const concrete = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, color: 0x212f31 });
  const poleConcrete = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, color: 0x9aa098, flatShading: true });
  const insulator = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, color: 0xd3d9da, flatShading: true });
  const dropCable = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, color: 0x1b2327 });

  function makeLabel(node, height) {
    const el = document.createElement('div');
    el.className = 'nlabel';
    el.dataset.kind = node.kind;
    el.innerHTML = `<span class="dot"></span>${node.id}`;
    el.style.visibility = 'hidden';
    layer.appendChild(el);
    labels.set(node.id, { node, el, height, visible: false });
  }

  /** Menara SUTET: rangka baja berkaki empat, dua lengan, dan lampu merah di puncak. */
  function buildTower(node) {
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.35, color: 0x9aa39d, flatShading: true });
    const height = 26;
    const baseHalf = 2.6;
    const topHalf = 0.9;

    const pad = new THREE.Mesh(new THREE.BoxGeometry(baseHalf * 2 + 1.6, 0.5, baseHalf * 2 + 1.6), concrete);
    pad.position.y = 0.25;
    pad.receiveShadow = true;
    g.add(pad);

    // Empat kaki mengecil ke atas, dihubungkan ruji silang tiap 4 m.
    const legOffset = (y) => {
      const t = y / height;
      const half = baseHalf + (topHalf - baseHalf) * t;
      return half;
    };
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, height, 4), steel);
      leg.position.set(sx * (baseHalf - 0.2), height / 2, sz * (baseHalf - 0.2));
      // sedikit miring ke dalam supaya puncak bertemu.
      leg.rotation.z = -sx * Math.atan((baseHalf - topHalf) / height);
      leg.rotation.x = sz * Math.atan((baseHalf - topHalf) / height);
      leg.castShadow = true;
      g.add(leg);
    }
    for (let y = 4; y < height; y += 4) {
      const half = legOffset(y);
      for (const rot of [0, Math.PI / 2]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.09, 0.09), steel);
        brace.position.set(0, y, 0);
        brace.rotation.y = rot;
        g.add(brace);
      }
    }

    // Dua lengan menyilang di puncak dengan isolator gantung.
    for (const [y, span] of [[height - 2.2, 9], [height - 5.4, 7.4]]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(span, 0.22, 0.22), steel);
      arm.position.y = y;
      arm.castShadow = true;
      g.add(arm);
      for (const x of [-span / 2 + 0.4, span / 2 - 0.4]) {
        const string = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.4, 5), insulator);
        string.position.set(x, y - 0.9, 0);
        g.add(string);
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 4), dropCable);
        wire.position.set(x, y - 1.9, 0);
        g.add(wire);
      }
    }

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshStandardMaterial({ color: DANGER, emissive: DANGER, emissiveIntensity: 1.2, toneMapped: false }));
    beacon.position.y = height + 0.4;
    g.add(beacon);

    return g;
  }

  function buildOdp(node) {
    const g = new THREE.Group();
    // Tiang beton dengan pondasi, lengan atas, isolator, dan kotak ODP yang
    // diikat ke tiang — bukan piringan yang mengambang.
    const foundation = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 0.4, 8), poleConcrete);
    foundation.position.y = 0.2;
    foundation.receiveShadow = true;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.3, 8.6, 7), poleConcrete);
    pole.position.y = 4.3;
    pole.castShadow = true;

    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.18), poleConcrete);
    arm.position.y = 8.2;

    const insulators = new THREE.Group();
    for (const x of [-1.05, 0, 1.05]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.26, 6), insulator);
      cap.position.set(x, 8.4, 0);
      insulators.add(cap);
    }

    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.5), poleConcrete);
    bracket.position.set(0, 6.1, -0.28);

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 1.6, 0.55),
      new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  color: 0x2c6f63, emissive: 0x0d3b34, emissiveIntensity: 0.6 }),
    );
    box.position.set(0, 6.1, -0.62);
    box.castShadow = true;

    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.1, 0.62), poleConcrete);
    lid.position.set(0, 6.94, -0.62);

    // Buntelan kabel drop yang menggantung di badan tiang.
    const drops = new THREE.Group();
    for (const [x, len] of [[-0.26, 1.5], [0.02, 1.2], [0.28, 1.7]]) {
      const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 4), dropCable);
      drop.position.set(x, 5.2 - len / 2, -0.2);
      drops.add(drop);
    }

    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshBasicMaterial({ color: ACCENT }));
    glow.position.y = 8.62;

    g.add(foundation, pole, arm, insulators, bracket, box, lid, drops, glow);
    g.userData.glow = glow;
    return g;
  }

  /** Kabinet ODC di trotoar: alas cor, lemari besi dua pintu menghadap jalan (+z). */
  function buildOdc(node) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 1.5), poleConcrete);
    base.position.y = 0.17;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 1.9, 1.0),
      new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.35, color: 0x9aa39d }),
    );
    body.position.y = 1.3;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.2), concrete);
    cap.position.y = 2.31;
    const doorMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3, color: 0x8b9590 });
    for (const x of [-0.54, 0.54]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.7, 0.04), doorMat);
      door.position.set(x, 1.3, 0.52);
      g.add(door);
    }
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(2.21, 0.16, 1.01),
      new THREE.MeshStandardMaterial({ color: AMBER, emissive: AMBER, emissiveIntensity: 0.4 }),
    );
    stripe.position.y = 2.0;
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: ACCENT }));
    glow.position.set(0.85, 2.5, 0.3);
    g.add(base, body, cap, stripe, glow);
    g.userData.glow = glow;
    return g;
  }
  /**
   * Fasad jendela data center sebagai tekstur kanvas: `map` (dinding + jendela) dan
   * `emissive` (hanya jendela yang menyala, jadi bersinar di malam hari).
   * Pola jendela deterministik per sisi supaya tidak berubah tiap render ulang.
   */
  function facadeTextures(widthM, floors, seed) {
    if (typeof document === 'undefined') return null;
    const COL_M = 1.25; // jarak kolom jendela
    const cols = Math.max(2, Math.round(widthM / COL_M));
    const cw = 16;
    const fh = 24;
    const make = () => {
      const c = document.createElement('canvas');
      c.width = cols * cw;
      c.height = floors * fh;
      return c;
    };
    const base = make();
    const glow = make();
    const b = base.getContext('2d');
    const e = glow.getContext('2d');
    b.fillStyle = '#2b1f3f';
    b.fillRect(0, 0, base.width, base.height);
    e.fillStyle = '#000';
    e.fillRect(0, 0, glow.width, glow.height);
    let s = seed >>> 0;
    const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let f = 0; f < floors; f += 1) {
      const y = f * fh;
      // Garis lantai teal tipis seperti ilustrasi.
      b.fillStyle = '#4fc9bc';
      b.fillRect(0, y + fh - 2, base.width, 1);
      e.fillStyle = '#1d6e66';
      e.fillRect(0, y + fh - 2, glow.width, 1);
      for (let col = 0; col < cols; col += 1) {
        const r = rand();
        const lit = r < 0.5 ? '#6fe3d6' : r < 0.6 ? '#f2a63f' : null;
        b.fillStyle = lit ?? '#17112a';
        b.fillRect(col * cw + 4, y + 5, cw - 8, fh - 11);
        if (lit) {
          e.fillStyle = lit;
          e.fillRect(col * cw + 4, y + 5, cw - 8, fh - 11);
        }
      }
    }
    const tex = (canvas) => {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.magFilter = THREE.NearestFilter;
      t.anisotropy = 4;
      return t;
    };
    return { map: tex(base), emissive: tex(glow) };
  }

  /**
   * Data center bergaya ilustrasi halaman pembuka: gedung blok besar berwarna ungu tua
   * dengan deretan jendela teal dan jingga, garis lantai teal, logo batang menyala di
   * fasad, lantai dasar krem dengan pintu kaca, empat unit pendingin di atap, piringan
   * satelit, dan tiang antena dengan lampu merah berkedip. Atap ±44 m, sedikit di atas
   * gedung tertinggi di sekitarnya (42 m); puncak tiang POP_HEIGHT m.
   */
  function buildPop(node) {
    const g = new THREE.Group();
    const W = 21; // sisi depan (menghadap jalan, +z)
    const D = 15;
    const BASE_H = 4.2;
    const FLOORS = 12;
    const FLOOR_H = 3.4;
    const bodyH = FLOORS * FLOOR_H;
    const ROOF = BASE_H + bodyH;

    const wall = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, color: 0x2b1f3f });
    const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, color: 0x2a1f3c, flatShading: true });
    const unitMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05, color: 0x45365e, flatShading: true });
    const baseMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, color: 0xd9bb8c });
    const glassMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.3, color: 0x2b5f68, emissive: 0x1d6e66, emissiveIntensity: 0.6 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x6fd9cd, emissive: ACCENT, emissiveIntensity: 0.55, toneMapped: false });
    const logoMat = new THREE.MeshStandardMaterial({ color: 0xd8fbf6, emissive: 0x8ff3e8, emissiveIntensity: 1.6, toneMapped: false });
    const steel = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.4, color: 0x2a2433 });
    const dishMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1, color: 0xe4e2ea });

    const box = (w, h, d, mat, x, y, z, shadow = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = shadow;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    // ---- Badan gedung: tiap sisi diberi tekstur jendela sendiri.
    const front = facadeTextures(W, FLOORS, 11);
    const side = facadeTextures(D, FLOORS, 29);
    const back = facadeTextures(W, FLOORS, 47);
    const facade = (t) =>
      t
        ? new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, map: t.map, emissive: 0xffffff, emissiveMap: t.emissive, emissiveIntensity: 0.55 })
        : wall;
    // Urutan material BoxGeometry: +x, -x, +y, -y, +z, -z.
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, bodyH, D), [
      facade(side), facade(side), roofMat, wall, facade(front), facade(back),
    ]);
    body.position.y = BASE_H + bodyH / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Rusuk sudut teal dan lis atap menyala.
    for (const [x, z] of [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2]]) {
      box(0.22, bodyH, 0.22, edgeMat, x, BASE_H + bodyH / 2, z, false);
    }
    box(W + 0.5, 0.9, D + 0.5, roofMat, 0, ROOF + 0.45, 0);
    box(W + 0.55, 0.14, D + 0.55, edgeMat, 0, ROOF + 0.95, 0, false);

    // ---- Lantai dasar krem dengan pintu kaca dan kanopi.
    box(W + 0.4, BASE_H, D + 0.4, baseMat, 0, BASE_H / 2, 0);
    box(W - 3, 2.4, 0.1, glassMat, 0, 1.6, D / 2 + 0.22, false);
    box(6, 0.25, 2, steel, 0, 3.3, D / 2 + 1.2);
    box(W + 0.45, 0.12, D + 0.45, edgeMat, 0, BASE_H, 0, false);

    // ---- Logo batang (seperti grafik sinyal) di kiri atas fasad depan.
    for (const [i, h] of [[0, 4], [1, 6.5], [2, 5.2]]) {
      box(0.75, h, 0.12, logoMat, -W / 2 + 1.6 + i * 1.05, ROOF - 1.5 - h / 2, D / 2 + 0.1, false);
    }

    // ---- Atap: empat unit pendingin, piringan satelit, tiang antena.
    for (const [x, z] of [[-5.2, -3.4], [4.6, -3.4], [-5.2, 3.2], [4.6, 3.2]]) {
      box(6.6, 1.8, 4.4, unitMat, x, ROOF + 1.8, z);
    }
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), dishMat);
    dish.rotation.set(-Math.PI / 2.6, 0.5, 0);
    dish.position.set(-0.2, ROOF + 2.1, 0);
    dish.castShadow = true;
    g.add(dish);
    box(0.15, 1.2, 0.15, steel, -0.2, ROOF + 1.5, 0);

    const MAST_H = POP_HEIGHT - ROOF - 1;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, MAST_H, 6), steel);
    mast.position.set(W / 2 - 1.6, ROOF + 1 + MAST_H / 2, -D / 2 + 1.6);
    mast.castShadow = true;
    g.add(mast);

    // Lampu penerbangan merah: puncak tiang dan dua sudut atap, berkedip di update().
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4a3d, toneMapped: false });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), beaconMat);
    beacon.position.set(mast.position.x, POP_HEIGHT, mast.position.z);
    g.add(beacon);
    const beacons = [beacon];
    for (const [x, z] of [[-W / 2, D / 2], [W / 2, -D / 2]]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), beaconMat);
      b.position.set(x, ROOF + 1.2, z);
      g.add(b);
      beacons.push(b);
    }

    // ---- Halaman: genset dan pagar rendah.
    box(3, 1.6, 1.1, steel, -7.2, 0.8, 8.7);
    for (const [w, d, x, z] of [[24, 0.2, 0, 9.4], [0.2, 18.8, -12, 0], [0.2, 18.8, 12, 0]]) {
      box(w, 1.1, d, steel, x, 0.55, z);
    }

    g.userData.glow = beacon;
    g.userData.beacons = beacons;
    g.userData.fins = logoMat;
    return g;
  }

  /** Rencana: semua material diganti versi transparan berwarna aksen. */
  function ghostify(mesh, color) {
    mesh.traverse((o) => {
      if (!o.isMesh) return;
      o.material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false });
      o.castShadow = false;
    });
  }

  function disposeMesh(mesh) {
    mesh.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry?.dispose?.();
      if (o.material?.isMeshBasicMaterial && o.material.transparent) o.material.dispose();
    });
  }

  /** Bangun ulang mesh node sesuai status (rencana/terpasang) dan posisi. */
  function refreshNode(node) {
    if (node.mesh) {
      group.remove(node.mesh);
      const i = pickables.indexOf(node.mesh);
      if (i >= 0) pickables.splice(i, 1);
      disposeMesh(node.mesh);
    }
    const mesh = node.kind === 'pop' ? buildPop(node) : node.kind === 'odc' ? buildOdc(node) : node.kind === 'tower' ? buildTower(node) : buildOdp(node);
    mesh.position.set(node.x, 0, node.z);
    mesh.rotation.y = node.rot ?? 0;
    mesh.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = node.kind !== 'odp';
        o.userData.nodeId = node.id;
      }
    });
    if (node.status === 'plan') ghostify(mesh, node.kind === 'odc' ? AMBER : ACCENT);
    group.add(mesh);
    node.mesh = mesh;
    mesh.visible = !blueprintOn; // mode blueprint menggambar node sebagai cakram, bukan model 3D
    pickables.push(mesh);
    if (!labels.has(node.id)) makeLabel(node, node.kind === 'pop' ? POP_HEIGHT + 3 : node.kind === 'odc' ? 4.6 : node.kind === 'tower' ? 27.5 : 9.2);
    const label = labels.get(node.id);
    label.node = node;
    label.el.dataset.plan = node.status === 'plan' ? 'true' : 'false';
    if (node.kind !== 'pop' && node.status !== 'plan') setFed(node.id, node.fed);
    labelOrder = null;
  }

  function addNode(node) {
    refreshNode(node);
  }

  function moveNode(node) {
    if (!node.mesh) return;
    node.mesh.position.set(node.x, 0, node.z);
    node.mesh.rotation.y = node.rot ?? 0;
    if (selectedId === node.id) setSelected(node.id);
  }

  function removeNode(node) {
    if (node.mesh) {
      group.remove(node.mesh);
      const i = pickables.indexOf(node.mesh);
      if (i >= 0) pickables.splice(i, 1);
      disposeMesh(node.mesh);
      node.mesh = null;
    }
    const label = labels.get(node.id);
    if (label) {
      label.el.remove();
      labels.delete(node.id);
    }
    labelOrder = null;
    if (selectedId === node.id) setSelected(null);
  }

  for (const node of topology.nodes.values()) addNode(node);

  const construction = createConstruction(group);

  // ---- Tiang biasa (penyangga kabel udara) ----
  const poleShaftGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 6);
  poleShaftGeo.translate(0, 0.5, 0);
  const poleShafts = new THREE.InstancedMesh(
    poleShaftGeo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }),
    POLE_CAPACITY,
  );
  const poleArms = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.6, 0.14, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x8e948c, roughness: 0.7, metalness: 0.2 }),
    POLE_CAPACITY,
  );
  poleShafts.count = 0;
  poleArms.count = 0;
  poleShafts.castShadow = true;
  poleShafts.frustumCulled = false;
  poleArms.frustumCulled = false;
  poleShafts.userData.poles = true;
  group.add(poleShafts, poleArms);
  let poleList = [];
  const poleFree = new THREE.Color(0xd7e7a6);
  const poleUsed = new THREE.Color(0xa7aca4);
  const poleShared = new THREE.Color(0x7fd0c8); // tiang yang menopang kabel kedua

  function setPoles(poles) {
    poleList = poles.slice(0, POLE_CAPACITY);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    poleList.forEach((pole, i) => {
      const k = construction.poleScale(pole); // 1 kecuali tiang yang baru ditegakkan
      m.compose(p.set(pole.x, 0, pole.z), q.identity(), s.set(1, 7.6 * k, 1));
      poleShafts.setMatrixAt(i, m);
      poleShafts.setColorAt(i, (pole.cables ?? 0) > 1 ? poleShared : pole.used ? poleUsed : poleFree);
      m.compose(p.set(pole.x, 7.2 * k, pole.z), q.identity(), s.set(1, 1, 1));
      poleArms.setMatrixAt(i, m);
    });
    poleShafts.count = poleList.length;
    poleArms.count = poleList.length;
    poleShafts.instanceMatrix.needsUpdate = true;
    poleArms.instanceMatrix.needsUpdate = true;
    if (poleShafts.instanceColor) poleShafts.instanceColor.needsUpdate = true;
    poleShafts.computeBoundingSphere();
  }

  /** Tiang dari hasil raycast ke mesh tiang. */
  function poleFromHit(hit) {
    if (!hit || hit.object !== poleShafts || hit.instanceId == null) return null;
    return poleList[hit.instanceId] ?? null;
  }

  // ---- Kabel ----
  const cableByHouse = new Map();
  const effects = [];

  /** `instant`: langsung utuh tanpa animasi tumbuh (dipakai saat memuat simpanan). */
  function addCable(odp, house, { instant = false } = {}) {
    if (cableByHouse.has(house.id)) return;
    const start = new THREE.Vector3(odp.x, 6.6, odp.z);
    const end = new THREE.Vector3(house.x, Math.max(3, house.height) + 0.6, house.z);
    const mid = start.clone().lerp(end, 0.5);
    mid.y = Math.max(start.y, end.y) + 1.6;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geometry = new THREE.TubeGeometry(curve, 22, 0.22, 4, false);
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: timeUniform, uColor: { value: new THREE.Color(ACCENT) }, uActive: { value: 0.4 } },
      vertexShader: CABLE_VERT,
      fragmentShader: CABLE_FRAG,
    });
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    cableMaterials.push(material);
    cableByHouse.set(house.id, mesh);
    if (!instant) construction.growDrop(mesh, () => pulseAt(house.x, house.z));
  }

  const backboneGroup = new THREE.Group();
  group.add(backboneGroup);

  /** Lampu status: hijau-teal kalau tersambung, abu kalau belum. */
  function setFed(nodeId, on) {
    const node = topology.nodes.get(nodeId);
    const glow = node?.mesh?.userData?.glow;
    if (!glow || node.status === 'plan') return;
    glow.material = glow.material.clone();
    glow.material.color.setHex(on ? ACCENT : 0x6a7378);
  }

  // ---- Kabel feeder/distribusi ----
  const overlayGroup = new THREE.Group();
  overlayGroup.name = 'data-map-fiber';
  group.add(overlayGroup);
  let overlayStrength = 0.5;
  // Mode blueprint: garis jaringan biru tua di atas kota putih, selalu terang.
  // (`blueprintOn` dideklarasikan di awal createNetworkView karena refreshNode memakainya saat node awal dibuat.)
  const BLUEPRINT_LINE = { [FEEDER]: 0x1448c0, [ACCENT]: 0x2c7dff };
  const shownStrength = () => (blueprintOn ? 1 : overlayStrength);

  /** Ketinggian jangkar kabel udara di node: data center & tiang ODP di atas, ODC kabinet rendah. */
  function anchorOf(node) {
    if (!node) return null;
    const y = node.kind === 'pop' ? 7.2 : node.kind === 'odc' ? 2.4 : 6.6;
    return { x: node.x, y, z: node.z };
  }

  /** Titik 3D kabel udara lewat puncak tiang, mengikuti jalur bahu jalan. */
  function aerialPoints(work) {
    const from = topology.nodes.get(work.from);
    const to = topology.nodes.get(work.targetId);
    const anchors = [];
    // Sadapan: kabel baru menempel di tiang feeder induk, bukan di kabinet induk.
    if (work.tap) anchors.push({ x: work.tap.x, y: 7.3, z: work.tap.z });
    else anchors.push(anchorOf(from) ?? { ...work.points[0], y: 7 });
    const spots = work.poleSpots?.length ? work.poleSpots : [];
    for (const s of spots) anchors.push({ x: s.x, y: 7.3, z: s.z });
    anchors.push(anchorOf(to) ?? { ...work.points[work.points.length - 1], y: 7 });
    return sagPoints(anchors);
  }

  /** Titik {x,z} rantai kabel udara: sumber → tiang penyangga → tujuan. */
  function chainPoints(work) {
    const from = topology.nodes.get(work.from);
    const to = topology.nodes.get(work.targetId);
    const pts = [];
    if (work.tap) pts.push({ x: work.tap.x, z: work.tap.z });
    else if (from) pts.push({ x: from.x, z: from.z });
    for (const s of work.poleSpots ?? []) pts.push({ x: s.x, z: s.z });
    if (to) pts.push({ x: to.x, z: to.z });
    return pts.length >= 2 ? pts : work.points;
  }

  function addOverlay(points, color, half = 1.1) {
    const mat = flowMaterial(color, timeUniform, shownStrength());
    mat.userData.base = color;
    if (blueprintOn) mat.uniforms.uColor.value.setHex(BLUEPRINT_LINE[color] ?? color);
    const mesh = new THREE.Mesh(ribbonGeometry(points, half, 0.36), mat);
    mesh.renderOrder = 3;
    overlayGroup.add(mesh);
    return mesh;
  }

  /** Pekerjaan kabel dimulai: kabel tumbuh dari sumber, kru bergerak di ujungnya. */
  function startWork(work) {
    if (!work.points || work.points.length < 2) return;
    const aerial = work.mode !== 'galian';
    const feeder = work.kind === 'feeder' || work.kind === 'upgrade';
    const color = feeder ? FEEDER : ACCENT;
    const route = aerial ? chainPoints(work) : work.points;
    const overlay = new THREE.Mesh(
      ribbonGeometry(route, feeder ? 2.6 : 2.0, 0.36),
      flowMaterial(color, timeUniform, Math.max(0.35, overlayStrength)),
    );
    overlay.renderOrder = 2;
    const parts = { route, overlay, poles: work.poleSpots ?? [] };
    if (aerial) {
      parts.tube = new THREE.Mesh(
        cableTube(aerialPoints(work), feeder ? 0.16 : 0.12),
        new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0, color: 0x1d2326, emissive: color, emissiveIntensity: 0.25 }),
      );
    } else {
      parts.trench = construction.trenchMesh(ribbonGeometry(work.points, 0.6, 0.22), 'trench');
      parts.patch = construction.trenchMesh(ribbonGeometry(work.points, 0.45, 0.2), 'patch');
    }
    construction.startWork(work, parts);
  }

  // Mesh kabel feeder/distribusi per node tujuan, supaya bisa dibuang saat node dibongkar.
  const backboneByTarget = new Map();
  function trackBackbone(targetId, mesh, parent) {
    if (!backboneByTarget.has(targetId)) backboneByTarget.set(targetId, []);
    backboneByTarget.get(targetId).push({ mesh, parent });
  }

  /** Buang kabel feeder/distribusi yang menuju `targetId`. */
  function removeBackbone(targetId) {
    for (const { mesh, parent } of backboneByTarget.get(targetId) ?? []) {
      parent.remove(mesh);
      mesh.geometry?.dispose();
      mesh.material?.dispose();
    }
    backboneByTarget.delete(targetId);
  }

  /** Buang kabel drop ke rumah (pelanggan diputus). */
  function removeCable(houseId) {
    const mesh = cableByHouse.get(houseId);
    if (!mesh) return;
    group.remove(mesh);
    const i = cableMaterials.indexOf(mesh.material);
    if (i >= 0) cableMaterials.splice(i, 1);
    mesh.geometry.dispose();
    mesh.material.dispose();
    cableByHouse.delete(houseId);
  }

  /** Kabel feeder (biru) atau distribusi (teal) yang selesai dibangun. */
  function addBackbone(work, { instant = false } = {}) {
    construction.finishWork(work);
    if (!work.points || work.points.length < 2) return;
    const aerial = work.mode !== 'galian';
    const feeder = work.kind === 'feeder' || work.kind === 'upgrade';
    const color = feeder ? FEEDER : ACCENT;
    if (aerial) {
      const tube = new THREE.Mesh(
        cableTube(aerialPoints(work), feeder ? 0.16 : 0.12),
        new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0, color: 0x1d2326, emissive: color, emissiveIntensity: 0.25 }),
      );
      tube.castShadow = false;
      backboneGroup.add(tube);
      trackBackbone(work.targetId, tube, backboneGroup);
    } else {
      // Galian: jalur tanah bekas cor di bahu jalan + patok penanda.
      const trench = new THREE.Mesh(
        ribbonGeometry(work.points, 0.45, 0.2),
        new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, color: 0x8c7a62, polygonOffset: true, polygonOffsetFactor: -3 }),
      );
      trench.receiveShadow = true;
      backboneGroup.add(trench);
      trackBackbone(work.targetId, trench, backboneGroup);
    }
    // Kabel udara: pita menyambung node → tiang → tiang → node (tidak menyilang jalan).
    trackBackbone(work.targetId, addOverlay(aerial ? chainPoints(work) : work.points, color, feeder ? 2.6 : 2.0), overlayGroup);
    const to = topology.nodes.get(work.targetId);
    if (to) {
      setFed(to.id, true);
      if (!instant) pulseAt(to.x, to.z, color);
    }
  }

  // ---- Penanda tutorial: lingkar berdenyut + tiang cahaya di lokasi yang disarankan ----
  const markerGroup = new THREE.Group();
  markerGroup.visible = false;
  const markerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 1, 64),
    new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
  );
  markerRing.rotation.x = -Math.PI / 2;
  markerRing.position.y = 0.7;
  markerRing.renderOrder = 7;
  const markerFill = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }),
  );
  markerFill.rotation.x = -Math.PI / 2;
  markerFill.position.y = 0.65;
  const markerBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.7, 0.7, 26, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  markerBeam.position.y = 13;
  markerGroup.add(markerRing, markerFill, markerBeam);
  group.add(markerGroup);
  let markerRadius = 10;
  let markerCalm = false;

  /** null menyembunyikan. `radius` meter; `calm` mematikan denyut (prefers-reduced-motion). */
  function setTutorialMarker(spot, { radius = 10, calm = false } = {}) {
    if (!spot) {
      markerGroup.visible = false;
      return;
    }
    markerRadius = radius;
    markerCalm = calm;
    markerGroup.visible = true;
    markerGroup.position.set(spot.x, 0, spot.z);
    markerRing.scale.setScalar(radius);
    markerFill.scale.setScalar(radius);
  }

  /** Lapisan data map: 0 = sembunyi, 1 = terang (alat kabel aktif). */
  function setOverlay(strength) {
    overlayStrength = strength;
    const shown = shownStrength();
    overlayGroup.visible = shown > 0.01;
    for (const m of overlayGroup.children) m.material.uniforms.uOpacity.value = shown;
  }

  /**
   * Mode blueprint: model 3D node dan kabel tabung disembunyikan (digantikan cakram
   * dan garis biru dari blueprint.js), pita jaringan dipaksa terang dan berwarna biru tua.
   */
  function setBlueprint(on) {
    blueprintOn = Boolean(on);
    backboneGroup.visible = !blueprintOn;
    for (const node of topology.nodes.values()) if (node.mesh) node.mesh.visible = !blueprintOn;
    for (const m of overlayGroup.children) {
      const base = m.material.userData?.base;
      if (base != null) m.material.uniforms.uColor.value.setHex(blueprintOn ? (BLUEPRINT_LINE[base] ?? base) : base);
    }
    setOverlay(overlayStrength);
  }

  // ---- Pratinjau rute kabel (saat drag atau hover pilihan di panel) ----
  const previewGroup = new THREE.Group();
  group.add(previewGroup);
  function clearRoutePreview() {
    for (const child of [...previewGroup.children]) {
      previewGroup.remove(child);
      child.geometry?.dispose();
      child.material?.dispose();
    }
  }

  /**
   * @param {object} plan {points, from, to?, kind, udara?:{poles}} atau rute bebas saat drag
   * @param {'udara'|'galian'} mode
   * @param {{valid?:boolean, poles?:Array}} opts
   */
  function showRoutePreview(plan, mode = 'udara', { valid = true, poles = null } = {}) {
    clearRoutePreview();
    if (!plan || !plan.points || plan.points.length < 2) return;
    const color = !valid ? DANGER : plan.kind === 'feeder' ? FEEDER : 0xd7f03a;
    const spots = poles ?? plan.udara?.poles?.spots ?? [];
    const chain = mode === 'udara' && spots.length ? chainPoints({ from: plan.from, targetId: plan.to, points: plan.points, poleSpots: spots }) : plan.points;
    const ribbon = new THREE.Mesh(ribbonGeometry(chain, 2.6, 0.42), flowMaterial(color, timeUniform, 1));
    ribbon.renderOrder = 6;
    previewGroup.add(ribbon);
    if (mode === 'udara' && valid) {
      const work = { from: plan.from, targetId: plan.to, points: plan.points, poleSpots: spots };
      const pts = plan.to ? aerialPoints(work) : sagPoints([anchorOf(topology.nodes.get(plan.from)), ...spots.map((s) => ({ x: s.x, y: 7.3, z: s.z }))].filter(Boolean));
      if (pts.length >= 2) {
        const tube = new THREE.Mesh(
          cableTube(pts, 0.12),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }),
        );
        previewGroup.add(tube);
      }
      const fresh = spots.filter((s) => !s.reuseId);
      if (fresh.length) {
        const ghost = new THREE.InstancedMesh(
          poleShaftGeo,
          new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.6, depthWrite: false }),
          fresh.length,
        );
        const m = new THREE.Matrix4();
        fresh.forEach((s, i) => {
          m.compose(new THREE.Vector3(s.x, 0, s.z), new THREE.Quaternion(), new THREE.Vector3(1.3, 7.6, 1.3));
          ghost.setMatrixAt(i, m);
        });
        ghost.frustumCulled = false;
        previewGroup.add(ghost);
      }
    }
    // Ujung rute: lingkar penanda (target valid = hijau-kuning).
    const end = plan.points[plan.points.length - 1];
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.2, 4.4, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(end.x, 0.5, end.z);
    previewGroup.add(ring);
  }

  // ---- Rencana tiang yang menetap: tiang kabel udara yang SUDAH direncanakan
  // untuk tiap ODC/ODP yang belum ditarik kabelnya tetap terlihat walau panel
  // ditutup atau kamera berpindah, sampai kabelnya benar-benar dibangun.
  const pendingGroup = new THREE.Group();
  group.add(pendingGroup);
  // Proxy tak terlihat yang lebih gemuk dari tiang: tiang rencana bisa di-drag pemain.
  const pickGeo = new THREE.CylinderGeometry(2.4, 2.4, 10, 8);
  pickGeo.translate(0, 5, 0);
  const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  let pendingPick = null;
  function setPending(plans) {
    for (const child of [...pendingGroup.children]) {
      pendingGroup.remove(child);
      if (child === pendingPick) child.dispose?.();
      else {
        child.geometry?.dispose();
        child.material?.dispose();
      }
    }
    pendingPick = null;
    const fresh = [];
    const refs = [];
    for (const plan of plans) {
      (plan.udara?.poles?.spots ?? []).forEach((s, index) => {
        refs.push({ targetId: plan.to, index, x: s.x, z: s.z });
        if (!s.reuseId) fresh.push(s);
      });
      const chain = chainPoints({ from: plan.from, targetId: plan.to, points: plan.points, poleSpots: plan.udara?.poles?.spots ?? [] });
      const color = plan.kind === 'feeder' ? FEEDER : ACCENT;
      const ribbon = new THREE.Mesh(ribbonGeometry(chain, 1.5, 0.38), flowMaterial(color, timeUniform, 0.9));
      ribbon.renderOrder = 4;
      pendingGroup.add(ribbon);
    }
    if (refs.length) {
      pendingPick = new THREE.InstancedMesh(pickGeo, pickMat, refs.length);
      const pm = new THREE.Matrix4();
      refs.forEach((r, i) => pendingPick.setMatrixAt(i, pm.makeTranslation(r.x, 0, r.z)));
      pendingPick.userData.refs = refs;
      pendingPick.instanceMatrix.needsUpdate = true;
      pendingPick.computeBoundingSphere();
      pendingPick.renderOrder = -1;
      pendingGroup.add(pendingPick);
    }
    if (!fresh.length) return;
    const ghost = new THREE.InstancedMesh(
      poleShaftGeo,
      new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false }),
      fresh.length,
    );
    ghost.renderOrder = 7;
    const m = new THREE.Matrix4();
    fresh.forEach((s, i) => {
      m.compose(new THREE.Vector3(s.x, 0, s.z), new THREE.Quaternion(), new THREE.Vector3(2.2, 8, 2.2));
      ghost.setMatrixAt(i, m);
    });
    ghost.frustumCulled = false;
    pendingGroup.add(ghost);
  }
  function pulseAt(x, z, color = ACCENT) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2, 4.4, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 1.2, z);
    group.add(ring);
    effects.push({ mesh: ring, life: 0, max: 1.1 });
  }

  const alarmRings = new Map();

  function setAlarm(nodeId, on) {
    if (on) {
      alarms.add(nodeId);
      if (!alarmRings.has(nodeId)) {
        const node = topology.nodes.get(nodeId);
        if (!node) return;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(4.5, 6.2, 40),
          new THREE.MeshBasicMaterial({ color: DANGER, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(node.x, 1.0, node.z);
        group.add(ring);
        alarmRings.set(nodeId, ring);
      }
    } else {
      alarms.delete(nodeId);
      const ring = alarmRings.get(nodeId);
      if (ring) {
        group.remove(ring);
        ring.geometry.dispose();
        ring.material.dispose();
        alarmRings.delete(nodeId);
      }
    }
    const label = labels.get(nodeId);
    if (label) label.el.dataset.alarm = on ? 'true' : 'false';
  }

  function setArea(area) {
    if (!area) {
      areaRing.visible = false;
      return;
    }
    areaRing.visible = true;
    areaRing.position.set(area.cx, 0.55, area.cz);
    areaRing.scale.setScalar(area.radius);
  }

  // Lingkar jangkauan di bawah kursor saat alat Tiang ODP aktif.
  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(ODP_RADIUS - 1.2, ODP_RADIUS, 96),
    new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  );
  hoverRing.rotation.x = -Math.PI / 2;
  hoverRing.visible = false;
  group.add(hoverRing);
  const hoverDot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  hoverDot.visible = false;
  group.add(hoverDot);
  // ODC berupa kabinet di tepi jalan, bukan tiang: penandanya kotak seukuran kabinet (lihat buildOdc).
  const hoverCabinet = new THREE.Group();
  const cabinetMat = new THREE.MeshBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.45, depthWrite: false });
  const cabinetEdgeMat = new THREE.LineBasicMaterial({ color: 0xd7f03a, transparent: true, opacity: 0.95 });
  const cabinetGeo = new THREE.BoxGeometry(2.4, 2.4, 1.3);
  cabinetGeo.translate(0, 1.2, 0);
  hoverCabinet.add(new THREE.Mesh(cabinetGeo, cabinetMat), new THREE.LineSegments(new THREE.EdgesGeometry(cabinetGeo), cabinetEdgeMat));
  hoverCabinet.visible = false;
  group.add(hoverCabinet);

  /**
   * Penanda posisi pasang di bawah kursor; radius 0 = tanpa lingkar (ODC/tiang biasa).
   * `kind` 'odc' = kotak kabinet menghadap jalan, selain itu tiang.
   */
  function setHover(spot, radius = ODP_RADIUS, ok = true, kind = 'pole') {
    if (!spot) {
      hoverRing.visible = false;
      hoverDot.visible = false;
      hoverCabinet.visible = false;
      return;
    }
    const color = ok ? 0xd7f03a : DANGER;
    hoverRing.material.color.setHex(color);
    hoverDot.material.color.setHex(color);
    cabinetMat.color.setHex(color);
    cabinetEdgeMat.color.setHex(color);
    hoverRing.visible = radius > 0;
    hoverRing.position.set(spot.x, 0.6, spot.z);
    const cabinet = kind === 'odc';
    hoverCabinet.visible = cabinet;
    hoverDot.visible = !cabinet;
    if (cabinet) {
      hoverCabinet.position.set(spot.x, 0, spot.z);
      hoverCabinet.rotation.y = spot.rot ?? 0;
    } else {
      hoverDot.position.set(spot.x, 4, spot.z);
    }
  }

  let selectedId = null;
  /** Pilih node; `coverageAt` opsional menampilkan jangkauan di titik lain (mode pasang). */
  function setSelected(nodeId) {
    selectedId = nodeId;
    const node = nodeId ? topology.nodes.get(nodeId) : null;
    if (!node) {
      selectionRing.visible = false;
      coverage.visible = false;
      coverageFill.visible = false;
      return;
    }
    selectionRing.position.set(node.x, 0.6, node.z);
    selectionRing.visible = true;
    const isOdp = node.kind === 'odp';
    coverage.visible = isOdp;
    coverageFill.visible = isOdp;
    if (isOdp) {
      coverage.position.set(node.x, 0.5, node.z);
      coverageFill.position.set(node.x, 0.45, node.z);
    }
  }

  const tmp = new THREE.Vector3();
  const world = new THREE.Vector3();
  const invQuat = new THREE.Quaternion();

  const buildRatio = (elapsed) => (node) => {
    const b = node.status === 'building' ? node.build : null;
    if (!b) return null;
    return { ratio: Math.max(0, Math.min(1, (elapsed - b.startAt) / (b.doneAt - b.startAt || 1))) };
  };

  /** `gameTime` = game.elapsed; animasi pembangunan ikut jeda dan kecepatan. */
  function update(dt, camera, width, height, gameTime = timeUniform.value) {
    timeUniform.value += dt;
    // Menara data center: lampu penerbangan berkedip, sirip LED berdenyut pelan.
    const popMesh = topology.nodes.get('POP')?.mesh;
    if (popMesh?.userData.beacons) {
      const t = timeUniform.value;
      const on = t % 1.6 < 0.35;
      for (const b of popMesh.userData.beacons) b.visible = on;
      popMesh.userData.fins.emissiveIntensity = 1.3 + Math.sin(t * 1.4) * 0.45;
    }
    if (construction.update(gameTime, buildRatio(gameTime))) setPoles(poleList);
    for (const material of cableMaterials) {
      material.uniforms.uActive.value = 0.4 + Math.sin(timeUniform.value * 2) * 0.1;
    }

    for (let i = effects.length - 1; i >= 0; i -= 1) {
      const fx = effects[i];
      fx.life += dt;
      const t = fx.life / fx.max;
      if (t >= 1) {
        group.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        fx.mesh.material.dispose();
        effects.splice(i, 1);
        continue;
      }
      const s = 1 + t * 5.5;
      fx.mesh.scale.setScalar(s);
      fx.mesh.material.opacity = 0.9 * (1 - t);
    }

    for (const ring of alarmRings.values()) {
      const p = 1 + Math.sin(timeUniform.value * 3.2) * 0.14;
      ring.scale.setScalar(p);
      ring.material.opacity = 0.45 + Math.sin(timeUniform.value * 3.2) * 0.25;
    }

    if (selectionRing.visible) {
      selectionRing.rotation.z += dt * 0.8;
    }

    if (markerGroup.visible && !markerCalm) {
      const p = 0.5 + 0.5 * Math.sin(timeUniform.value * 3);
      markerRing.scale.setScalar(markerRadius * (0.92 + p * 0.12));
      markerRing.material.opacity = 0.55 + p * 0.4;
      markerBeam.material.opacity = 0.2 + p * 0.25;
    }

    // Proyeksi manual dari posisi + kuaternion kamera: nilainya pasti segar,
    // tidak bergantung pada matrixWorldInverse yang baru diperbarui renderer.
    invQuat.copy(camera.quaternion).invert();
    const ortho = Boolean(camera.isOrthographicCamera);
    const fovFactor = ortho ? 1 : 1 / Math.tan((camera.fov * Math.PI) / 360);
    const aspect = width / Math.max(1, height);

    labelOrder ??= [...labels.values()].sort(
      (a, b) => (labelRank[a.node.kind] ?? 3) - (labelRank[b.node.kind] ?? 3),
    );
    const placed = [];

    for (const entry of labelOrder) {
      const { node, el, height: nodeHeight } = entry;
      world.set(node.x, nodeHeight, node.z).sub(camera.position).applyQuaternion(invQuat);
      const depth = -world.z;
      if (depth < 2) {
        if (entry.visible) { el.style.visibility = 'hidden'; entry.visible = false; }
        continue;
      }
      // Kamera ortho: frustum langsung (tanpa zoom), jarak tidak relevan.
      const ndcX = ortho ? world.x / camera.right : (world.x * fovFactor) / (aspect * depth);
      const ndcY = ortho ? world.y / camera.top : (world.y * fovFactor) / depth;
      const distance = ortho ? 0 : camera.position.distanceTo(world.set(node.x, nodeHeight, node.z));
      if (Math.abs(ndcX) > 1.1 || Math.abs(ndcY) > 1.1 || distance > 2100) {
        if (entry.visible) { el.style.visibility = 'hidden'; entry.visible = false; }
        continue;
      }
      const sx = (ndcX * 0.5 + 0.5) * width;
      const sy = (-ndcY * 0.5 + 0.5) * height;
      const clash = placed.some((p) => Math.abs(p.x - sx) < 78 && Math.abs(p.y - sy) < 24);
      if (clash || sx < 34 || sx > width - 34 || sy < 18 || sy > height - 12) {
        if (entry.visible) { el.style.visibility = 'hidden'; entry.visible = false; }
        continue;
      }
      placed.push({ x: sx, y: sy });
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      if (!entry.visible) { el.style.visibility = 'visible'; entry.visible = true; }
    }
  }

  return {
    group,
    pickables,
    poleMesh: poleShafts,
    poleFromHit,
    /** Mesh proxy tiang rencana (untuk raycast), null kalau tidak ada. */
    get pendingPoleMesh() {
      return pendingPick;
    },
    /** {targetId, index} tiang rencana dari hasil raycast ke `pendingPoleMesh`. */
    pendingPoleFromHit(hit) {
      if (!hit || !pendingPick || hit.object !== pendingPick || hit.instanceId == null) return null;
      const ref = pendingPick.userData.refs[hit.instanceId];
      return ref ? { targetId: ref.targetId, index: ref.index } : null;
    },
    update,
    addNode,
    refreshNode,
    moveNode,
    removeNode,
    setPoles,
    addCable,
    addBackbone,
    removeBackbone,
    removeCable,
    startWork,
    startBuild: (node) => construction.startNode(node),
    finishBuild: (node) => construction.finishNode(node),
    growPole: (pole) => construction.growPole(pole),
    setConstructionLite: (lite) => construction.setLite(lite),
    construction,
    showRoutePreview,
    clearRoutePreview,
    setOverlay,
    setBlueprint,
    setPending,
    setFed,
    pulseAt,
    setAlarm,
    setArea,
    setHover,
    setSelected,
    setTutorialMarker,
    nodeById: (id) => topology.nodes.get(id),
  };
}
