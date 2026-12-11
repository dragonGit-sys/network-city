// Menggambar ilustrasi sampul loading screen (gaya kotak game city-builder) sebagai SVG.
// Jalankan: node scripts/make-cover.mjs  ->  public/img/cover.svg
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, range, pick } from '../src/util/rng.js';

const W = 1600;
const H = 1000;
const HORIZON = 540;
// Proyeksi isometrik: satu petak = 88 x 44 px.
const A = 44;
const B = 22;
const OX = 800;
const OY = 160;
const PH = 58; // tinggi tiang

const rng = mulberry32(20261208);
const f = (n) => String(Math.round(n * 10) / 10);
const P = (i, j, z = 0) => [OX + (i - j) * A, OY + (i + j) * B - z];
const pts = (list) => list.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
const poly = (list, fill, extra = '') => `<polygon points="${pts(list)}" fill="${fill}"${extra}/>`;
const line = ([x1, y1], [x2, y2], stroke, w, extra = '') =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${w}"${extra}/>`;
const circle = ([x, y], r, fill, extra = '') => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"${extra}/>`;

function rgb(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const x = rgb(a);
  const y = rgb(b);
  return `#${x.map((v, k) => Math.round(v + (y[k] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- tata kota
const isRoadI = (i) => (((i - 2) % 6) + 6) % 6 === 0;
const isRoadJ = (j) => (((j - 2) % 5) + 5) % 5 === 0;
const isRoad = (i, j) => isRoadI(i) || isRoadJ(j);
const inDc = (i, j) => i >= 9 && i <= 13 && j >= 13 && j <= 16;
const inPark = (i, j) => i >= 15 && i <= 19 && j >= 18 && j <= 21;
const BTS_TILE = [17, 4];

function onScreen(i, j, margin = 0) {
  const [x, y] = P(i, j);
  return y > HORIZON + margin && y < H + 80 && x > -120 && x < W + 120;
}

const ground = [];
const objects = []; // { k, svg } diurutkan dari belakang ke depan
const add = (k, svg) => objects.push({ k, svg });

// ---------------------------------------------------------------- tanah & jalan
const YARD = ['#1b2f2c', '#1e3430', '#22302f', '#1c2a2d'];
for (let i = -8; i <= 36; i += 1) {
  for (let j = -8; j <= 36; j += 1) {
    if (!onScreen(i + 0.5, j + 0.5, -40)) continue;
    let color = pick(rng, YARD);
    if (isRoad(i, j)) color = '#10171c';
    else if (inDc(i, j)) color = '#1d2a33';
    else if (inPark(i, j)) color = rng() < 0.5 ? '#1c3b2e' : '#1f4031';
    ground.push(poly([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], color, ` stroke="${color}" stroke-width=".7"`));
  }
}
// Marka jalan putus-putus dan bahu jalan.
for (let r = -4; r <= 34; r += 1) {
  if (isRoadI(r)) {
    ground.push(line(P(r + 0.5, -8), P(r + 0.5, 36), '#e9c46a', 1.3, ' stroke-dasharray="10 12" opacity=".45"'));
    ground.push(line(P(r, -8), P(r, 36), '#2c3b41', 1.2));
    ground.push(line(P(r + 1, -8), P(r + 1, 36), '#2c3b41', 1.2));
  }
  if (isRoadJ(r)) {
    ground.push(line(P(-8, r + 0.5), P(36, r + 0.5), '#e9c46a', 1.3, ' stroke-dasharray="10 12" opacity=".45"'));
    ground.push(line(P(-8, r), P(36, r), '#2c3b41', 1.2));
    ground.push(line(P(-8, r + 1), P(36, r + 1), '#2c3b41', 1.2));
  }
}

// ---------------------------------------------------------------- bangunan
const WALLS = ['#e8dcc8', '#d9e4e0', '#f0d9a8', '#cfe0c4', '#e9c9bd', '#d4d4e6', '#f2e6d0', '#e6d2b0'];
const ROOFS = ['#c4512f', '#b0432a', '#d0683a', '#a33d2c', '#c75a34', '#5e6f86', '#4f7a5f'];
const LIT = ['#ffd88a', '#ffc56b', '#ffe3a6'];
const UNLIT = '#24304a';
const houses = [];

function windowOn(face, b, u, z, du, dz, fill) {
  // face 'L' = sisi j=j1 (kiri bawah), 'R' = sisi i=i1 (kanan bawah)
  if (face === 'L') {
    const di = b.i1 - b.i0;
    const a = b.i0 + u * di;
    const c = b.i0 + (u + du) * di;
    return poly([P(a, b.j1, z), P(c, b.j1, z), P(c, b.j1, z + dz), P(a, b.j1, z + dz)], fill);
  }
  const dj = b.j1 - b.j0;
  const a = b.j0 + u * dj;
  const c = b.j0 + (u + du) * dj;
  return poly([P(b.i1, a, z), P(b.i1, c, z), P(b.i1, c, z + dz), P(b.i1, a, z + dz)], fill);
}

function boxFaces(b, z0, h, left, right, top) {
  const { i0, i1, j0, j1 } = b;
  return [
    poly([P(i0, j1, z0), P(i1, j1, z0), P(i1, j1, z0 + h), P(i0, j1, z0 + h)], left),
    poly([P(i1, j0, z0), P(i1, j1, z0), P(i1, j1, z0 + h), P(i1, j0, z0 + h)], right),
    top ? poly([P(i0, j0, z0 + h), P(i1, j0, z0 + h), P(i1, j1, z0 + h), P(i0, j1, z0 + h)], top) : '',
  ].join('');
}

function drawHouse(b) {
  const wall = b.wall;
  const L = mix(wall, '#2a3a5c', 0.42);
  const R = mix(wall, '#18223c', 0.62);
  const parts = [boxFaces(b, 0, b.h, L, R, null)];
  const floors = Math.max(1, Math.floor(b.h / 19));
  for (let fl = 0; fl < floors; fl += 1) {
    const z = 6 + fl * 19;
    for (const u of b.tall ? [0.12, 0.38, 0.64] : [0.18, 0.56]) {
      parts.push(windowOn('L', b, u, z, 0.2, 8, rng() < 0.62 ? pick(rng, LIT) : UNLIT));
    }
    parts.push(windowOn('R', b, 0.36, z, 0.28, 8, rng() < 0.5 ? pick(rng, LIT) : UNLIT));
  }
  if (!b.tall && rng() < 0.6) parts.push(windowOn('L', b, 0.42, 0, 0.12, 12, '#3a2a24'));

  const { i0, i1, j0, j1, h } = b;
  if (b.tall) {
    const top = mix(wall, '#4a4f70', 0.5);
    parts.push(poly([P(i0, j0, h), P(i1, j0, h), P(i1, j1, h), P(i0, j1, h)], top, ' stroke="#ffb995" stroke-opacity=".35" stroke-width=".8"'));
    const t = { i0: i0 + 0.2, i1: i0 + 0.42, j0: j0 + 0.2, j1: j0 + 0.42 };
    parts.push(boxFaces(t, h, 9, '#5a6378', '#434b60', '#7d8aa0'));
    if (b.sign) {
      parts.push(windowOn('L', b, 0.08, 14, 0.84, 7, b.sign));
    }
  } else {
    const rh = b.rh;
    const roof = b.roof;
    const back = mix(mix(roof, '#ff9a6a', 0.16), '#3a2a4a', 0.18);
    const front = mix(roof, '#2a2244', 0.45);
    const side = mix(roof, '#1c1834', 0.6);
    const o = 0.07;
    if (b.ridge === 'i') {
      const jm = (j0 + j1) / 2;
      parts.push(poly([P(i0, j0 - o, h - 2), P(i1, j0 - o, h - 2), P(i1, jm, h + rh), P(i0, jm, h + rh)], back));
      parts.push(poly([P(i0, j1 + o, h - 2), P(i1, j1 + o, h - 2), P(i1, jm, h + rh), P(i0, jm, h + rh)], front));
      parts.push(poly([P(i1, j0, h), P(i1, j1, h), P(i1, jm, h + rh)], R));
    } else {
      const im = (i0 + i1) / 2;
      parts.push(poly([P(i0 - o, j0, h - 2), P(i0 - o, j1, h - 2), P(im, j1, h + rh), P(im, j0, h + rh)], back));
      parts.push(poly([P(i1 + o, j0, h - 2), P(i1 + o, j1, h - 2), P(im, j1, h + rh), P(im, j0, h + rh)], side));
      parts.push(poly([P(i0, j1, h), P(i1, j1, h), P(im, j1, h + rh)], L));
    }
  }
  return parts.join('');
}

function drawTree(i, j, r) {
  const base = P(i, j, 0);
  const c = P(i, j, 8 + r * 0.8);
  const green = pick(rng, ['#2f5a45', '#3c6b4b', '#28503f', '#35614a']);
  return [
    `<ellipse cx="${f(base[0])}" cy="${f(base[1])}" rx="${f(r * 0.9)}" ry="${f(r * 0.45)}" fill="#0b1518" opacity=".55"/>`,
    line(base, P(i, j, 9), '#2a1f1c', 2.2),
    circle(c, r, mix(green, '#1a2238', 0.25)),
    circle([c[0] + r * 0.18, c[1] - r * 0.3], r * 0.66, mix(green, '#ffae80', 0.12), ' opacity=".8"'),
  ].join('');
}

for (let i = -8; i <= 36; i += 1) {
  for (let j = -8; j <= 36; j += 1) {
    if (isRoad(i, j) || !onScreen(i + 0.5, j + 0.5, 8)) continue;
    if (inDc(i, j)) continue;
    if (i === BTS_TILE[0] && j === BTS_TILE[1]) continue;
    if (inPark(i, j)) {
      const n = 1 + Math.floor(rng() * 2);
      for (let t = 0; t < n; t += 1) {
        const ti = i + range(rng, 0.2, 0.8);
        const tj = j + range(rng, 0.2, 0.8);
        add(ti + tj, drawTree(ti, tj, range(rng, 11, 17)));
      }
      continue;
    }
    const roll = rng();
    if (roll < 0.08) {
      const ti = i + range(rng, 0.3, 0.7);
      const tj = j + range(rng, 0.3, 0.7);
      add(ti + tj, drawTree(ti, tj, range(rng, 10, 15)));
      continue;
    }
    const tall = roll < 0.17;
    const b = {
      i0: i + range(rng, 0.1, 0.16),
      i1: i + range(rng, 0.84, 0.9),
      j0: j + range(rng, 0.1, 0.16),
      j1: j + range(rng, 0.84, 0.9),
      h: tall ? range(rng, 58, 96) : range(rng, 24, 40),
      rh: range(rng, 15, 22),
      tall,
      wall: pick(rng, WALLS),
      roof: pick(rng, ROOFS),
      ridge: rng() < 0.5 ? 'i' : 'j',
      sign: tall && rng() < 0.5 ? pick(rng, ['#2fd4c4', '#f2a63f', '#f2675f', '#a99bff']) : null,
    };
    houses.push(b);
    add((b.i0 + b.i1 + b.j0 + b.j1) / 2, drawHouse(b));
  }
}

// ---------------------------------------------------------------- data center (POP)
const dc = { i0: 9.25, i1: 13.75, j0: 13.3, j1: 16.7, h: 150 };
{
  const parts = [];
  const L = '#152232';
  const R = '#0e1724';
  parts.push(boxFaces(dc, 0, dc.h, L, R, null));
  // Lobi bercahaya hangat
  parts.push(windowOn('L', dc, 0.04, 0, 0.92, 16, '#ffcf86'));
  parts.push(windowOn('L', dc, 0.44, 0, 0.12, 16, '#fff2cc'));
  parts.push(windowOn('R', dc, 0.04, 0, 0.92, 16, '#d99a5c'));
  // Lantai server: baris lampu rak + strip LED teal
  for (let z = 24; z < dc.h - 8; z += 18) {
    parts.push(line(P(dc.i0, dc.j1, z - 3), P(dc.i1, dc.j1, z - 3), '#2fd4c4', 1.2, ' opacity=".75"'));
    parts.push(line(P(dc.i1, dc.j1, z - 3), P(dc.i1, dc.j0, z - 3), '#2fd4c4', 1.1, ' opacity=".55"'));
    for (let u = 0.04; u < 0.95; u += 0.035) {
      if (z > 96 && u < 0.32) continue; // ruang untuk logo
      const roll = rng();
      const fill = roll < 0.5 ? '#7ff5ea' : roll < 0.7 ? '#d6ecff' : roll < 0.76 ? '#f2a63f' : '#1d3346';
      parts.push(windowOn('L', dc, u, z, 0.018, 9, fill));
    }
    for (let u = 0.05; u < 0.95; u += 0.05) {
      const fill = rng() < 0.55 ? '#5fc9c0' : '#182a3a';
      parts.push(windowOn('R', dc, u, z, 0.025, 9, fill));
    }
  }
  // Logo tiga batang (sama dengan favicon)
  for (let k = 0; k < 3; k += 1) {
    const hgt = 14 + k * 11;
    parts.push(windowOn('L', dc, 0.07 + k * 0.075, 104, 0.05, hgt + 8, '#2fd4c4'));
    parts.push(windowOn('L', dc, 0.07 + k * 0.075, 104, 0.05, hgt, '#bafff7'));
  }
  // Atap
  parts.push(poly([P(dc.i0, dc.j0, dc.h), P(dc.i1, dc.j0, dc.h), P(dc.i1, dc.j1, dc.h), P(dc.i0, dc.j1, dc.h)], '#22313f', ' stroke="#ffb995" stroke-opacity=".5" stroke-width="1.2"'));
  for (const [a, c] of [[9.6, 13.7], [10.6, 13.7], [11.6, 13.7], [9.6, 15.2], [10.6, 15.2]]) {
    parts.push(boxFaces({ i0: a, i1: a + 0.7, j0: c, j1: c + 1.0 }, dc.h, 10, '#4b5a6c', '#36414f', '#6c7d90'));
  }
  const mastBase = P(12.9, 14.2, dc.h);
  const mastTop = P(12.9, 14.2, dc.h + 70);
  parts.push(line(mastBase, mastTop, '#0d1118', 2.4));
  parts.push(line([mastBase[0] + 1, mastBase[1]], [mastTop[0] + 1, mastTop[1]], '#ff9f7a', 0.8, ' opacity=".45"'));
  const dish = P(12.6, 15.8, dc.h + 18);
  parts.push(line(P(12.6, 15.8, dc.h), dish, '#0d1118', 2));
  parts.push(`<ellipse cx="${f(dish[0])}" cy="${f(dish[1])}" rx="13" ry="8" fill="#c9d4de" transform="rotate(-25 ${f(dish[0])} ${f(dish[1])})"/>`);
  parts.push(circle(mastTop, 9, 'url(#redGlow)'));
  parts.push(`<circle cx="${f(mastTop[0])}" cy="${f(mastTop[1])}" r="2.6" fill="#ff5a4f"><animate attributeName="opacity" values="1;.25;1" dur="1.6s" repeatCount="indefinite"/></circle>`);
  add((dc.i0 + dc.i1 + dc.j0 + dc.j1) / 2, parts.join(''));
}

// ---------------------------------------------------------------- menara BTS
{
  const [bx, by] = P(BTS_TILE[0] + 0.5, BTS_TILE[1] + 0.5, 0);
  const Ht = 300;
  const parts = [];
  parts.push(boxFaces({ i0: 17.62, i1: 17.95, j0: 4.15, j1: 4.45 }, 0, 14, '#9aa6b4', '#6f7a8a', '#c3ccd6'));
  const lv = 14;
  const half = (k) => 20 - 17 * (k / lv);
  parts.push(line([bx - 20, by], [bx - 3, by - Ht], '#141726', 2.2));
  parts.push(line([bx + 20, by], [bx + 3, by - Ht], '#141726', 2.2));
  parts.push(line([bx + 20.8, by], [bx + 3.8, by - Ht], '#ff9f7a', 0.8, ' opacity=".4"'));
  for (let k = 0; k < lv; k += 1) {
    const y1 = by - (Ht * k) / lv;
    const y2 = by - (Ht * (k + 1)) / lv;
    parts.push(line([bx - half(k), y1], [bx + half(k + 1), y2], '#1b1f30', 1));
    parts.push(line([bx + half(k), y1], [bx - half(k + 1), y2], '#1b1f30', 1));
    parts.push(line([bx - half(k + 1), y2], [bx + half(k + 1), y2], '#1b1f30', 1));
  }
  for (const dx of [-9, 0, 9]) {
    parts.push(`<rect x="${f(bx + dx - 2.5)}" y="${f(by - Ht + 6)}" width="5" height="22" rx="1.5" fill="#aeb9c6"/>`);
  }
  parts.push(`<ellipse cx="${f(bx + 12)}" cy="${f(by - 210)}" rx="7" ry="11" fill="#c9d4de"/>`);
  const top = [bx, by - Ht - 6];
  parts.push(line([bx, by - Ht], top, '#141726', 2));
  parts.push(circle(top, 12, 'url(#redGlow)'));
  parts.push(`<circle cx="${f(top[0])}" cy="${f(top[1])}" r="3" fill="#ff5a4f"><animate attributeName="opacity" values="1;.2;1" dur="1.3s" repeatCount="indefinite"/></circle>`);
  // Gelombang radio
  const cy = by - Ht + 18;
  for (let n = 1; n <= 3; n += 1) {
    const r = 18 + n * 16;
    const dx = r * 0.64;
    const dy = r * 0.77;
    const anim = `<animate attributeName="opacity" values="0;.85;0" dur="2.4s" begin="${(n * 0.35).toFixed(2)}s" repeatCount="indefinite"/>`;
    parts.push(`<path d="M${f(bx + dx)} ${f(cy - dy)}A${r} ${r} 0 0 1 ${f(bx + dx)} ${f(cy + dy)}" fill="none" stroke="#2fd4c4" stroke-width="2" stroke-linecap="round" opacity="0">${anim}</path>`);
    parts.push(`<path d="M${f(bx - dx)} ${f(cy - dy)}A${r} ${r} 0 0 0 ${f(bx - dx)} ${f(cy + dy)}" fill="none" stroke="#2fd4c4" stroke-width="2" stroke-linecap="round" opacity="0">${anim}</path>`);
  }
  add(BTS_TILE[0] + BTS_TILE[1] + 1, parts.join(''));
}

// ---------------------------------------------------------------- tiang, kabel fiber, drop ke rumah
const poles = [];
for (let r = -4; r <= 34; r += 1) {
  for (let t = -7.5; t <= 36; t += 2) {
    if (isRoadI(r) && !isRoadJ(Math.floor(t))) poles.push({ i: r + 0.1, j: t, line: `i${r}`, t });
    if (isRoadJ(r) && !isRoadI(Math.floor(t))) poles.push({ i: t, j: r + 0.1, line: `j${r}`, t });
  }
}
const visiblePoles = poles.filter((p) => onScreen(p.i, p.j, 10));
const lamps = [];
visiblePoles.forEach((p, idx) => {
  p.lamp = rng() < 0.4;
  p.odp = idx % 3 === 0;
  const base = P(p.i, p.j, 0);
  const top = P(p.i, p.j, PH);
  const parts = [line(base, top, '#0d1118', 2.4), line([base[0] + 1, base[1]], [top[0] + 1, top[1]], '#ff9f7a', 0.7, ' opacity=".35"')];
  const arm = p.line.startsWith('i') ? [P(p.i - 0.12, p.j, PH - 4), P(p.i + 0.12, p.j, PH - 4)] : [P(p.i, p.j - 0.12, PH - 4), P(p.i, p.j + 0.12, PH - 4)];
  parts.push(line(arm[0], arm[1], '#0d1118', 2));
  if (p.odp) {
    const [x, y] = P(p.i, p.j, PH - 18);
    parts.push(`<rect x="${f(x - 4)}" y="${f(y - 6)}" width="8" height="10" rx="1.5" fill="#cfd6de"/>`);
    parts.push(circle([x, y - 2], 1.4, '#2fd4c4'));
  }
  if (p.lamp) {
    const lampAt = P(p.i, p.j, PH - 8);
    parts.push(circle(lampAt, 20, 'url(#lampGlow)'));
    parts.push(circle(lampAt, 2.4, '#fff1c8'));
    lamps.push(base);
  }
  add(p.i + p.j, parts.join(''));
});
for (const [x, y] of lamps) {
  ground.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="46" ry="23" fill="url(#poolGlow)"/>`);
}

