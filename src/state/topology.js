import { mulberry32, shuffle } from '../util/rng.js';

export const ODP_RADIUS = 90;
export const ODP_PORTS = 8;

/** Lebar jalan terdekat dari sebuah titik, untuk menaruh tiang di bahu jalan. */
function roadWidthNear(roads, x, z) {
  let best = null;
  let bestDist = Infinity;
  for (const road of roads) {
    if (road.k >= 9 || road.w < 3.5) continue;
    const half = Math.max(2.2, road.w / 2);
    for (let i = 0; i < road.p.length - 2; i += 2) {
      const ax = road.p[i];
      const az = road.p[i + 1];
      const bx = road.p[i + 2];
      const bz = road.p[i + 3];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
      const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
      if (d - half < bestDist) {
        bestDist = d - half;
        best = road.w;
        if (d < 0.6) return best;
      }
    }
  }
  return best ?? 7;
}

/**
 * Geser simpul jalan ke bahu: tiang, kabinet, dan data center berdiri di tepi
 * aspal, bukan di tengah lajur kendaraan.
 */
function toRoadside(graph, node, roads) {
  if (!node) return null;
  const offset = roadWidthNear(roads, node.x, node.z) / 2 + 2.4;
  const clearance = (x, z) => {
    let best = Infinity;
    for (const road of roads) {
      if (road.k >= 9 || road.w < 3.5) continue;
      for (let i = 0; i < road.p.length - 2; i += 2) {
        const ax = road.p[i];
        const az = road.p[i + 1];
        const bx = road.p[i + 2];
        const bz = road.p[i + 3];
        const dx = bx - ax;
        const dz = bz - az;
        const len2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
        best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
        if (best < 1.8) return best;
      }
    }
    return best;
  };
  let bestSpot = { x: node.x, z: node.z };
  let bestClear = clearance(node.x, node.z);
  const minClear = roadWidthNear(roads, node.x, node.z) / 2 + 1.4;
  for (const factor of [1, 1.35, 1.9, 2.6]) {
    let factorSpot = null;
    let factorClear = bestClear;
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2;
      const x = node.x + Math.cos(angle) * offset * factor;
      const z = node.z + Math.sin(angle) * offset * factor;
      const clear = clearance(x, z);
      if (clear > factorClear + 0.15) {
        factorClear = clear;
        factorSpot = { x, z };
      }
    }
    if (factorSpot && factorClear > bestClear) {
      bestClear = factorClear;
      bestSpot = factorSpot;
    }
    if (bestClear >= minClear) break;
  }
  return bestSpot;
}

/**
 * Turunkan topologi jaringan dari kota OSM:
 * POP di pusat, 4 ODC membagi kota, ODP menempel di simpang jalan padat,
 * rumah pelanggan = gedung rendah yang berada dalam radius drop 90 m.
 */
