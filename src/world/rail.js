import * as THREE from 'three';

/**
 * Jalur MRT/KRL dari OpenStreetMap: viaduk beton untuk jalur layang, balas
 * untuk jalur permukaan, plus rangkaian kereta yang bolak-balik dan berhenti
 * sebentar di stasiun.
 */

const ELEVATED_Y = 7.6;
const SURFACE_Y = 0.42;

export async function loadRail(url = 'data/railway.json') {
  const res = await fetch(url);
  if (!res.ok) return null;
  return res.json();
}

/**
 * Footprint OSM stasiun/konkors layang tercatat sebagai gedung dari tanah ke
 * atas dan jadi balok padat yang menutup jalan di bawah viaduk. Fungsi ini
 * mengembalikan penyaring: true = gedung harus dibuang (diganti model stasiun).
 */
export function elevatedCorridorFilter(data, tol = 12) {
  const samples = [];
  for (const line of data?.lines ?? []) {
    if (!line.e || line.t) continue;
    for (let i = 0; i + 3 < line.p.length; i += 2) {
      const ax = line.p[i];
      const az = line.p[i + 1];
      const bx = line.p[i + 2];
      const bz = line.p[i + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
      for (let k = 0; k <= n; k += 1) samples.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
  }
  if (!samples.length) return () => false;
  const CELL = 20;
  const grid = new Map();
  for (const p of samples) {
    const key = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(p);
  }
  const inside = (x, z, ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, zi] = ring[i];
      const [xj, zj] = ring[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
    }
    return hit;
  };
  return (ring) => {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of ring) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      cx += x;
      cz += z;
    }
    cx /= ring.length;
    cz /= ring.length;
    for (let gx = Math.floor((minX - tol) / CELL); gx <= Math.floor((maxX + tol) / CELL); gx += 1) {
      for (let gz = Math.floor((minZ - tol) / CELL); gz <= Math.floor((maxZ + tol) / CELL); gz += 1) {
        for (const p of grid.get(`${gx},${gz}`) ?? []) {
          if (Math.hypot(p[0] - cx, p[1] - cz) < tol) return true;
          if (p[0] >= minX && p[0] <= maxX && p[1] >= minZ && p[1] <= maxZ && inside(p[0], p[1], ring)) return true;
        }
      }
    }
    return false;
  };
}

function near(a, b, tol) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
}

/** Sambung ruas-ruas OSM yang ujungnya bertemu jadi satu jalur panjang. */
function mergeRuns(ways) {
  const runs = ways.map((way) => ({
    pts: way.pts.map((p) => p.slice()),
    elevated: way.elevated,
    kind: way.kind,
  }));
  let joined = true;
  while (joined) {
    joined = false;
    outer: for (let i = 0; i < runs.length; i += 1) {
      for (let j = i + 1; j < runs.length; j += 1) {
        const a = runs[i];
        const b = runs[j];
        if (a.elevated !== b.elevated || a.kind !== b.kind) continue;
        const aStart = a.pts[0];
        const aEnd = a.pts[a.pts.length - 1];
        const bStart = b.pts[0];
        const bEnd = b.pts[b.pts.length - 1];
        const rev = b.pts.slice().reverse();

        if (near(aEnd, bStart, 10)) a.pts = a.pts.concat(b.pts.slice(1));
        else if (near(aEnd, bEnd, 10)) a.pts = a.pts.concat(rev.slice(1));
        else if (near(aStart, bEnd, 10)) a.pts = b.pts.concat(a.pts.slice(1));
        else if (near(aStart, bStart, 10)) a.pts = rev.concat(a.pts.slice(1));
        else continue;

        runs.splice(j, 1);
        joined = true;
        break outer;
      }
    }
  }
  return runs;
}

/** Potong jalur ke kotak pandang; bagian di luar diorama dibuang. */
function clipRuns(points, box) {
  const out = [];
  let current = [];
  for (const p of points) {
    const inside =
      p[0] > box.minX && p[0] < box.maxX && p[1] > box.minZ && p[1] < box.maxZ;
    if (inside) current.push(p);
    else if (current.length) {
      if (current.length > 1) out.push(current);
      current = [];
    }
  }
  if (current.length > 1) out.push(current);
  return out;
}

function resample(points, step) {
  const out = [points[0]];
  let carry = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = out[out.length - 1];
    const b = points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.001) continue;
    carry += len;
    if (carry >= step) {
      out.push(b);
      carry = 0;
    }
  }
  const last = points[points.length - 1];
  if (!near(out[out.length - 1], last, 1)) out.push(last);
  return out;
}

