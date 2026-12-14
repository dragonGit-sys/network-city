/**
 * Pekerjaan di lokasi setelah pemain turun dari van (POV Fase 2).
 *
 * Dua timer memakai waktu game (`game.elapsed`), jadi ikut jeda dan kecepatan:
 * - perbaikan: pemain menekan "Perbaiki sekarang", teknisi bekerja REPAIR_SECONDS;
 * - jaring pengaman: pemain meninggalkan lokasi tanpa memperbaiki, van menyelesaikan
 *   tiket sendiri setelah FALLBACK_SECONDS supaya tiket tidak menggantung.
 *
 * Modul ini hanya menghitung waktu dan melaporkan kejadian. Penyelesaian tiket
 * (`resolveNoc`), toast, dan van pulang dikerjakan pemanggil.
 */
export const REPAIR_SECONDS = 4;
export const FALLBACK_SECONDS = 10;

export function createSiteWork() {
  let repair = null; // { ticketId, doneAt }
  let fallback = null; // { ticketId, at }

  return {
    get repair() {
      return repair;
    },
    get fallback() {
      return fallback;
    },

    /** Mulai perbaikan; menolak bila sudah ada perbaikan yang berjalan. */
    startRepair(ticketId, now) {
      if (repair) return false;
      repair = { ticketId, doneAt: now + REPAIR_SECONDS };
      fallback = null;
      return true;
    },

    /** Pasang jaring pengaman untuk tiket di lokasi (tidak menimpa yang sudah ada). */
    armFallback(ticketId, now) {
      if (repair || fallback) return false;
      fallback = { ticketId, at: now + FALLBACK_SECONDS };
      return true;
    },

    /** Pemain kembali ke lokasi/menekan perbaiki: jaring pengaman tidak perlu. */
    disarmFallback() {
      fallback = null;
    },

    /** Detik tersisa perbaikan untuk tiket ini (0 bila tidak ada). */
    repairLeft(ticketId, now) {
      return repair && repair.ticketId === ticketId ? Math.max(0, repair.doneAt - now) : 0;
    },

    /** Detik tersisa jaring pengaman, atau null bila tidak aktif. */
    fallbackLeft(now) {
      return fallback ? Math.max(0, fallback.at - now) : null;
    },

    /** Tiket ditutup lewat jalur lain: hapus timer miliknya. */
    cancel(ticketId) {
      let changed = false;
      if (repair?.ticketId === ticketId) {
        repair = null;
        changed = true;
      }
      if (fallback?.ticketId === ticketId) {
        fallback = null;
        changed = true;
      }
      return changed;
    },

    clear() {
      repair = null;
      fallback = null;
    },

    /**
     * Majukan timer. `isOpen(ticketId)` memberi tahu apakah tiket masih terbuka.
     * @returns {Array<{type:'repair-done'|'repair-lost'|'fallback-done'|'fallback-lost', ticketId:string}>}
     */
    tick(now, isOpen) {
      const events = [];
      if (repair) {
        const { ticketId, doneAt } = repair;
        if (!isOpen(ticketId)) {
          repair = null;
          events.push({ type: 'repair-lost', ticketId });
        } else if (now >= doneAt) {
          repair = null;
          events.push({ type: 'repair-done', ticketId });
        }
      }
      if (fallback) {
        const { ticketId, at } = fallback;
        if (!isOpen(ticketId)) {
          fallback = null;
          events.push({ type: 'fallback-lost', ticketId });
        } else if (now >= at) {
          fallback = null;
          events.push({ type: 'fallback-done', ticketId });
        }
      }
      return events;
    },
  };
}

/**
 * Tiket NOC/feeder yang bisa dinaiki. Tiket yang diserahkan ke kru dan tiket
 * latihan tutorial dikerjakan sistem, jadi pemain tidak ikut van-nya.
 */
export function rideableTicket(ticket) {
  if (!ticket || ticket.state !== 'open') return false;
  if (ticket.type !== 'noc' && ticket.type !== 'feeder') return false;
  if (!ticket.payload?.dispatched) return false;
  if (ticket.payload.delegate || ticket.practice) return false;
  return true;
}

/**
 * Van hanya satu. Mengembalikan id tiket lain yang sedang dilayani van (di jalan
 * atau parkir di lokasi), atau null bila van bebas untuk `ticketId`.
 * @param {{state:string, hold?:boolean}} van
 */
export function vanBusyWith(van, vanTicketId, ticketId, isOpen) {
  if (!van || !vanTicketId || vanTicketId === ticketId) return null;
  if (!isOpen(vanTicketId)) return null;
  const working = van.state === 'driving' ? !van.returning : van.state === 'arrived' && van.hold;
  return working ? vanTicketId : null;
}

/** Teks ETA untuk HUD saat menumpang: "Menuju ODP-03 · 0:42". */
export function rideStatusText(targetId, etaSeconds) {
  const total = Math.max(0, Math.ceil(Number(etaSeconds) || 0));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `Menuju ${targetId} · ${m}:${s}`;
}
