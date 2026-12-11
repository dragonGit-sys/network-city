import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTerse, matchRow, matchValue, runChecks } from '../server/lab/checker.mjs';
import { loadScenarios, validateScenario } from '../server/lab/scenarios.mjs';
import { installScenarios } from '../server/lab/scenario-handlers.mjs';
import { LabSession } from '../server/lab/session.mjs';
import { MockDriver } from '../server/lab/mock-driver.mjs';
import { formatSubmit } from '../src/lab/scenario-commands.js';
import { VLAN_OK } from './lab-fixtures.mjs';

/** Keadaan CHR palsu: peta perintah print → keluaran terse. */
function fakeChr(state) {
  return new MockDriver({ handler: (cmd) => state[cmd] ?? '' });
}


test('parseTerse membaca flag, indeks, dan nilai bertanda kutip', () => {
  const rows = parseTerse('Flags: X - disabled\n0 X name=a comment="dua kata" vlan-id=20\n1 name=b');
  assert.equal(rows.length, 2);
  assert.equal(rows[0]._flags, 'X');
  assert.equal(rows[0].comment, 'dua kata');
  assert.equal(rows[1]._flags, '');
  assert.equal(rows[1].name, 'b');
});

test('matchValue: sama, daftar, has, re, angka', () => {
  assert.equal(matchValue('YES', 'yes'), true);
  assert.equal(matchValue('b', ['a', 'b']), true);
  assert.equal(matchValue('ether2,ether3', { has: 'ether3' }), true);
  assert.equal(matchValue('ether2', { has: 'ether3' }), false);
  assert.equal(matchValue('20M/20M', { re: '^20M' }), true);
  assert.equal(matchValue('30', { gte: 20, lte: 40 }), true);
  assert.equal(matchValue('abc', { gte: 1 }), false);
});

test('matchRow: $enabled menolak baris disabled', () => {
  const [row] = parseTerse('0 X address=10.0.0.1/24');
  assert.equal(matchRow(row, { address: '10.0.0.1/24' }), true);
  assert.equal(matchRow(row, { address: '10.0.0.1/24', $enabled: true }), false);
});

test('check "before" memeriksa urutan aturan', async () => {
  const driver = new MockDriver({
    handler: () => '0 chain=forward action=accept src-address=10.0.0.5\n1 chain=forward action=drop',
  });
  const base = { command: '/ip firewall filter print terse', label: 'x' };
  const ok = await runChecks(driver, [
    { ...base, id: 'a', type: 'before', first: { action: 'accept' }, second: { action: 'drop' } },
  ]);
  const bad = await runChecks(driver, [
    { ...base, id: 'b', type: 'before', first: { action: 'drop' }, second: { action: 'accept' } },
  ]);
  assert.equal(ok.passed, true);
  assert.equal(bad.passed, false);
});

test('semua skenario di folder valid dan id unik', () => {
  const all = loadScenarios();
  assert.ok(all.size >= 1);
  assert.ok(all.has('vlan-pelanggan'));
});

test('validateScenario menolak skema salah', () => {
  const good = structuredClone(loadScenarios().get('vlan-pelanggan'));
  assert.doesNotThrow(() => validateScenario(good));
  assert.throws(() => validateScenario({ ...good, id: 'Bad ID' }), /id/);
  assert.throws(() => validateScenario({ ...good, checks: [] }), /pemeriksaan/);
  assert.throws(() => validateScenario({ ...good, checks: [{ ...good.checks[0], command: '/ip address add address=1.1.1.1' }] }), /print/);
  assert.throws(() => validateScenario({ ...good, baseline: ['ip address print'] }), /baseline/);
});

test('vlan-pelanggan: konfigurasi benar lulus, kosong gagal, sebagian parsial', async () => {
  const scenario = loadScenarios().get('vlan-pelanggan');
  const full = await runChecks(fakeChr(VLAN_OK), scenario.checks);
  assert.equal(full.passed, true);
  assert.equal(full.fraction, 1);

  const empty = await runChecks(fakeChr({}), scenario.checks);
  assert.equal(empty.passed, false);
  assert.equal(empty.fraction, 0);

  const partial = await runChecks(fakeChr({ ...VLAN_OK, '/ip address print terse': '' }), scenario.checks);
  assert.equal(partial.passed, false);
  assert.equal(partial.fraction, 0.8);
  assert.equal(partial.results.find((r) => r.id === 'gateway').ok, false);
});

