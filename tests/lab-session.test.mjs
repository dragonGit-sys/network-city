import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIBER_COLORS,
  fiberColorAt,
  SPLICE_STEPS,
  STEP_COUNT,
  STATION_NAMES,
  TOOL_NAMES,
  FIELD_CASES,
  caseById,
} from '../src/state/fiberlab.js';
import {
  createLabSession,
  scoreRun,
  recordLabResult,
  OPM_STATION,
  BOARD_STATION,
  MAX_STEP_DT,
} from '../src/state/lab-session.js';

// ---------------------------------------------------------------- data

test('data: 12 warna TIA-598 berurutan dan berulang tiap 12', () => {
  assert.equal(FIBER_COLORS.length, 12);
  FIBER_COLORS.forEach((c, i) => assert.equal(c.no, i + 1));
  assert.equal(fiberColorAt(1).id, 'Biru');
  assert.equal(fiberColorAt(12).id, 'Aqua');
  assert.equal(fiberColorAt(13).id, 'Biru');
  assert.equal(fiberColorAt(25).id, 'Biru');
  assert.equal(fiberColorAt(0).id, 'Aqua');
});

test('data: delapan tahap konsisten (nomor, stasiun, alat)', () => {
  assert.equal(STEP_COUNT, 8);
  SPLICE_STEPS.forEach((s, i) => {
    assert.equal(s.no, i + 1);
    assert.ok(STATION_NAMES[s.station], `stasiun ${s.station} punya nama`);
    for (const tool of [s.needTool, s.takeTool]) if (tool) assert.ok(TOOL_NAMES[tool], `alat ${tool} punya nama`);
    assert.ok(s.seconds > 0 && s.title && s.action && s.desc && s.tip);
  });
  assert.equal(SPLICE_STEPS[0].needTool, null, 'tahap 1 tidak butuh alat');
  assert.equal(SPLICE_STEPS[0].takeTool, 'kabel');
  assert.equal(new Set(SPLICE_STEPS.map((s) => s.station)).size, 8, 'tiap tahap punya stasiun sendiri');
  // Setelah kabel diambil, tahap lain selalu memegang kabel.
  for (const s of SPLICE_STEPS.slice(1)) assert.equal(s.needTool, 'kabel');
});

test('data: kasus lapangan lengkap', () => {
  assert.equal(FIELD_CASES.length, 3);
  for (const c of FIELD_CASES) {
    assert.ok(c.id && c.title && c.desc && c.diagnoseHint && c.badReading && c.goodReading);
    assert.equal(caseById(c.id), c);
  }
  assert.equal(caseById('tidak-ada'), null);
});

// ---------------------------------------------------------------- jalan lancar

/** Jalankan tahap sampai selesai: ambil alat (bila ada), lalu kerja. */
function doStep(session, no) {
  const step = SPLICE_STEPS[no - 1];
  const events = [];
  const first = session.interact(step.station);
  assert.equal(first.ok, true, `tahap ${no} bisa dimulai (${first.reason ?? ''})`);
  if (first.type === 'take') {
    const second = session.interact(step.station);
    assert.equal(second.type, 'work');
  }
  if (first.type !== 'take-finish') {
    for (let i = 0; i < 400 && session.state.working; i += 1) events.push(...session.tick(0.1));
  }
  return events;
}

function runAll(session) {
  const events = [];
  for (let no = 1; no <= 8; no += 1) events.push(...doStep(session, no));
  return events;
}

test('delapan tahap tanpa salah: selesai, kualitas sempurna, kejadian lengkap', () => {
  const s = createLabSession();
  const events = runAll(s);
  assert.equal(events.filter((e) => e.type === 'step').length, 7, 'tahap 1 selesai seketika, tanpa kejadian');
  const done = events.find((e) => e.type === 'complete');
  assert.ok(done, 'ada kejadian complete');
  assert.equal(done.result.quality, 'sempurna');
  assert.equal(done.result.errors, 0);
  assert.ok(done.result.lossDb <= 0.05, `redaman ${done.result.lossDb}`);
  const state = s.state;
  assert.equal(state.complete, true);
  assert.deepEqual(state.done, Array(8).fill(true));
  assert.equal(state.phase, 'selesai');
  assert.equal(state.held, null);
  assert.equal(state.target, null);
  // Durasi minimal = jumlah detik kerja (kabel diambil seketika).
  const minSeconds = SPLICE_STEPS.slice(1).reduce((a, b) => a + b.seconds, 0);
  assert.ok(done.result.seconds >= minSeconds - 0.2, `${done.result.seconds} ≥ ${minSeconds}`);
});

test('tahap 1 selesai seketika saat kabel diambil, tanpa fase kerja', () => {
  const s = createLabSession();
  const r = s.interact('rak');
  assert.equal(r.type, 'take-finish');
  assert.equal(s.state.stepIdx, 1);
  assert.equal(s.state.done[0], true);
  assert.equal(s.state.hasCable, true);
  assert.equal(s.state.working, null);
});

