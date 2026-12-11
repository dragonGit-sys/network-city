import test from 'node:test';
import assert from 'node:assert/strict';
import { powerOffArgs, restoreArgs, startArgs, resetPlan, parseVmState } from '../server/lab/vbox.mjs';

test('argumen VBoxManage dibangun dengan benar', () => {
  assert.deepEqual(powerOffArgs('chr'), ['controlvm', 'chr', 'poweroff']);
  assert.deepEqual(restoreArgs('chr', 'baseline'), ['snapshot', 'chr', 'restore', 'baseline']);
  assert.deepEqual(startArgs('chr'), ['startvm', 'chr', '--type', 'headless']);
  assert.equal(resetPlan('chr', 'baseline').length, 3);
});

test('nama VM berbahaya ditolak', () => {
  assert.throws(() => powerOffArgs('chr; calc'));
  assert.throws(() => restoreArgs('chr', '$(x)'));
  assert.throws(() => startArgs(''));
});

test('parseVmState membaca status', () => {
  assert.equal(parseVmState('name="x"\nVMState="running"\n'), 'running');
  assert.equal(parseVmState(''), 'unknown');
});
