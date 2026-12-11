/**
 * Graf jalan khusus rute kabel. Terpisah dari graf kendaraan (`city.graph`)
 * yang dipakai van NOC dan sidik simpanan.
 *
 * Data OSM disederhanakan (Douglas-Peucker + decimate) saat diambil, jadi
 * vertex simpang di tengah ruas lurus sering hilang. Di graf kendaraan dua
 * jalan hanya tersambung kalau berbagi vertex, akibatnya banyak simpang putus
 * dan kabel memutar jauh. Di sini simpang diperbaiki:
 * - ruas yang bersilangan dipecah di titik potongnya;
 * - ujung jalan yang berhenti ≤ SNAP m dari ruas lain disambung (simpang T);
 * - ujung buntu ≤ BRIDGE m dari ruas lain disambung dengan bentang udara
 *   kalau garisnya tidak menembus gedung;
 * - gang dan jalan setapak ikut dipakai: kabel RT/RW net memang lewat gang.
 * Ujung rute diproyeksikan ke ruas terdekat, bukan ke vertex terdekat.
 * Modul murni: tanpa Three/DOM.
 */

export const SNAP = 4;
export const BRIDGE = 22;
const CELL = 32;
const MAX_ATTACH = 120;

function project(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const u = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  const px = ax + dx * u;
  const pz = az + dz * u;
  return { u, px, pz, d: Math.hypot(x - px, z - pz) };
}

function gridIndex() {
  const grid = new Map();
  const cells = (minX, minZ, maxX, maxZ, fn) => {
    for (let gx = Math.floor(minX / CELL); gx <= Math.floor(maxX / CELL); gx += 1) {
      for (let gz = Math.floor(minZ / CELL); gz <= Math.floor(maxZ / CELL); gz += 1) fn(`${gx},${gz}`);
    }
  };
  return {
    add(item, minX, minZ, maxX, maxZ) {
      cells(minX, minZ, maxX, maxZ, (k) => {
        let list = grid.get(k);
        if (!list) grid.set(k, (list = []));
        list.push(item);
      });
    },
    near(x, z, r) {
      const seen = new Set();
      const out = [];
      cells(x - r, z - r, x + r, z + r, (k) => {
        for (const item of grid.get(k) ?? []) {
          if (seen.has(item)) continue;
          seen.add(item);
          out.push(item);
        }
      });
      return out;
    },
  };
}

/** Garis lurus a→b tidak menembus gedung (cek tiap 2 m). */
function clearLine(site, ax, az, bx, bz) {
  if (!site) return false;
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / 2));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    if (site.inBuilding(ax + (bx - ax) * t, az + (bz - az) * t, 0.5)) return false;
  }
  return true;
}

/**
 * @param {Array<{k:number,w:number,p:number[]}>} roads
 * @param {{site?: ReturnType<import('./siting.js').createSiteIndex>}} [opts]
 */
