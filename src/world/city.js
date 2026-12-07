import * as THREE from 'three';

const WALL_PALETTE = [0xb9ad99, 0xa79b88, 0xc7bba6, 0x99a091, 0xb4a894, 0xd0c4ae, 0xa2a396];
const ROOF_TILE = 0x9d5842;
const ROOF_FLAT = 0x71736a;

const ROAD_TONE = [
  0x3a3f43, // motorway
  0x383d41, // trunk
  0x363b3f, // primary
  0x33383c, // secondary
  0x31363a, // tertiary
  0x2e3337, // unclassified
  0x2c3135, // residential
  0x2b3034, // living street
  0x2a2f33, // service
  0x393f37, // footway
  0x3a4038, // path
];

export async function loadCityData(url = 'data/city.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gagal memuat data kota (${res.status})`);
  return res.json();
}

function signedArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

export function buildCity(data) {
  const group = new THREE.Group();
  group.name = 'kota';

  const buildings = data.buildings.map((b, index) => {
    const poly = [];
    for (let i = 0; i < b.p.length; i += 2) poly.push([b.p[i], b.p[i + 1]]);
    let cx = 0;
    let cz = 0;
    for (const [x, z] of poly) { cx += x; cz += z; }
    cx /= poly.length;
    cz /= poly.length;
    return { id: index, x: cx, z: cz, area: b.a, height: b.h, tone: b.t, poly };
  });

  const { mesh, buildingOfFace } = buildBuildingMesh(buildings);
  group.add(mesh);

  const roadMesh = buildRoadMesh(data.roads);
  group.add(roadMesh);

  const trees = buildTrees(data.roads, buildings);
  group.add(trees);
  group.add(buildRoofProps(buildings));

  const graph = buildRoadGraph(data.roads);

  return {
    group,
    mesh,
    buildingOfFace,
    buildings,
    roads: data.roads,
    graph,
    bounds: data.bounds,
    meta: data.meta,
    pickBuilding(hit) {
      if (!hit || hit.faceIndex == null) return null;
      const index = buildingOfFace[hit.faceIndex * 1];
      return index >= 0 ? buildings[index] : null;
    },
  };
}

