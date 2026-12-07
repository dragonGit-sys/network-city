#!/usr/bin/env node
/**
 * Ambil jalur kereta (KRL & MRT) dan stasiun di sekitar Kebayoran Baru dari
 * OpenStreetMap, proyeksikan dengan rumus yang sama seperti fetch-osm.mjs,
 * lalu tulis public/data/railway.json.
 *
 * Data (c) kontributor OpenStreetMap, lisensi ODbL 1.0.
 * Jalankan: npm run osm:rail
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CITY = path.join(ROOT, 'public', 'data', 'city.json');
const OUT = path.join(ROOT, 'public', 'data', 'railway.json');

const BBOX = { south: -6.2512, west: 106.7832, north: -6.2278, east: 106.816 };
const RAIL_CLASSES = ['rail', 'subway', 'light_rail', 'narrow_gauge', 'monorail', 'tram'];

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const city = JSON.parse(await fs.readFile(CITY, 'utf8'));
const lat0 = city.meta.center.lat;
const lon0 = city.meta.center.lon;
const M_LAT = 110574;
const M_LON = 111320 * Math.cos((lat0 * Math.PI) / 180);
const project = (lat, lon) => [Math.round((lon - lon0) * M_LON * 10) / 10, Math.round((lat0 - lat) * M_LAT * 10) / 10];

const bbox = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
const query = `[out:json][timeout:120];
(
  way["railway"~"^(${RAIL_CLASSES.join('|')})$"](${bbox});
  node["railway"="station"](${bbox});
  node["station"~"^(subway|light_rail|train)$"](${bbox});
);
out geom;`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function postForm(endpoint, body) {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(150_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);
    const { stdout } = await run(
      'curl',
      [
        '-sS', '--max-time', '150',
        '-A', 'jaringan-warga/1.0 (game build script; sekali jalan)',
        '-H', 'content-type: application/x-www-form-urlencoded',
        '--data-binary', body,
        endpoint,
      ],
      { maxBuffer: 256 * 1024 * 1024 },
    );
    if (!stdout.trim().startsWith('{')) throw new Error(`respons bukan JSON (${err.message})`);
    return stdout;
  }
}

async function overpass() {
  const body = `data=${encodeURIComponent(query)}`;
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const endpoint = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      process.stdout.write(`Mengambil jalur kereta dari ${new URL(endpoint).host} ... `);
      const json = JSON.parse(await postForm(endpoint, body));
      if (!json.elements) throw new Error('tidak ada elemen');
      console.log(`${json.elements.length} elemen`);
      return json;
    } catch (err) {
      console.log(`gagal (${String(err.message).slice(0, 90)})`);
      lastError = err;
      await sleep(5000 * (attempt + 1));
    }
  }
  throw lastError;
}

function decimate(points, minDist) {
  const out = [points[0]];
  for (const p of points.slice(1)) {
    const prev = out[out.length - 1];
    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= minDist) out.push(p);
  }
  return out;
}

const json = await overpass();
const lines = [];
const stations = [];

for (const el of json.elements) {
  const tags = el.tags ?? {};
  if (el.type === 'node' && (tags.railway === 'station' || tags.station)) {
    const [x, z] = project(el.lat, el.lon);
    stations.push({ n: tags.name ?? '', x, z, kind: tags.station ?? 'train' });
    continue;
  }
  if (el.type !== 'way' || !Array.isArray(el.geometry)) continue;
  const pts = el.geometry
    .filter((g) => Number.isFinite(g.lat) && Number.isFinite(g.lon))
    .map((g) => project(g.lat, g.lon));
  if (pts.length < 2) continue;
  const line = decimate(pts, 4);
  if (line.length < 2) continue;
  const kind = tags.railway ?? 'rail';
  const elevated = tags.bridge ? 1 : kind === 'subway' ? 1 : 0;
  lines.push({
    k: kind,
    e: elevated,
    t: tags.tunnel ? 1 : 0,
    n: tags.name ?? '',
    p: line.flatMap(([x, z]) => [x, z]),
  });
}

const out = {
  meta: {
    source: 'OpenStreetMap',
    license: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    generated: new Date().toISOString().slice(0, 10),
    lines: lines.length,
    stations: stations.length,
  },
  lines,
  stations,
};

await fs.writeFile(OUT, JSON.stringify(out));
console.log(`Tulis ${lines.length} ruas jalur, ${stations.length} stasiun → ${path.relative(ROOT, OUT)}`);
const names = [...new Set(stations.map((s) => s.n).filter(Boolean))];
if (names.length) console.log(`Stasiun: ${names.join(', ')}`);