export function buildTopology(city, seed = 20261207) {
  const rng = mulberry32(seed);
  const { buildings, graph } = city;

  const component = graph.largestComponent();
  const coreNodes = [];
  for (const id of component.ids) {
    const node = graph.nodes[id];
    if (Math.hypot(node.x, node.z) <= 1050 && node.adj.length >= 2) coreNodes.push(node);
  }

  const housePool = buildings.filter(
    (b) => b.area >= 42 && b.area <= 2000 && b.height <= 30 && Math.hypot(b.x, b.z) <= 1050,
  );

  // Indeks grid supaya pencarian rumah sekitar ODP tidak O(n).
  const CELL = 60;
  const grid = new Map();
  for (const b of housePool) {
    const k = `${Math.floor(b.x / CELL)},${Math.floor(b.z / CELL)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(b);
  }
  const nearHouses = (x, z, radius) => {
    const out = [];
    const span = Math.ceil(radius / CELL);
    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    for (let i = -span; i <= span; i += 1) {
      for (let j = -span; j <= span; j += 1) {
        const cell = grid.get(`${gx + i},${gz + j}`);
        if (!cell) continue;
        for (const b of cell) {
          if (Math.hypot(b.x - x, b.z - z) <= radius) out.push(b);
        }
      }
    }
    return out;
  };

  // Pilih ODP: simpangan jalan yang dikelilingi banyak rumah, jarak antar ODP dijaga.
  const sites = [];
  for (const node of shuffle(rng, coreNodes)) {
    if (sites.length >= 16) break;
    if (sites.some((s) => Math.hypot(s.x - node.x, s.z - node.z) < 168)) continue;
    if (nearHouses(node.x, node.z, ODP_RADIUS).length < 7) continue;
    sites.push(node);
  }
  sites.sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));

  const odps = sites.map((node, i) => {
    const spot = toRoadside(graph, node, city.roads) ?? node;
    return {
      id: `ODP-${String(i + 1).padStart(2, '0')}`,
      kind: 'odp',
      x: spot.x,
      z: spot.z,
      nodeId: node.id,
      ports: ODP_PORTS,
      used: 0,
      houses: [],
      odcId: null,
      fed: false,
      backbone: null,
      extension: false,
    };
  });

  // ODC: k-means ringan atas posisi ODP.
  const odcCount = Math.max(1, Math.min(4, Math.floor(odps.length / 3)));
  const centroids = Array.from({ length: odcCount }, (_, i) => {
    const angle = (i / odcCount) * Math.PI * 2;
    return { x: Math.cos(angle) * 520, z: Math.sin(angle) * 520 };
  });
  for (let iter = 0; iter < 8; iter += 1) {
    const buckets = centroids.map(() => []);
    for (const odp of odps) {
      let best = 0;
      let bestDist = Infinity;
      centroids.forEach((c, i) => {
        const d = Math.hypot(c.x - odp.x, c.z - odp.z);
        if (d < bestDist) { bestDist = d; best = i; }
      });
      buckets[best].push(odp);
      odp.odcId = best;
    }
    centroids.forEach((c, i) => {
      const list = buckets[i];
      if (!list.length) return;
      c.x = list.reduce((s, o) => s + o.x, 0) / list.length;
      c.z = list.reduce((s, o) => s + o.z, 0) / list.length;
    });
  }

  const odcs = centroids.map((c, i) => {
    const node = graph.nearest(c.x, c.z, (n) => component.ids.has(n.id)) ?? graph.nearest(c.x, c.z);
    const spot = toRoadside(graph, node, city.roads) ?? node;
    return {
      id: `ODC-${i + 1}`,
      kind: 'odc',
      x: spot.x,
      z: spot.z,
      nodeId: node.id,
      odcIndex: i,
    };
  });

  // odcId semula indeks hasil k-means; ganti jadi id ODC yang sebenarnya.
  for (const odp of odps) odp.odcId = odcs[odp.odcId]?.id ?? odcs[0].id;

  const popNode = graph.nearest(0, 0, (n) => component.ids.has(n.id)) ?? graph.nearest(0, 0);
  const popSpot = toRoadside(graph, popNode, city.roads) ?? popNode;
  const pop = {
    id: 'POP',
    kind: 'pop',
    x: popSpot.x,
    z: popSpot.z,
    nodeId: popNode.id,
  };

  // Rumah pelanggan: satu gedung hanya boleh punya satu ODP.
  const houses = [];
  const houseOfBuilding = new Map();
  for (const b of housePool) {
    let best = null;
    let bestDist = Infinity;
    for (const odp of odps) {
      const d = Math.hypot(odp.x - b.x, odp.z - b.z);
      if (d < bestDist) { bestDist = d; best = odp; }
    }
    if (!best || bestDist > ODP_RADIUS) continue;
    const house = {
      id: `R-${String(houses.length + 1).padStart(3, '0')}`,
      buildingId: b.id,
      x: b.x,
      z: b.z,
      height: b.height,
      distance: bestDist,
      odpId: best.id,
      installed: false,
    };
    houses.push(house);
    houseOfBuilding.set(b.id, house);
    best.houses.push(house);
  }

  const nodes = new Map();
  for (const n of [pop, ...odcs, ...odps]) nodes.set(n.id, n);

  return {
    seed,
    pop,
    odcs,
    odps,
    houses,
    houseOfBuilding,
    nodes,
    component,
    graph,
  };
}

export function nearestOdp(topology, house) {
  let best = null;
  let bestDist = Infinity;
  for (const odp of topology.odps) {
    const d = Math.hypot(odp.x - house.x, odp.z - house.z);
    if (d < bestDist) { bestDist = d; best = odp; }
  }
  return { odp: best, distance: bestDist };
}
