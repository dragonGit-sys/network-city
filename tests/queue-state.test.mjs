import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canMinimize,
  hasAutoOpenTicket,
  shouldAutoOpen,
  loadMinimized,
  saveMinimized,
  QUEUE_MIN_KEY,
} from '../src/ui/queue-state.js';

test('kecilkan antrean hanya di desktop', () => {
  assert.equal(canMinimize(390), false);
  assert.equal(canMinimize(900), false);
  assert.equal(canMinimize(901), true);
  assert.equal(canMinimize(1440), true);
});

test('hanya tiket NOC/SOC yang membuka antrean sendiri', () => {
  const rt = { type: 'rtnet', state: 'open' };
  const noc = { type: 'noc', state: 'open' };
  const soc = { type: 'soc', state: 'open' };
  const done = { type: 'noc', state: 'resolved' };
  assert.equal(hasAutoOpenTicket([rt]), false);
  assert.equal(hasAutoOpenTicket([rt, noc]), true);
  assert.equal(hasAutoOpenTicket([soc]), true);
  assert.equal(hasAutoOpenTicket([done]), false);
  assert.equal(hasAutoOpenTicket([]), false);
});

test('buka otomatis hanya bila sedang dikecilkan', () => {
  const noc = { id: 'T-1', type: 'noc', state: 'open' };
  assert.equal(shouldAutoOpen(true, [noc]), true);
  assert.equal(shouldAutoOpen(false, [noc]), false);
  assert.equal(shouldAutoOpen(true, [{ id: 'T-2', type: 'rtnet', state: 'open' }]), false);
  // Tiket NOC yang sudah ada saat dikecilkan tidak membuka antrean lagi.
  assert.equal(shouldAutoOpen(true, [noc], new Set(['T-1'])), false);
  assert.equal(shouldAutoOpen(true, [noc, { id: 'T-3', type: 'soc', state: 'open' }], new Set(['T-1'])), true);
});

test('pilihan kecilkan dibaca dan ditulis dengan aman', () => {
  const store = new Map();
  saveMinimized((k, v) => store.set(k, v), true);
  assert.equal(store.get(QUEUE_MIN_KEY), '1');
  assert.equal(loadMinimized((k) => store.get(k)), true);
  saveMinimized((k, v) => store.set(k, v), false);
  assert.equal(loadMinimized((k) => store.get(k)), false);
});

test('penyimpanan rusak tidak melempar', () => {
  assert.equal(loadMinimized(() => { throw new Error('blocked'); }), false);
  assert.doesNotThrow(() => saveMinimized(() => { throw new Error('blocked'); }, true));
  assert.equal(loadMinimized(undefined), false);
});