const cableD = (a, b, sag = 10) => {
  const [x1, y1] = P(a.i, a.j, PH - 6);
  const [x2, y2] = P(b.i, b.j, PH - 6);
  return { x1, y1, x2, y2, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 + sag };
};
const fiber = (d, core = '#7ff5ea', w = 1.3) =>
  `<path d="${d}" fill="none" stroke="#2fd4c4" stroke-width="${w * 4.5}" stroke-opacity=".15" stroke-linecap="round"/>` +
  `<path d="${d}" fill="none" stroke="${core}" stroke-width="${w}" stroke-linecap="round"/>`;

const byLine = new Map();
for (const p of visiblePoles) {
  if (!byLine.has(p.line)) byLine.set(p.line, []);
  byLine.get(p.line).push(p);
}
const chains = new Map();
for (const [key, list] of byLine) {
  list.sort((a, b) => a.t - b.t);
  const segs = [];
  for (let n = 1; n < list.length; n += 1) {
    const a = list[n - 1];
    const b = list[n];
    if (b.t - a.t > 3.1) continue;
    const c = cableD(a, b);
    const d = `M${f(c.x1)} ${f(c.y1)}Q${f(c.cx)} ${f(c.cy)} ${f(c.x2)} ${f(c.y2)}`;
    segs.push(c);
    add(Math.max(a.i + a.j, b.i + b.j) + 0.02, fiber(d));
  }
  chains.set(key, segs);
}

