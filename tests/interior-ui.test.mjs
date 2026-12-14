import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, stepListHtml, stepCardHtml, boardHtml, resultHtml, errorMessage } from '../src/interior/ui.js';
import { createLabSession, scoreRun } from '../src/state/lab-session.js';
import { SPLICE_STEPS, FIELD_CASES } from '../src/state/fiberlab.js';

test('esc menetralkan HTML', () => {
  assert.equal(esc('<img src=x onerror="a()">&\''), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
  assert.equal(esc(null), '');
  assert.equal(esc(42), '42');
});

test('daftar tahap: delapan butir, satu "now", yang selesai bertanda centang', () => {
  const s = createLabSession();
  let html = stepListHtml(s.state);
  assert.equal((html.match(/<li/g) ?? []).length, 8);
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1);
  assert.match(html, /<li class="now" aria-current="step">/);
  assert.equal((html.match(/class="done"/g) ?? []).length, 0);

  s.interact('rak'); // tahap 1 langsung selesai
  html = stepListHtml(s.state);
  assert.equal((html.match(/class="done"/g) ?? []).length, 1);
  assert.match(html, /<svg/, 'penanda selesai memakai ikon proyek, bukan glyph mentah');
  assert.doesNotMatch(html, /✓|✔/);
  // Tahap 2 sekarang yang aktif.
  assert.match(html, /<li class="now"[^>]*><span class="int-no">2<\/span>/);
});

test('saat diagnosa belum dilakukan tidak ada tahap yang ditandai aktif', () => {
  const s = createLabSession();
  s.selectCase('odp-loss');
  assert.equal((stepListHtml(s.state).match(/aria-current/g) ?? []).length, 0);
});

test('kartu tahap menampilkan deskripsi, tip, dan alat di tangan', () => {
  const s = createLabSession();
  let html = stepCardHtml(s.state);
  assert.match(html, /Tahap 1: Siapkan kabel/);
  assert.match(html, /tangan kosong/);
  assert.match(html, /Core 1 Biru/);
  s.interact('rak');
  s.interact('strip'); // ambil stripper
  html = stepCardHtml(s.state);
  assert.match(html, /Tahap 2/);
  assert.match(html, /Di tangan: Stripper/);
  assert.match(html, new RegExp(SPLICE_STEPS[1].tip.slice(0, 20)));
});

test('kartu tahap untuk fase kasus: diagnosa, verifikasi, dan selesai', () => {
  const s = createLabSession();
  s.selectCase('mm-core');
  assert.match(stepCardHtml(s.state), /Diagnosa dulu/);
  assert.match(stepCardHtml(s.state), /Joint closure|MM 4-core/i);
  s.interact('opm');
  for (const step of SPLICE_STEPS) {
    s.interact(step.station);
    if (step.takeTool && step.takeTool !== 'kabel') s.interact(step.station);
    for (let i = 0; i < 400; i += 1) s.tick(0.1);
  }
  assert.match(stepCardHtml(s.state), /Verifikasi/);
});

test('papan kasus: tiga kasus + latihan bebas, kasus terpilih bertanda', () => {
  const html = boardHtml('odp-loss');
  assert.equal((html.match(/data-case="/g) ?? []).length, FIELD_CASES.length + 1);
  assert.match(html, /data-case="odp-loss" aria-pressed="true"/);
  assert.match(html, /data-case="drop-putus" aria-pressed="false"/);
  assert.match(html, /data-case="" aria-pressed="false"/);
  assert.match(boardHtml(null), /data-case="" aria-pressed="true"/);
  assert.match(html, /tidak memberi uang/);
});

test('hasil: kualitas, redaman, kesalahan, waktu, dan status verifikasi', () => {
  const clean = scoreRun(0, 75);
  let html = resultHtml(clean, null);
  assert.match(html, /data-quality="sempurna"/);
  assert.match(html, /0,020 dB/);
  assert.match(html, /1:15/);
  assert.doesNotMatch(html, /Belum diverifikasi/);

  const c = FIELD_CASES[0];
  assert.match(resultHtml(clean, c), /Belum diverifikasi/);
  assert.match(resultHtml({ ...clean, verified: true }, c), new RegExp(`Terverifikasi: ${c.goodReading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(resultHtml(scoreRun(4, 130), null), /data-quality="cukup"/);
  assert.match(resultHtml(scoreRun(4, 130), null), /2:10/);
});

test('hasil: teks dari data tidak bisa menyisipkan HTML', () => {
  const evil = { title: '<script>x()</script>', goodReading: '"><img src=x>' };
  const html = resultHtml({ ...scoreRun(0, 10), verified: true }, evil);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;script&gt;/);
});

test('pesan kesalahan menyebut stasiun yang benar dan diam saat sibuk', () => {
  assert.match(errorMessage('wrong-station', { expected: 'splicer' }), /Fusion splicer/);
  assert.match(errorMessage('diagnose-first'), /OPM/);
  assert.match(errorMessage('no-case'), /papan kasus/i);
  assert.equal(errorMessage('busy'), '');
  assert.ok(errorMessage('apa-saja'));
});
