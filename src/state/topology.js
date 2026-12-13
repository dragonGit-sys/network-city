import { createSiteIndex, FOOTPRINT } from './siting.js';
import { buildCableGraph } from './cable-graph.js';

// Graf kabel hanya bergantung pada data jalan + gedung: dibangun sekali per kota.
const cableGraphs = new WeakMap();

export const ODP_RADIUS = 90;
export const ODP_PORTS = 8;
/** Batas area layanan dari pusat kota (meter). */
export const SERVICE_RADIUS = 1150;
/** Titik yang diklik harus sedekat ini ke garis tengah jalan. */
export const SNAP_DISTANCE = 45;

/**
 * Topologi awal: hanya data center (POP/OLT) di pusat kota dan calon rumah
 * pelanggan. ODC, tiang ODP, dan tiang biasa dibangun sendiri oleh pemain.
 *
 * @param {object} city hasil buildCity
 * @param {{lamps?: Array<{x:number,z:number}>}} [opts] lampu jalan yang harus dihindari tiang
 */
export function buildTopology(city, { lamps = [], seed = 20261207 } = {}) {
  const { buildings, graph } = city;
  const component = graph.largestComponent();
  const site = createSiteIndex({ roads: city.roads, buildings });
  site.addLamps(lamps);

  const housePool = buildings.filter(
    (b) => b.area >= 42 && b.area <= 2000 && b.height <= 30 && Math.hypot(b.x, b.z) <= SERVICE_RADIUS,
  );

  const houses = housePool.map((b, i) => ({
    id: `R-${String(i + 1).padStart(4, '0')}`,
    buildingId: b.id,
    x: b.x,
    z: b.z,
    height: b.height,
    distance: Infinity,
    odpId: null,
    installed: false,
  }));

  // Indeks grid supaya pencarian rumah sekitar titik tidak O(n).
  const CELL = 60;
  const grid = new Map();
  for (const h of houses) {
    const k = `${Math.floor(h.x / CELL)},${Math.floor(h.z / CELL)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(h);
  }
  const housesNear = (x, z, radius) => {
    const out = [];
    const span = Math.ceil(radius / CELL);
    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    for (let i = -span; i <= span; i += 1) {
      for (let j = -span; j <= span; j += 1) {
        const cell = grid.get(`${gx + i},${gz + j}`);
        if (!cell) continue;
        for (const h of cell) if (Math.hypot(h.x - x, h.z - z) <= radius) out.push(h);
      }
    }
    return out;
  };

  // Data center: lahan kosong di tepi jalan terdekat dari pusat (bukan di atas aspal/gedung).
  const lot = site.findLot(0, 0, FOOTPRINT.pop, 900);
  const popAt = lot ?? { x: 0, z: 0, rot: 0 };
  const popNode = graph.nearest(popAt.x, popAt.z, (n) => component.ids.has(n.id)) ?? graph.nearest(0, 0);
  const pop = {
    id: 'POP',
    kind: 'pop',
    status: 'built',
    fed: true,
    x: popAt.x,
    z: popAt.z,
    rot: popAt.rot ?? 0,
    nodeId: popNode.id,
    ponUsed: 0,
  };
  site.addObstacle(pop.id, pop.x, pop.z, FOOTPRINT.pop);
  // Titik Pusat Kota tetap: sidik jari simpanan tidak boleh berubah saat data center pindah wilayah.
  const basePop = { x: pop.x, z: pop.z };

  let cableGraph = cableGraphs.get(city.roads);
  if (!cableGraph) {
    cableGraph = buildCableGraph(city.roads, { site });
    cableGraphs.set(city.roads, cableGraph);
  }

  const nodes = new Map([[pop.id, pop]]);
  const houseOfBuilding = new Map(houses.map((h) => [h.buildingId, h]));

  return {
    seed,
    pop,
    basePop,
    odcs: [],
    odps: [],
    poles: [],
    towers: [],
    houses,
    houseOfBuilding,
    housesNear,
    nodes,
    component,
    graph,
    cableGraph,
    site,
    roads: city.roads,
    counters: { odc: 0, odp: 0, pole: 0, tower: 0 },
  };
}

/**
 * Pindahkan data center ke lahan kosong terdekat dari `at` ({x,z}). Rumah dan graf jalan tidak
 * berubah. Pemanggil bertanggung jawab atas jaringan yang sudah dibangun (kosongkan lebih dulu).
 */
export function relocatePop(topology, at) {
  const pop = topology.pop;
  topology.site.removeObstacle(pop.id);
  const lot = topology.site.findLot(at.x, at.z, FOOTPRINT.pop, 900);
  const spot = lot ?? { x: at.x, z: at.z, rot: 0 };
  const near =
    topology.graph.nearest(spot.x, spot.z, (n) => topology.component.ids.has(n.id)) ??
    topology.graph.nearest(spot.x, spot.z);
  pop.x = spot.x;
  pop.z = spot.z;
  pop.rot = spot.rot ?? 0;
  pop.nodeId = near.id;
  topology.site.addObstacle(pop.id, pop.x, pop.z, FOOTPRINT.pop);
  return pop;
}

/**
 * Tempatkan titik klik di bahu jalan terdekat: tidak di atas aspal, tidak di
 * dalam gedung, tidak menumpuk lampu jalan atau objek jaringan lain.
 * Null kalau terlalu jauh dari jalan, di luar area layanan, atau penuh.
 */
export function snapToRoad(topology, x, z, kind = 'odp', ignore = null) {
  if (Math.hypot(x, z) > SERVICE_RADIUS + 150) return null;
  const spot = topology.site.roadsideSpot(x, z, {
    radius: FOOTPRINT[kind] ?? 1,
    margin: kind === 'pole' ? 0.5 : 0.6,
    maxSnap: SNAP_DISTANCE,
    ignore,
  });
  if (!spot) return null;
  const node = topology.graph.nearest(spot.x, spot.z, (n) => topology.component.ids.has(n.id));
  if (!node) return null;
  return { x: spot.x, z: spot.z, rot: spot.rot, side: spot.side, nodeId: node.id };
}

/**
 * Hitung ulang rumah mana masuk jangkauan ODP mana (ODP terdekat dalam radius).
 * Rumah yang sudah berlangganan tetap terkunci pada ODP-nya.
 */
export function recomputeCoverage(topology) {
  for (const odp of topology.odps) odp.houses = [];
  for (const house of topology.houses) {
    if (house.installed) {
      const owner = topology.nodes.get(house.odpId);
      if (owner) owner.houses.push(house);
      continue;
    }
    let best = null;
    let bestDist = ODP_RADIUS;
    for (const odp of topology.odps) {
      const d = Math.hypot(odp.x - house.x, odp.z - house.z);
      if (d <= bestDist) {
        bestDist = d;
        best = odp;
      }
    }
    house.odpId = best?.id ?? null;
    house.distance = best ? bestDist : Infinity;
    if (best) best.houses.push(house);
  }
}

/** Jumlah rumah (belum berlangganan) dalam radius drop dari titik mana pun. */
export function reachAt(topology, x, z) {
  return topology.housesNear(x, z, ODP_RADIUS).filter((h) => !h.installed).length;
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
