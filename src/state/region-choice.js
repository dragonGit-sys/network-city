import { REGIONS, DEFAULT_REGION, sanitizeRegion } from './regions.js';
import { relocatePop } from './topology.js';
import { resetTopology } from './save.js';
import { releaseAllCrew } from './crew.js';

/** Boleh memilih wilayah: shift berjalan, kampanye, belum pernah memilih. */
export function canChooseRegion(game) {
  return game.status === 'playing' && !game.regionLocked && game.mode !== 'challenge';
}

/**
 * Pilih wilayah data center. Pusat Kota memakai jaringan yang sudah ada (jaringan tutorial) tanpa
 * bonus. Wilayah lain membongkar semua yang sudah dibangun tanpa pengembalian dana, memindahkan
 * data center, lalu memberi bonus kas. Event `region` memuat node, tiang, dan rumah yang dibongkar
 * supaya tampilan 3D ikut dibersihkan.
 * @returns {{ok:boolean, reason?:string, bonus?:number, reset?:boolean}}
 */
export function chooseRegion(game, id) {
  if (!canChooseRegion(game)) return { ok: false, reason: 'Wilayah sudah dipilih.' };
  if (!Object.hasOwn(REGIONS, id)) return { ok: false, reason: 'Wilayah tidak dikenal.' };
  const region = REGIONS[sanitizeRegion(id)];
  const t = game.topology;
  let removed = { nodes: [], poles: [], houses: [] };
  const reset = region.id !== DEFAULT_REGION;

  if (reset) {
    removed = {
      nodes: [...t.odcs, ...t.odps],
      poles: [...t.poles],
      houses: t.houses.filter((h) => h.installed),
    };
    resetTopology(t);
    game.works = [];
    game.builds = [];
    releaseAllCrew(game);
    game.cableEdits = {};
    game.routeCache = new Map();
    game.subscribers = 0;
    game.billing.plans = {};
    game.billing.pending = null;
    game.network = { firstOdcReady: false };
    game.tickets = game.tickets.filter((tk) => tk.state !== 'open' || (tk.type !== 'rtnet' && tk.type !== 'noc'));
    game.activeId = null;
    relocatePop(t, region.at);
    game.money += region.bonus;
    game.today.income += region.bonus;
  }

  game.region = region.id;
  game.regionLocked = true;
  game.outbox.push({ type: 'region', id: region.id, bonus: reset ? region.bonus : 0, reset, removed });
  return { ok: true, bonus: reset ? region.bonus : 0, reset };
}
