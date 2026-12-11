/** Klien WebSocket ke backend lab lokal (`npm run lab`). */

export function labUrl(loc = globalThis.location) {
  const scheme = loc?.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${loc?.host ?? 'localhost:3000'}/lab`;
}

const TIMEOUTS = { reset: 150_000, 'scenario.start': 150_000, 'scenario.submit': 30_000 };

export class LabClient {
  /**
   * @param {{url?:string, WebSocketImpl?:typeof WebSocket}} [options]
   */
  constructor({ url, WebSocketImpl = globalThis.WebSocket } = {}) {
    this.url = url ?? labUrl();
    this.WebSocketImpl = WebSocketImpl;
    this.socket = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.connected = false;
  }

  /** Dipanggil dengan (connected:boolean) saat status koneksi berubah. */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setConnected(value) {
    if (this.connected === value) return;
    this.connected = value;
    for (const fn of this.listeners) fn(value);
  }

  connect() {
    if (this.socket && this.socket.readyState <= 1 && this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      let socket;
      try {
        socket = new this.WebSocketImpl(this.url);
      } catch (err) {
        reject(err);
        return;
      }
      this.socket = socket;
      socket.onopen = () => {
        this.setConnected(true);
        resolve();
      };
      socket.onerror = () => reject(new Error('Backend lab tidak bisa dihubungi. Jalankan `npm run lab`.'));
      socket.onclose = () => {
        this.setConnected(false);
        for (const { reject: rej, timer } of this.pending.values()) {
          clearTimeout(timer);
          rej(new Error('Koneksi ke backend lab terputus.'));
        }
        this.pending.clear();
        this.socket = null;
      };
      socket.onmessage = (event) => this.receive(event.data);
    });
    return this.opening;
  }

  receive(data) {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(msg.id);
    entry.resolve(msg);
  }

  /** Kirim pesan dan tunggu balasan. Menyambung otomatis bila perlu. */
  async request(type, payload = {}) {
    if (!this.socket || this.socket.readyState !== 1) await this.connect();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Backend lab tidak menjawab (waktu habis).'));
      }, TIMEOUTS[type] ?? 20_000);
      this.pending.set(id, { resolve, reject, timer });
      // Isi permintaan disebar dulu, baru `id` dan `type` amplop: payload boleh punya
      // field `id` sendiri (mis. id skenario) tanpa menimpa id permintaan.
      this.socket.send(JSON.stringify({ ...payload, id, type }));
    });
  }

  close() {
    this.socket?.close();
  }
}