// Drop dari tiang terdekat ke rumah (tidak semua rumah sudah berlangganan).
for (const b of houses) {
  if (b.tall && rng() < 0.5) continue;
  const ci = (b.i0 + b.i1) / 2;
  const cj = (b.j0 + b.j1) / 2;
  let best = null;
  for (const p of visiblePoles) {
    const d = Math.hypot(p.i - ci, p.j - cj);
    if (d < 1.8 && (!best || d < best.d)) best = { p, d };
  }
  if (!best || rng() > 0.62) continue;
  const p = best.p;
  const end = P(clamp(p.i, b.i0, b.i1), clamp(p.j, b.j0, b.j1), Math.min(b.h - 4, 34));
  const start = P(p.i, p.j, PH - 9);
  const d = `M${f(start[0])} ${f(start[1])}Q${f((start[0] + end[0]) / 2)} ${f((start[1] + end[1]) / 2 + 6)} ${f(end[0])} ${f(end[1])}`;
  const svg =
    `<path d="${d}" fill="none" stroke="#5ff0e2" stroke-width=".9" stroke-opacity=".6"/>` +
    circle(end, 7, 'url(#ontGlow)') +
    circle(end, 1.8, '#c8fff8');
  add(Math.max(ci + cj, p.i + p.j) + 0.03, svg);
}

