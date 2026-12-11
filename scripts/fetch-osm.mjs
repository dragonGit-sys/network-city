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
import {
  BBOX, lat0, lon0, project, simplify, ringArea, decimate, round1, flat,
} from './lib/geo.mjs';
import { overpass } from './lib/overpass.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'city.json');

const ROAD_CLASSES = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'unclassified', 'residential', 'living_street', 'service', 'footway', 'path',
];
const ROAD_WIDTH = [16, 14, 12, 9, 8, 7, 6, 5, 4, 2.6, 2.2];

const bbox = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
const query = `[out:json][timeout:180];
(
  way["building"](${bbox});
  way["highway"~"^(${ROAD_CLASSES.join('|')})$"](${bbox});
);
out geom;`;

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

const json = await overpass(query);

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
