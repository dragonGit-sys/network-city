/**
 * Logika lampu lalu lintas: pemilihan persimpangan, pengelompokan arah, siklus
 * hijau-kuning-merah, dan aturan berhenti di garis stop. Modul murni (tanpa
 * Three/DOM) supaya bisa dites dengan node --test.
 *
 * Dua fase bergantian: kelompok 0 (arah utama) dan kelompok 1 (silang).
 * Satu siklus: hijau → kuning → semua merah, lalu giliran kelompok seberang.
 */

export const GREEN = 11;
export const YELLOW = 2;
export const ALL_RED = 1;
/** Satu siklus penuh dua fase (detik waktu simulasi). */
export const PERIOD = 2 * (GREEN + YELLOW + ALL_RED);

/** Persimpangan butuh minimal ini ruas jalan kendaraan, dan dua ruas yang cukup lebar. */
const MIN_APPROACHES = 3;
const MIN_MAIN_WIDTH = 5;
/** Ruas lebih pendek dari ini tidak diberi garis stop (kendaraan masih di dalam simpang sebelumnya). */
const MIN_EDGE_FOR_STOP = 9;
/** Dua lampu tidak boleh lebih dekat dari ini. */
const MIN_SIGNAL_GAP = 32;

/** 'green' | 'yellow' | 'red' untuk satu kelompok pada waktu t (sudah termasuk offset simpang). */
export function lightState(t, group) {
  let p = ((t % PERIOD) + PERIOD) % PERIOD;
  if (group === 1) p = (p + PERIOD / 2) % PERIOD;
  if (p < GREEN) return 'green';
  if (p < GREEN + YELLOW) return 'yellow';
  return 'red';
}

export function signalStates(sig, t) {
  return [lightState(t + sig.offset, 0), lightState(t + sig.offset, 1)];
}

/** Hash id simpang → offset siklus [0, PERIOD) supaya lampu tidak serempak. */
function offsetOf(id) {
  let h = Math.imul(id + 1, 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return ((h >>> 0) / 4294967296) * PERIOD;
}

/**
 * Pilih simpang bersinyal dari jaringan lajur.
 * @param {Array<{id:number,x:number,z:number,edges:number[]}>} nodes
 * @param {Array<{a:number,b:number,len:number,w:number,drive:boolean}>} edges
 * @returns {Array} [{ id, x, z, offset, approaches, byEdge:Map<edgeIndex, approach> }]
 */
export function findSignalNodes(nodes, edges, { limit = 400 } = {}) {
  const candidates = [];
  for (const node of nodes) {
    const list = [];
    for (const index of node.edges) {
      const edge = edges[index];
      if (!edge.drive) continue;
      const otherId = edge.a === node.id ? edge.b : edge.a;
      const other = nodes[otherId];
      const dx = other.x - node.x;
      const dz = other.z - node.z;
      const len = Math.hypot(dx, dz) || 1;
      list.push({ edge: index, w: edge.w, len: edge.len, out: { x: dx / len, z: dz / len } });
    }
    if (list.length < MIN_APPROACHES) continue;
    if (list.filter((a) => a.w >= MIN_MAIN_WIDTH).length < 2) continue;
    candidates.push({ node, list });
  }

  // Simpang dengan jalan terlebar didahulukan; yang terlalu berdekatan dilewati.
  candidates.sort((p, q) => Math.max(...q.list.map((a) => a.w)) - Math.max(...p.list.map((a) => a.w)));
  const accepted = [];
  for (const c of candidates) {
    if (accepted.length >= limit) break;
    if (accepted.some((s) => Math.hypot(s.x - c.node.x, s.z - c.node.z) < MIN_SIGNAL_GAP)) continue;

    const widest = c.list.reduce((best, a) => (a.w > best.w ? a : best), c.list[0]);
    const maxW = widest.w;
    const stop = Math.max(5, maxW / 2 + 2.5);
    const approaches = c.list.map((a) => {
      const parallel = Math.abs(a.out.x * widest.out.x + a.out.z * widest.out.z) >= 0.6;
      return {
        ...a,
        group: parallel ? 0 : 1,
        stop,
        // Ruas pendek: lampu tetap dipasang tapi kendaraan tidak diberhentikan di ruas itu.
        active: a.len >= MIN_EDGE_FOR_STOP + stop,
      };
    });
    // Perlu dua fase yang nyata; kalau semua searah (mis. Y-junction), pakai fase 1 untuk cabang.
    if (!approaches.some((a) => a.group === 1)) {
      const branch = approaches.reduce((best, a) => (a.w < best.w ? a : best), approaches[0]);
      branch.group = 1;
    }
    const byEdge = new Map();
    for (const a of approaches) if (a.active) byEdge.set(a.edge, a);
    accepted.push({
      id: c.node.id,
      x: c.node.x,
      z: c.node.z,
      offset: offsetOf(c.node.id),
      stop,
      approaches,
      byEdge,
      states: ['green', 'red'],
    });
  }
  return accepted;
}

/**
 * Posisi baru kendaraan di ruas menuju simpang bersinyal.
 * @param {number} s posisi sekarang dari awal ruas (m)
 * @param {number} move jarak yang ingin ditempuh frame ini (m)
 * @param {number} edgeLen panjang ruas
 * @param {number} stop jarak garis stop dari simpang
 * @param {number} q tambahan antre (m) supaya mobil tidak menumpuk satu titik
 * @param {'green'|'yellow'|'red'} state
 */
export function advanceWithSignal(s, move, edgeLen, stop, q, state) {
  const line = Math.max(0, edgeLen - stop - Math.min(q, Math.max(0, edgeLen - stop) * 0.5));
  // Sudah melewati garis stop: lanjut, jangan berhenti di tengah simpang.
  if (s > line + 0.05) return s + move;
  if (state === 'green') return s + move;
  // Kuning: kalau terlalu dekat untuk mengerem, lewati.
  if (state === 'yellow' && line - s < 3) return s + move;
  return Math.min(s + move, line);
}
