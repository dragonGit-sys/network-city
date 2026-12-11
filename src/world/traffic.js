import * as THREE from 'three';
import { mulberry32 } from '../util/rng.js';
import { findSignalNodes, signalStates, advanceWithSignal } from './signal-logic.js';
import { createSignalMeshes } from './signals.js';

/**
 * Lalu lintas kota: mobil, sepeda motor, dan pejalan kaki bergerak di atas
 * jaringan jalan OSM. Semua kendaraan dibaca dari satu InstancedMesh per jenis
 * supaya hanya tiga draw call untuk ratusan aktor.
 *
 * Indonesia menganut lajur kiri, jadi setiap aktor digeser ke kiri arah
 * jalannya sebesar setengah lajur.
 */

const ROAD_Y = 0.22;
const LANE_RADIUS = 1500;

const CAR_TINTS = [0xd9d9d4, 0x2a2f36, 0x8d1f22, 0x1e3f6a, 0xd0a13c, 0x8e9294, 0x1b6b52, 0xe8e3d8, 0x4a2b3d, 0x3c4a57, 0xb4482c];
const BIKE_TINTS = [0x1c1f22, 0x8d1f22, 0x2f4f8a, 0xd9d9d4, 0x2c6b4f, 0x39505e];
const PED_TINTS = [0xd9d4c6, 0x3d5a80, 0x8d3b34, 0x4a5c46, 0xc9b48a, 0x2f3033, 0x7c6a8a, 0xb8682f];

/** Gabungkan beberapa kotak/silinder jadi satu geometri berwarna verteks. */
function bake(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();

  for (const part of parts) {
    const source = part.geo ?? new THREE.BoxGeometry(...part.size);
    const geo = source.index ? source.toNonIndexed() : source;
    euler.set(...(part.rot ?? [0, 0, 0]));
    quat.setFromEuler(euler);
    matrix.compose(new THREE.Vector3(...(part.at ?? [0, 0, 0])), quat, one);
    geo.applyMatrix4(matrix);

    color.setHex(part.color);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    for (let i = 0; i < pos.count; i += 1) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      colors.push(color.r, color.g, color.b);
    }
    if (geo !== source) geo.dispose();
    source.dispose();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

const wheel = (at, r = 0.34, h = 0.24) => ({
  geo: new THREE.CylinderGeometry(r, r, h, 8),
  rot: [0, 0, Math.PI / 2],
  at,
  color: 0x14181a,
});

/** Bodi mobil menghadap sumbu +Z. Warna bodi putih supaya bisa diwarnai per instance. */
function carGeometry() {
  return bake([
    { size: [1.86, 0.56, 4.3], at: [0, 0.66, 0], color: 0xffffff },
    { size: [1.82, 0.18, 4.32], at: [0, 0.98, 0], color: 0xf4f4f4 },
    { size: [1.7, 0.52, 2.28], at: [0, 1.22, -0.28], color: 0xdcdcdc },
    { size: [1.72, 0.3, 2.0], at: [0, 1.3, -0.28], color: 0x23282c },
    { size: [1.5, 0.3, 0.12], at: [0, 1.26, 0.88], color: 0x1c2125 },
    { size: [1.5, 0.3, 0.12], at: [0, 1.26, -1.42], color: 0x1c2125 },
    { size: [0.34, 0.16, 0.1], at: [0.62, 0.78, 2.16], color: 0xfff2c8 },
    { size: [0.34, 0.16, 0.1], at: [-0.62, 0.78, 2.16], color: 0xfff2c8 },
    { size: [0.32, 0.14, 0.1], at: [0.62, 0.78, -2.16], color: 0x8e1c1c },
    { size: [0.32, 0.14, 0.1], at: [-0.62, 0.78, -2.16], color: 0x8e1c1c },
    wheel([0.9, 0.34, 1.42]),
    wheel([-0.9, 0.34, 1.42]),
    wheel([0.9, 0.34, -1.36]),
    wheel([-0.9, 0.34, -1.36]),
  ]);
}

/** Motor + pengendara, juga menghadap +Z. */
function bikeGeometry() {
  return bake([
    { size: [0.42, 0.4, 1.5], at: [0, 0.68, 0], color: 0xffffff },
    { size: [0.36, 0.18, 0.62], at: [0, 0.95, -0.12], color: 0x2a2e31 },
    { size: [0.46, 0.6, 0.38], at: [0, 1.24, -0.06], color: 0xdfe3e8 },
    { size: [0.3, 0.3, 0.28], at: [0, 1.62, 0.02], color: 0x2b2521 },
    { size: [0.44, 0.12, 0.12], at: [0, 1.08, 0.52], color: 0x1f2326 },
    wheel([0, 0.3, 0.66], 0.3, 0.16),
    wheel([0, 0.3, -0.66], 0.3, 0.16),
  ]);
}

function pedGeometry() {
  return bake([
    { size: [0.34, 0.8, 0.24], at: [0, 0.4, 0], color: 0x2c3138 },
    { size: [0.46, 0.62, 0.28], at: [0, 1.1, 0], color: 0xffffff },
    { size: [0.3, 0.18, 0.3], at: [0, 1.46, 0], color: 0xe4c9a5 },
    { size: [0.26, 0.24, 0.24], at: [0, 1.62, 0], color: 0x3a2c22 },
  ]);
}

/** Jaringan lajur: setiap ruas jalan jadi satu sisi dengan lebar & kelasnya. */
function buildLanes(roads) {
  const nodes = [];
  const lookup = new Map();
  const edges = [];
  const key = (x, z) => `${Math.round(x)},${Math.round(z)}`;

  const nodeAt = (x, z) => {
    const k = key(x, z);
    let node = lookup.get(k);
    if (!node) {
      node = { id: nodes.length, x, z, edges: [] };
      lookup.set(k, node);
      nodes.push(node);
    }
    return node;
  };

  for (const road of roads) {
    if (road.k > 10 || road.w < 2.1) continue;
    for (let i = 0; i < road.p.length - 2; i += 2) {
      const ax = road.p[i];
      const az = road.p[i + 1];
      const bx = road.p[i + 2];
      const bz = road.p[i + 3];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 2.4) continue;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (mx * mx + mz * mz > LANE_RADIUS * LANE_RADIUS) continue;
      const a = nodeAt(ax, az);
      const b = nodeAt(bx, bz);
      if (a === b) continue;
      const index = edges.length;
      const walkable = road.k >= 9;
      edges.push({ a: a.id, b: b.id, len, w: road.w, k: road.k, walkable, drive: !walkable && road.w >= 4 });
      a.edges.push(index);
      b.edges.push(index);
    }
  }

  return { nodes, edges };
}