// Backbone dari data center ke jaringan tiang.
const backbone = [];
{
  const targets = [
    { from: P(10.6, dc.j1, 46), pole: visiblePoles.find((p) => p.line === 'j17' && Math.abs(p.i - 10.5) < 0.6) },
    { from: P(12.6, dc.j1, 46), pole: visiblePoles.find((p) => p.line === 'j17' && Math.abs(p.i - 12.5) < 0.6) },
    { from: P(dc.i1, 14.6, 46), pole: visiblePoles.find((p) => p.line === 'i14' && Math.abs(p.j - 14.5) < 0.6) },
    { from: P(dc.i1, 16.2, 46), pole: visiblePoles.find((p) => p.line === 'i14' && Math.abs(p.j - 16.5) < 0.6) },
  ];
  for (const { from, pole } of targets) {
    if (!pole) continue;
    const to = P(pole.i, pole.j, PH - 6);
    const d = `M${f(from[0])} ${f(from[1])}Q${f((from[0] + to[0]) / 2)} ${f((from[1] + to[1]) / 2 + 14)} ${f(to[0])} ${f(to[1])}`;
    backbone.push(d);
    add(Math.max(29, pole.i + pole.j) + 0.05, fiber(d, '#d8fffb', 2));
  }
}

// ---------------------------------------------------------------- kendaraan
function car(i, j, dir, color) {
  const b = dir === 'i' ? { i0: i, i1: i + 0.5, j0: j, j1: j + 0.26 } : { i0: i, i1: i + 0.26, j0: j, j1: j + 0.5 };
  const L = mix(color, '#22304e', 0.45);
  const R = mix(color, '#141c34', 0.62);
  const T = mix(color, '#ffb08a', 0.12);
  const cab = dir === 'i' ? { i0: i + 0.12, i1: i + 0.36, j0: j + 0.03, j1: j + 0.23 } : { i0: i + 0.03, i1: i + 0.23, j0: j + 0.12, j1: j + 0.36 };
  let svg = boxFaces(b, 0, 8, L, R, T) + boxFaces(cab, 8, 5, '#2b3550', '#1c2438', mix(color, '#334', 0.4));
  if (dir === 'i') {
    svg += circle(P(b.i1, j + 0.06, 5), 1.6, '#fff4cf') + circle(P(b.i1, j + 0.2, 5), 1.6, '#fff4cf');
  } else {
    svg += circle(P(i + 0.06, b.j1, 5), 1.6, '#ff6158') + circle(P(i + 0.2, b.j1, 5), 1.6, '#ff6158');
  }
  add(b.i0 + b.i1 + b.j0 + b.j1 - (b.i1 - b.i0) - (b.j1 - b.j0) + 0.5, svg);
}
car(4.2, 12.15, 'i', '#d84a3a');
car(8.62, 9.2, 'j', '#e9eef2');
car(21.0, 17.6, 'i', '#3a78c8');
car(14.62, 21.2, 'j', '#f2c14e');
car(1.2, 17.15, 'i', '#7b8a99');
car(20.6, 9.6, 'j', '#57a77a');

