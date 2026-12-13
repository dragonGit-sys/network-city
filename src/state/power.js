/**
 * Tenaga listrik jaringan. Menara SUTET memberi daya ODC yang berdiri di dalam
 * radiusnya; ODC di luar radius menyalakan genset sendiri dan menagih biaya
 * bahan bakar tiap hari. Modul murni (tanpa Three/DOM) supaya bisa dites.
 *
 * Angka jarak dalam meter, uang dalam rupiah.
 */
import { rupiahShort } from '../util/format.js';

export const TOWER_COST = 1_800_000; // menara SUTET + pondasi + isolator
export const TOWER_SECONDS = 14; // waktu bangun satu menara
export const TOWER_RADIUS = 420; // jangkauan tenaga ke ODC
export const TOWER_SPAN_RADIUS = 120; // di dekat menara kabel udara tidak perlu tiang
export const GENSET_COST_PER_DAY = 350_000; // bahan bakar genset satu ODC per hari
export const TOWER_REFUND_RATE = 0.4;

/** Semua menara, rencana maupun yang sudah berdiri. */
export function towers(topology) {
  return topology?.towers ?? [];
}

export function builtTowers(topology) {
  return towers(topology).filter((t) => t.status === 'built');
}

/** Jarak menara terdekat ke sebuah titik, atau null bila belum ada menara berdiri. */
export function nearestTower(topology, x, z) {
  let best = null;
  for (const tower of builtTowers(topology)) {
    const d = Math.hypot(tower.x - x, tower.z - z);
    if (!best || d < best.d) best = { d, tower };
  }
  return best;
}

/** ODC di dalam radius menara menyala; selebihnya pakai genset. */
export function isPowered(topology, node) {
  if (!node) return false;
  return Boolean(nearestTower(topology, node.x, node.z)?.d <= TOWER_RADIUS);
}

/** Id ODC yang sudah berdiri dan menyala dari menara. */
export function poweredOdcs(game) {
  return new Set(
    (game?.topology?.odcs ?? [])
      .filter((odc) => odc.status === 'built' && isPowered(game.topology, odc))
      .map((odc) => odc.id),
  );
}

/** ODC berdiri yang belum mendapat daya menara (menagih genset). */
export function unpoweredOdcs(game) {
  const powered = poweredOdcs(game);
  return (game?.topology?.odcs ?? []).filter((odc) => odc.status === 'built' && !powered.has(odc.id));
}

/**
 * Biaya genset harian. Selama tutorial belum dihitung: pemain baru belum punya
 * jalan menyambung daya dan tidak boleh bangkrut karena itu.
 */
export function gensetDaily(game) {
  if (!game || game.tutorial?.active) return 0;
  return unpoweredOdcs(game).length * GENSET_COST_PER_DAY;
}

/** Ringkasan untuk panel Data Center dan pengingat advisor. */
export function powerSummary(game) {
  const list = builtTowers(game?.topology);
  const odcs = (game?.topology?.odcs ?? []).filter((odc) => odc.status === 'built');
  const powered = poweredOdcs(game);
  return {
    towers: list.length,
    planned: towers(game?.topology).filter((t) => t.status === 'plan').length,
    odcs: odcs.length,
    powered: odcs.filter((odc) => powered.has(odc.id)).length,
    unpowered: odcs.length - powered.size,
    radius: TOWER_RADIUS,
    genset: gensetDaily(game),
    gensetLabel: rupiahShort(gensetDaily(game)),
  };
}
