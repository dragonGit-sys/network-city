import * as THREE from 'three';
import {
  buildStage,
  cumulative,
  pointAtRatio,
  spotRatios,
  drawCount,
  ribbonRange,
  trenchRange,
  growEase,
} from './construction-math.js';

/**
 * Animasi pembangunan: ODC/ODP naik dari tanah dengan perancah, debu, kru dan
 * truk; kabel feeder/distribusi tumbuh dari sumber ke tujuan dengan kru di
 * ujungnya; galian membuka parit lalu menutupnya; tiang dan drop tumbuh.
 *
 * Semua progres dibaca dari waktu game (`elapsed`), jadi ikut jeda dan 2×/3×.
 * Mode `lite` (kualitas rendah atau prefers-reduced-motion) mematikan debu,
 * percikan, kru, perancah dan bidang potong; ring progres tetap tampil.
 */

const AMBER = 0xf2a63f;
const MAX_CREWS = 4;
const TUBE_RADIAL = 5; // sama dengan cableTube di cable-geo.js
const POLE_HEIGHT = 7.6;
/** Kru dan truk dibesarkan sedikit (gaya diorama) supaya terbaca dari jarak kamera biasa. */
const CREW_SCALE = 1.5;

// ---------------------------------------------------------------- aset bersama

let shared = null;
function assets() {
  if (shared) return shared;
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, ...extra });
  shared = {
    mat: {
      truck: std(0xf2f2ee),
      cab: std(0xe8a33a),
      dark: std(0x1f2629, { roughness: 0.9 }),
      glass: std(0x2b4552, { roughness: 0.2, metalness: 0.4 }),
      vest: std(0xff8a1f, { emissive: 0x5a2400, emissiveIntensity: 0.4 }),
      skin: std(0xc8946a),
      helmet: std(0xf7f7f0),
      cone: std(0xff6a1a, { emissive: 0x401300, emissiveIntensity: 0.3 }),
      drum: std(0x9a6b3c, { roughness: 0.85 }),
      cableCoil: std(0x1b2327),
      yellow: std(0xf0c419),
      dirt: std(0x7a6247, { roughness: 1 }),
      pole: std(0x9aa098, { roughness: 0.8, metalness: 0 }),
      arm: std(0x8e948c, { roughness: 0.7, metalness: 0.2 }),
      trench: new THREE.MeshStandardMaterial({ color: 0x2a221a, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3 }),
      patch: new THREE.MeshStandardMaterial({ color: 0x8c7a62, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3 }),
    },
    geo: {
      box: new THREE.BoxGeometry(1, 1, 1),
      wheel: new THREE.CylinderGeometry(0.42, 0.42, 0.32, 10).rotateZ(Math.PI / 2),
      body: new THREE.CylinderGeometry(0.2, 0.24, 0.85, 7),
      head: new THREE.SphereGeometry(0.16, 8, 6),
      helmet: new THREE.SphereGeometry(0.19, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2),
      leg: new THREE.CylinderGeometry(0.08, 0.08, 0.7, 5),
      cone: new THREE.ConeGeometry(0.2, 0.55, 8),
      drum: new THREE.CylinderGeometry(0.75, 0.75, 0.7, 14).rotateZ(Math.PI / 2),
      coil: new THREE.CylinderGeometry(0.6, 0.6, 0.5, 14).rotateZ(Math.PI / 2),
      pole: new THREE.CylinderGeometry(0.16, 0.24, 1, 6).translate(0, 0.5, 0),
      arm: new THREE.BoxGeometry(1.6, 0.14, 0.14),
      mound: new THREE.ConeGeometry(0.9, 0.7, 7),
    },
  };
  return shared;
}