test('tahap 2-5: E pertama mengambil alat, E kedua bekerja; alat berganti', () => {
  const s = createLabSession();
  s.interact('rak');
  assert.equal(s.interact('strip').type, 'take');
  assert.equal(s.state.held, 'stripper');
  assert.equal(s.interact('strip').type, 'work');
  assert.equal(s.state.working.stepIdx, 1);
  for (let i = 0; i < 40; i += 1) s.tick(0.1);
  assert.equal(s.state.stepIdx, 2);
  assert.equal(s.interact('clean').type, 'take');
  assert.equal(s.state.held, 'wipe', 'alat di tangan diganti');
});

test('tahap 6-8 tanpa alat: E langsung bekerja', () => {
  const s = createLabSession();
  for (let no = 1; no <= 5; no += 1) doStep(s, no);
  const r = s.interact('splicer');
  assert.equal(r.type, 'work');
  assert.equal(r.seconds, SPLICE_STEPS[5].seconds);
});

// ---------------------------------------------------------------- kesalahan dan batas

test('stasiun salah menambah kesalahan dan tidak memajukan tahap', () => {
  const s = createLabSession();
  const r = s.interact('splicer');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'wrong-station');
  assert.equal(r.expected, 'rak');
  assert.equal(s.state.errors, 1);
  assert.equal(s.state.stepIdx, 0);
  assert.equal(s.state.started, true);
});

test('kualitas turun mengikuti kesalahan: 0 sempurna, ≤2 baik, lebih cukup', () => {
  assert.equal(scoreRun(0, 30).quality, 'sempurna');
  assert.equal(scoreRun(1, 30).quality, 'baik');
  assert.equal(scoreRun(2, 30).quality, 'baik');
  assert.equal(scoreRun(3, 30).quality, 'cukup');
  assert.equal(scoreRun(0, 30).lossDb, 0.02);
  assert.ok(scoreRun(1, 30).lossDb > scoreRun(0, 30).lossDb);
  assert.equal(scoreRun(99, 30).lossDb, 0.15, 'redaman dibatasi');
  assert.equal(scoreRun(-3, -5).errors, 0);
  assert.equal(scoreRun(Number.NaN, Number.NaN).quality, 'sempurna');

  const s = createLabSession();
  s.interact('heater');
  s.interact('tray');
  runAll(s);
  assert.equal(s.state.result.errors, 2);
  assert.equal(s.state.result.quality, 'baik');
});

test('sibuk bekerja: interaksi ditolak dan tidak dihitung salah', () => {
  const s = createLabSession();
  s.interact('rak');
  s.interact('strip');
  s.interact('strip');
  const before = s.state.errors;
  const r = s.interact('splicer');
  assert.deepEqual([r.ok, r.reason], [false, 'busy']);
  assert.equal(s.state.errors, before);
  assert.equal(s.interact('board').ok, false, 'papan juga tidak bisa dibuka saat bekerja');
});

test('tick: jeda besar dibatasi, nilai aneh diabaikan', () => {
  const s = createLabSession();
  s.interact('rak');
  s.interact('strip');
  s.interact('strip');
  assert.deepEqual(s.tick(Number.NaN), []);
  assert.deepEqual(s.tick(-1), []);
  assert.deepEqual(s.tick(0), []);
  s.tick(999); // tab tertidur: hanya MAX_STEP_DT yang dihitung
  assert.ok(Math.abs(s.state.working.elapsed - MAX_STEP_DT) < 1e-9);
  assert.ok(s.state.progress > 0 && s.state.progress < 1);
});

test('stasiun tak dikenal dan setelah selesai', () => {
  const s = createLabSession();
  assert.equal(s.interact('dapur').reason, 'unknown-station');
  runAll(s);
  assert.equal(s.interact('rak').reason, 'finished');
});

test('reset memulai ulang tanpa mengubah kasus', () => {
  const s = createLabSession();
  s.selectCase('odp-loss');
  s.interact(OPM_STATION);
  s.reset();
  const st = s.state;
  assert.equal(st.caseId, 'odp-loss');
  assert.equal(st.phase, 'diagnose');
  assert.equal(st.stepIdx, 0);
  assert.equal(st.errors, 0);
});

// ---------------------------------------------------------------- kasus lapangan

