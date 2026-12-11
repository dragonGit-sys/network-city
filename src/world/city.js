import * as THREE from 'three';
import { ROAD_TONE, SIDEWALK, MARKING, roofColor, wallColor, hash01 } from './city-style.js';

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

/**
 * @param {object} data city.json
 * @param {{exclude?: (ring:number[][]) => boolean}} [opts] buang footprint tertentu
 *   (mis. stasiun layang yang diganti model sendiri)
 */
export function buildCity(data, { exclude = null } = {}) {
  const group = new THREE.Group();
  group.name = 'kota';

  const rings = data.buildings.map((b) => {
    const poly = [];
    for (let i = 0; i < b.p.length; i += 2) poly.push([b.p[i], b.p[i + 1]]);
    return { b, poly };
  });
  const kept = exclude ? rings.filter((r) => !exclude(r.poly)) : rings;
  const buildings = kept.map(({ b, poly }, index) => {
    let cx = 0;
    let cz = 0;
    for (const [x, z] of poly) { cx += x; cz += z; }
    cx /= poly.length;
    cz /= poly.length;
    return { id: index, x: cx, z: cz, area: b.a, height: b.h, tone: b.t, poly };
  });

  const { mesh, buildingOfFace, uniforms } = buildBuildingMesh(buildings);
  group.add(mesh);

  const roadMesh = buildRoadMesh(data.roads);
  group.add(roadMesh);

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
    /** 0 = siang, 1 = malam penuh: jendela menyala. */
    setNight(value) {
      uniforms.uNight.value = value;
    },
    pickBuilding(hit) {
      if (!hit || hit.faceIndex == null) return null;
      const index = buildingOfFace[hit.faceIndex];
      return index >= 0 ? buildings[index] : null;
    },
  };
}

/**
 * Semua gedung dalam satu BufferGeometry non-indexed dengan normal eksplisit,
 * supaya MeshStandardMaterial bisa memantulkan langit dengan benar.
 * `buildingOfFace[i]` = indeks gedung untuk segitiga ke-i (dipakai picking).
 */