function part(geo, mat, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** Truk kecil menghadap +z. `kind`: 'bucket' (keranjang), 'flat' (drum kabel), 'excavator'. */
function makeVehicle(kind) {
  const { geo, mat } = assets();
  const g = new THREE.Group();
  if (kind === 'excavator') {
    g.add(part(geo.box, mat.dark, 2.0, 0.5, 3.0, 0, 0.35, 0)); // rantai
    const top = new THREE.Group();
    top.add(part(geo.box, mat.yellow, 1.8, 1.0, 1.9, 0, 1.1, -0.2));
    top.add(part(geo.box, mat.glass, 0.9, 0.8, 0.9, -0.4, 1.9, 0.1));
    const boom = new THREE.Group();
    boom.position.set(0.5, 1.4, 0.7);
    boom.add(part(geo.box, mat.yellow, 0.25, 0.25, 2.4, 0, 0.5, 1.0));
    const stick = new THREE.Group();
    stick.position.set(0, 0.9, 2.1);
    stick.add(part(geo.box, mat.yellow, 0.2, 1.6, 0.2, 0, -0.7, 0));
    stick.add(part(geo.box, mat.dark, 0.6, 0.35, 0.45, 0, -1.5, 0.1));
    boom.add(stick);
    top.add(boom);
    g.add(top);
    g.userData.anim = (t) => {
      boom.rotation.x = -0.35 + Math.sin(t * 1.6) * 0.25;
      stick.rotation.x = 0.6 + Math.sin(t * 1.6 + 1) * 0.35;
      top.rotation.y = Math.sin(t * 0.8) * 0.35;
    };
    return g;
  }

  g.add(part(geo.box, mat.cab, 2.0, 1.5, 1.6, 0, 1.25, 1.9)); // kabin
  g.add(part(geo.box, mat.glass, 1.8, 0.6, 0.05, 0, 1.6, 2.71));
  g.add(part(geo.box, mat.truck, 2.0, 0.35, 3.6, 0, 0.75, -0.6)); // sasis + bak
  for (const [x, z] of [[-0.95, 1.8], [0.95, 1.8], [-0.95, -1.4], [0.95, -1.4]]) {
    g.add(part(geo.wheel, mat.dark, 1, 1, 1, x, 0.42, z));
  }
  if (kind === 'bucket') {
    const mast = new THREE.Group();
    mast.position.set(0, 1.0, -0.9);
    mast.add(part(geo.box, mat.truck, 0.3, 0.3, 4.2, 0, 0, 2.0));
    const basket = part(geo.box, mat.cab, 0.9, 0.8, 0.9, 0, 0, 4.2);
    mast.add(basket);
    const lineman = makeWorker();
    lineman.position.set(0, 0.3, 4.2);
    lineman.scale.setScalar(0.9);
    mast.add(lineman);
    g.add(mast);
    g.userData.anim = (t) => {
      mast.rotation.x = -0.85 + Math.sin(t * 0.7) * 0.06;
      mast.rotation.y = Math.sin(t * 0.5) * 0.12;
      basket.rotation.x = 0.85;
      lineman.rotation.x = 0.85;
    };
  } else {
    const drum = new THREE.Group();
    drum.position.set(0, 1.65, -1.2);
    drum.add(new THREE.Mesh(geo.drum, mat.drum));
    drum.add(new THREE.Mesh(geo.coil, mat.cableCoil));
    g.add(drum);
    g.userData.drum = drum;
  }
  return g;
}

function makeWorker() {
  const { geo, mat } = assets();
  const g = new THREE.Group();
  for (const x of [-0.1, 0.1]) g.add(part(geo.leg, mat.dark, 1, 1, 1, x, 0.35, 0));
  g.add(part(geo.body, mat.vest, 1, 1, 1, 0, 1.12, 0));
  g.add(part(geo.head, mat.skin, 1, 1, 1, 0, 1.72, 0));
  g.add(part(geo.helmet, mat.helmet, 1, 1, 1, 0, 1.78, 0));
  return g;
}

function makeCone() {
  const { geo, mat } = assets();
  return part(geo.cone, mat.cone, 1, 1, 1, 0, 0.27, 0);
}

function disposeTree(obj) {
  const { geo, mat } = assets();
  const sharedGeo = new Set(Object.values(geo));
  const sharedMat = new Set(Object.values(mat));
  obj.traverse((o) => {
    if (o.geometry && !sharedGeo.has(o.geometry)) o.geometry.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) if (!sharedMat.has(m)) m.dispose();
  });
}

