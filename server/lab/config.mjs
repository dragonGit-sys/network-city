import { existsSync } from 'node:fs';

const WINDOWS_VBOX = 'C:\\Program Files\\Oracle\\VirtualBox\\VBoxManage.exe';

/** Konfigurasi lab dari variabel lingkungan; semua punya nilai bawaan lokal. */
export function loadLabConfig(env = process.env) {
  return {
    host: env.LAB_HOST || '192.168.56.10',
    port: Number(env.LAB_PORT) || 22,
    username: env.LAB_USER || 'lab',
    password: env.LAB_PASS || 'lab',
    vm: env.LAB_VM || 'network-city-chr',
    snapshot: env.LAB_SNAPSHOT || 'baseline',
    vboxManage: env.VBOXMANAGE || (existsSync(WINDOWS_VBOX) ? WINDOWS_VBOX : 'VBoxManage'),
    wsPort: Number(env.LAB_WS_PORT) || 8787,
    readyTimeoutMs: Number(env.LAB_READY_TIMEOUT) || 90_000,
    execTimeoutMs: Number(env.LAB_EXEC_TIMEOUT) || 10_000,
  };
}
