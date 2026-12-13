/**
 * Status antrean tiket yang bisa dikecilkan (desktop). Murni supaya bisa dites:
 * keputusan buka/tutup, penyimpanan pilihan, dan pemicu buka otomatis.
 */

export const QUEUE_MIN_KEY = 'jw.queueMin';
export const MINIMIZE_MIN_WIDTH = 901;

/** Di ponsel antrean sudah berupa sheet, jadi tombol kecilkan hanya untuk desktop. */
export const canMinimize = (width) => Number(width) >= MINIMIZE_MIN_WIDTH;

/** Tipe tiket yang layak membuka antrean sendiri saat masuk. */
export const AUTO_OPEN_TYPES = ['noc', 'soc'];

export function hasAutoOpenTicket(tickets = []) {
  return tickets.some((t) => t && t.state === 'open' && AUTO_OPEN_TYPES.includes(t.type));
}

/** Antrean harus terbuka lagi bila sedang dikecilkan dan tiket penting baru masuk. */
export function shouldAutoOpen(minimized, tickets = []) {
  return Boolean(minimized) && hasAutoOpenTicket(tickets);
}

export function loadMinimized(read) {
  try {
    return read?.(QUEUE_MIN_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMinimized(write, minimized) {
  try {
    write?.(QUEUE_MIN_KEY, minimized ? '1' : '0');
  } catch {
    /* penyimpanan penuh atau dimatikan: pilihan cukup berlaku sesi ini */
  }
}