export function buildCableGraph(roads, { site = null } = {}) {
  // 1. Ruas mentah + indeks grid.
  const segs = [];
  const segGrid = gridIndex();
  const endUse = new Map(); // kunci titik → jumlah jalan yang berujung/berbagi vertex di situ
  const pkey = (x, z) => `${Math.round(x)},${Math.round(z)}`;
  roads.forEach((road, r) => {
    const half = Math.max(1, road.w / 2);
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const s = { r, ax: road.p[i], az: road.p[i + 1], bx: road.p[i + 2], bz: road.p[i + 3], half, cuts: [] };
      if (Math.hypot(s.bx - s.ax, s.bz - s.az) < 0.5) continue;
      segs.push(s);
      segGrid.add(s, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz));
    }
    for (let i = 0; i + 1 < road.p.length; i += 2) {
      const k = pkey(road.p[i], road.p[i + 1]);
      endUse.set(k, (endUse.get(k) ?? 0) + 1);
    }
  });

  segs.forEach((s, i) => { s.id = i; });

  // 2. Titik potong antar-ruas.
  for (const s of segs) {
    for (const o of segGrid.near((s.ax + s.bx) / 2, (s.az + s.bz) / 2, Math.hypot(s.bx - s.ax, s.bz - s.az) / 2)) {
      if (o === s || o.r === s.r || o.id < s.id) continue;
      const r1x = s.bx - s.ax;
      const r1z = s.bz - s.az;
      const r2x = o.bx - o.ax;
      const r2z = o.bz - o.az;
      const den = r1x * r2z - r1z * r2x;
      if (Math.abs(den) < 1e-9) continue;
      const u = ((o.ax - s.ax) * r2z - (o.az - s.az) * r2x) / den;
      const v = ((o.ax - s.ax) * r1z - (o.az - s.az) * r1x) / den;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const x = s.ax + r1x * u;
      const z = s.az + r1z * u;
      s.cuts.push({ u, x, z });
      o.cuts.push({ u: v, x, z });
    }
  }

  // 3. Ujung jalan dekat ruas lain: simpang T (≤ SNAP) atau bentang udara (≤ BRIDGE).
  const links = [];
  for (let ri = 0; ri < roads.length; ri += 1) {
    const road = roads[ri];
    const n = road.p.length;
    if (n < 4) continue;
    for (const [x, z] of [[road.p[0], road.p[1]], [road.p[n - 2], road.p[n - 1]]]) {
      if ((endUse.get(pkey(x, z)) ?? 0) > 1) continue; // sudah berbagi vertex dengan jalan lain
      let best = null;
      for (const o of segGrid.near(x, z, BRIDGE)) {
        if (o.r === ri) continue;
        const p = project(x, z, o.ax, o.az, o.bx, o.bz);
        if (p.d <= BRIDGE && (!best || p.d < best.p.d)) best = { o, p };
      }
      if (!best) continue;
      const { o, p } = best;
      const bridge = p.d > SNAP;
      if (bridge && !clearLine(site, x, z, p.px, p.pz)) continue;
      o.cuts.push({ u: p.u, x: p.px, z: p.pz });
      if (p.d > 0.3) links.push({ ax: x, az: z, bx: p.px, bz: p.pz, bridge });
    }
  }

  // 4. Node + ruas graf.
  const nodes = [];
  const lookup = new Map();
  const nodeAt = (x, z) => {
    const k = `${Math.round(x * 2)},${Math.round(z * 2)}`;
    let node = lookup.get(k);
    if (!node) {
      node = { id: nodes.length, x, z, adj: [] };
      lookup.set(k, node);
      nodes.push(node);
    }
    return node;
  };
  const edges = [];
  const connect = (a, b, half, bridge = false) => {
    if (a === b) return;
    const cost = Math.hypot(a.x - b.x, a.z - b.z);
    if (cost < 0.05 || a.adj.some((e) => e.to === b.id)) return;
    const edge = { a: a.id, b: b.id, len: cost, half, bridge };
    edges.push(edge);
    a.adj.push({ to: b.id, cost, edge });
    b.adj.push({ to: a.id, cost, edge });
  };
  for (const s of segs) {
    const pts = [{ u: 0, x: s.ax, z: s.az }, ...s.cuts.sort((p, q) => p.u - q.u), { u: 1, x: s.bx, z: s.bz }];
    let prev = nodeAt(pts[0].x, pts[0].z);
    for (let i = 1; i < pts.length; i += 1) {
      const next = nodeAt(pts[i].x, pts[i].z);
      connect(prev, next, s.half);
      prev = next;
    }
  }
  for (const l of links) connect(nodeAt(l.ax, l.az), nodeAt(l.bx, l.bz), 0, l.bridge);

  // 5. Komponen terbesar; ruas di luar komponen tidak dipakai rute.
  const seen = new Uint8Array(nodes.length);
  let main = [];
  for (const node of nodes) {
    if (seen[node.id]) continue;
    const ids = [];
    const stack = [node.id];
    seen[node.id] = 1;
    while (stack.length) {
      const id = stack.pop();
      ids.push(id);
      for (const e of nodes[id].adj) if (!seen[e.to]) { seen[e.to] = 1; stack.push(e.to); }
    }
    if (ids.length > main.length) main = ids;
  }
  const inMain = new Uint8Array(nodes.length);
  for (const id of main) inMain[id] = 1;
  const edgeGrid = gridIndex();
  for (const e of edges) {
    if (!inMain[e.a]) continue;
    const A = nodes[e.a];
    const B = nodes[e.b];
    edgeGrid.add(e, Math.min(A.x, B.x), Math.min(A.z, B.z), Math.max(A.x, B.x), Math.max(A.z, B.z));
  }

  /** Titik terdekat di ruas graf (komponen utama) dalam `maxDist`. */
  function attach(x, z, maxDist = MAX_ATTACH) {
    let best = null;
    for (let r = 16; r <= maxDist * 2 && !best; r *= 2) {
      for (const e of edgeGrid.near(x, z, Math.min(r, maxDist))) {
        const A = nodes[e.a];
        const B = nodes[e.b];
        const p = project(x, z, A.x, A.z, B.x, B.z);
        if (p.d <= maxDist && (!best || p.d < best.d)) best = { edge: e, ...p };
      }
      if (r >= maxDist) break;
    }
    return best;
  }

  return { nodes, edges, attach, size: main.length };
}

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(id, p) {
    const a = this.a;
    a.push({ id, p });
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (a[j].p <= a[i].p) break;
      [a[j], a[i]] = [a[i], a[j]];
      i = j;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].p < a[m].p) m = l;
        if (r < a.length && a[r].p < a[m].p) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top.id;
  }
}

/**
 * Garis tengah terpendek dari titik `from` ke titik `to` lewat graf kabel.
 * Kedua ujung masuk ke graf di titik proyeksi pada ruas terdekat.
 * @returns {null | {center: Array<{x:number,z:number,half:number}>, startEdge: object}}
 *   `half` = setengah lebar jalan untuk ruas yang dimulai di titik itu.
 */
