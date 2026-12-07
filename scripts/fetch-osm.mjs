#!/usr/bin/env node
/**
 * Ambil footprint gedung + jaringan jalan Kebayoran Baru dari OpenStreetMap,
 * proyeksikan ke meter lokal, sederhanakan, lalu tulis public/data/city.json.
 *
 * Data (c) kontributor OpenStreetMap, lisensi ODbL 1.0.
 * Jalankan: npm run osm
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'city.json');

// Kebayoran Baru: kampung gang padat di utara, blok komersial & kantor di selatan.
const BBOX = { south: -6.2494, west: 106.7878, north: -6.2298, east: 106.8108 };

const ROAD_CLASSES = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'unclassified', 'residential', 'living_street', 'service', 'footway', 'path',
];
const ROAD_WIDTH = [16, 14, 12, 9, 8, 7, 6, 5, 4, 2.6, 2.2];

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const bbox = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
const query = `[out:json][timeout:180];
(
  way["building"](${bbox});
  way["highway"~"^(${ROAD_CLASSES.join('|')})$"](${bbox});
);
out geom;`;

const lat0 = (BBOX.south + BBOX.north) / 2;
const lon0 = (BBOX.west + BBOX.east) / 2;
const M_LAT = 110574;
const M_LON = 111320 * Math.cos((lat0 * Math.PI) / 180);

const project = (lat, lon) => [
  (lon - lon0) * M_LON,
  (lat0 - lat) * M_LAT, // sumbu Z: utara negatif
];

function perpDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}

/** Douglas-Peucker sederhana; `closed` menahan titik pertama & terakhir. */
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  let worst = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpDistance(points[i], first, last);
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [first, last];
  return [
    ...simplify(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...simplify(points.slice(index), tolerance),
  ];
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

/** Buang titik yang terlalu rapat supaya geometri ringan. */
function decimate(points, minDist) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = out[out.length - 1];
    if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) >= minDist) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}

const round1 = (n) => Math.round(n * 10) / 10;
const flat = (points) => points.flatMap(([x, z]) => [round1(x), round1(z)]);

function hash(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000 / 10000;
}

function buildingHeight(tags, id) {
  const raw = tags.height ?? tags['building:height'];
  if (raw) {
    const n = parseFloat(String(raw).replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return Math.min(n, 72);
  }
  const levels = parseFloat(tags['building:levels']);
  if (Number.isFinite(levels) && levels > 0) return Math.min(levels * 3.15, 72);
  const kind = tags.building;
  const base = kind === 'house' ? 5.5 : kind === 'apartments' ? 24 : kind === 'commercial' ? 14 : 7;
  return Math.max(3.5, base + hash(id) * 7);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Sebagian mesin kerja di balik proxy hanya meloloskan curl, bukan fetch Node. */
async function postForm(endpoint, body) {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(240_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);
    const { stdout } = await run('curl', [
      '-sS', '--max-time', '240',
      '-A', 'jaringan-warga/1.0 (game build script; sekali jalan)',
      '-H', 'content-type: application/x-www-form-urlencoded',
      '--data-binary', body,
      endpoint,
    ], { maxBuffer: 512 * 1024 * 1024 });
    if (!stdout.trim().startsWith('{')) {
      throw new Error(`respons bukan JSON (${err.message}): ${stdout.slice(0, 120)}`);
    }
    return stdout;
  }
}

async function overpass() {
  const body = `data=${encodeURIComponent(query)}`;
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const endpoint = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      process.stdout.write(`Mengambil OSM dari ${new URL(endpoint).host} ... `);
      const text = await postForm(endpoint, body);
      const json = JSON.parse(text);
      if (!json.elements) throw new Error('tidak ada elemen');
      console.log(`${json.elements.length} elemen`);
      return json;
    } catch (err) {
      console.log(`gagal (${String(err.message).slice(0, 80)})`);
      lastError = err;
      await sleep(5000 * (attempt + 1));
    }
  }
  throw lastError;
}

const json = await overpass();

const buildings = [];
const roads = [];

for (const el of json.elements) {
  if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
  const tags = el.tags ?? {};
  const pts = el.geometry
    .filter((g) => Number.isFinite(g.lat) && Number.isFinite(g.lon))
    .map((g) => project(g.lat, g.lon));

  if (tags.building) {
    if (pts.length < 4) continue;
    // way gedung biasanya tertutup (titik terakhir = pertama)
    const closed = Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1.2;
    const ring = closed ? pts.slice(0, -1) : pts.slice();
    if (ring.length < 3) continue;
    const area = ringArea(ring);
    if (area < 14) continue;
    const simplified = simplify([...ring, ring[0]], 1.3).slice(0, -1);
    if (simplified.length < 3) continue;
    const height = buildingHeight(tags, el.id);
    buildings.push({
      h: round1(height),
      a: Math.round(area),
      t: hash(el.id) * 100 | 0,
      p: flat(simplified),
    });
    continue;
  }

  if (tags.highway) {
    const kind = ROAD_CLASSES.indexOf(tags.highway);
    if (kind < 0 || pts.length < 2) continue;
    const simplified = decimate(simplify(pts, 1.6), 2.5);
    if (simplified.length < 2) continue;
    roads.push({ k: kind, w: ROAD_WIDTH[kind], p: flat(simplified), n: tags.name ?? '' });
  }
}

// Gedung raksasa tanpa tag tinggi: turunkan sedikit agar diorama tetap terbaca.
buildings.sort((a, b) => b.a - a.a);
for (const b of buildings) {
  if (b.a > 4000) b.h = Math.min(b.h, 42);
}

const xs = [...buildings.flatMap((b) => b.p.filter((_, i) => i % 2 === 0)), ...roads.flatMap((r) => r.p.filter((_, i) => i % 2 === 0))];
const zs = [...buildings.flatMap((b) => b.p.filter((_, i) => i % 2 === 1)), ...roads.flatMap((r) => r.p.filter((_, i) => i % 2 === 1))];
const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);

const out = {
  meta: {
    source: 'OpenStreetMap',
    license: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    area: 'Kebayoran Baru, Jakarta Selatan',
    generated: new Date().toISOString().slice(0, 10),
    center: { lat: lat0, lon: lon0 },
    size: { width: Math.round(maxX - minX), depth: Math.round(maxZ - minZ) },
    buildings: buildings.length,
    roads: roads.length,
  },
  bounds: [round1(minX), round1(minZ), round1(maxX), round1(maxZ)],
  roads,
  buildings,
};

await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(out));
const kb = (Buffer.byteLength(JSON.stringify(out)) / 1024).toFixed(0);
console.log(`Tulis ${path.relative(process.cwd(), OUT)} — ${buildings.length} gedung, ${roads.length} jalan, ${kb} KB`);
