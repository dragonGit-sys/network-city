// Cek koneksi lab: node scripts/lab-check.mjs [--reset]
// --reset juga mengukur waktu pemulihan snapshot baseline.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadLabConfig } from '../server/lab/config.mjs';
import { sshExec } from '../server/lab/ssh.mjs';
import { resetPlan } from '../server/lab/vbox.mjs';

const run = promisify(execFile);
const config = loadLabConfig();

async function waitReady(deadline) {
  while (Date.now() < deadline) {
    try {
      return await sshExec(config, '/system resource print', 4000);
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error('CHR tidak siap sebelum batas waktu.');
}

try {
  if (process.argv.includes('--reset')) {
    const t0 = Date.now();
    for (const [i, args] of resetPlan(config.vm, config.snapshot).entries()) {
      try {
        await run(config.vboxManage, args);
      } catch (err) {
        if (i !== 0) throw err; // poweroff boleh gagal bila VM sudah mati
      }
    }
    await waitReady(Date.now() + config.readyTimeoutMs);
    console.log(`Reset snapshot "${config.snapshot}" selesai dalam ${((Date.now() - t0) / 1000).toFixed(1)} detik.`);
  }

  const t0 = Date.now();
  const { stdout } = await sshExec(config, '/system resource print');
  const ms = Date.now() - t0;
  const field = (name) => new RegExp(`${name}:\\s*(.+)`).exec(stdout)?.[1]?.trim() ?? '?';
  console.log(`CHR ${config.host} terhubung dalam ${ms} ms`);
  console.log(`  RouterOS : ${field('version')}`);
  console.log(`  Board    : ${field('board-name')}`);
  console.log(`  Uptime   : ${field('uptime')}`);
} catch (err) {
  console.error(`Gagal terhubung ke lab: ${err.message}`);
  console.error('Lihat docs/LAB.md untuk langkah setup. Variabel: LAB_HOST, LAB_USER, LAB_PASS, LAB_VM, LAB_SNAPSHOT.');
  process.exitCode = 1;
}