export function cableCenterline(cg, from, to, { maxAttach = MAX_ATTACH } = {}) {
  const s = cg.attach(from.x, from.z, maxAttach);
  const e = cg.attach(to.x, to.z, maxAttach);
  if (!s || !e) return null;
  const { nodes } = cg;
  const sp = { x: s.px, z: s.pz };
  const ep = { x: e.px, z: e.pz };

  // Satu ruas yang sama: langsung sepanjang ruas itu.
  let direct = Infinity;
  if (s.edge === e.edge) direct = Math.abs(s.u - e.u) * s.edge.len;

  const GOAL = nodes.length;
  const goalCost = new Map([
    [e.edge.a, e.u * e.edge.len],
    [e.edge.b, (1 - e.u) * e.edge.len],
  ]);
  const h = (id) => (id === GOAL ? 0 : Math.hypot(nodes[id].x - ep.x, nodes[id].z - ep.z));
  const g = new Map();
  const came = new Map();
  const heap = new Heap();
  for (const [id, c] of [[s.edge.a, s.u * s.edge.len], [s.edge.b, (1 - s.u) * s.edge.len]]) {
    if (c < (g.get(id) ?? Infinity)) {
      g.set(id, c);
      came.set(id, null);
      heap.push(id, c + h(id));
    }
  }
  const closed = new Set();
  let found = false;
  while (heap.size) {
    const cur = heap.pop();
    if (cur === GOAL) { found = true; break; }
    if (closed.has(cur)) continue;
    closed.add(cur);
    const gc = g.get(cur);
    if (gc >= direct) break;
    const tail = goalCost.get(cur);
    if (tail !== undefined && gc + tail < (g.get(GOAL) ?? Infinity)) {
      g.set(GOAL, gc + tail);
      came.set(GOAL, { id: cur, edge: e.edge });
      heap.push(GOAL, gc + tail);
    }
    for (const adj of nodes[cur].adj) {
      if (closed.has(adj.to)) continue;
      const t = gc + adj.cost;
      if (t < (g.get(adj.to) ?? Infinity)) {
        g.set(adj.to, t);
        came.set(adj.to, { id: cur, edge: adj.edge });
        heap.push(adj.to, t + h(adj.to));
      }
    }
  }

  if (!found || direct <= (g.get(GOAL) ?? Infinity)) {
    if (direct === Infinity) return null;
    return { center: [{ ...sp, half: s.edge.half }, { ...ep, half: s.edge.half }], meters: direct };
  }

  // Rekonstruksi: GOAL ← … ← simpul pertama (yang terhubung ke titik awal lewat s.edge).
  const chain = [];
  let step = came.get(GOAL);
  let edgeOut = e.edge;
  while (step) {
    chain.push({ id: step.id, edgeOut });
    edgeOut = step.edge;
    step = came.get(step.id);
  }
  chain.reverse();
  const center = [{ ...sp, half: s.edge.half }];
  for (const c of chain) center.push({ x: nodes[c.id].x, z: nodes[c.id].z, half: c.edgeOut.half });
  center.push({ ...ep, half: e.edge.half });
  return { center: simplify(center), meters: g.get(GOAL) };
}

/** Buang titik yang praktis segaris atau berimpit; `half` ruas yang dilebur diambil maksimumnya. */
function simplify(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const p = points[i];
    const a = out[out.length - 1];
    if (Math.hypot(p.x - a.x, p.z - a.z) < 0.4) {
      a.half = Math.max(a.half, p.half);
      continue;
    }
    const c = points[i + 1];
    if (c && out.length >= 1) {
      const abx = p.x - a.x;
      const abz = p.z - a.z;
      const bcx = c.x - p.x;
      const bcz = c.z - p.z;
      const len = Math.hypot(abx, abz) * Math.hypot(bcx, bcz) || 1;
      if (Math.abs((abx * bcz - abz * bcx) / len) <= 0.12 && abx * bcx + abz * bcz > 0 && p.half === a.half) continue;
    }
    out.push({ ...p });
  }
  return out;
}

/**
 * Geser garis tengah ke bahu jalan (miter di tikungan). `side` +1 kiri arah
 * jalan, −1 kanan. Lebar per ruas diambil dari `half` tiap titik.
 */
export function offsetCenterline(points, side, extra = 1.6) {
  if (points.length < 2) return points.map((p) => ({ x: p.x, z: p.z }));
  const segs = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // Bentang udara (half 0) tidak digeser: lurus antar dua bahu jalan.
    segs.push({ nx: -(b.z - a.z) / len, nz: (b.x - a.x) / len, d: a.half > 0 ? a.half + extra : 0 });
  }
  return points.map((p, i) => {
    const s1 = segs[Math.max(0, i - 1)];
    const s2 = segs[Math.min(segs.length - 1, i)];
    const d = Math.max(s1.d, s2.d);
    if (d === 0) return { x: p.x, z: p.z };
    let mx = s1.nx + s2.nx;
    let mz = s1.nz + s2.nz;
    const ml = Math.hypot(mx, mz);
    if (ml < 0.2) {
      mx = s2.nx;
      mz = s2.nz;
    } else {
      mx /= ml;
      mz /= ml;
    }
    const k = d / Math.max(0.45, mx * s1.nx + mz * s1.nz);
    return { x: p.x + mx * k * side, z: p.z + mz * k * side };
  });
}