// Mobil teknisi dengan lampu sorot
{
  const b = { i0: 15.0, i1: 15.95, j0: 17.44, j1: 17.84 };
  ground.push(poly([P(15.95, 17.47, 0), P(15.95, 17.81, 0), P(17.7, 18.2, 0), P(17.7, 17.0, 0)], 'url(#beam)'));
  let svg = boxFaces(b, 0, 19, mix('#eef2f4', '#2a3a5c', 0.3), mix('#eef2f4', '#18223c', 0.5), '#e6dcd2');
  svg += poly([P(b.i0, b.j1, 7), P(b.i1, b.j1, 7), P(b.i1, b.j1, 11), P(b.i0, b.j1, 11)], '#2fd4c4');
  svg += windowOn('L', b, 0.72, 11, 0.24, 6, '#26324a');
  svg += windowOn('R', b, 0.12, 11, 0.76, 6, '#26324a');
  svg += line(P(15.15, 17.55, 21), P(15.75, 17.55, 21), '#9aa4ae', 1.4) + line(P(15.15, 17.73, 21), P(15.75, 17.73, 21), '#9aa4ae', 1.4);
  const beacon = P(15.85, 17.64, 22);
  svg += circle(beacon, 10, 'url(#amberGlow)');
  svg += `<circle cx="${f(beacon[0])}" cy="${f(beacon[1])}" r="2.4" fill="#ffc35a"><animate attributeName="opacity" values="1;.2;1" dur=".9s" repeatCount="indefinite"/></circle>`;
  svg += circle(P(b.i1, 17.52, 5), 2, '#fff6d8') + circle(P(b.i1, 17.76, 5), 2, '#fff6d8');
  add(33.5, svg);
}