test('sesi: start mereset lab, submit menilai, hint bertahap', async () => {
  const driver = fakeChr(VLAN_OK);
  const session = installScenarios(new LabSession({ driver }));

  const before = await session.handle({ type: 'scenario.submit' });
  assert.equal(before.ok, false);

  const list = await session.handle({ type: 'scenario.list' });
  assert.ok(list.scenarios.some((s) => s.id === 'vlan-pelanggan'));
  assert.ok(list.scenarios.length >= 4);
  assert.equal(list.scenarios[0].checks, undefined);

  const start = await session.handle({ type: 'scenario.start', scenarioId: 'vlan-pelanggan' });
  assert.equal(start.ok, true);
  assert.equal(driver.resets, 1);
  assert.equal((await session.handle({ type: 'scenario.start', scenarioId: 'nope' })).ok, false);

  const hint = await session.handle({ type: 'scenario.hint' });
  assert.equal(hint.hintsUsed, 1);

  const result = await session.handle({ type: 'scenario.submit' });
  assert.equal(result.passed, true);
  assert.equal(result.attempts, 1);
  assert.equal(result.hintsUsed, 1);
});

test('formatSubmit menandai ✓ dan ✗', () => {
  const lines = formatSubmit({
    passed: false,
    fraction: 0.5,
    results: [{ label: 'A', ok: true }, { label: 'B', ok: false, hint: 'cek B' }],
  });
  assert.match(lines[1].text, /✓ A/);
  assert.match(lines[2].text, /✗ B/);
  assert.equal(lines[3].text.trim(), 'cek B');
});

test('parseTerse: komentar ;;; di baris sendiri atau satu baris', () => {
  const separate = parseTerse(' 0    ;;; allow-forward\n      chain=forward action=accept\n 1 X  chain=input action=drop');
  assert.equal(separate.length, 2);
  assert.equal(separate[0].comment, 'allow-forward');
  assert.equal(separate[0]._index, '0');
  assert.equal(separate[1]._flags, 'X');

  const inline = parseTerse('0 ;;; allow forward chain=forward action=accept');
  assert.equal(inline[0].comment, 'allow forward');
  assert.equal(inline[0].chain, 'forward');
});

const PPPOE_OK = {
  '/ip pool print terse': '0 name=pool-pppoe ranges=10.30.0.10-10.30.0.200',
  '/ppp profile print terse': '2 name=paket-20m local-address=10.30.0.1 remote-address=pool-pppoe rate-limit=20M/20M only-one=default',
  '/interface pppoe-server server print terse': '0 service-name=ISP interface=ether3 default-profile=paket-20m max-sessions=unlimited',
  '/ppp secret print terse': '0 name=bu-sari service=pppoe caller-id="" password=rahasia profile=paket-20m',
};

const FIREWALL_OK = {
  '/ip firewall address-list print terse': '0 list=blokir address=203.0.113.50 creation-time=jan/01/2026',
  '/ip firewall filter print terse': [
    '0 chain=input action=drop src-address-list=blokir',
    '1 chain=forward action=drop src-address-list=blokir',
    '2 ;;; allow-forward',
    '    chain=forward action=accept',
  ].join('\n'),
};

const HARDEN_OK = {
  '/ip service print terse': ['0 X name=telnet port=23', '1 X name=ftp port=21', '2 name=ssh port=22', '3 X name=www port=80', '4 X name=api port=8728'].join('\n'),
  // Menu pengaturan tunggal tidak menerima `terse`: keluarannya "kunci: nilai" (RouterOS 7.23).
  '/tool mac-server print': '  allowed-interface-list: none',
  '/ip neighbor discovery-settings print': '  discover-interface-list: none\n                 protocol: cdp,lldp,mndp',
  '/ip dns print': '                servers:\n  allow-remote-requests: no',
  '/ip ssh print': [
    '                           ciphers: auto',
    '                forwarding-enabled: no',
    '           password-authentication: yes-if-no-key',
    '                     strong-crypto: yes',
  ].join('\n'),
  '/user print terse': ['0 name=lab group=full', '1 name=teknisi group=read address=192.168.56.0/24'].join('\n'),
};

async function grade(id, state) {
  return runChecks(fakeChr(state), loadScenarios().get(id).checks);
}

test('pppoe-paket-20m: benar lulus, tanpa rate-limit gagal di profil', async () => {
  assert.equal((await grade('pppoe-paket-20m', PPPOE_OK)).passed, true);
  const wrong = await grade('pppoe-paket-20m', {
    ...PPPOE_OK,
    '/ppp profile print terse': '2 name=paket-20m local-address=10.30.0.1 remote-address=pool-pppoe rate-limit=10M/10M',
    '/interface pppoe-server server print terse': '0 X interface=ether3 default-profile=paket-20m',
  });
  assert.equal(wrong.passed, false);
  assert.deepEqual(wrong.results.filter((r) => !r.ok).map((r) => r.id), ['profile', 'server']);
});