function createFleet(scene, geometry, count, tints, { castShadow = true } = {}) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  vertexColors: true, flatShading: true });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;

  const color = new THREE.Color();
  for (let i = 0; i < count; i += 1) {
    color.setHex(tints[i % tints.length]);
    mesh.setColorAt(i, color);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.count = 0;
  scene.add(mesh);
  return { mesh, agents: [] };
}

function laneOffset(edge) {
  return Math.min(2.4, Math.max(0.85, edge.w * 0.22));
}

function pickNext(agent, net, rng) {
  const edge = net.edges[agent.e];
  const from = agent.dir === 0 ? edge.b : edge.a;
  const node = net.nodes[from];
  const options = [];
  let total = 0;
  for (const index of node.edges) {
    if (index === agent.e) continue;
    const candidate = net.edges[index];
    if (agent.ped ? !(candidate.walkable || candidate.drive) : !candidate.drive) continue;
    const weight = candidate.len * (candidate.k <= 3 ? 3.5 : candidate.walkable ? 0.4 : 1);
    options.push({ index, weight, total: 0 });
    total += weight;
  }
  if (!options.length) {
    agent.dir ^= 1;
    return;
  }

  let roll = rng() * total;
  let chosen = options[0].index;
  for (const option of options) {
    roll -= option.weight;
    if (roll <= 0) { chosen = option.index; break; }
  }
  agent.e = chosen;
  agent.dir = net.edges[chosen].a === from ? 0 : 1;
}