// ---------------------------------------------------------------- langit
const sky = [];
for (let n = 0; n < 140; n += 1) {
  const x = rng() * W;
  const y = Math.pow(rng(), 1.6) * 330;
  const r = range(rng, 0.5, 1.5);
  const o = range(rng, 0.35, 0.95).toFixed(2);
  if (n % 9 === 0) {
    sky.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r + 0.3)}" fill="#fff"><animate attributeName="opacity" values=".2;1;.2" dur="${(2 + rng() * 3).toFixed(1)}s" repeatCount="indefinite"/></circle>`);
  } else {
    sky.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff" opacity="${o}"/>`);
  }
}
const clouds = [];
for (let n = 0; n < 9; n += 1) {
  const x = range(rng, -100, W + 100);
  const y = range(rng, 330, 480);
  const rx = range(rng, 120, 300);
  clouds.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(range(rng, 6, 14))}" fill="${pick(rng, ['#ffb48a', '#f08a7a', '#c77aa0'])}" opacity="${range(rng, 0.18, 0.35).toFixed(2)}"/>`);
}

function skyline(color, winOpacity, hMin, hMax, base, step) {
  const out = [];
  let x = -30;
  while (x < W + 30) {
    const w = range(rng, step[0], step[1]);
    const h = range(rng, hMin, hMax);
    out.push(`<rect x="${f(x)}" y="${f(base - h)}" width="${f(w)}" height="${f(h + 60)}" fill="${color}"/>`);
    if (winOpacity > 0) {
      for (let wy = base - h + 8; wy < base - 4; wy += 9) {
        for (let wx = x + 4; wx < x + w - 4; wx += 7) {
          if (rng() < 0.22) out.push(`<rect x="${f(wx)}" y="${f(wy)}" width="2.4" height="3" fill="#ffd08a" opacity="${winOpacity}"/>`);
        }
      }
    }
    x += w + range(rng, -4, 14);
  }
  return out.join('');
}
const farSkyline = skyline('#4b2f62', 0, 30, 110, HORIZON + 6, [30, 80]);
const nearSkyline = skyline('#2a2148', 0.55, 40, 150, HORIZON + 14, [24, 62]);

