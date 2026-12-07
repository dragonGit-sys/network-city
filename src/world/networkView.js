import * as THREE from 'three';
import { ODP_RADIUS } from '../state/topology.js';

const ACCENT = 0x2fd4c4;
const AMBER = 0xf2a63f;
const DANGER = 0xf2675f;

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
    new THREE.MeshBasicMaterial({
      color: ACCENT,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  coverage.rotation.x = -Math.PI / 2;
  coverage.position.y = 0.5;
  coverage.visible = false;
  group.add(coverage);

  const coverageFill = new THREE.Mesh(
    new THREE.CircleGeometry(ODP_RADIUS, 64),
    new THREE.MeshBasicMaterial({
      color: ACCENT,
      transparent: true,
      opacity: 0.045,
      depthWrite: false,
    }),
  );
  coverageFill.rotation.x = -Math.PI / 2;
  coverageFill.position.y = 0.45;
  coverageFill.visible = false;
  group.add(coverageFill);

  const concrete = new THREE.MeshLambertMaterial({ color: 0x212f31 });
  const poleConcrete = new THREE.MeshLambertMaterial({ color: 0x9aa098, flatShading: true });
  const insulator = new THREE.MeshLambertMaterial({ color: 0xd3d9da, flatShading: true });
  const dropCable = new THREE.MeshLambertMaterial({ color: 0x1b2327 });

  function makeLabel(node, height) {
    const el = document.createElement('div');
    el.className = 'nlabel';
    el.dataset.kind = node.kind;
    el.innerHTML = `<span class="dot"></span>${node.id}`;
    el.style.opacity = '0';
    layer.appendChild(el);
    labels.set(node.id, { node, el, height, visible: false });
  }

  function buildOdp(node) {
    const g = new THREE.Group();
    // Tiang beton dengan pondasi, lengan atas, isolator, dan kotak ODP yang
    // diikat ke tiang — bukan piringan yang mengambang.
    const foundation = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.5, 8), poleConcrete);
    foundation.position.y = 0.25;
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
      new THREE.MeshLambertMaterial({ color: 0x2c6f63, emissive: 0x0d3b34, emissiveIntensity: 0.6 }),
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

  function buildOdc(node) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.1, 0.6, 8), concrete);
    base.position.y = 0.3;
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 3.1, 3.2),
      new THREE.MeshLambertMaterial({ color: 0x8a6a3f, emissive: 0x2a1d0c, emissiveIntensity: 0.5 }),
    );
    body.position.y = 2.1;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.3, 3.6), concrete);
    cap.position.y = 3.8;
    g.add(base, body, cap);
    return g;
  }

  /** Data center: aula server, chiller atap, genset, tangki, menara antena, pagar. */
  function buildPop(node) {
    const g = new THREE.Group();
    const hallMat = new THREE.MeshLambertMaterial({ color: 0xd7dcde, flatShading: true });
    const metal = new THREE.MeshLambertMaterial({ color: 0x35474b, flatShading: true });
    const glowMat = new THREE.MeshLambertMaterial({ color: 0x8ce8df, emissive: 0x1d5f5c, emissiveIntensity: 1.1 });

    const box = (w, h, d, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };

    box(16, 8.4, 11, hallMat, 0, 4.2, 0);
    box(16.6, 0.5, 11.6, metal, 0, 8.65, 0);
    box(16.6, 1, 11.6, metal, 0, 7.9, 0);
    box(13.4, 0.8, 0.25, glowMat, 0, 4.9, 5.6);
    box(13.4, 0.8, 0.25, glowMat, 0, 4.9, -5.6);
    box(3.4, 3, 0.3, metal, 0, 1.5, 5.6);
    box(6.2, 0.3, 2.4, metal, 0, 3.4, 6.5);

    for (const x of [-6, -2, 2, 6]) {
      box(3.4, 1.7, 2.4, metal, x, 9.75, -3);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.2, 12), glowMat);
      fan.rotation.x = Math.PI / 2;
      fan.position.set(x, 10.7, -3);
      g.add(fan);
    }

    box(4.6, 2.2, 3, metal, -10.4, 1.1, 5.2);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 4.2, 10), hallMat);
    tank.rotation.z = Math.PI / 2;
    tank.position.set(10.2, 1.4, 5);
    g.add(tank);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 16, 6), metal);
    mast.position.set(-6.4, 8, -4.4);
    g.add(mast);
    for (const [y, rot] of [
      [13.2, 0.5],
      [15.2, -0.9],
    ]) {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.2, 12), glowMat);
      dish.rotation.set(Math.PI / 2.4, rot, 0);
      dish.position.set(-6.4 + Math.cos(rot) * 0.85, y, -4.4 + Math.sin(rot) * 0.85);
      g.add(dish);
    }

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff5a4d }),
    );
    beacon.position.set(-6.4, 16.3, -4.4);
    g.add(beacon);

    for (const [w, d, x, z] of [
      [24, 0.3, 0, 9],
      [24, 0.3, 0, -9],
      [0.3, 18, -12, 0],
      [0.3, 18, 12, 0],
    ]) {
      box(w, 1.3, d, metal, x, 0.65, z);
    }

    g.userData.glow = beacon;
    return g;
  }

  for (const node of topology.nodes.values()) {
    const mesh = node.kind === 'pop' ? buildPop(node) : node.kind === 'odc' ? buildOdc(node) : buildOdp(node);
    mesh.position.set(node.x, 0, node.z);
    mesh.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = node.kind !== 'odp';
        o.userData.nodeId = node.id;
      }
    });
    group.add(mesh);
    node.mesh = mesh;
    pickables.push(mesh);
    makeLabel(node, node.kind === 'pop' ? 18.6 : node.kind === 'odc' ? 4.6 : 9.2);
    if (node.kind === 'odp' && !node.fed) setFed(node.id, false);
  }

  const cableByHouse = new Map();
  const effects = [];

  function addCable(odp, house) {
    if (cableByHouse.has(house.id)) return;
    const start = new THREE.Vector3(odp.x, 7.2, odp.z);
    const end = new THREE.Vector3(house.x, Math.max(3, house.height) + 0.6, house.z);
    const mid = start.clone().lerp(end, 0.5);
    mid.y = Math.max(start.y, end.y) + 1.6;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geometry = new THREE.TubeGeometry(curve, 22, 0.26, 4, false);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: timeUniform,
        uColor: { value: new THREE.Color(ACCENT) },
        uActive: { value: 0.4 },
      },
      vertexShader: CABLE_VERT,
      fragmentShader: CABLE_FRAG,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = true;
    group.add(mesh);
    cableMaterials.push(material);
    cableByHouse.set(house.id, mesh);
  }

  const backboneGroup = new THREE.Group();
  group.add(backboneGroup);

  /** ODP tanpa backbone ditandai lampu redup supaya kelihatan belum tersambung. */
  function setFed(nodeId, on) {
    const node = topology.nodes.get(nodeId);
    const glow = node?.mesh?.userData?.glow;
    if (!glow) return;
    glow.material.color.setHex(on ? ACCENT : 0x6a7378);
  }

  /** Jalur backbone yang selesai dibangun: kabel udara menggantung, galian menempel tanah. */
  function addBackbone(work) {
    const points = Array.isArray(work?.points) ? work.points : [];
    if (points.length < 2) return;
    const from = topology.nodes.get(work.from);
    const to = topology.nodes.get(work.odpId);
    const aerial = work.mode !== 'galian';
    const y = aerial ? 6.4 : 0.5;

    const path = [];
    if (from) path.push(new THREE.Vector3(from.x, y, from.z));
    for (const point of points) path.push(new THREE.Vector3(point.x, y, point.z));
    if (to) path.push(new THREE.Vector3(to.x, y, to.z));
    if (path.length < 2) return;

    const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal', 0.15);
    const segments = Math.min(240, Math.max(16, Math.round(curve.getLength() / 9)));
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, aerial ? 0.13 : 0.1, 5, false),
      new THREE.MeshLambertMaterial({
        color: aerial ? 0x49b3a4 : 0xd6a13a,
        emissive: aerial ? 0x0f3d36 : 0x3a2a07,
        emissiveIntensity: 0.5,
      }),
    );
    tube.frustumCulled = true;
    backboneGroup.add(tube);

    if (to) {
      setFed(to.id, true);
      pulseAt(to.x, to.z, aerial ? ACCENT : 0xd6a13a);
    }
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
          new THREE.MeshBasicMaterial({
            color: DANGER,
            transparent: true,
            opacity: 0.8,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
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

  const candidateGeometry = new THREE.OctahedronGeometry(2.6, 0);
  const candidateMesh = new THREE.InstancedMesh(
    candidateGeometry,
    new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.92 }),
    220,
  );
  candidateMesh.count = 0;
  candidateMesh.frustumCulled = false;
  group.add(candidateMesh);

  const dummy = new THREE.Object3D();

  function setCandidates(houses) {
    candidateMesh.count = Math.min(houses.length, 220);
    houses.slice(0, 220).forEach((house, i) => {
      dummy.position.set(house.x, Math.max(3, house.height) + 4, house.z);
      dummy.rotation.set(0, 0.6, 0);
      dummy.scale.setScalar(house.installed ? 0.001 : 1);
      dummy.updateMatrix();
      candidateMesh.setMatrixAt(i, dummy.matrix);
    });
    candidateMesh.instanceMatrix.needsUpdate = true;
  }

  function clearCandidates() {
    candidateMesh.count = 0;
  }

  function setSelected(nodeId) {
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

  function update(dt, camera, width, height) {
    timeUniform.value += dt;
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

    // Proyeksi manual dari posisi + kuaternion kamera: nilainya pasti segar,
    // tidak bergantung pada matrixWorldInverse yang baru diperbarui renderer.
    invQuat.copy(camera.quaternion).invert();
    const fovFactor = 1 / Math.tan((camera.fov * Math.PI) / 360);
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
      const ndcX = (world.x * fovFactor) / (aspect * depth);
      const ndcY = (world.y * fovFactor) / depth;
      const distance = camera.position.distanceTo(world.set(node.x, nodeHeight, node.z));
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
    update,
    addCable,
    addBackbone,
    setFed,
    pulseAt,
    setAlarm,
    setCandidates,
    clearCandidates,
    setSelected,
    nodeById: (id) => topology.nodes.get(id),
  };
}