export function createTraffic(scene, city, { seed = 20261207 } = {}) {
  const rng = mulberry32(seed);
  const net = buildLanes(city.roads ?? []);
  const group = new THREE.Group();
  group.name = 'lalu-lintas';
  scene.add(group);

  // Lampu lalu lintas di persimpangan besar; mobil & motor berhenti di garis stop saat merah.
  const signals = findSignalNodes(net.nodes, net.edges);
  const signalAt = new Map(signals.map((sig) => [sig.id, sig]));
  const signalMeshes = createSignalMeshes(group, signals);
  let clock = 0;

  let driveLength = 0;
  let walkLength = 0;
  for (const edge of net.edges) {
    if (edge.drive) driveLength += edge.len;
    if (edge.walkable || edge.drive) walkLength += edge.len;
  }

  const carCount = Math.min(520, Math.max(60, Math.round(driveLength / 135)));
  const bikeCount = Math.min(600, Math.max(70, Math.round(driveLength / 110)));
  const pedCount = Math.min(700, Math.max(90, Math.round(walkLength / 115)));

  const cars = createFleet(group, carGeometry(), carCount, CAR_TINTS);
  const bikes = createFleet(group, bikeGeometry(), bikeCount, BIKE_TINTS);
  const peds = createFleet(group, pedGeometry(), pedCount, PED_TINTS, { castShadow: false });

  const driveEdges = [];
  const walkEdges = [];
  const driveWeights = [];
  const walkWeights = [];
  net.edges.forEach((edge, index) => {
    if (edge.drive) {
      driveEdges.push(index);
      driveWeights.push(edge.len * edge.w * (edge.k <= 3 ? 3.5 : 1));
    }
    if (edge.walkable || edge.drive) {
      walkEdges.push(index);
      walkWeights.push(edge.len * (edge.walkable ? 1.4 : 1));
    }
  });

  function weightedPick(pool, weights) {
    let total = 0;
    for (const weight of weights) total += weight;
    let roll = rng() * total;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  function spawn(fleet, pool, weights, { ped = false, speedMin, speedMax, offset }) {
    const index = weightedPick(pool, weights);
    const edge = net.edges[index];
    const agent = {
      e: index,
      dir: rng() > 0.5 ? 1 : 0,
      s: rng() * edge.len,
      speed: speedMin + rng() * (speedMax - speedMin),
      ped,
      offset: offset(edge, rng),
      // Jarak antre tambahan di belakang garis stop supaya kendaraan tidak menumpuk satu titik.
      q: ped ? 0 : rng() * 11,
    };
    fleet.agents.push(agent);
  }

  for (let i = 0; i < carCount; i += 1) {
    spawn(cars, driveEdges, driveWeights, { speedMin: 8, speedMax: 16, offset: laneOffset });
  }
  for (let i = 0; i < bikeCount; i += 1) {
    spawn(bikes, driveEdges, driveWeights, { speedMin: 9, speedMax: 18, offset: (edge) => laneOffset(edge) + 0.55 });
  }
  for (let i = 0; i < pedCount; i += 1) {
    spawn(peds, walkEdges, walkWeights, {
      ped: true,
      speedMin: 1.1,
      speedMax: 1.8,
      offset: (edge, r) => edge.w / 2 + 0.9 + r() * 0.7,
    });
  }

  function place(fleet) {
    const { mesh, agents } = fleet;
    mesh.count = agents.length;
    const out = mesh.instanceMatrix.array;
    for (let i = 0; i < agents.length; i += 1) {
      const agent = agents[i];
      const edge = net.edges[agent.e];
      const a = net.nodes[edge.a];
      const b = net.nodes[edge.b];
      const from = agent.dir === 0 ? a : b;
      const to = agent.dir === 0 ? b : a;
      const t = agent.s / edge.len;
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const length = Math.hypot(dx, dz) || 1;
      const nx = dx / length;
      const nz = dz / length;

      const o = i * 16;
      // Matriks rotasi-Y + geser, ditulis langsung: cos = nz, sin = nx.
      out[o] = nz; out[o + 1] = 0; out[o + 2] = -nx; out[o + 3] = 0;
      out[o + 4] = 0; out[o + 5] = 1; out[o + 6] = 0; out[o + 7] = 0;
      out[o + 8] = nx; out[o + 9] = 0; out[o + 10] = nz; out[o + 11] = 0;
      out[o + 12] = from.x + dx * t + nz * agent.offset;
      out[o + 13] = ROAD_Y;
      out[o + 14] = from.z + dz * t - nx * agent.offset;
      out[o + 15] = 1;
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Jarak yang boleh ditempuh frame ini, dibatasi lampu di simpang tujuan. */
  function limitBySignal(agent, edge, move) {
    if (agent.ped || !signals.length) return move;
    const sig = signalAt.get(agent.dir === 0 ? edge.b : edge.a);
    const approach = sig?.byEdge.get(agent.e);
    if (!approach) return move;
    const next = advanceWithSignal(agent.s, move, edge.len, approach.stop, agent.q, sig.states[approach.group]);
    return next - agent.s;
  }

  function step(agent) {
    const edge = net.edges[agent.e];
    let guard = 0;
    while (agent.s > edge.len && guard < 4) {
      agent.s -= edge.len;
      pickNext(agent, net, rng);
      guard += 1;
    }
  }

  place(cars);
  place(bikes);
  place(peds);

  return {
    group,
    counts: { cars: carCount, bikes: bikeCount, peds: pedCount, signals: signals.length },
    signals,
    update(dt) {
      if (!(dt > 0)) return;
      clock += dt;
      for (const sig of signals) sig.states = signalStates(sig, clock);
      signalMeshes.update();
      for (const fleet of [cars, bikes, peds]) {
        for (const agent of fleet.agents) {
          const edge = net.edges[agent.e];
          agent.s += limitBySignal(agent, edge, agent.speed * dt);
          if (agent.s > edge.len) step(agent);
        }
        place(fleet);
      }
    },
  };
}