// ---------------------------------------------------------------- efek kecil

function makeDust(count = 36, color = 0xb9a88a, size = 0.55) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) seeds[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  points.frustumCulled = false;
  points.userData.seeds = seeds;
  return points;
}

/** Partikel debu berputar naik di sekitar titik asal lokal. */
function animateDust(points, t, radius, height) {
  const pos = points.geometry.attributes.position;
  const seeds = points.userData.seeds;
  for (let i = 0; i < seeds.length; i += 1) {
    const s = seeds[i];
    const life = (t * 0.35 + s) % 1;
    const a = s * 40 + t * 0.6;
    const r = radius * (0.35 + 0.65 * ((s * 7.3) % 1)) * (0.6 + life * 0.6);
    pos.setXYZ(i, Math.cos(a) * r, life * height, Math.sin(a) * r);
  }
  pos.needsUpdate = true;
}

function makeSparks() {
  const p = makeDust(16, 0xffc36b, 0.32);
  p.material.blending = THREE.AdditiveBlending;
  p.material.opacity = 0.95;
  return p;
}

function animateSparks(points, t) {
  const pos = points.geometry.attributes.position;
  const seeds = points.userData.seeds;
  for (let i = 0; i < seeds.length; i += 1) {
    const s = seeds[i];
    const life = (t * 2.2 + s) % 1;
    const a = s * 31;
    pos.setXYZ(i, Math.cos(a) * life * 0.9, -life * life * 1.2 + life * 0.3, Math.sin(a) * life * 0.9);
  }
  pos.needsUpdate = true;
  points.material.opacity = 0.5 + Math.random() * 0.5;
}

/** Rangka perancah (garis) w×h×d, tingkat tiap 1,5 m. */
function makeScaffold(w, h, d) {
  const v = [];
  const hw = w / 2;
  const hd = d / 2;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  for (const [x, z] of corners) v.push(x, 0, z, x, h, z);
  for (let y = 0.2; y <= h + 0.01; y += 1.5) {
    for (let i = 0; i < 4; i += 1) {
      const [x1, z1] = corners[i];
      const [x2, z2] = corners[(i + 1) % 4];
      v.push(x1, y, z1, x2, y, z2);
      if (y + 1.5 <= h) v.push(x1, y, z1, x2, y + 1.5, z2); // palang silang
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xe8b04a, transparent: true, opacity: 0.9 }));
}

function makeProgressRing(inner, outer) {
  const track = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 48, 1),
    new THREE.MeshBasicMaterial({ color: 0x0c181a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
  );
  const fill = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 48, 1, Math.PI / 2, -Math.PI * 2),
    new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
  );
  const g = new THREE.Group();
  g.add(track, fill);
  g.rotation.x = -Math.PI / 2;
  g.position.y = 0.35;
  g.userData.fill = fill;
  return g;
}

function setRing(ring, ratio) {
  const geo = ring.userData.fill.geometry;
  geo.setDrawRange(0, drawCount(geo.index.count, ratio, 6));
}

// ---------------------------------------------------------------- modul

/**
 * @param {THREE.Group} parent grup jaringan
 * @param {{onCrewChange?:Function}} [options]
 */