test('kasus: diagnosa dulu, lalu splice, lalu verifikasi', () => {
  const s = createLabSession();
  assert.equal(s.interact(OPM_STATION).reason, 'no-case', 'tanpa kasus tidak ada yang diukur');

  const c = s.selectCase('drop-putus');
  assert.equal(c.id, 'drop-putus');
  assert.equal(s.state.phase, 'diagnose');
  assert.equal(s.state.target, OPM_STATION);

  // Splice sebelum diagnosa ditolak, tetapi bukan kesalahan.
  assert.equal(s.interact('rak').reason, 'diagnose-first');
  assert.equal(s.state.errors, 0);
  assert.equal(s.state.started, false);

  const m = s.interact(OPM_STATION);
  assert.equal(m.type, 'measure');
  assert.equal(m.reading, c.badReading);
  assert.match(m.reading, /PUTUS/);
  assert.equal(s.state.phase, 'repair');
  assert.equal(s.interact(OPM_STATION).reason, 'repair-first');
  assert.equal(s.state.target, 'rak');

  runAll(s);
  assert.equal(s.state.phase, 'verify', 'sesudah splice, tinggal verifikasi');
  assert.equal(s.state.target, OPM_STATION);

  const v = s.interact(OPM_STATION);
  assert.equal(v.type, 'verify');
  assert.equal(v.reading, c.goodReading);
  assert.match(v.reading, /✓/);
  assert.equal(v.result.verified, true);
  assert.equal(s.state.phase, 'selesai');
  assert.equal(s.interact(OPM_STATION).reason, 'nothing-to-measure');
});

test('memilih kasus: ditolak saat bekerja, id salah, dan clearCase', () => {
  const s = createLabSession();
  assert.equal(s.selectCase('bukan-kasus'), null);
  s.selectCase('mm-core');
  s.interact(OPM_STATION);
  s.interact('rak');
  s.interact('strip');
  s.interact('strip');
  assert.equal(s.selectCase('odp-loss'), null, 'sedang bekerja');
  assert.equal(s.clearCase(), false);
  for (let i = 0; i < 40; i += 1) s.tick(0.1);
  assert.equal(s.clearCase(), true);
  assert.equal(s.state.caseId, null);
  assert.equal(s.state.phase, 'bebas');
});

test('papan kasus bisa dibuka kapan saja kecuali sedang bekerja', () => {
  const s = createLabSession();
  assert.equal(s.interact(BOARD_STATION).type, 'board');
  runAll(s);
  assert.equal(s.interact(BOARD_STATION).type, 'board');
});

// ---------------------------------------------------------------- petunjuk UI

test('target() menunjuk stasiun berikutnya', () => {
  const s = createLabSession();
  const seen = [s.state.target];
  for (let no = 1; no <= 8; no += 1) {
    doStep(s, no);
    seen.push(s.state.target);
  }
  assert.deepEqual(seen, ['rak', 'strip', 'clean', 'cleave', 'sleeve', 'splicer', 'heater', 'tray', null]);
});

test('prompt(): teks tombol E sesuai keadaan', () => {
  const s = createLabSession();
  assert.equal(s.prompt('rak').label, 'Ambil kabel dropcore');
  assert.equal(s.prompt('rak').enabled, true);
  assert.match(s.prompt('splicer').label, /bukan langkah ini/);
  assert.equal(s.prompt('dapur'), null);
  assert.equal(s.prompt(BOARD_STATION).label, 'Pilih kasus latihan');
  assert.equal(s.prompt(OPM_STATION).enabled, false);

  s.interact('rak');
  assert.equal(s.prompt('strip').label, 'Ambil stripper');
  s.interact('strip');
  assert.equal(s.prompt('strip').label, SPLICE_STEPS[1].action);
  s.interact('strip');
  assert.equal(s.prompt('strip'), null, 'tidak ada tombol saat bekerja');

  const k = createLabSession();
  k.selectCase('odp-loss');
  assert.equal(k.prompt(OPM_STATION).enabled, true);
  assert.equal(k.prompt('rak').enabled, false, 'diagnosa dulu');
});

// ---------------------------------------------------------------- statistik

test('recordLabResult: hitung sesi, sempurna, dan waktu terbaik', () => {
  const stats = {};
  recordLabResult(stats, { quality: 'baik', seconds: 40, errors: 1 });
  assert.deepEqual(stats, { labSessions: 1, labBestSeconds: 40 });
  recordLabResult(stats, { quality: 'sempurna', seconds: 35.46, errors: 0 });
  recordLabResult(stats, { quality: 'cukup', seconds: 80, errors: 5 });
  assert.equal(stats.labSessions, 3);
  assert.equal(stats.labPerfect, 1);
  assert.equal(stats.labBestSeconds, 35.5);
  assert.equal(recordLabResult(null, {}), null);
  assert.deepEqual(recordLabResult({}, null), {});
});

test('keadaan yang dibaca UI adalah salinan: mengubahnya tidak memengaruhi sesi', () => {
  const s = createLabSession();
  s.interact('rak');
  const view = s.state;
  view.done.fill(false);
  view.errors = 99;
  assert.equal(s.state.done[0], true);
  assert.equal(s.state.errors, 0);
});
