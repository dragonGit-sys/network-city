/**
 * Balon status di atas rumah (dan di area tiket penting). Modul murni: hanya
 * memutuskan balon apa yang tampil di mana; houseBubbles.js yang menggambarnya.
 *
 *  wifi-wait   amber   rumah minta pasang, belum terjangkau tiang ODP yang siap
 *  wifi-ready  teal    rumah minta pasang, tiang ODP sudah siap ditarik drop
 *  wifi-no     abu     rumah di area tiket yang belum mau berlangganan (bisa dibujuk)
 *  offline     merah   pelanggan offline karena gangguan NOC (baru putus)
 *  upset       jingga  gangguan dibiarkan, pelanggan kesal (wajah datar)
 *  angry       merah   dibiarkan lebih lama, pelanggan marah; saat tiket gagal sebagian berhenti langganan
 *  customer    hijau   pelanggan aktif (kecil, hanya tampil saat kamera dekat)
 *  advisor     wajah   tiket penting di area itu (Bu Rina) atau alarm di ODP (Pak Antok)
 *
 * Rumah biasa tanpa tiket tidak diberi balon supaya peta tidak ramai.
 */

import { wishOf } from './citizens.js';

export const BUBBLE = {
  WAIT: 'wifi-wait',
  READY: 'wifi-ready',
  OFFLINE: 'offline',
  CUSTOMER: 'customer',
  ADVISOR: 'advisor',
  /** Rumah di area tiket yang belum mau berlangganan (bisa dibujuk). */
  DECLINE: 'wifi-no',
  /** Pelanggan yang keluhannya dibiarkan: kesal (tahap 1) lalu marah (tahap 2). Tahap 3 = berhenti langganan. */
  UPSET: 'upset',
  ANGRY: 'angry',
};

/** Bagian tenggat tiket NOC yang terlewat sebelum pelanggan kesal, lalu marah. */
export const UPSET_AT = 0.35;
export const ANGRY_AT = 0.7;

/**
 * Tahap keluhan pelanggan di ODP yang sedang alarm: 0 baru putus, 1 kesal, 2 marah. Murni dari umur
 * tiket (tanpa state tambahan), jadi ikut benar setelah simpan/muat.
 */
export function complaintLevel(game, ticket) {
  // Redaman kritis membuat pelanggan lebih cepat kesal; link mati total paling cepat.
  const tier = ticket.payload?.tier ?? 'sehat';
  const hurry = tier === 'mati' ? 0.5 : tier === 'kritis' ? 0.6 : tier === 'tipis' ? 0.85 : 1;
  const span = Math.max(1, (ticket.deadline - ticket.createdAt) * hurry);
  const ratio = (game.elapsed - ticket.createdAt) / span;
  return ratio >= ANGRY_AT ? 2 : ratio >= UPSET_AT ? 1 : 0;
}

/** ODP yang sedang beralarm untuk sebuah tiket: satu ODP, atau subtree feeder putus. */
export function alarmOdps(ticket) {
  if (ticket.type === 'feeder') return ticket.payload?.odpIds ?? [];
  return ticket.payload?.odpId ? [ticket.payload.odpId] : [];
}


/** Tiket pasang yang tenggatnya tinggal segini dianggap penting. */
export const URGENT_SECONDS = 60;
/** Pelanggan (centang) hanya digambar bila kamera lebih dekat dari ini. */
export const CUSTOMER_NEAR = 450;

/** Urutan prioritas bila jumlah balon melebihi batas. */
const PRIORITY = {
  [BUBBLE.ANGRY]: 0,
  [BUBBLE.UPSET]: 0,
  [BUBBLE.OFFLINE]: 0,
  [BUBBLE.ADVISOR]: 1,
  [BUBBLE.READY]: 2,
  [BUBBLE.WAIT]: 3,
  [BUBBLE.DECLINE]: 4,
  [BUBBLE.CUSTOMER]: 5,
};

const roofY = (house) => Math.max(3, house.height) + 1.5;

