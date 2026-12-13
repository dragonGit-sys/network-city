import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.resolve('src/ui/styles.css'), 'utf8');
const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('*,', css.indexOf(':root {')));
const vars = {};
for (const m of rootBlock.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim();

function resolve(value, depth = 0) {
  if (!value) return null;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const ref = /var\(--([a-z0-9-]+)\)/.exec(value);
  if (ref && depth < 5) return resolve(vars[ref[1]], depth + 1);
  return null;
}

function luminance(hex) {
  const n = resolve(hex).slice(1);
  const channels = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const lin = channels.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['muted', 'surface-2'],
  ['muted-dim', 'surface-3'],
  ['text-soft', 'surface-2'],
  ['text-faint', 'surface-2'],
  ['live', 'surface'],
  ['warn', 'surface'],
  ['danger', 'surface'],
  ['accent-ink', 'live'],
  ['paper-ink', 'paper'],
  ['paper-muted', 'paper'],
  ['blueprint-ink', 'paper'],
  ['tut', 'surface-2'],
];

test('kontras teks AA (>= 4.5:1) untuk pasangan token yang dipakai', () => {
  for (const [fg, bg] of TEXT_PAIRS) {
    assert.ok(resolve(vars[fg]), `token --${fg} harus hex atau var ke hex`);
    assert.ok(resolve(vars[bg]), `token --${bg} harus hex atau var ke hex`);
    const ratio = contrast(vars[fg], vars[bg]);
    assert.ok(ratio >= 4.5, `--${fg} di --${bg} = ${ratio.toFixed(2)}:1, di bawah AA 4.5`);
  }
});

test('fokus keyboard dan reduced-motion punya aturan global', () => {
  assert.match(css, /:focus-visible\s*\{/, 'harus ada aturan :focus-visible');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'harus ada media reduced-motion');
});
