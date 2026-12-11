import { pointInRing, ringBounds } from './landuse-geo.js';

/**
 * Penyebaran pohon yang deterministik (seed tetap) dan bebas DOM/Three.
 * Urutan prioritas: pohon OSM → hutan/taman/rumput → pinggir jalan → lahan kosong.
 * Grid okupansi 4 m mencegah pohon menembus gedung, badan jalan dan air.
 */

export const TREE_LIMIT = { high: 18000, mid: 12000, low: 6000 };

export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createGrid(bounds, cell = 4) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const w = Math.max(1, Math.ceil((maxX - minX) / cell));
  const h = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const data = new Uint8Array(w * h);
  const idx = (x, z) => {
    const gx = Math.floor((x - minX) / cell);
    const gz = Math.floor((z - minZ) / cell);
    if (gx < 0 || gz < 0 || gx >= w || gz >= h) return -1;
    return gz * w + gx;
  };
  return {
    cell, w, h, minX, minZ, maxX, maxZ, data,
    mark(x, z) {
      const i = idx(x, z);
      if (i >= 0) data[i] = 1;
    },
    /** Benar kalau sel (dan opsional tetangganya) kosong; di luar grid dianggap terisi. */
    free(x, z, radius = 0) {
      for (let dz = -radius; dz <= radius; dz += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const i = idx(x + dx * cell, z + dz * cell);
          if (i < 0 || data[i]) return false;
        }
      }
      return true;
    },
    markRing(ring) {
      const b = ringBounds(ring);
      for (let z = Math.floor(b.minZ / cell) * cell + cell / 2; z <= b.maxZ; z += cell) {
        for (let x = Math.floor(b.minX / cell) * cell + cell / 2; x <= b.maxX; x += cell) {
          if (pointInRing(x, z, ring)) this.mark(x, z);
        }
      }
      // Sudut dan tepi tipis yang tidak kena pusat sel tetap ditandai.
      for (const [x, z] of ring) this.mark(x, z);
    },
    markSegment(ax, az, bx, bz, half) {
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(len / (cell * 0.5)));
      const nx = len > 0 ? -(bz - az) / len : 0;
      const nz = len > 0 ? (bx - ax) / len : 0;
      const across = Math.max(1, Math.ceil((half * 2) / (cell * 0.5)));
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const cx = ax + (bx - ax) * t;
        const cz = az + (bz - az) * t;
        for (let j = 0; j <= across; j += 1) {
          const o = -half + (half * 2 * j) / across;
          this.mark(cx + nx * o, cz + nz * o);
        }
      }
    },
  };
}

/** Grid ber-jitter: sebaran mirip Poisson-disk tapi murah dan deterministik. */
export function jitterInRing(ring, spacing, rand) {
  const b = ringBounds(ring);
  const out = [];
  for (let z = b.minZ + spacing / 2; z < b.maxZ; z += spacing) {
    for (let x = b.minX + spacing / 2; x < b.maxX; x += spacing) {
      const px = x + (rand() - 0.5) * spacing * 0.8;
      const pz = z + (rand() - 0.5) * spacing * 0.8;
      if (pointInRing(px, pz, ring)) out.push([px, pz]);
    }
  }
  return out;
}

function shuffle(list, rand) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

const AREA_SPACING = { wood: 6.5, park: 8.5, grass: 15, residential: 0, commercial: 0 };
const BLOCKING = new Set(['water', 'pitch', 'parking']);

/**
 * @param {object} opts
 * @param {Array<{poly:number[][]}>} opts.buildings
 * @param {Array<{k:number,w:number,p:number[]}>} opts.roads
 * @param {Array<{kind:string,ring:number[][]}>} opts.areas
 * @param {number[]} opts.osmTrees flat [x,z,...]
 * @param {number[]} opts.bounds [minX,minZ,maxX,maxZ]
 * @param {number} opts.limit
 * @param {number} [opts.seed]
 * @param {number} [opts.fill] peluang pohon per sel kosong 10 m
 */
export function sampleTrees({ buildings, roads, areas = [], osmTrees = [], bounds, limit, seed = 20261208, fill = 0.24 }) {
  const rand = makeRng(seed);
  const solid = createGrid(bounds, 4); // gedung
  const paved = createGrid(bounds, 4); // badan jalan, air, lapangan, parkir

  for (const b of buildings) if (b.poly.length >= 3) solid.markRing(b.poly);
  for (const road of roads) {
    const half = Math.max(1.2, road.w / 2 + 0.6);
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      paved.markSegment(road.p[i], road.p[i + 1], road.p[i + 2], road.p[i + 3], half);
    }
  }
  for (const area of areas) if (BLOCKING.has(area.kind)) paved.markRing(area.ring);

  const ok = (x, z) => solid.free(x, z, 1) && paved.free(x, z, 0);
  const groups = [[], [], [], []];

  for (let i = 0; i + 1 < osmTrees.length; i += 2) {
    const x = osmTrees[i];
    const z = osmTrees[i + 1];
    if (solid.free(x, z, 0)) groups[0].push([x, z]);
  }

  for (const area of areas) {
    const spacing = AREA_SPACING[area.kind];
    if (!spacing) continue;
    for (const [x, z] of jitterInRing(area.ring, spacing, rand)) if (ok(x, z)) groups[1].push([x, z]);
  }

  for (const road of roads) {
    if (road.k < 1 || road.k > 8) continue;
    const offset = road.w / 2 + 2.2;
    const spacing = road.k <= 4 ? 11 : 15;
    let carry = rand() * spacing;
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
        for (const side of [1, -1]) {
          if (rand() > 0.72) continue;
          const x = cx + nx * offset * side;
          const z = cz + nz * offset * side;
          if (solid.free(x, z, 0) && paved.free(x, z, 0)) groups[2].push([x, z]);
        }
        t += spacing;
      }
      carry = t - len;
    }
  }

  const step = 10;
  for (let z = bounds[1] + step / 2; z < bounds[3]; z += step) {
    for (let x = bounds[0] + step / 2; x < bounds[2]; x += step) {
      if (rand() > fill) continue;
      const px = x + (rand() - 0.5) * step;
      const pz = z + (rand() - 0.5) * step;
      if (ok(px, pz)) groups[3].push([px, pz]);
    }
  }

  const out = [];
  for (const group of groups) {
    shuffle(group, rand);
    for (const [x, z] of group) {
      if (out.length >= limit) break;
      const roll = rand();
      out.push({
        x,
        z,
        s: 0.75 + rand() * 0.75,
        r: rand() * Math.PI * 2,
        kind: roll < 0.76 ? 'broad' : roll < 0.9 ? 'palm' : 'slim',
        tone: rand(),
      });
    }
  }
  return out;
}