function buildBuildingMesh(buildings) {
  const positions = [];
  const colors = [];
  const facade = [];
  const color = new THREE.Color();
  const roofColor = new THREE.Color();

  for (let bi = 0; bi < buildings.length; bi += 1) {
    const b = buildings[bi];
    let poly = b.poly;
    if (poly.length < 3) continue;
    if (signedArea(poly) < 0) poly = poly.slice().reverse();
    const height = Math.max(2.6, b.height);

    const base = color.setHex(WALL_PALETTE[b.tone % WALL_PALETTE.length]);
    const variation = 0.9 + ((b.tone * 37) % 100) / 500;
    base.multiplyScalar(variation);
    const wall = base.clone();

    const isHouse = height <= 11 && b.area < 900;
    roofColor.setHex(isHouse ? ROOF_TILE : ROOF_FLAT).multiplyScalar(variation);

    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const c = poly[(i + 1) % poly.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.001) continue;
      const nx = dz / len;
      const nz = -dx / len;

      const shade = 0.88 + 0.12 * (nx * 0.5 - nz * 0.5 + 0.5);
      const r = wall.r * shade;
      const g = wall.g * shade;
      const bl = wall.b * shade;

      const verts = [
        [a[0], 0, a[1]],
        [c[0], 0, c[1]],
        [c[0], height, c[1]],
        [a[0], height, a[1]],
      ];
      const order = [0, 1, 2, 0, 2, 3];
      for (const idx of order) {
        positions.push(verts[idx][0], verts[idx][1], verts[idx][2]);
        // Dinding bawah sedikit digelapkan: kesan ambient occlusion tanpa biaya.
        const ao = idx <= 1 ? 0.72 : 1;
        colors.push(r * ao, g * ao, bl * ao);
        facade.push(bi);
      }
    }

    const cx = b.x;
    const cz = b.z;
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const c = poly[(i + 1) % poly.length];
      positions.push(cx, height, cz, a[0], height, a[1], c[0], height, c[1]);
      for (let k = 0; k < 3; k += 1) {
        colors.push(roofColor.r, roofColor.g, roofColor.b);
        facade.push(bi);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  // flatShading menghitung normal per segitiga dari turunan layar, jadi atap
  // dan dinding selalu kena cahaya dari sisi yang benar apa pun urutan verteksnya.
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFacadePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacadePos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vFacadePos;
float facadeNoise(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.7))) * 43758.5453);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // Jendela prosedural dari posisi dunia: tiap fasad dapat kisi kaca 3,3 x 3,5 m
  // tanpa perlu UV atau subdivisi; atap (normal hampir tegak) dilewati.
  vec3 nW = normalize(cross(dFdx(vFacadePos), dFdy(vFacadePos)));
  if (abs(nW.y) < 0.55 && vFacadePos.y > 0.6) {
    float along = abs(nW.x) > abs(nW.z) ? vFacadePos.z : vFacadePos.x;
    vec2 cell = vec2(along / 3.3, (vFacadePos.y - 1.1) / 3.5);
    vec2 f = fract(cell);
    float glass = step(0.17, f.x) * step(f.x, 0.83) * step(0.26, f.y) * step(f.y, 0.78);
    float lit = step(0.86, facadeNoise(floor(cell)));
    vec3 glassCol = mix(vec3(0.045, 0.058, 0.068), vec3(0.34, 0.24, 0.11), lit);
    diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, glass * 0.9);
    float band = smoothstep(0.9, 1.0, f.y);
    diffuseColor.rgb *= 1.0 - band * 0.18;
  }
}`);
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'gedung';

  return { mesh, buildingOfFace: Int32Array.from(facade) };
}

function buildRoadMesh(roads) {
  const positions = [];
  const colors = [];
  const color = new THREE.Color();

  for (const road of roads) {
    const pts = [];
    for (let i = 0; i < road.p.length; i += 2) pts.push([road.p[i], road.p[i + 1]]);
    if (pts.length < 2) continue;
    const half = Math.max(0.9, road.w / 2);
    const y = 0.16 + (10 - road.k) * 0.012;
    color.setHex(ROAD_TONE[road.k] ?? ROAD_TONE[6]);

    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.6) continue;
      const px = (-dz / len) * half;
      const pz = (dx / len) * half;
      const quad = [
        [a[0] - px, y, a[1] - pz],
        [a[0] + px, y, a[1] + pz],
        [b[0] + px, y, b[1] + pz],
        [b[0] - px, y, b[1] - pz],
      ];
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        positions.push(quad[idx][0], quad[idx][1], quad[idx][2]);
        colors.push(color.r, color.g, color.b);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  mesh.receiveShadow = true;
  mesh.name = 'jalan';
  return mesh;
}

/** Pohon jalan: satu InstancedMesh per bagian, disebar hanya di sel kosong. */
function buildTrees(roads, buildings) {
  const CELL = 14;
  const occupied = new Set();
  for (const b of buildings) {
    const xs = b.poly.map((p) => p[0]);
    const zs = b.poly.map((p) => p[1]);
    const minX = Math.floor((Math.min(...xs) - 3) / CELL);
    const maxX = Math.floor((Math.max(...xs) + 3) / CELL);
    const minZ = Math.floor((Math.min(...zs) - 3) / CELL);
    const maxZ = Math.floor((Math.max(...zs) + 3) / CELL);
    if ((maxX - minX) * (maxZ - minZ) > 400) continue;
    for (let gx = minX; gx <= maxX; gx += 1) {
      for (let gz = minZ; gz <= maxZ; gz += 1) occupied.add(`${gx},${gz}`);
    }
  }

  const spots = [];
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (const road of roads) {
    if (road.k < 5) continue;
    if (spots.length > 1400) break;
    const pts = [];
    for (let i = 0; i < road.p.length; i += 2) pts.push([road.p[i], road.p[i + 1]]);
    const offset = Math.max(2.5, road.w / 2 + 2.6);
    let carry = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1) continue;
      carry += len;
      if (carry < 26) continue;
      carry = 0;
      if (rand() > 0.55) continue;
      const t = 0.5;
      const side = rand() > 0.5 ? 1 : -1;
      const nx = (-(b[1] - a[1]) / len) * offset * side;
      const nz = ((b[0] - a[0]) / len) * offset * side;
      const x = a[0] + (b[0] - a[0]) * t + nx;
      const z = a[1] + (b[1] - a[1]) * t + nz;
      if (Math.abs(x) > 2600 || Math.abs(z) > 2600) continue;
      if (occupied.has(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)) continue;
      spots.push({ x, z, s: 0.7 + rand() * 0.7, r: rand() * Math.PI * 2 });
    }
  }

  const group = new THREE.Group();
  group.name = 'pohon';

  const broad = [];
  const cone = [];
  const palm = [];
  spots.forEach((spot, index) => {
    const kind = index % 10;
    if (kind < 6) broad.push(spot);
    else if (kind < 8) palm.push(spot);
    else cone.push(spot);
  });

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const tint = new THREE.Color();

  const compose = (x, y, z, sx, sy, sz, ry = 0, rz = 0) => {
    euler.set(0, ry, rz);
    quat.setFromEuler(euler);
    position.set(x, y, z);
    scale.set(sx, sy, sz);
    return new THREE.Matrix4().compose(position, quat, scale);
  };

  const plant = (geometry, material, matrices, colors) => {
    if (!matrices.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((mx, i) => {
      mesh.setMatrixAt(i, mx);
      if (colors) mesh.setColorAt(i, colors[i]);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  };

  // Pohon rimbun: batang pendek, dua gumpalan tajuk.
  const broadTrunk = [];
  const broadLower = [];
  const broadUpper = [];
  const broadTint = [];
  broad.forEach((s, i) => {
    const y = 1.7 * s.s;
    broadTrunk.push(compose(s.x, y, s.z, s.s, s.s, s.s, s.r));
    broadLower.push(compose(s.x, 5.1 * s.s, s.z, 2.9 * s.s, 2.5 * s.s, 2.9 * s.s, s.r));
    broadUpper.push(
      compose(s.x + 0.8 * s.s, 6.9 * s.s, s.z - 0.5 * s.s, 1.9 * s.s, 1.7 * s.s, 1.9 * s.s, s.r + 0.6),
    );
    tint.setHSL(0.27 + (i % 6) * 0.012, 0.36, 0.26 + (i % 5) * 0.024);
    broadTint.push(tint.clone());
  });
  plant(new THREE.CylinderGeometry(0.36, 0.56, 3.4, 5), new THREE.MeshLambertMaterial({ color: 0x4a3a2c }), broadTrunk);
  plant(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    broadLower,
    broadTint,
  );
  plant(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    broadUpper,
    broadTint,
  );

  // Cemara/kerucin: tiga lapis kerucut.
  const coneTrunk = [];
  const coneA = [];
  const coneB = [];
  const coneC = [];
  const coneTint = [];
  cone.forEach((s, i) => {
    coneTrunk.push(compose(s.x, 1.2 * s.s, s.z, s.s, s.s, s.s, s.r));
    coneA.push(compose(s.x, 4.4 * s.s, s.z, s.s, s.s, s.s, s.r));
    coneB.push(compose(s.x, 6.4 * s.s, s.z, s.s, s.s, s.s, s.r + 0.4));
    coneC.push(compose(s.x, 8.1 * s.s, s.z, s.s, s.s, s.s, s.r + 0.9));
    tint.setHSL(0.3 + (i % 4) * 0.01, 0.34, 0.2 + (i % 4) * 0.018);
    coneTint.push(tint.clone());
  });
  plant(new THREE.CylinderGeometry(0.26, 0.42, 2.4, 5), new THREE.MeshLambertMaterial({ color: 0x40342a }), coneTrunk);
  const coneMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  plant(new THREE.ConeGeometry(2.4, 3.8, 7), coneMat, coneA, coneTint);
  plant(new THREE.ConeGeometry(1.9, 3.4, 7), coneMat, coneB, coneTint);
  plant(new THREE.ConeGeometry(1.25, 3, 7), coneMat, coneC, coneTint);

  // Palem: batang tinggi melengkung dan tujuh pelepah.
  const palmTrunk = [];
  const fronds = [];
  const frondTint = [];
  palm.forEach((s, i) => {
    const lean = ((i % 5) - 2) * 0.035;
    palmTrunk.push(compose(s.x, 3.5 * s.s, s.z, s.s, s.s, s.s, s.r, lean));
    const topX = s.x - Math.sin(lean) * 7 * s.s;
    for (let k = 0; k < 7; k += 1) {
      const angle = (k / 7) * Math.PI * 2 + s.r;
      fronds.push(
        compose(
          topX + Math.cos(angle) * 1.35 * s.s,
          7.1 * s.s - (k % 2) * 0.18 * s.s,
          s.z + Math.sin(angle) * 1.35 * s.s,
          s.s,
          s.s,
          s.s,
          -angle,
          -0.32,
        ),
      );
      tint.setHSL(0.25 + (i % 4) * 0.008, 0.42, 0.27 + (k % 3) * 0.02);
      frondTint.push(tint.clone());
    }
  });
  plant(new THREE.CylinderGeometry(0.26, 0.46, 7, 6), new THREE.MeshLambertMaterial({ color: 0x6a523a }), palmTrunk);
  const frondGeometry = new THREE.ConeGeometry(0.62, 3.4, 4);
  frondGeometry.translate(0, 1.7, 0);
  plant(
    frondGeometry,
    new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    fronds,
    frondTint,
  );

  return group;
}

/** Tangki air dan unit AC sebagai pengisi atap supaya siluet kota tidak datar. */
function buildRoofProps(buildings) {
  const spots = [];
  for (let i = 0; i < buildings.length; i += 1) {
    const b = buildings[i];
    if (b.height < 12 || b.area < 180) continue;
    if (Math.abs(b.x) > 1500 || Math.abs(b.z) > 1500) continue;
    const h = ((Math.imul(i + 11, 2654435761) >>> 0) % 1000) / 1000;
    if (h > 0.66) continue;
    spots.push({
      x: b.x + (h - 0.5) * 7,
      z: b.z + (((h * 7) % 1) - 0.5) * 7,
      y: b.height,
      s: 0.75 + h * 0.7,
      ac: i % 3 === 0,
    });
  }

  const group = new THREE.Group();
  group.name = 'atap';
  if (!spots.length) return group;

  const tanks = spots.filter((spot) => !spot.ac);
  const units = spots.filter((spot) => spot.ac);

  const build = (list, geometry, color, height, scaleOf) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshLambertMaterial({ color, flatShading: true }),
      list.length,
    );
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    list.forEach((spot, index) => {
      const s = scaleOf(spot);
      pos.set(spot.x, spot.y + (height * s) / 2, spot.z);
      scale.set(s, s, s);
      matrix.compose(pos, quat, scale);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  build(tanks, new THREE.CylinderGeometry(1.35, 1.35, 2.2, 7), 0x8e8f88, 2.2, (spot) => spot.s);
  build(units, new THREE.BoxGeometry(1.7, 0.9, 1.2), 0xb9b8ae, 0.9, (spot) => spot.s);
  return group;
}

export function buildRoadGraph(roads) {
  const nodes = [];
  const lookup = new Map();
  const key = (x, z) => `${Math.round(x)},${Math.round(z)}`;

  const nodeAt = (x, z) => {
    const k = key(x, z);
    let node = lookup.get(k);
    if (!node) {
      node = { id: nodes.length, x, z, adj: [] };
      lookup.set(k, node);
      nodes.push(node);
    }
    return node;
  };

  for (const road of roads) {
    if (road.k >= 9) continue; // jalur setapak tidak dilalui kendaraan
    for (let i = 0; i < road.p.length - 2; i += 2) {
      const a = nodeAt(road.p[i], road.p[i + 1]);
      const b = nodeAt(road.p[i + 2], road.p[i + 3]);
      if (a === b) continue;
      const cost = Math.hypot(a.x - b.x, a.z - b.z);
      if (cost < 0.5) continue;
      if (!a.adj.some((e) => e.to === b.id)) a.adj.push({ to: b.id, cost });
      if (!b.adj.some((e) => e.to === a.id)) b.adj.push({ to: a.id, cost });
    }
  }

  function nearest(x, z, filter) {
    let best = null;
    let bestDist = Infinity;
    for (const node of nodes) {
      if (filter && !filter(node)) continue;
      const d = (node.x - x) ** 2 + (node.z - z) ** 2;
      if (d < bestDist) { bestDist = d; best = node; }
    }
    return best;
  }

  function largestComponent() {
    const seen = new Uint8Array(nodes.length);
    let best = null;
    for (const node of nodes) {
      if (seen[node.id]) continue;
      const ids = [];
      const queue = [node.id];
      seen[node.id] = 1;
      while (queue.length) {
        const id = queue.pop();
        ids.push(id);
        for (const edge of nodes[id].adj) {
          if (!seen[edge.to]) {
            seen[edge.to] = 1;
            queue.push(edge.to);
          }
        }
      }
      if (!best || ids.length > best.length) best = ids;
    }
    return { ids: new Set(best ?? []), size: best?.length ?? 0 };
  }

  return { nodes, nearest, largestComponent };
}
