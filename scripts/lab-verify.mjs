// Uji skenario di CHR sungguhan: node scripts/lab-verify.mjs [id...]
// Tiap skenario: reset → submit (harus gagal) → jalankan solusi lewat guard → submit (harus lulus).
import { loadLabConfig } from '../server/lab/config.mjs';
import { VirtualBoxDriver } from '../server/lab/vbox-driver.mjs';
import { LabSession } from '../server/lab/session.mjs';
import { installScenarios } from '../server/lab/scenario-handlers.mjs';

/** Solusi contoh per skenario (perintah yang diketik pemain). */
export const SOLUTIONS = {
  'vlan-pelanggan': [
    '/interface bridge add name=bridge-pelanggan vlan-filtering=yes',
    '/interface bridge port add bridge=bridge-pelanggan interface=ether2 pvid=20',
    '/interface bridge vlan add bridge=bridge-pelanggan vlan-ids=20 tagged=bridge-pelanggan untagged=ether2',
    '/interface vlan add name=vlan20 vlan-id=20 interface=bridge-pelanggan',
    '/ip address add address=10.20.0.1/24 interface=vlan20',
  ],
  'pppoe-paket-20m': [
    '/ip pool add name=pool-pppoe ranges=10.30.0.10-10.30.0.200',
    '/ppp profile add name=paket-20m local-address=10.30.0.1 remote-address=pool-pppoe rate-limit=20M/20M',
    '/interface pppoe-server server add interface=ether3 service-name=ISP default-profile=paket-20m disabled=no',
    '/ppp secret add name=bu-sari password=rahasia service=pppoe profile=paket-20m',
  ],
  'firewall-blokir-penyerang': [
    '/ip firewall address-list add list=blokir address=203.0.113.50',
    '/ip firewall filter add chain=input action=drop src-address-list=blokir',
    '/ip firewall filter add chain=forward action=drop src-address-list=blokir place-before=0',
  ],
  'hardening-router': [
    '/ip service disable telnet,ftp,www,api',
    '/tool mac-server set allowed-interface-list=none',
    '/ip neighbor discovery-settings set discover-interface-list=none',
    '/ip dns set allow-remote-requests=no',
    '/ip ssh set strong-crypto=yes',
    '/user set teknisi address=192.168.56.0/24',
  ],
};

const config = loadLabConfig();
const session = installScenarios(new LabSession({ driver: new VirtualBoxDriver(config) }));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SOLUTIONS);
let failures = 0;

const show = (res) => res.results.map((r) => `   ${r.ok ? '✓' : '✗'} ${r.id}`).join('\n');

for (const id of ids) {
  const t0 = Date.now();
  const start = await session.handle({ type: 'scenario.start', scenarioId: id });
  if (!start.ok) {
    console.log(`${id}: gagal mulai: ${start.message}`);
    failures += 1;
    continue;
  }
  const before = await session.handle({ type: 'scenario.submit' });
  for (const command of SOLUTIONS[id]) {
    const res = await session.handle({ type: 'exec', command });
    const out = `${res.output ?? ''}${res.error ?? ''}`.trim();
    if (!res.ok || /failure|bad command|syntax error|expected/i.test(out)) {
      console.log(`   ! ${command}\n     → ${res.message ?? out}`);
    }
  }
  const after = await session.handle({ type: 'scenario.submit' });
  const ok = before.ok && !before.passed && after.ok && after.passed;
  if (!ok) failures += 1;
  console.log(
    `${ok ? 'OK  ' : 'GAGAL'} ${id} (${((Date.now() - t0) / 1000).toFixed(1)} dtk) · sebelum ${Math.round((before.fraction ?? 0) * 100)}% · sesudah ${Math.round((after.fraction ?? 0) * 100)}%`,
  );
  if (!before.ok) console.log(`   submit awal: ${before.message}`);
  if (!after.ok) console.log(`   submit akhir: ${after.message}${after.detail ? ` (${after.detail})` : ''}`);
  else if (!after.passed) console.log(show(after));
}

session.driver.close();
process.exitCode = failures ? 1 : 0;