/** ODP siap melayani drop baru: berdiri, sudah dapat distribusi, masih ada port. */
function odpReady(node) {
  return Boolean(node && node.status === 'built' && node.fed && node.used < node.ports);
}

/**
 * @param {object} game
 * @param {{max?:number}} [opts] batas jumlah balon (prioritas tertinggi dipertahankan)
 * @returns {Array<{key:string, kind:string, x:number, z:number, y:number, houseId?:string, ticketId?:string, who?:string, mood?:string}>}
 */
export function bubbleKinds(game, { max = 240 } = {}) {
  const t = game.topology;
  const out = [];
  const open = game.tickets.filter((x) => x.state === 'open');
  // ODP beralarm -> tahap keluhan (0 putus, 1 kesal, 2 marah); alarm tertua menentukan.
  const alarmed = new Map();
  for (const x of open) {
    if (x.type !== 'noc' && x.type !== 'feeder') continue;
    for (const odpId of alarmOdps(x)) {
      alarmed.set(odpId, Math.max(alarmed.get(odpId) ?? 0, complaintLevel(game, x)));
    }
  }

  // Rumah yang diminta tiket pasang terbuka (satu rumah hanya sekali).
  const seen = new Set();
  for (const ticket of open) {
    if (ticket.type !== 'rtnet') continue;
    for (const id of ticket.payload.houseIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const house = game.housesById.get(id);
      if (!house || house.installed) continue;
      const odp = house.odpId ? t.nodes.get(house.odpId) : null;
      const wants = wishOf(ticket, id).wants;
      out.push({
        key: `h:${id}`,
        kind: !wants ? BUBBLE.DECLINE : odpReady(odp) ? BUBBLE.READY : BUBBLE.WAIT,
        houseId: id,
        ticketId: ticket.id,
        x: house.x,
        z: house.z,
        y: roofY(house),
      });
    }
  }

  // Pelanggan: offline bila ODP-nya sedang alarm, selain itu centang.
  for (const house of t.houses) {
    if (!house.installed) continue;
    out.push({
      key: `h:${house.id}`,
      kind: alarmed.has(house.odpId) ? [BUBBLE.OFFLINE, BUBBLE.UPSET, BUBBLE.ANGRY][alarmed.get(house.odpId)] : BUBBLE.CUSTOMER,
      houseId: house.id,
      x: house.x,
      z: house.z,
      y: roofY(house),
    });
  }

  // Wajah tokoh: tiket pasang yang hampir lewat tenggat, dan alarm NOC di ODP.
  for (const ticket of open) {
    if (ticket.type === 'rtnet' && ticket.deadline - game.elapsed < URGENT_SECONDS) {
      out.push({
        key: `a:${ticket.id}`,
        kind: BUBBLE.ADVISOR,
        who: 'rina',
        mood: 'khawatir',
        ticketId: ticket.id,
        x: ticket.payload.cx,
        z: ticket.payload.cz,
        y: 16,
      });
    } else if (ticket.type === 'noc' || ticket.type === 'feeder') {
      const node =
        ticket.type === 'feeder' ? t.nodes.get(ticket.payload.odcId) : t.nodes.get(ticket.payload.odpId);
      if (!node) continue;
      const storm = game.weather?.kind === 'badai' || game.weather?.kind === 'hujan';
      out.push({
        key: `a:${ticket.id}`,
        kind: BUBBLE.ADVISOR,
        who: 'antok',
        mood: (storm || ticket.type === 'feeder') && ticket.payload.symptom === 'los' ? 'marah' : 'sedih',
        ticketId: ticket.id,
        x: node.x,
        z: node.z,
        y: 14,
      });
    }
  }

  if (out.length <= max) return out;
  // Stabil terhadap urutan asal untuk prioritas yang sama.
  return out
    .map((b, i) => ({ b, i }))
    .sort((p, q) => PRIORITY[p.b.kind] - PRIORITY[q.b.kind] || p.i - q.i)
    .slice(0, max)
    .map((p) => p.b);
}
