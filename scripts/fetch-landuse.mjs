#!/usr/bin/env node
/**
 * Ambil taman, lapangan, air, hutan kota, parkir, landuse dan pohon tunggal
 * Kebayoran Baru dari OpenStreetMap, lalu tulis public/data/landuse.json.
 * city.json tidak disentuh, jadi topologi ODP/rumah tetap sama.
 *
 * Data (c) kontributor OpenStreetMap, lisensi ODbL 1.0.
 * Jalankan: npm run osm:landuse
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BBOX, project, round1 } from './lib/geo.mjs';
import { overpass } from './lib/overpass.mjs';
import { parseLanduse, KIND_ORDER } from './lib/landuse-parse.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'landuse.json');

// Ambil sedikit lebih luas dari BBOX gedung supaya tepi diorama tidak gundul.
const PAD = 0.004;
const box = `${BBOX.south - PAD},${BBOX.west - PAD},${BBOX.north + PAD},${BBOX.east + PAD}`;
const query = `[out:json][timeout:180];
(
  wr["leisure"~"^(park|garden|pitch|sports_centre|stadium|playground|track|golf_course|nature_reserve)$"](${box});
  wr["natural"~"^(water|wood|scrub|grassland)$"](${box});
  wr["waterway"="riverbank"](${box});
  wr["landuse"~"^(grass|meadow|village_green|cemetery|recreation_ground|forest|orchard|reservoir|basin|residential|commercial|retail|industrial)$"](${box});
  wr["amenity"="parking"](${box});
  node["natural"="tree"](${box});
);
out geom;`;

const [x0, z0] = project(BBOX.north + PAD, BBOX.west - PAD);
const [x1, z1] = project(BBOX.south - PAD, BBOX.east + PAD);
const rect = [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)];

const json = await overpass(query);
const { areas, trees } = parseLanduse(json.elements, rect);

const counts = Object.fromEntries(KIND_ORDER.map((k) => [k, areas.filter((a) => a.k === k).length]));
const out = {
  meta: {
    source: 'OpenStreetMap',
    license: 'ODbL 1.0',
    attribution: '© OpenStreetMap contributors',
    area: 'Kebayoran Baru, Jakarta Selatan',
    generated: new Date().toISOString().slice(0, 10),
    rect: rect.map(round1),
    counts,
    trees: trees.length / 2,
  },
  areas,
  trees,
};

await fs.mkdir(path.dirname(OUT), { recursive: true });
const text = JSON.stringify(out);
await fs.writeFile(OUT, text);
console.log(`Tulis ${path.relative(process.cwd(), OUT)} — ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`);
console.log('Area per jenis:', counts, '· pohon:', trees.length / 2);
