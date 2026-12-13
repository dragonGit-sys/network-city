/**
 * Penempatan di bahu jalan: data center, ODC, tiang ODP dan tiang biasa tidak
 * boleh berdiri di atas aspal, di dalam gedung, atau menumpuk dengan objek lain.
 * Juga membuat jalur kabel yang menyusuri tepi jalan (bukan garis tengah).
 * Modul murni: tanpa Three/DOM.
 */

function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function segDistance(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const fx = ax + dx * t;
  const fz = az + dz * t;
  return { d: Math.hypot(x - fx, z - fz), t, fx, fz };
}

/**
 * @param {{roads:Array<{k:number,w:number,p:number[]}>, buildings:Array<{poly:number[][]}>}} city
 */
export function createSiteIndex({ roads, buildings }, cell = 40) {
  const segGrid = new Map();
  const bldGrid = new Map();
  const obstacles = new Map();
  const key = (gx, gz) => `${gx},${gz}`;
  const cellsOf = (minX, minZ, maxX, maxZ, fn) => {
    for (let gx = Math.floor(minX / cell); gx <= Math.floor(maxX / cell); gx += 1) {
      for (let gz = Math.floor(minZ / cell); gz <= Math.floor(maxZ / cell); gz += 1) fn(key(gx, gz));
    }
  };
  const push = (grid, k, item) => {
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(item);
  };

  const segments = [];
  for (const road of roads) {
    const half = Math.max(1, road.w / 2);
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const s = { ax: road.p[i], az: road.p[i + 1], bx: road.p[i + 2], bz: road.p[i + 3], half, k: road.k };
      if (Math.hypot(s.bx - s.ax, s.bz - s.az) < 0.2) continue;
      segments.push(s);
      cellsOf(Math.min(s.ax, s.bx) - half, Math.min(s.az, s.bz) - half, Math.max(s.ax, s.bx) + half, Math.max(s.az, s.bz) + half, (k) =>
        push(segGrid, k, s),
      );
    }
  }

  for (const b of buildings) {
    if (!b.poly || b.poly.length < 3) continue;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of b.poly) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const item = { poly: b.poly, minX, minZ, maxX, maxZ };
    cellsOf(minX, minZ, maxX, maxZ, (k) => push(bldGrid, k, item));
  }

  const near = (grid, x, z, r) => {
    const seen = new Set();
    const out = [];
    cellsOf(x - r, z - r, x + r, z + r, (k) => {
      for (const item of grid.get(k) ?? []) {
        if (seen.has(item)) continue;
        seen.add(item);
        out.push(item);
      }
    });
    return out;
  };

  /** Ruas jalan terdekat (berdasar garis tengah) dalam `maxDist`. */
  function nearestSeg(x, z, maxDist = 45, filter = (s) => s.k <= 8) {
    let best = null;
    for (const s of near(segGrid, x, z, maxDist)) {
      if (!filter(s)) continue;
      const r = segDistance(x, z, s.ax, s.az, s.bx, s.bz);
      if (r.d <= maxDist && (!best || r.d < best.d)) best = { ...r, seg: s };
    }
    return best;
  }

  /** Jarak dari tepi aspal terdekat (negatif = di atas aspal). */
  function roadClearance(x, z, reach = 30) {
    let best = Infinity;
    for (const s of near(segGrid, x, z, reach)) {
      // Trotoar/jalan setapak justru tempat tiang berdiri: bukan aspal kendaraan.
      if (s.k >= 9) continue;
      const { d } = segDistance(x, z, s.ax, s.az, s.bx, s.bz);
      best = Math.min(best, d - s.half);
    }
    return best;
  }

  function inBuilding(x, z, r = 0) {
    for (const b of near(bldGrid, x, z, r + 1)) {
      if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
      if (pointInRing(x, z, b.poly)) return true;
      if (r > 0) {
        for (let i = 0; i < b.poly.length; i += 1) {
          const a = b.poly[i];
          const c = b.poly[(i + 1) % b.poly.length];
          if (segDistance(x, z, a[0], a[1], c[0], c[1]).d < r) return true;
        }
      }
    }
    return false;
  }

  // Objek kecil (lampu jalan) di grid tersendiri; benda besar menyingkirkannya.
  const lampGrid = new Map();
  function addLamps(lamps) {
    for (const l of lamps) push(lampGrid, key(Math.floor(l.x / cell), Math.floor(l.z / cell)), l);
  }
  function lampNear(x, z, r) {
    for (const l of near(lampGrid, x, z, r)) if (Math.hypot(l.x - x, l.z - z) < r) return true;
    return false;
  }

  function isClear(x, z, radius, { margin = 0.6, ignore = null, buildings: checkBuildings = true } = {}) {
    if (roadClearance(x, z, radius + 20) < radius + margin) return false;
    if (checkBuildings && inBuilding(x, z, radius + 0.3)) return false;
    // Tiang kecil tidak boleh menumpuk lampu jalan; ODC/data center menggesernya.
    if (radius < 2 && lampNear(x, z, radius + 0.8)) return false;
    for (const [id, o] of obstacles) {
      if (id === ignore) continue;
      if (Math.hypot(o.x - x, o.z - z) < o.r + radius + 0.5) return false;
    }
    return true;
  }

  /**
   * Titik bebas di bahu jalan terdekat dari klik. Sisi jalan mengikuti sisi
   * klik; kalau penuh, geser sejajar jalan, lalu coba sisi seberang.
   */
  function roadsideSpot(x, z, { radius = 1, margin = 0.8, maxSnap = 45, ignore = null } = {}) {
    const hit = nearestSeg(x, z, maxSnap);
    if (!hit) return null;
    const s = hit.seg;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const dx = (s.bx - s.ax) / len;
    const dz = (s.bz - s.az) / len;
    const nx = -dz;
    const nz = dx;
    const side = (x - hit.fx) * nx + (z - hit.fz) * nz >= 0 ? 1 : -1;
    const base = s.half + margin + radius;
    const slides = [0, 2, -2, 4, -4, 7, -7, 10, -10, 14, -14, 19, -19, 25, -25, 32, -32, 40, -40];
    for (const sd of [side, -side]) {
      for (const extra of [0, 1.5, 3.5]) {
        for (const slide of slides) {
          const px = hit.fx + dx * slide + nx * sd * (base + extra);
          const pz = hit.fz + dz * slide + nz * sd * (base + extra);
          if (isClear(px, pz, radius, { margin, ignore })) {
            // rot: sisi panjang model (+x) sejajar jalan, muka (+z) menghadap aspal.
            // rotation.y = θ memetakan +z lokal ke (sin θ, cos θ) = arah ke aspal (−n·sisi).
            const rot = Math.atan2(dz * sd, -dx * sd);
            return { x: px, z: pz, rot, side: sd };
          }
        }
      }
    }
    return null;
  }

  /** Lahan kosong di tepi jalan sedekat mungkin dengan (x,z), untuk bangunan besar. */
  function findLot(x, z, radius, maxRange = 700) {
    const candidates = segments
      .filter((s) => s.k <= 6)
      .map((s) => ({ s, d: Math.hypot((s.ax + s.bx) / 2 - x, (s.az + s.bz) / 2 - z) }))
      .filter((c) => c.d <= maxRange)
      .sort((a, b) => a.d - b.d);
    for (const { s } of candidates) {
      const spot = roadsideSpot((s.ax + s.bx) / 2, (s.az + s.bz) / 2, { radius, margin: 1, maxSnap: 2 });
      if (spot) return spot;
    }
    return null;
  }

  function halfAt(x, z) {
    return nearestSeg(x, z, 25)?.seg.half ?? 3;
  }

  /**
   * Garis tengah jalan → jalur di bahu jalan (miter di tikungan). `side` +1
   * kiri arah jalan, −1 kanan.
   */
  function offsetPath(points, side = 1, extra = 1.4) {
    if (points.length < 2) return points.map((p) => ({ x: p.x, z: p.z }));
    const segs = [];
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / len;
      const nz = (b.x - a.x) / len;
      segs.push({ nx, nz, half: halfAt((a.x + b.x) / 2, (a.z + b.z) / 2) });
    }
    return points.map((p, i) => {
      const s1 = segs[Math.max(0, i - 1)];
      const s2 = segs[Math.min(segs.length - 1, i)];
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
      const d = Math.max(s1.half, s2.half) + extra;
      const k = d / Math.max(0.45, mx * s1.nx + mz * s1.nz);
      return { x: p.x + mx * k * side, z: p.z + mz * k * side };
    });
  }

  return {
    segments,
    nearestSeg,
    roadClearance,
    inBuilding,
    isClear,
    roadsideSpot,
    findLot,
    offsetPath,
    addLamps,
    lampNear,
    addObstacle(id, x, z, r) {
      obstacles.set(id, { x, z, r });
    },
    removeObstacle(id) {
      obstacles.delete(id);
    },
    obstacles,
  };
}

/** Panjang polyline {x,z}. */
export function pathMeters(points) {
  let m = 0;
  for (let i = 1; i < points.length; i += 1) m += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return m;
}

/** Ukuran tapak (radius, meter) tiap jenis objek jaringan. */
export const FOOTPRINT = { pop: 10, odc: 1.5, odp: 0.9, pole: 0.45, tower: 3.2 };
