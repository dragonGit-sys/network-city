import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveInput, labPrompt } from '../src/lab/menu-path.js';
import { createLabShell } from '../src/lab/shell.js';
import { LabClient } from '../src/lab/client.js';

test('navigasi menu dan perintah relatif', () => {
  assert.deepEqual(resolveInput([], '/ip address'), { kind: 'nav', path: ['ip', 'address'] });
  assert.deepEqual(resolveInput(['ip'], 'address'), { kind: 'nav', path: ['ip', 'address'] });
  assert.deepEqual(resolveInput(['ip', 'address'], '..'), { kind: 'nav', path: ['ip'] });
  assert.deepEqual(resolveInput(['ip'], '/'), { kind: 'nav', path: [] });
  assert.deepEqual(resolveInput(['ip', 'address'], 'print'), { kind: 'exec', command: '/ip address print' });
  assert.deepEqual(resolveInput(['ip', 'address'], 'add address=10.0.0.1/24 interface=ether2'), {
    kind: 'exec',
    command: '/ip address add address=10.0.0.1/24 interface=ether2',
  });
  assert.deepEqual(resolveInput([], '/ip address print'), { kind: 'exec', command: '/ip address print' });
  assert.deepEqual(resolveInput([], '/ping 8.8.8.8'), { kind: 'exec', command: '/ping 8.8.8.8' });
  assert.deepEqual(resolveInput(['x'], '  '), { kind: 'empty' });
  // Perintah aksi tanpa argumen dikirim ke backend (dan ditolak guard), bukan jadi menu.
  assert.deepEqual(resolveInput([], '/system reset-configuration'), { kind: 'exec', command: '/system reset-configuration' });
  assert.deepEqual(resolveInput(['system'], 'reboot'), { kind: 'exec', command: '/system reboot' });
  assert.equal(labPrompt(['ip', 'address']), '[lab@CHR] /ip address>');
});

function fakeClient(replies) {
  const sent = [];
  return {
    sent,
    async request(type, payload) {
      sent.push({ type, ...payload });
      const reply = replies[type];
      return typeof reply === 'function' ? reply(payload) : reply;
    },
  };
}

test('shell: connect, navigasi, exec relatif, exit', async () => {
  const prompts = [];
  const client = fakeClient({
    status: { ok: true, ready: true, busy: false },
    exec: ({ command }) => ({ ok: true, output: `OK ${command}\nbaris2`, error: '' }),
  });
  const shell = createLabShell({ client, setPrompt: (p) => prompts.push(p) });

  assert.equal(shell.wants('help'), false);
  assert.equal(shell.wants('lab connect'), true);
  const connected = await shell.handle('lab connect');
  assert.equal(connected[0].tone, 'ok');
  assert.equal(shell.active, true);
  assert.equal(shell.wants('print'), true);
  assert.equal(shell.wants('clear'), false);

  await shell.handle('/ip address');
  assert.deepEqual(shell.path, ['ip', 'address']);
  const out = await shell.handle('print');
  assert.equal(client.sent.at(-1).command, '/ip address print');
  assert.deepEqual(out.map((l) => l.text), ['OK /ip address print', 'baris2']);

  await shell.handle('lab exit');
  assert.equal(shell.active, false);
  assert.equal(prompts.at(-1), 'noc@jw:~$');
});

test('shell: perintah diblokir tampil sebagai peringatan, error jaringan sebagai bad', async () => {
  const client = fakeClient({
    status: { ok: true, ready: true },
    exec: { ok: false, code: 'blocked', message: 'Menu tidak tersedia' },
  });
  const shell = createLabShell({ client });
  await shell.handle('lab connect');
  const out = await shell.handle('/user add name=x');
  assert.equal(out[0].tone, 'warn');

  const broken = createLabShell({ client: { request: async () => { throw new Error('Backend mati'); } } });
  const res = await broken.handle('lab connect');
  assert.equal(res[0].tone, 'bad');
  assert.equal(broken.active, false);
});

test('shell: perintah lab tambahan dan tidak dikenal', async () => {
  const shell = createLabShell({ client: fakeClient({}) });
  shell.commands.set('hint', async () => [{ text: 'petunjuk' }]);
  assert.equal((await shell.handle('lab hint'))[0].text, 'petunjuk');
  assert.equal((await shell.handle('lab zzz'))[0].tone, 'bad');
  assert.equal((await shell.handle('print'))[0].tone, 'warn');
});

test('LabClient mencocokkan balasan dengan id', async () => {
  class FakeSocket {
    constructor() {
      this.readyState = 0;
      queueMicrotask(() => { this.readyState = 1; this.onopen(); });
    }
    send(data) {
      const msg = JSON.parse(data);
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ id: msg.id, ok: true, echo: msg.type }) }));
    }
    close() { this.readyState = 3; this.onclose(); }
  }
  const client = new LabClient({ url: 'ws://x/lab', WebSocketImpl: FakeSocket });
  const changes = [];
  client.onChange((v) => changes.push(v));
  const [a, b] = await Promise.all([client.request('status'), client.request('exec', { command: '/x' })]);
  assert.equal(a.echo, 'status');
  assert.equal(b.echo, 'exec');
  client.close();
  assert.deepEqual(changes, [true, false]);
});

test('LabClient: field payload tidak menimpa id permintaan', async () => {
  const sent = [];
  class EchoSocket {
    constructor() {
      this.readyState = 0;
      queueMicrotask(() => { this.readyState = 1; this.onopen(); });
    }
    send(data) {
      const msg = JSON.parse(data);
      sent.push(msg);
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ ok: true, id: msg.id }) }));
    }
    close() { this.readyState = 3; this.onclose(); }
  }
  const client = new LabClient({ url: 'ws://x/lab', WebSocketImpl: EchoSocket });
  const res = await client.request('scenario.start', { id: 'bukan-id-permintaan', scenarioId: 'vlan-pelanggan' });
  assert.equal(res.ok, true, 'balasan cocok dengan permintaan');
  assert.equal(typeof sent[0].id, 'number');
  assert.equal(sent[0].type, 'scenario.start');
  assert.equal(sent[0].scenarioId, 'vlan-pelanggan');
  client.close();
});
