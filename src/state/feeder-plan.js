/**
 * Pilihan titik sadapan feeder: tiang-tiang di sepanjang feeder sebuah ODC.
 * Modul murni; dipakai terminal (`sadap ODC-1`) dan panel ODC.
 */
import { feederLength, feederOffset, poleOfSpot, tapPoint } from './build.js';

/** Sampai `limit` titik sadap, dipilih merata di sepanjang feeder. */
export function tapOptions(game, odcId, { limit = 6 } = {}) {
  const odc = game.topology.nodes.get(odcId);
  const spots = odc?.feeder?.poleSpots;
  if (!spots?.length || !odc.feeder.points?.length) return [];
  const step = Math.max(1, Math.ceil(spots.length / limit));
  const out = [];
  for (let i = 0; i < spots.length && out.length < limit; i += step) {
    const spot = spots[i];
    const pole = poleOfSpot(game, spot);
    out.push({
      poleId: pole?.id ?? spot.poleId ?? null,
      x: spot.x,
      z: spot.z,
      trunk: feederLength(game, odcId) - odc.feeder.meters + feederOffset(odc, spot),
      index: i,
    });
  }
  return out;
}

/** Titik sadap yang dipilih pemain (cek milik feeder ODC ini). */
export function tapChoice(game, odcId, poleId) {
  const spot = tapPoint(game, odcId, poleId);
  if (!spot) return null;
  const odc = game.topology.nodes.get(odcId);
  const pole = poleOfSpot(game, spot);
  return {
    poleId: pole?.id ?? spot.poleId ?? null,
    x: spot.x,
    z: spot.z,
    trunk: feederLength(game, odcId) - odc.feeder.meters + feederOffset(odc, spot),
  };
}
