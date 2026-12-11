import { checkCommand } from './guard.mjs';

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function cleanOutput(text) {
  return String(text ?? '').replace(ANSI, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

function failure(err) {
  const code = err?.code ?? 'error';
  const messages = {
    unreachable: 'CHR tidak merespons. Coba `lab reset`, atau cek VM di VirtualBox.',
    busy: 'Lab sedang direset, tunggu beberapa detik.',
    vbox: err?.message,
  };
  return {
    ok: false,
    code,
    message: messages[code] ?? err?.message ?? 'Terjadi kesalahan di lab.',
    ...(err?.detail ? { detail: err.detail } : {}),
  };
}

/**
 * Satu sesi lab (satu koneksi WebSocket). `sessionId` ada di protokol supaya nanti
 * bisa dipetakan ke satu VM per pengguna tanpa mengubah klien.
 */
export class LabSession {
  /**
   * @param {{driver:object, sessionId?:string}} options
   */
  constructor({ driver, sessionId = 'local' }) {
    this.driver = driver;
    this.sessionId = sessionId;
    this.handlers = new Map();
    this.state = {}; // ruang untuk fitur sesi (skenario aktif dll.)

    this.on('status', () => this.status());
    this.on('exec', (msg) => this.exec(msg.command));
    this.on('reset', () => this.reset());
  }

  /** Daftarkan handler pesan baru: (msg, session) => Promise<object>. */
  on(type, handler) {
    this.handlers.set(type, handler);
    return this;
  }

  async handle(msg) {
    const handler = this.handlers.get(msg?.type);
    if (!handler) return { ok: false, code: 'unknown', message: `Pesan "${msg?.type}" tidak dikenal.` };
    try {
      return await handler(msg, this);
    } catch (err) {
      return failure(err);
    }
  }

  async status() {
    const ready = await this.driver.ready();
    return { ok: true, ready, busy: Boolean(this.driver.resetting), sessionId: this.sessionId };
  }

  async exec(command) {
    const verdict = checkCommand(command);
    if (!verdict.ok) return { ok: false, code: 'blocked', message: verdict.reason };
    const { stdout, stderr, code } = await this.driver.exec(verdict.command);
    return {
      ok: true,
      command: verdict.command,
      output: cleanOutput(stdout),
      error: cleanOutput(stderr),
      exitCode: code,
    };
  }

  async reset() {
    this.state = {};
    await this.driver.reset();
    return { ok: true };
  }
}
