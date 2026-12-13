/**
 * Ketergantungan jaringan: satu feeder putus memadamkan semua di bawahnya.
 * Modul murni terhadap `game` (topologi + tiket) supaya bisa diuji langsung.
 *
 * Hidup/mati tidak disimpan sebagai flag di topologi; sumbernya tiket feeder
 * putus yang masih terbuka, jadi simpan/muat tetap konsisten.
 */

const CABLE_KIND = { feeder: 'feeder', distribusi: 'distribusi' };

/** Tiket feeder putus yang masih terbuka untuk sebuah ODC. */
export function openFeederCut(game, odcId) {
  return (
    game.tickets.find((t) => t.type === 'feeder' && t.state === 'open' && t.payload?.odcId === odcId) ??
    null
  );
}

/** Semua ODC yang mati: feeder-nya sendiri putus atau induknya mati. */
function odcAlive(game, odcId, seen) {
  if (seen.has(odcId)) return false;
  seen.add(odcId);
  const odc = game.topology.nodes.get(odcId);
  if (!odc || odc.kind !== 'odc' || !odc.fed || !odc.feeder) return false;
  if (openFeederCut(game, odc.id)) return false;
  const parent = odc.feeder.from;
  if (!parent || parent === 'POP') return true;
  const parentNode = game.topology.nodes.get(parent);
  if (!parentNode) return false;
  return parentNode.kind === 'odc' ? odcAlive(game, parentNode.id, seen) : true;
}

/**
 * Node melayani pelanggan sekarang? ODP butuh distribusi + ODC hidup di atasnya.
 * @param {object} game
 * @param {object|string} nodeOrId node topologi atau id-nya
 */
export function isLive(game, nodeOrId) {
  const node = typeof nodeOrId === 'string' ? game.topology.nodes.get(nodeOrId) : nodeOrId;
  if (!node) return false;
  if (node.kind === 'pop') return true;
  if (node.kind === 'odc') return odcAlive(game, node.id, new Set());
  if (!node.fed) return false;
  if (node.odcId) return odcAlive(game, node.odcId, new Set());
  return false;
}

/** ODP di bawah sebuah ODC (langsung atau lewat ODC cabang). */
export function affectedOdps(game, odcId) {
  const out = [];
  for (const odp of game.topology.odps) {
    if (!odp.odcId) continue;
    const seen = new Set();
    let cur = odp.odcId;
    while (cur && cur !== 'POP' && !seen.has(cur)) {
      if (cur === odcId) {
        out.push(odp);
        break;
      }
      seen.add(cur);
      cur = game.topology.nodes.get(cur)?.feeder?.from ?? null;
    }
  }
  return out;
}

/** Rumah berlangganan yang padam karena satu ODC mati. */
export function affectedHouses(game, odcId) {
  const odps = new Set(affectedOdps(game, odcId).map((o) => o.id));
  return game.topology.houses.filter((h) => h.installed && odps.has(h.odpId));
}

/**
 * ODC yang bisa dipotong feedernya: masih hidup, punya cabang ODP yang
 * melayani pelanggan, dan belum ada tiket feeder terbuka di sana.
 */
export function feederCutTargets(game) {
  return game.topology.odcs.filter((odc) => {
    if (!isLive(game, odc) || openFeederCut(game, odc.id)) return false;
    const odps = affectedOdps(game, odc.id);
    return odps.some((odp) => isLive(game, odp) && odp.used > 0);
  });
}

/** ODC terdekat di hulu sebuah ODP: target potong supaya ODP itu ikut padam. */
export function feederCutFor(game, odp) {
  const seen = new Set();
  let cur = odp?.odcId ?? null;
  let candidate = null;
  while (cur && cur !== 'POP' && !seen.has(cur)) {
    const odc = game.topology.nodes.get(cur);
    if (!odc) break;
    if (!openFeederCut(game, odc.id) && odc.feeder?.from) candidate = odc;
    seen.add(cur);
    cur = odc.feeder?.from ?? null;
  }
  return candidate;
}

/** Id node untuk alarm sebuah tiket NOC (ODP biasa atau ODC pada feeder putus). */
export function alarmNodeId(ticket) {
  return ticket?.payload?.odpId ?? ticket?.payload?.odcId ?? ticket?.targetId ?? null;
}

/** ODP yang padam karena tiket ini (feeder putus menjalar ke subtree). */
export function ticketOdps(game, ticket) {
  if (!ticket) return [];
  if (ticket.type === 'feeder') return affectedOdps(game, ticket.payload.odcId);
  const odp = game.topology.nodes.get(ticket.payload?.odpId);
  return odp ? [odp] : [];
}

/** ODP dengan pelanggan yang sedang tidak bisa dilayani. */
export function deadOdps(game) {
  return game.topology.odps.filter((odp) => odp.used > 0 && !isLive(game, odp));
}

/** Jumlah ODP terdampak sebuah tiket (dipakai hadiah dan balon). */
export function affectedOdpCount(game, ticket) {
  return ticketOdps(game, ticket).length;
}

export { CABLE_KIND };