test('firewall-blokir-penyerang: urutan aturan menentukan', async () => {
  assert.equal((await grade('firewall-blokir-penyerang', FIREWALL_OK)).passed, true);
  const late = await grade('firewall-blokir-penyerang', {
    ...FIREWALL_OK,
    '/ip firewall filter print terse': [
      '0 ;;; allow-forward',
      '    chain=forward action=accept',
      '1 chain=input action=drop src-address-list=blokir',
      '2 chain=forward action=drop src-address-list=blokir',
    ].join('\n'),
  });
  assert.equal(late.passed, false);
  assert.deepEqual(late.results.filter((r) => !r.ok).map((r) => r.id), ['order']);
});

test('hardening-router: satu service masih aktif membuat gagal', async () => {
  assert.equal((await grade('hardening-router', HARDEN_OK)).passed, true);
  const leaky = await grade('hardening-router', {
    ...HARDEN_OK,
    '/ip service print terse': ['0 X name=telnet', '1 name=ftp', '2 name=ssh', '3 X name=www', '4 X name=api'].join('\n'),
  });
  assert.equal(leaky.passed, false);
  assert.equal(leaky.results.find((r) => r.id === 'services').ok, false);
  assert.equal(leaky.fraction, 5 / 6);
});

test('perintah solusi tiap skenario lolos guard', async () => {
  const { checkCommand } = await import('../server/lab/guard.mjs');
  const solutions = [
    '/interface bridge add name=bridge-pelanggan vlan-filtering=yes',
    '/interface bridge port add bridge=bridge-pelanggan interface=ether2 pvid=20',
    '/interface bridge vlan add bridge=bridge-pelanggan vlan-ids=20 tagged=bridge-pelanggan untagged=ether2',
    '/interface vlan add name=vlan20 vlan-id=20 interface=bridge-pelanggan',
    '/ip address add address=10.20.0.1/24 interface=vlan20',
    '/ip pool add name=pool-pppoe ranges=10.30.0.10-10.30.0.200',
    '/ppp profile add name=paket-20m local-address=10.30.0.1 remote-address=pool-pppoe rate-limit=20M/20M',
    '/interface pppoe-server server add interface=ether3 service-name=ISP default-profile=paket-20m',
    '/ppp secret add name=bu-sari password=rahasia service=pppoe profile=paket-20m',
    '/ip firewall address-list add list=blokir address=203.0.113.50',
    '/ip firewall filter add chain=input action=drop src-address-list=blokir',
    '/ip firewall filter add chain=forward action=drop src-address-list=blokir place-before=0',
    '/ip service disable telnet,ftp,www,api',
    '/tool mac-server set allowed-interface-list=none',
    '/ip neighbor discovery-settings set discover-interface-list=none',
    '/ip dns set allow-remote-requests=no',
    '/ip ssh set strong-crypto=yes',
    '/user set teknisi address=192.168.56.0/24',
  ];
  for (const cmd of solutions) assert.equal(checkCommand(cmd).ok, true, `guard menolak solusi: ${cmd}`);
});

test('format asli RouterOS 7.23: flag terpisah, baris dinamis, komentar tanpa kutip', async () => {
  const { parseTerse, parseSettings, parseOutput } = await import('../server/lab/checker.mjs');
  // Potongan keluaran nyata dari CHR 7.23.7.
  const services = parseTerse([
    ' 0     name=ftp port=21 proto=tcp address= vrf=main max-sessions=20',
    ' 2 D c name=ssh port=22 proto=tcp local=192.168.56.10 remote=192.168.56.1:64679',
    ' 7  X  name=www-ssl port=443 proto=tcp address= certificate=none',
  ].join('\n'));
  assert.equal(services[0]._flags, '');
  assert.equal(services[1]._flags, 'Dc');
  assert.equal(services[2]._flags, 'X');
  assert.equal(services[2].name, 'www-ssl');

  const users = parseTerse('0 E comment=system default user name=admin group=full address=');
  assert.equal(users[0].name, 'admin');
  assert.equal(users[0].group, 'full');

  const ssh = parseSettings('    ciphers: auto         \r\n  strong-crypto: no           \r\n\r\n');
  assert.equal(ssh[0]['strong-crypto'], 'no');
  assert.deepEqual(parseSettings(''), []);
  assert.equal(parseOutput('/ip ssh print', 'strong-crypto: yes')[0]['strong-crypto'], 'yes');
  assert.equal(parseOutput('/ip address print terse', '0 address=1.2.3.4/24')[0].address, '1.2.3.4/24');
});

test('balasan skenario tidak memakai `id` (itu id amplop permintaan WebSocket)', async () => {
  const session = installScenarios(new LabSession({ driver: fakeChr(VLAN_OK) }));
  await session.handle({ type: 'scenario.start', scenarioId: 'vlan-pelanggan' });
  const hint = await session.handle({ type: 'scenario.hint' });
  const submit = await session.handle({ type: 'scenario.submit' });
  for (const res of [hint, submit]) {
    assert.equal(res.id, undefined);
    assert.equal(res.scenarioId, 'vlan-pelanggan');
  }
});