function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

/** Buang jalur yang menempel di jalur lain (dua rel searah pada viaduk yang sama). */
function dedupe(runs, tol = 14) {
  const CELL = 30;
  const grid = new Map();
  const accepted = [];
  const keyOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

  for (const run of runs) {
    const samples = resample(run.pts, 18);
    let hits = 0;
    for (const p of samples) {
      const gx = Math.floor(p[0] / CELL);
      const gz = Math.floor(p[1] / CELL);
      let found = false;
      for (let i = -1; i <= 1 && !found; i += 1) {
        for (let j = -1; j <= 1 && !found; j += 1) {
          const cell = grid.get(`${gx + i},${gz + j}`);
          if (!cell) continue;
          for (const q of cell) {
            if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= tol) { found = true; break; }
          }
        }
      }
      if (found) hits += 1;
    }
    const redundant = samples.length > 4 && hits / samples.length > 0.55;
    if (redundant) continue;
    accepted.push(run);
    for (const p of samples) {
      const key = keyOf(p[0], p[1]);
      let cell = grid.get(key);
      if (!cell) { cell = []; grid.set(key, cell); }
      cell.push(p);
    }
  }
  return accepted;
}

/** Rekatkan geometri rel/viaduk dari potongan jalur. */
function sweepRibbon(points, y, halfWidth, thickness, color, positions, colors) {
  const tint = new THREE.Color(color);
  const push = (x, yy, z) => {
    positions.push(x, yy, z);
    colors.push(tint.r, tint.g, tint.b);
  };

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;
    const top = y;
    const bottom = y - thickness;

    const corners = [
      [a[0] - px, a[1] - pz],
      [a[0] + px, a[1] + pz],
      [b[0] + px, b[1] + pz],
      [b[0] - px, b[1] - pz],
    ];

    // dek atas
    push(corners[0][0], top, corners[0][1]);
    push(corners[1][0], top, corners[1][1]);
    push(corners[2][0], top, corners[2][1]);
    push(corners[0][0], top, corners[0][1]);
    push(corners[2][0], top, corners[2][1]);
    push(corners[3][0], top, corners[3][1]);
    // alas
    push(corners[0][0], bottom, corners[0][1]);
    push(corners[2][0], bottom, corners[2][1]);
    push(corners[1][0], bottom, corners[1][1]);
    push(corners[0][0], bottom, corners[0][1]);
    push(corners[3][0], bottom, corners[3][1]);
    push(corners[2][0], bottom, corners[2][1]);
    // dinding samping
    for (let k = 0; k < 4; k += 1) {
      const c0 = corners[k];
      const c1 = corners[(k + 1) % 4];
      push(c0[0], top, c0[1]);
      push(c0[0], bottom, c0[1]);
      push(c1[0], top, c1[1]);
      push(c0[0], bottom, c0[1]);
      push(c1[0], bottom, c1[1]);
      push(c1[0], top, c1[1]);
    }
  }
}

function flatRibbon(points, y, halfWidth, color, positions, colors) {
  const tint = new THREE.Color(color);
  const push = (x, z) => {
    positions.push(x, y, z);
    colors.push(tint.r, tint.g, tint.b);
  };
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;
    push(a[0] - px, a[1] - pz);
    push(a[0] + px, a[1] + pz);
    push(b[0] + px, b[1] + pz);
    push(a[0] - px, a[1] - pz);
    push(b[0] + px, b[1] + pz);
    push(b[0] - px, b[1] - pz);
  }
}

