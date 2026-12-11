/**
 * Indeks grid ruas jalan bernama untuk mencari nama jalan terdekat dari kursor.
 * Murni (tanpa DOM): cukup array road {p:[x,z,...], n:'Jalan ...'}.
 */
export function createStreetIndex(roads, cell = 80) {
  const buckets = new Map();
  const key = (gx, gz) => `${gx},${gz}`;
  for (const road of roads) {
    if (!road.n) continue;
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const seg = { ax: road.p[i], az: road.p[i + 1], bx: road.p[i + 2], bz: road.p[i + 3], name: road.n, k: road.k };
      const minX = Math.floor(Math.min(seg.ax, seg.bx) / cell);
      const maxX = Math.floor(Math.max(seg.ax, seg.bx) / cell);
      const minZ = Math.floor(Math.min(seg.az, seg.bz) / cell);
      const maxZ = Math.floor(Math.max(seg.az, seg.bz) / cell);
      for (let gx = minX; gx <= maxX; gx += 1) {
        for (let gz = minZ; gz <= maxZ; gz += 1) {
          const k = key(gx, gz);
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k).push(seg);
        }
      }
    }
  }

  function distSeg(x, z, s) {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz;
    let t = len2 ? ((x - s.ax) * dx + (z - s.az) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
  }

  return {
    /** Nama jalan terdekat dalam `maxDist` meter, atau null. */
    nearest(x, z, maxDist = 120) {
      const gx = Math.floor(x / cell);
      const gz = Math.floor(z / cell);
      const reach = Math.ceil(maxDist / cell);
      let best = null;
      let bestD = maxDist;
      for (let ix = gx - reach; ix <= gx + reach; ix += 1) {
        for (let iz = gz - reach; iz <= gz + reach; iz += 1) {
          for (const seg of buckets.get(key(ix, iz)) ?? []) {
            const d = distSeg(x, z, seg);
            if (d < bestD) {
              bestD = d;
              best = seg.name;
            }
          }
        }
      }
      return best;
    },
  };
}
