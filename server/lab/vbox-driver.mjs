import { spawn } from 'node:child_process';
import { createSshConnection } from './ssh.mjs';
import { resetPlan } from './vbox.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Jalankan VBoxManage dan selesai saat prosesnya keluar (event `exit`), bukan saat
 * pipe stdout tertutup. VBoxManage bisa menyalakan VBoxSVC, yang mewarisi pipe itu
 * dan tetap hidup selama VM berjalan; menunggu `close` membuat reset menggantung.
 */
export function runVBox(cmd, args, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`VBoxManage ${args[0]} tidak selesai dalam ${Math.round(timeoutMs / 1000)} detik.`));
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      child.stdout.destroy();
      child.stderr.destroy();
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim().split('\n').pop() || `VBoxManage keluar dengan kode ${code}`));
    });
  });
}

/**
 * Driver lab: Mikrotik CHR di VirtualBox, perintah lewat SSH.
 *
 * Satu koneksi SSH dipakai bersama untuk semua perintah (channel exec baru per
 * perintah). RouterOS memperlambat lalu menolak login yang datang beruntun
 * ("All configured authentication methods failed"), jadi membuka koneksi baru
 * untuk tiap perintah tidak bisa dipakai.
 */
export class VirtualBoxDriver {
  /**
   * @param {ReturnType<import('./config.mjs').loadLabConfig>} config
   * @param {{run?:Function, connection?:{exec:Function, close:Function}}} [deps] bisa diganti pada tes
   */
  constructor(config, { run = runVBox, connection = createSshConnection(config), log = () => {} } = {}) {
    this.config = config;
    this.run = run;
    this.log = log;
    this.connection = connection;
    this.resetting = false;
    this.retryDelayMs = 1000;
  }

  async ready() {
    return !this.resetting && (await this.probe());
  }

  async probe() {
    try {
      await this.connection.exec('/system identity print', 4000);
      return true;
    } catch {
      this.connection.close();
      return false;
    }
  }

  async exec(command) {
    if (this.resetting) {
      throw Object.assign(new Error('Lab sedang direset, tunggu sebentar.'), { code: 'busy' });
    }
    // Koneksi putus (mis. CHR baru dipulihkan): sambung ulang, maksimal dua kali.
    let last = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.connection.exec(command);
      } catch (err) {
        last = err;
        this.connection.close();
        if (/waktu habis menunggu/i.test(err.message)) break; // perintah macet: jangan diulang
        await sleep(this.retryDelayMs * (attempt + 1));
      }
    }
    throw Object.assign(new Error(last.message), { code: 'unreachable', detail: last.message });
  }

  /** Pulihkan snapshot baseline lalu tunggu SSH siap. */
  async reset() {
    if (this.resetting) throw Object.assign(new Error('Reset sedang berjalan.'), { code: 'busy' });
    this.resetting = true;
    this.connection.close();
    try {
      const { vm, snapshot, vboxManage } = this.config;
      const steps = resetPlan(vm, snapshot);
      const t0 = Date.now();
      for (let i = 0; i < steps.length; i += 1) {
        try {
          await this.run(vboxManage, steps[i]);
          this.log(`reset: ${steps[i][0]} ok (${Date.now() - t0} ms)`);
        } catch (err) {
          this.log(`reset: ${steps[i][0]} gagal: ${err.message}`);
          if (i !== 0) throw Object.assign(new Error(`VBoxManage gagal: ${err.message}`), { code: 'vbox' });
        }
      }
      const deadline = Date.now() + this.config.readyTimeoutMs;
      while (Date.now() < deadline) {
        if (await this.probe()) {
          this.log(`reset: CHR siap (${Date.now() - t0} ms)`);
          return;
        }
        await sleep(1500);
      }
      throw Object.assign(new Error('CHR tidak siap setelah reset.'), { code: 'unreachable' });
    } finally {
      this.resetting = false;
    }
  }

  close() {
    this.connection.close();
  }
}