// Menara jangkung dengan puncak, plus siluet Monas.
const landmarks = [];
{
  const x = 1180;
  const base = HORIZON + 14;
  landmarks.push(`<polygon points="${x},${base} ${x},${base - 250} ${x + 18},${base - 268} ${x + 44},${base - 250} ${x + 44},${base}" fill="#231b3e"/>`);
  landmarks.push(line([x + 18, base - 268], [x + 18, base - 330], '#231b3e', 3));
  landmarks.push(`<rect x="${x + 43}" y="${base - 250}" width="1.4" height="250" fill="#ffb995" opacity=".45"/>`);
  for (let wy = base - 236; wy < base; wy += 10) {
    for (let wx = x + 5; wx < x + 40; wx += 6) if (rng() < 0.3) landmarks.push(`<rect x="${wx}" y="${wy}" width="2.4" height="3.2" fill="#ffd08a" opacity=".6"/>`);
  }
  landmarks.push(circle([x + 18, base - 332], 10, 'url(#redGlow)'));
  landmarks.push(`<circle cx="${x + 18}" cy="${base - 332}" r="2.4" fill="#ff5a4f"><animate attributeName="opacity" values="1;.2;1" dur="2s" repeatCount="indefinite"/></circle>`);

  const mx = 330;
  const mb = HORIZON + 8;
  landmarks.push(`<rect x="${mx - 60}" y="${mb - 10}" width="120" height="30" fill="#2a2148"/>`);
  landmarks.push(`<polygon points="${mx - 30},${mb - 10} ${mx - 22},${mb - 26} ${mx + 22},${mb - 26} ${mx + 30},${mb - 10}" fill="#2a2148"/>`);
  landmarks.push(`<polygon points="${mx - 7},${mb - 26} ${mx - 3.5},${mb - 150} ${mx + 3.5},${mb - 150} ${mx + 7},${mb - 26}" fill="#2a2148"/>`);
  landmarks.push(`<rect x="${mx - 6}" y="${mb - 156}" width="12" height="6" fill="#2a2148"/>`);
  landmarks.push(circle([mx, mb - 164], 18, 'url(#amberGlow)'));
  landmarks.push(`<path d="M${mx - 4} ${mb - 156}Q${mx - 5} ${mb - 166} ${mx} ${mb - 174}Q${mx + 5} ${mb - 166} ${mx + 4} ${mb - 156}Z" fill="#ffcf5a"/>`);
}

// ---------------------------------------------------------------- paket data berjalan
const packets = [];
function chainPath(key) {
  const segs = chains.get(key);
  if (!segs?.length) return null;
  let d = `M${f(segs[0].x1)} ${f(segs[0].y1)}`;
  let lastX = segs[0].x1;
  let lastY = segs[0].y1;
  for (const s of segs) {
    if (Math.hypot(s.x1 - lastX, s.y1 - lastY) > 1) d += `L${f(s.x1)} ${f(s.y1)}`;
    d += `Q${f(s.cx)} ${f(s.cy)} ${f(s.x2)} ${f(s.y2)}`;
    lastX = s.x2;
    lastY = s.y2;
  }
  return d;
}
const routes = ['j17', 'i14', 'j12', 'i8', 'j22', 'i20', 'j7'].map(chainPath).filter(Boolean).concat(backbone);
routes.forEach((d, n) => {
  const dur = (5 + (n % 4) * 1.3).toFixed(1);
  for (let k = 0; k < 2; k += 1) {
    const begin = (-(k * Number(dur)) / 2 - n * 0.7).toFixed(2);
    const motion = `<animateMotion dur="${dur}s" begin="${begin}s" repeatCount="indefinite" path="${d}"/>`;
    packets.push(`<g><circle r="8" fill="url(#ontGlow)"/><circle r="2.2" fill="#f2fffd"/>${motion}</g>`);
  }
});

// ---------------------------------------------------------------- rakit SVG
objects.sort((a, b) => a.k - b.k);

