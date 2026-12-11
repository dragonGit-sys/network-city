import test from 'node:test';
import assert from 'node:assert/strict';
import { LabSession, cleanOutput } from '../server/lab/session.mjs';
import { MockDriver } from '../server/lab/mock-driver.mjs';

test('exec meneruskan perintah yang lolos guard', async () => {
  const driver = new MockDriver({ handler: () => 'name=ether1\r\nname=ether2\r\n' });
  const session = new LabSession({ driver });
  const res = await session.handle({ type: 'exec', command: '/interface print' });
  assert.equal(res.ok, true);
  assert.equal(res.output, 'name=ether1\nname=ether2');
  assert.deepEqual(driver.calls, ['/interface print']);
});

test('exec menolak perintah terblokir tanpa menyentuh driver', async () => {
  const driver = new MockDriver();
  const session = new LabSession({ driver });
  const res = await session.handle({ type: 'exec', command: '/system reset-configuration' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'blocked');
  assert.equal(driver.calls.length, 0);
});

test('CHR mati menghasilkan pesan unreachable', async () => {
  const session = new LabSession({ driver: new MockDriver({ ready: false }) });
  const res = await session.handle({ type: 'exec', command: '/interface print' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'unreachable');
  assert.match(res.message, /lab reset/);
});

test('status dan reset', async () => {
  const driver = new MockDriver();
  const session = new LabSession({ driver });
  assert.equal((await session.handle({ type: 'status' })).ready, true);
  assert.equal((await session.handle({ type: 'reset' })).ok, true);
  assert.equal(driver.resets, 1);
});

test('pesan tak dikenal ditolak', async () => {
  const res = await new LabSession({ driver: new MockDriver() }).handle({ type: 'nope' });
  assert.equal(res.ok, false);
});

test('cleanOutput membuang ANSI dan CR', () => {
  assert.equal(cleanOutput('\x1b[32mok\x1b[0m\r\n\r\n'), 'ok');
});