function railGeometry(points, y, elevated) {
  const positions = [];
  const colors = [];

  if (elevated) {
    sweepRibbon(points, y, 3.3, 1.5, 0xc9c6bd, positions, colors);
    flatRibbon(points, y - 0.02, 2.9, 0x6f7376, positions, colors);
  } else {
    flatRibbon(points, y - 0.15, 2.8, 0x5b5249, positions, colors);
  }

  for (const offset of [-0.74, 0.74]) {
    const shifted = points.map(([x, z], i) => {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      return [x + (-dz / len) * offset, z + (dx / len) * offset];
    });
    flatRibbon(shifted, y + 0.13, 0.13, 0xb6bcc0, positions, colors);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function carriageGeometry() {
  const parts = [
    { size: [2.94, 2.4, 20], at: [0, 2.0, 0], color: 0xe7eaec },
    { size: [2.96, 0.86, 16.4], at: [0, 2.5, 0], color: 0x1a2329 },
    { size: [2.98, 0.34, 19.4], at: [0, 1.28, 0], color: 0xb0282f },
    { size: [2.62, 0.3, 18.4], at: [0, 3.32, 0], color: 0xc9cfd2 },
    { size: [2.4, 0.7, 2.6], at: [0, 0.4, 6.6], color: 0x2a2d30 },
    { size: [2.4, 0.7, 2.6], at: [0, 0.4, -6.6], color: 0x2a2d30 },
  ];
  const positions = [];
  const normals = [];
  const colors = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();

  for (const part of parts) {
    const geo = new THREE.BoxGeometry(...part.size).toNonIndexed();
    matrix.compose(new THREE.Vector3(...part.at), quat, one);
    geo.applyMatrix4(matrix);
    color.setHex(part.color);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    for (let i = 0; i < pos.count; i += 1) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      colors.push(color.r, color.g, color.b);
    }
    geo.dispose();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

class Train {
  constructor(scene, { points, y, cars = 6, speed = 15 }) {
    this.points = points.map(([x, z]) => new THREE.Vector3(x, y, z));
    this.cum = [0];
    for (let i = 1; i < this.points.length; i += 1) {
      this.cum.push(this.cum[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    }
    this.length = this.cum[this.cum.length - 1];
    this.speed = speed;
    this.s = 0;
    this.dir = 1;
    this.dwell = 2;
    this.stops = [];
    this.lastStop = null;

    this.group = new THREE.Group();
    this.group.name = 'kereta';
    const geometry = carriageGeometry();
    const material = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  vertexColors: true, flatShading: true });
    this.cars = [];
    for (let i = 0; i < cars; i += 1) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.cars.push(mesh);
    }
    scene.add(this.group);
    this.place();
  }

  sample(s) {
    const clamped = Math.min(this.length, Math.max(0, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < clamped) i += 1;
    const prev = this.points[i - 1];
    const next = this.points[i];
    const span = this.cum[i] - this.cum[i - 1] || 1;
    const t = (clamped - this.cum[i - 1]) / span;
    return {
      x: prev.x + (next.x - prev.x) * t,
      y: prev.y + (next.y - prev.y) * t,
      z: prev.z + (next.z - prev.z) * t,
      angle: Math.atan2(next.x - prev.x, next.z - prev.z),
    };
  }

  addStop(s) {
    if (!Number.isFinite(s) || s < 30 || s > this.length - 30) return;
    this.stops.push(s);
  }

  place() {
    for (let i = 0; i < this.cars.length; i += 1) {
      const s = this.s - this.dir * i * 21.4;
      const at = this.sample(s);
      const car = this.cars[i];
      car.position.set(at.x, at.y, at.z);
      car.rotation.y = at.angle;
    }
  }

  update(dt) {
    if (this.dwell > 0) {
      this.dwell -= dt;
      return;
    }
    this.s += this.dir * this.speed * dt;

    for (const stop of this.stops) {
      if (stop === this.lastStop) continue;
      if (Math.abs(this.s - stop) < 1.2) {
        this.s = stop;
        this.lastStop = stop;
        this.dwell = 7;
        break;
      }
    }

    if (this.s >= this.length) {
      this.s = this.length;
      this.dir = -1;
      this.dwell = 5;
      this.lastStop = null;
    } else if (this.s <= 0) {
      this.s = 0;
      this.dir = 1;
      this.dwell = 5;
      this.lastStop = null;
    }
    this.place();
  }
}

export function createRail(scene, data, { bounds = null } = {}) {
  if (!data || !Array.isArray(data.lines) || !data.lines.length) return null;

  const box = bounds
    ? { minX: bounds[0] - 200, minZ: bounds[1] - 200, maxX: bounds[2] + 200, maxZ: bounds[3] + 200 }
    : { minX: -1e9, minZ: -1e9, maxX: 1e9, maxZ: 1e9 };

  const ways = [];
  for (const line of data.lines) {
    if (line.t) continue; // jalur bawah tanah tidak terlihat dari diorama
    const pts = [];
    for (let i = 0; i < line.p.length; i += 2) pts.push([line.p[i], line.p[i + 1]]);
    if (pts.length < 2) continue;
    ways.push({ pts, elevated: Boolean(line.e), kind: line.k });
  }

  const merged = mergeRuns(ways);
  const runs = [];
  for (const run of merged) {
    for (const piece of clipRuns(run.pts, box)) {
      const clean = resample(piece, 6);
      if (clean.length < 2) continue;
      runs.push({ pts: clean, elevated: run.elevated, kind: run.kind });
    }
  }
  runs.sort((a, b) => pathLength(b.pts) - pathLength(a.pts));
  const kept = dedupe(runs);

  const group = new THREE.Group();
  group.name = 'jalur-kereta';
  scene.add(group);

  const pillarSpots = [];
  const stationSpots = [];
  const trains = [];

  for (const run of kept) {
    const y = run.elevated ? ELEVATED_Y : SURFACE_Y;
    const mesh = new THREE.Mesh(
      railGeometry(run.pts, y, run.elevated),
      new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
    );
    mesh.receiveShadow = true;
    mesh.castShadow = run.elevated;
    group.add(mesh);

    const total = pathLength(run.pts);
    if (total < 700) continue;

    if (run.elevated) {
      for (let dist = 20; dist < total - 20; dist += 34) {
        const point = sampleRun(run.pts, dist);
        pillarSpots.push(point);
      }
    }

    const train = new Train(scene, { points: run.pts, y, cars: total > 900 ? 6 : 4, speed: 15 });
    train.s = total * 0.35;
    for (const station of data.stations ?? []) {
      if (stationSpots.some((spot) => spot.name === station.n)) continue;
      for (let dist = 0; dist < total; dist += 8) {
        const point = sampleRun(run.pts, dist);
        if (Math.hypot(point.x - station.x, point.z - station.z) < 26) {
          train.addStop(dist);
          stationSpots.push({ ...point, y, name: station.n });
          break;
        }
      }
    }
    trains.push(train);
  }

  if (pillarSpots.length) {
    const pillars = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2.4, 1, 1.8),
      new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0,  color: 0xb6b2a8, flatShading: true }),
      pillarSpots.length,
    );
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    pillarSpots.forEach((spot, index) => {
      const height = ELEVATED_Y - 1.5;
      pos.set(spot.x, height / 2, spot.z);
      quat.setFromAxisAngle(up, spot.angle);
      scale.set(1, height, 1);
      matrix.compose(pos, quat, scale);
      pillars.setMatrixAt(index, matrix);
    });
    pillars.instanceMatrix.needsUpdate = true;
    pillars.castShadow = true;
    pillars.receiveShadow = true;
    group.add(pillars);
  }

  // Stasiun layang: dua peron samping (rel tetap terbuka di tengah), atap
  // lengkung, kolom penyangga ke tanah, dan dinding kaca rendah. Jalan di
  // bawahnya tetap terlihat, tidak lagi tertutup balok padat.
  const concrete = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, color: 0xd6d2c8 });
  const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35, color: 0x9fb0b8 });
  const glass = new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.1, color: 0x6f9cb0, transparent: true, opacity: 0.55 });
  for (const spot of stationSpots) {
    const st = new THREE.Group();
    st.position.set(spot.x, 0, spot.z);
    st.rotation.y = spot.angle;
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      st.add(m);
      return m;
    };
    const LEN = 110;
    const deck = spot.y;
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(3.4, 1.1, LEN), concrete, side * 5.1, deck - 0.45, 0);
      add(new THREE.BoxGeometry(0.15, 1.4, LEN - 6), glass, side * 6.75, deck + 0.8, 0);
      for (let z = -LEN / 2 + 8; z <= LEN / 2 - 8; z += 16) {
        add(new THREE.BoxGeometry(0.4, 4.6, 0.4), concrete, side * 6.3, deck + 2.3, z);
        add(new THREE.BoxGeometry(1.3, deck - 1, 1.3), concrete, side * 5.1, (deck - 1) / 2, z);
      }
    }
    const roof = add(new THREE.CylinderGeometry(12, 12, LEN - 4, 24, 1, true, -0.6, 1.2), roofMat, 0, deck - 5.5, 0);
    roof.rotation.x = -Math.PI / 2;
    roof.material.side = THREE.DoubleSide;
    group.add(st);
  }

  return {
    group,
    trains,
    update(dt) {
      if (!(dt > 0)) return;
      for (const train of trains) train.update(dt);
    },
  };
}

function sampleRun(points, distance) {
  let travelled = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (travelled + len >= distance) {
      const t = len > 0 ? (distance - travelled) / len : 0;
      return {
        x: a[0] + (b[0] - a[0]) * t,
        z: a[1] + (b[1] - a[1]) * t,
        angle: Math.atan2(b[0] - a[0], b[1] - a[1]),
      };
    }
    travelled += len;
  }
  const last = points[points.length - 1];
  return { x: last[0], z: last[1], angle: 0 };
}