const sunCx = 1010;
const sunCy = HORIZON - 40;
const sunR = 130;
const sunBars = [];
for (let n = 0; n < 7; n += 1) {
  const y = sunCy - 10 + n * 18;
  sunBars.push(`<rect x="${sunCx - sunR - 5}" y="${y}" width="${sunR * 2 + 10}" height="${2 + n * 1.6}" fill="#000"/>`);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="${HORIZON + 20}" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#060b1f"/><stop offset=".34" stop-color="#17194a"/><stop offset=".6" stop-color="#4e2a62"/>
<stop offset=".78" stop-color="#b2496a"/><stop offset=".9" stop-color="#ef7d58"/><stop offset="1" stop-color="#ffc07a"/>
</linearGradient>
<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3bd"/><stop offset=".55" stop-color="#ffa45c"/><stop offset="1" stop-color="#f2675f"/></linearGradient>
<radialGradient id="sunHalo"><stop offset="0" stop-color="#ffb070" stop-opacity=".7"/><stop offset="1" stop-color="#ff7a5a" stop-opacity="0"/></radialGradient>
<radialGradient id="lampGlow"><stop offset="0" stop-color="#ffd890" stop-opacity=".9"/><stop offset="1" stop-color="#ffb860" stop-opacity="0"/></radialGradient>
<radialGradient id="poolGlow"><stop offset="0" stop-color="#ffc878" stop-opacity=".32"/><stop offset="1" stop-color="#ffc878" stop-opacity="0"/></radialGradient>
<radialGradient id="ontGlow"><stop offset="0" stop-color="#7ff5ea" stop-opacity=".85"/><stop offset="1" stop-color="#2fd4c4" stop-opacity="0"/></radialGradient>
<radialGradient id="redGlow"><stop offset="0" stop-color="#ff5a4f" stop-opacity=".8"/><stop offset="1" stop-color="#ff5a4f" stop-opacity="0"/></radialGradient>
<radialGradient id="amberGlow"><stop offset="0" stop-color="#ffc35a" stop-opacity=".85"/><stop offset="1" stop-color="#ffc35a" stop-opacity="0"/></radialGradient>
<radialGradient id="dcPool"><stop offset="0" stop-color="#2fd4c4" stop-opacity=".28"/><stop offset="1" stop-color="#2fd4c4" stop-opacity="0"/></radialGradient>
<linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff2c4" stop-opacity=".55"/><stop offset="1" stop-color="#fff2c4" stop-opacity="0"/></linearGradient>
<linearGradient id="fog" x1="0" y1="${HORIZON - 150}" x2="0" y2="${HORIZON + 240}" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#e07a6a" stop-opacity="0"/><stop offset=".36" stop-color="#d27272" stop-opacity=".6"/>
<stop offset=".5" stop-color="#8a4a6e" stop-opacity=".55"/><stop offset="1" stop-color="#2a2a48" stop-opacity="0"/>
</linearGradient>
<radialGradient id="vignette" cx=".5" cy=".55" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#02060a" stop-opacity=".7"/></radialGradient>
<mask id="sunMask"><rect width="${W}" height="${H}" fill="#fff"/>${sunBars.join('')}</mask>
<mask id="moonMask"><circle cx="230" cy="120" r="24" fill="#fff"/><circle cx="242" cy="112" r="22" fill="#000"/></mask>
<clipPath id="land"><rect x="0" y="${HORIZON}" width="${W}" height="${H - HORIZON}"/></clipPath>
<clipPath id="aboveLand"><rect x="0" y="0" width="${W}" height="${HORIZON + 20}"/></clipPath>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<g>${sky.join('')}</g>
<circle cx="230" cy="120" r="24" fill="#fff4d6" mask="url(#moonMask)"/>
<circle cx="${sunCx}" cy="${sunCy}" r="420" fill="url(#sunHalo)"/>
<g clip-path="url(#aboveLand)"><circle cx="${sunCx}" cy="${sunCy}" r="${sunR}" fill="url(#sun)" mask="url(#sunMask)"/></g>
<g>${clouds.join('')}</g>
<g opacity=".85">${farSkyline}</g>
<g>${nearSkyline}${landmarks.join('')}</g>
<g clip-path="url(#land)">
<rect x="0" y="${HORIZON}" width="${W}" height="${H - HORIZON}" fill="#162428"/>
${ground.join('')}
<ellipse cx="${f(P(11.5, 15, 0)[0])}" cy="${f(P(11.5, 15, 0)[1])}" rx="260" ry="130" fill="url(#dcPool)"/>
</g>
<g>${objects.map((o) => o.svg).join('')}</g>
<g>${packets.join('')}</g>
<rect x="0" y="${HORIZON - 150}" width="${W}" height="390" fill="url(#fog)"/>
<rect width="${W}" height="${H}" fill="url(#vignette)"/>
</svg>
`;

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/img/cover.svg');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log(`cover.svg: ${(svg.length / 1024).toFixed(0)} KB, ${houses.length} rumah, ${visiblePoles.length} tiang`);
