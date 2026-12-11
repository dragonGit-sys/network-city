import test from 'node:test';
import assert from 'node:assert/strict';
import { levelMap, levelResultView, starGlyphs, progressLine } from '../src/ui/level-view.js';
import { createProgress, recordLevelResult } from '../src/state/campaign.js';
import { LEVELS } from '../src/state/levels.js';

test('starGlyphs menampilkan bintang terisi dan kosong', () => {
  assert.equal(starGlyphs(2), '★★☆');
  assert.equal(starGlyphs(0), '☆☆☆');
  assert.equal(starGlyphs(3), '★★★');
});

test('levelMap: level terkunci, terbuka, dan selesai', () => {
  const p = createProgress();
  let map = levelMap(p);
  assert.equal(map.length, 5);
  assert.equal(map[0].state, 'terbuka');
  assert.equal(map[1].state, 'terkunci');
  recordLevelResult(p, 1, 2);
  map = levelMap(p);
  assert.equal(map[0].state, 'selesai');
  assert.equal(map[0].stars, 2);
  assert.equal(map[1].state, 'terbuka');
  assert.equal(map[2].locked, true);
  assert.equal(progressLine(p), '2/15 bintang');
});

test('levelResultView: menang → lanjut, gagal → ulangi, level 5 → selesai', () => {
  const p = createProgress();
  const won = levelResultView({ level: 1, status: 'won', stars: 2, subscribers: 9, sla: 90, money: 15_000_000 }, p);
  assert.equal(won.action, 'next');
  assert.equal(won.nextName, LEVELS[1].name);
  assert.equal(won.stars, 2);
  assert.deepEqual(won.lines.map((l) => l.ok), [true, true, false]);
  assert.match(won.lede, /kas/i);

  const failed = levelResultView({ level: 2, status: 'failed', stars: 0, reason: 'Kas habis.', subscribers: 3, sla: 70, money: -1 }, p);
  assert.equal(failed.action, 'retry');
  assert.equal(failed.stars, 0);
  assert.equal(failed.lede, 'Kas habis.');
  assert.equal(failed.nextName, null);
  assert.equal(failed.won, false);

  const last = levelResultView({ level: 5, status: 'won', stars: 3, subscribers: 90, sla: 95, money: 60_000_000 }, p);
  assert.equal(last.action, 'finish');
  assert.match(last.lede, /Sempurna/);
  assert.equal(last.stats.find((s) => s.label === 'Pelanggan').value, '90/80');
});

import { campaignSummary, freeEndView, recordsLine } from '../src/ui/level-view.js';

test('campaignSummary: total bintang, bintang penuh, dan satu baris per level', () => {
  const p = createProgress();
  [3, 2, 3, 1, 3].forEach((s, i) => recordLevelResult(p, i + 1, s));
  const s = campaignSummary(p);
  assert.equal(s.total, 12);
  assert.equal(s.max, 15);
  assert.equal(s.perfect, false);
  assert.equal(s.lines.length, 5);
  assert.deepEqual(s.lines.map((l) => l.stars), [3, 2, 3, 1, 3]);
  recordLevelResult(p, 2, 3);
  recordLevelResult(p, 4, 3);
  assert.equal(campaignSummary(p).perfect, true);
});

test('freeEndView menandai rekor yang terpecahkan', () => {
  const records = { bestDay: 9, bestSubs: 100, bestMoney: 55_000_000 };
  const v = freeEndView({ day: 9, subscribers: 100, money: 12_000_000, reason: 'Kas habis.' }, records, ['day', 'subs']);
  assert.equal(v.title, 'Mode bebas berakhir di hari 9');
  assert.equal(v.newRecord, true);
  assert.deepEqual(v.stats.map((s) => s.record), [true, true, false]);
  assert.equal(v.stats[0].best, 'rekor 9');
  assert.equal(v.reason, 'Kas habis.');
  const none = freeEndView({ day: 3, subscribers: 5, money: 1 }, records, []);
  assert.equal(none.newRecord, false);
  assert.equal(none.reason, '');
});

test('recordsLine kosong bila belum ada rekor', () => {
  assert.equal(recordsLine(null), '');
  assert.equal(recordsLine({ bestDay: 0, bestSubs: 0, bestMoney: 0 }), '');
  assert.match(recordsLine({ bestDay: 8, bestSubs: 91, bestMoney: 45_000_000 }), /hari 8 · 91 pelanggan · kas Rp 45,0 jt/);
});