export function createConstruction(parent) {
  const group = new THREE.Group();
  group.name = 'konstruksi';
  parent.add(group);

  const nodes = new Map(); // nodeId → entri bangun
  const works = new Map(); // workId → entri kabel
  const flashes = []; // tiang/drop yang tumbuh singkat
  let lite = false;
  let clock = 0; // detik game untuk gerak kru
  let lastElapsed = null;

  const crewCount = () =>
    [...nodes.values()].filter((e) => e.crew && !e.crew.userData.leaving).length +
    [...works.values()].filter((e) => e.crew).length;

  // ---------- node

  function clipNode(entry) {
    const mesh = entry.node.mesh;
    if (!mesh) return;
    entry.mesh = mesh;
    for (const m of entry.clones) m.dispose();
    entry.clones = [];
    if (lite) return;
    mesh.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const c = o.material.clone();
      c.clippingPlanes = [entry.plane];
      c.clipShadows = true;
      o.material = c;
      entry.clones.push(c);
    });
  }

  function nodeCrew(node) {
    const g = new THREE.Group();
    const truck = makeVehicle(node.kind === 'odc' ? 'flat' : 'bucket');
    truck.position.set(-5.2, 0, 3.6);
    truck.rotation.y = Math.PI / 2;
    g.add(truck);
    const workers = [];
    for (const [x, z] of [[1.4, 1.3], [-1.3, 1.1], [0.2, -1.5]]) {
      const w = makeWorker();
      w.position.set(x, 0, z);
      w.lookAt(0, 0, 0);
      w.userData.home = { x, z };
      g.add(w);
      workers.push(w);
    }
    for (const [x, z] of [[-2.6, 2.4], [2.6, 2.4], [-7.8, 3.6]]) {
      const c = makeCone();
      c.position.set(x, 0, z);
      g.add(c);
    }
    g.userData.workers = workers;
    g.scale.setScalar(CREW_SCALE);
    return g;
  }

  function startNode(node) {
    finishNode(node, { instant: true });
    if (!node.mesh) return;
    const box = new THREE.Box3().setFromObject(node.mesh);
    const height = Math.max(1, box.max.y);
    const entry = {
      node,
      mesh: null,
      clones: [],
      height,
      plane: new THREE.Plane(new THREE.Vector3(0, -1, 0), 0),
      holder: new THREE.Group(),
      ring: makeProgressRing(node.kind === 'odc' ? 3.6 : 2.8, node.kind === 'odc' ? 4.1 : 3.2),
      scaffold: null,
      dust: null,
      sparks: null,
      crew: null,
    };
    entry.holder.position.set(node.x, 0, node.z);
    entry.holder.rotation.y = node.rot ?? 0;
    entry.holder.add(entry.ring);
    if (!lite) {
      entry.scaffold = node.kind === 'odc' ? makeScaffold(2.9, 2.9, 1.8) : makeScaffold(1.3, height + 0.4, 1.3);
      entry.dust = makeDust();
      entry.sparks = makeSparks();
      entry.sparks.position.set(0, node.kind === 'odc' ? 1.4 : 6.1, node.kind === 'odc' ? 0.6 : -0.95);
      entry.holder.add(entry.scaffold, entry.dust, entry.sparks);
      if (crewCount() < MAX_CREWS) {
        entry.crew = nodeCrew(node);
        entry.holder.add(entry.crew);
      }
    }
    group.add(entry.holder);
    nodes.set(node.id, entry);
    clipNode(entry);
    applyNode(entry, 0);
  }

  function applyNode(entry, ratio) {
    const { node } = entry;
    if (entry.mesh !== node.mesh) clipNode(entry);
    const stage = buildStage(node.kind, ratio);
    entry.plane.constant = lite ? 1e4 : 0.02 + stage.rise * (entry.height + 0.1);
    setRing(entry.ring, ratio);
    if (entry.scaffold) {
      entry.scaffold.scale.y = Math.min(1, stage.rise + 0.15);
      entry.scaffold.material.opacity = stage.index < 2 ? 0.9 : 0.9 * (1 - stage.local);
    }
    if (entry.dust) {
      entry.dust.visible = stage.index < 2;
      animateDust(entry.dust, clock, node.kind === 'odc' ? 2.4 : 1.6, stage.index === 0 ? 1.2 : 2.2);
    }
    if (entry.sparks) {
      entry.sparks.visible = stage.index === 2 && stage.local < 0.92;
      if (entry.sparks.visible) animateSparks(entry.sparks, clock);
    }
    if (entry.crew) animateNodeCrew(entry.crew, clock);
  }

  function animateNodeCrew(crew, t) {
    crew.userData.workers.forEach((w, i) => {
      const { x, z } = w.userData.home;
      const sway = Math.sin(t * 1.3 + i * 2.1) * 0.35;
      w.position.set(x + sway * 0.4, Math.abs(Math.sin(t * 5 + i)) * 0.05, z + sway * 0.25);
      w.rotation.x = Math.sin(t * 3 + i) * 0.12; // membungkuk bekerja
    });
    for (const c of crew.children) c.userData.anim?.(t);
  }

  /** Selesai: lepas bidang potong, truk berangkat, sisanya dibuang. */
  function finishNode(node, { instant = false } = {}) {
    const entry = nodes.get(node.id);
    if (!entry) return;
    nodes.delete(node.id);
    for (const m of entry.clones) m.dispose();
    if (entry.crew && !instant && !lite) {
      // Kru pergi: tetap di adegan sebentar lalu dibuang oleh update().
      entry.holder.remove(entry.crew);
      const leaving = entry.crew;
      leaving.position.copy(entry.holder.position);
      leaving.rotation.y = entry.holder.rotation.y;
      leaving.userData.leaving = { age: 0, dur: 2.2 };
      group.add(leaving);
      flashes.push({ kind: 'leave', obj: leaving, age: 0, dur: 2.2 });
    }
    group.remove(entry.holder);
    disposeTree(entry.holder);
  }

  // ---------- kabel

  /**
   * @param {object} work pekerjaan dari game.works
   * @param {{route:Array<{x,z}>, tube?:THREE.Mesh, overlay?:THREE.Mesh, trench?:THREE.Mesh, patch?:THREE.Mesh, poles?:Array<{x,z}>}} parts
   */
  function startWork(work, parts) {
    finishWork(work);
    const route = parts.route;
    const cum = cumulative(route);
    const holder = new THREE.Group();
    const entry = { work, route, cum, holder, ...parts, poleMeshes: [], crew: null, mound: null };
    for (const m of [parts.tube, parts.overlay, parts.trench, parts.patch]) if (m) holder.add(m);

    // Tiang baru (bukan pakai ulang) berdiri saat kepala kabel melewatinya.
    const fresh = (parts.poles ?? []).filter((s) => !s.reuseId);
    const ratios = spotRatios(route, fresh, cum);
    const { geo, mat } = assets();
    fresh.forEach((s, i) => {
      const pole = new THREE.Group();
      const shaft = new THREE.Mesh(geo.pole, mat.pole);
      shaft.scale.set(1, POLE_HEIGHT, 1);
      shaft.castShadow = true;
      const arm = new THREE.Mesh(geo.arm, mat.arm);
      arm.position.y = POLE_HEIGHT - 0.4;
      pole.add(shaft, arm);
      pole.position.set(s.x, 0, s.z);
      pole.scale.set(1, 0.001, 1);
      pole.visible = false;
      holder.add(pole);
      entry.poleMeshes.push({ mesh: pole, at: ratios[i], age: 0 });
    });

    if (!lite && crewCount() < MAX_CREWS) {
      const crew = new THREE.Group();
      const lead = makeVehicle(work.mode === 'galian' ? 'excavator' : 'bucket');
      crew.add(lead);
      const reel = makeVehicle('flat');
      reel.position.set(0, 0, -7.5 / CREW_SCALE);
      crew.add(reel);
      const walkers = [makeWorker(), makeWorker()];
      walkers[0].position.set(1.9, 0, -2.2);
      walkers[1].position.set(-1.9, 0, -4.6);
      crew.add(...walkers);
      crew.userData = { lead, reel, walkers };
      crew.scale.setScalar(CREW_SCALE);
      holder.add(crew);
      entry.crew = crew;
      if (work.mode === 'galian') {
        entry.mound = new THREE.Mesh(assets().geo.mound, assets().mat.dirt);
        entry.mound.castShadow = true;
        holder.add(entry.mound);
      }
    }
    group.add(holder);
    works.set(work.id, entry);
    applyWork(entry, workRatio(work, lastElapsed ?? work.startAt), 0);
  }

  function workRatio(work, elapsed) {
    const span = work.doneAt - work.startAt || 1;
    return Math.max(0, Math.min(1, (elapsed - work.startAt) / span));
  }

  function applyWork(entry, ratio, dt) {
    if (entry.tube) {
      const idx = entry.tube.geometry.index;
      entry.tube.geometry.setDrawRange(0, drawCount(idx.count, ratio, 6 * TUBE_RADIAL));
    }
    if (entry.overlay) {
      const r = ribbonRange(entry.overlay.geometry.userData.along, 0, ratio);
      entry.overlay.geometry.setDrawRange(r.start, r.count);
    }
    if (entry.trench || entry.patch) {
      const { open, closed } = trenchRange(ratio);
      if (entry.trench) {
        const r = ribbonRange(entry.trench.geometry.userData.along, open[0], open[1]);
        entry.trench.geometry.setDrawRange(r.start, r.count);
      }
      if (entry.patch) {
        const r = ribbonRange(entry.patch.geometry.userData.along, 0, closed);
        entry.patch.geometry.setDrawRange(r.start, r.count);
      }
    }
    for (const p of entry.poleMeshes) {
      if (ratio + 0.01 < p.at) continue;
      p.mesh.visible = true;
      p.age += dt;
      const g = lite ? 1 : growEase(p.age / 0.9);
      p.mesh.scale.set(1, Math.max(0.001, g), 1);
    }
    if (entry.crew) {
      const head = pointAtRatio(entry.route, ratio, entry.cum);
      const { lead, reel, walkers } = entry.crew.userData;
      entry.crew.position.set(head.x, 0, head.z);
      entry.crew.rotation.y = head.heading;
      lead.userData.anim?.(clock);
      const tail = pointAtRatio(entry.route, Math.max(0, ratio - (7.5 * CREW_SCALE) / (entry.cum.at(-1) || 1)), entry.cum);
      // Truk drum mengikuti rute di belakang, bukan memotong tikungan.
      reel.position.set(0, 0, 0);
      reel.rotation.y = 0;
      const local = new THREE.Vector3(tail.x - head.x, 0, tail.z - head.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), -head.heading);
      reel.position.copy(local.divideScalar(CREW_SCALE));
      reel.rotation.y = tail.heading - head.heading;
      if (reel.userData.drum) reel.userData.drum.rotation.x = clock * 2.4;
      walkers.forEach((w, i) => {
        w.position.y = Math.abs(Math.sin(clock * 6 + i * 1.7)) * 0.07;
        w.rotation.y = Math.sin(clock * 0.9 + i) * 0.4;
      });
      if (entry.mound) {
        const side = pointAtRatio(entry.route, Math.max(0, ratio - 0.02), entry.cum);
        entry.mound.position.set(side.x + Math.cos(head.heading) * 1.6, 0.3, side.z - Math.sin(head.heading) * 1.6);
      }
    }
  }

  function finishWork(work) {
    const entry = works.get(work.id);
    if (!entry) return;
    works.delete(work.id);
    group.remove(entry.holder);
    disposeTree(entry.holder);
  }

  // ---------- benda instan: tiang biasa & drop

  /** Tiang alat 4: dipanggil tiap frame lewat `poleScale(pole)` oleh networkView. */
  function growPole(pole) {
    if (lite) return;
    flashes.push({ kind: 'pole', pole, age: 0, dur: 0.9 });
  }

  function poleScale(pole) {
    const f = flashes.find((x) => x.kind === 'pole' && x.pole === pole);
    return f ? Math.max(0.001, growEase(f.age / f.dur)) : 1;
  }

  /** Tabung drop ODP → rumah tumbuh ±1,2 dtk. */
  function growDrop(mesh, onDone) {
    const geo = mesh.geometry;
    if (lite || !geo.index) return onDone?.();
    geo.setDrawRange(0, 0);
    flashes.push({ kind: 'drop', mesh, age: 0, dur: 1.2, onDone });
  }

  // ---------- loop

  /**
   * @param {number} elapsed waktu game (detik)
   * @param {(node)=>({ratio:number}|null)} nodeProgress
   * @returns {boolean} true bila ada tiang yang tumbuh (instance perlu diperbarui)
   */
  function update(elapsed, nodeProgress) {
    const dt = lastElapsed == null ? 0 : Math.max(0, Math.min(0.5, elapsed - lastElapsed));
    lastElapsed = elapsed;
    clock += dt;

    for (const entry of nodes.values()) {
      const p = nodeProgress(entry.node);
      applyNode(entry, p ? p.ratio : 1);
    }
    for (const entry of works.values()) applyWork(entry, workRatio(entry.work, elapsed), dt);

    let polesDirty = false;
    for (let i = flashes.length - 1; i >= 0; i -= 1) {
      const f = flashes[i];
      f.age += dt;
      const t = Math.min(1, f.age / f.dur);
      if (f.kind === 'pole') polesDirty = true;
      if (f.kind === 'drop') {
        const geo = f.mesh.geometry;
        geo.setDrawRange(0, t >= 1 ? Infinity : drawCount(geo.index.count, t, 24));
      }
      if (f.kind === 'leave') {
        // Kru berangkat menyusuri jalan lalu mengecil hilang.
        const crew = f.obj;
        crew.translateX(-dt * 6);
        const s = Math.max(0.001, 1 - Math.max(0, t - 0.6) / 0.4);
        crew.scale.setScalar(s * CREW_SCALE);
      }
      if (t >= 1) {
        flashes.splice(i, 1);
        if (f.kind === 'drop') f.onDone?.();
        if (f.kind === 'leave') {
          group.remove(f.obj);
          disposeTree(f.obj);
        }
      }
    }
    return polesDirty;
  }

  /** Selesaikan semua efek singkat seketika (kru pergi, tiang/drop penuh). Untuk demo. */
  function settle() {
    // Entri bangun dan kabel tetap; hanya efek singkat yang dibereskan.
    for (let i = flashes.length - 1; i >= 0; i -= 1) {
      const f = flashes[i];
      flashes.splice(i, 1);
      if (f.kind === 'drop') {
        f.mesh.geometry.setDrawRange(0, Infinity);
        f.onDone?.();
      }
      if (f.kind === 'leave') {
        group.remove(f.obj);
        disposeTree(f.obj);
      }
    }
  }

  /** `lite`: tanpa debu, percikan, kru, perancah dan bidang potong. */
  function setLite(next) {
    if (lite === next) return;
    lite = next;
    // Bangun ulang entri yang sedang berjalan dengan mode baru.
    for (const entry of [...nodes.values()]) startNode(entry.node);
  }

  /** Pita parit galian: 'trench' (lubang gelap) atau 'patch' (tambalan). */
  function trenchMesh(geometry, kind) {
    const m = new THREE.Mesh(geometry, kind === 'trench' ? assets().mat.trench : assets().mat.patch);
    m.receiveShadow = true;
    geometry.setDrawRange(0, 0);
    return m;
  }

  return {
    group,
    trenchMesh,
    startNode,
    finishNode,
    startWork,
    finishWork,
    growPole,
    poleScale,
    growDrop,
    update,
    settle,
    setLite,
    get lite() {
      return lite;
    },
    get activeCrews() {
      return crewCount();
    },
    get busy() {
      return nodes.size + works.size + flashes.length;
    },
  };
}