function buildBuildingMesh(buildings) {
  const positions = [];
  const normals = [];
  const colors = [];
  const faceOwner = [];
  const wall = new THREE.Color();
  const roof = new THREE.Color();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  // Segitiga selalu dibalik sampai menghadap ke normal yang diminta, jadi
  // urutan titik OSM (searah/berlawanan jarum jam) tidak memengaruhi cahaya.
  const pushTri = (p0, p1, p2, n, c0, c1, c2, owner) => {
    tmpA.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    tmpB.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    const cross = tmpA.cross(tmpB);
    if (cross.x * n[0] + cross.y * n[1] + cross.z * n[2] < 0) {
      [p1, p2] = [p2, p1];
      [c1, c2] = [c2, c1];
    }
    positions.push(...p0, ...p1, ...p2);
    normals.push(...n, ...n, ...n);
    colors.push(...c0, ...c1, ...c2);
    faceOwner.push(owner);
  };

  for (let bi = 0; bi < buildings.length; bi += 1) {
    const b = buildings[bi];
    let poly = b.poly;
    if (poly.length < 3) continue;
    if (signedArea(poly) < 0) poly = poly.slice().reverse();
    const height = Math.max(2.6, b.height);

    const variation = 0.94 + hash01(bi * 17 + 3) * 0.08;
    wall.setHex(wallColor(b)).multiplyScalar(variation);
    roof.setHex(roofColor(b)).multiplyScalar(0.95 + hash01(bi * 23) * 0.08);

    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const c = poly[(i + 1) % poly.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.001) continue;
      const n = [dz / len, 0, -dx / len];
      const top = [wall.r, wall.g, wall.b];
      // Dinding bawah sedikit digelapkan: kesan ambient occlusion tanpa biaya.
      const low = [wall.r * 0.78, wall.g * 0.78, wall.b * 0.78];
      const a0 = [a[0], 0, a[1]];
      const c0 = [c[0], 0, c[1]];
      const c1 = [c[0], height, c[1]];
      const a1 = [a[0], height, a[1]];
      pushTri(a0, c0, c1, n, low, low, top, bi);
      pushTri(a0, c1, a1, n, low, top, top, bi);
    }

    const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
    let faces = THREE.ShapeUtils.triangulateShape(contour, []);
    if (!faces.length) faces = poly.slice(1, -1).map((_, i) => [0, i + 1, i + 2]);
    const rc = [roof.r, roof.g, roof.b];
    // Atap genteng diberi pinggir sedikit lebih gelap lewat variasi per segitiga.
    for (const [i0, i1, i2] of faces) {
      pushTri(
        [poly[i0][0], height, poly[i0][1]],
        [poly[i1][0], height, poly[i1][1]],
        [poly[i2][0], height, poly[i2][1]],
        [0, 1, 0],
        rc, rc, rc,
        bi,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  const uniforms = { uNight: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFacadePos;\nvarying vec3 vFacadeN;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFacadePos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFacadeN = normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFacadePos;
varying vec3 vFacadeN;
uniform float uNight;
float facadeNoise(vec2 p) {
  return fract(sin(dot(p, vec2(41.3, 289.7))) * 43758.5453);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float wGlass = 0.0;
float wLit = 0.0;
{
  // Jendela prosedural dari posisi dunia: kisi kaca 3,3 x 3,5 m tanpa UV.
  vec3 nW = normalize(vFacadeN);
  if (abs(nW.y) < 0.5 && vFacadePos.y > 0.9) {
    float along = abs(nW.x) > abs(nW.z) ? vFacadePos.z : vFacadePos.x;
    vec2 cell = vec2(along / 3.3, (vFacadePos.y - 1.1) / 3.5);
    vec2 f = fract(cell);
    wGlass = step(0.16, f.x) * step(f.x, 0.84) * step(0.24, f.y) * step(f.y, 0.8);
    wLit = step(0.72, facadeNoise(floor(cell)));
    vec3 glassCol = vec3(0.16, 0.2, 0.24);
    diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, wGlass * 0.85);
    float band = smoothstep(0.9, 1.0, f.y);
    diffuseColor.rgb *= 1.0 - band * 0.12;
  }
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, wGlass);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.7, 0.38) * wGlass * wLit * uNight * 1.35;',
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'gedung';

  return { mesh, buildingOfFace: Int32Array.from(faceOwner), uniforms };
}

/**
 * Jalan: trotoar di bawah jalan utama, badan jalan, cakram di setiap simpul
 * supaya tikungan tidak berlubang, dan marka putus-putus di jalan besar.
 */
function buildRoadMesh(roads) {
  const positions = [];
  const colors = [];
  const color = new THREE.Color();

  const quad = (a, b, half, y, col) => {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.3) return;
    const px = (-dz / len) * half;
    const pz = (dx / len) * half;
    const q = [
      [a[0] - px, y, a[1] - pz],
      [a[0] + px, y, a[1] + pz],
      [b[0] + px, y, b[1] + pz],
      [b[0] - px, y, b[1] - pz],
    ];
    // Urutan dipilih supaya segitiga menghadap ke atas.
    const cross = (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]) - (q[1][2] - q[0][2]) * (q[2][0] - q[0][0]);
    const order = cross > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const idx of order) {
      positions.push(q[idx][0], q[idx][1], q[idx][2]);
      colors.push(col.r, col.g, col.b);
    }
  };

  const disk = (c, r, y, col) => {
    const seg = 8;
    for (let i = 0; i < seg; i += 1) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      positions.push(c[0], y, c[1], c[0] + Math.cos(a1) * r, y, c[1] + Math.sin(a1) * r, c[0] + Math.cos(a0) * r, y, c[1] + Math.sin(a0) * r);
      for (let k = 0; k < 3; k += 1) colors.push(col.r, col.g, col.b);
    }
  };

  const sidewalk = new THREE.Color(SIDEWALK);
  const marking = new THREE.Color(MARKING);

  for (const road of roads) {
    const pts = [];
    for (let i = 0; i < road.p.length; i += 2) pts.push([road.p[i], road.p[i + 1]]);
    if (pts.length < 2) continue;
    const half = Math.max(0.9, road.w / 2);
    const y = 0.16 + (10 - road.k) * 0.012;
    color.setHex(ROAD_TONE[road.k] ?? ROAD_TONE[6]);
    const withWalk = road.k <= 4;

    for (let i = 0; i < pts.length - 1; i += 1) {
      if (withWalk) quad(pts[i], pts[i + 1], half + 2.1, y - 0.05, sidewalk);
      quad(pts[i], pts[i + 1], half, y, color);
    }
    for (let i = 0; i < pts.length; i += 1) {
      if (withWalk) disk(pts[i], half + 2.1, y - 0.05, sidewalk);
      disk(pts[i], half, y, color);
    }

    if (road.k <= 3) {
      // Marka tengah: 3 m garis, 6 m jeda.
      let carry = 0;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        let t = carry;
        while (t + 3 <= len) {
          const s = [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len];
          const e = [a[0] + ((b[0] - a[0]) * (t + 3)) / len, a[1] + ((b[1] - a[1]) * (t + 3)) / len];
          quad(s, e, 0.16, y + 0.02, marking);
          t += 9;
        }
        carry = Math.max(0, t - len);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  mesh.receiveShadow = true;
  mesh.name = 'jalan';
  return mesh;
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
      new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05 }),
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
