/**
 * Ubah elemen Overpass (way/relation/node) menjadi area landuse dan titik pohon
 * dalam meter lokal. Fungsi murni supaya bisa dites tanpa jaringan.
 */
import { project, simplify, ringArea, round1 } from './geo.mjs';

/** Urutan gambar: yang lebih awal ditimpa yang belakangan. */
export const KIND_ORDER = ['residential', 'commercial', 'grass', 'park', 'wood', 'pitch', 'parking', 'water'];

const MIN_AREA = 40;

export function classify(tags = {}) {
  const { leisure, natural, landuse, amenity, waterway, water } = tags;
  if (natural === 'water' || water || waterway === 'riverbank' || landuse === 'reservoir' || landuse === 'basin') {
    return 'water';
  }
  if (leisure === 'pitch' || leisure === 'sports_centre' || leisure === 'stadium' || leisure === 'playground' || leisure === 'track') {
    return 'pitch';
  }
  if (leisure === 'park' || leisure === 'garden' || leisure === 'nature_reserve') return 'park';
  if (natural === 'wood' || landuse === 'forest' || landuse === 'orchard') return 'wood';
  if (
    natural === 'scrub' || natural === 'grassland' || landuse === 'grass' || landuse === 'meadow' ||
    landuse === 'village_green' || landuse === 'cemetery' || landuse === 'recreation_ground' || leisure === 'golf_course'
  ) {
    return 'grass';
  }
  if (amenity === 'parking' && tags.parking !== 'underground' && tags.parking !== 'multi-storey') return 'parking';
  if (landuse === 'residential') return 'residential';
  if (landuse === 'commercial' || landuse === 'retail' || landuse === 'industrial') return 'commercial';
  return null;
}

/** Sutherland–Hodgman: potong poligon ke persegi panjang [minX,minZ,maxX,maxZ]. */
export function clipRing(ring, rect) {
  const [minX, minZ, maxX, maxZ] = rect;
  const edges = [
    (p) => p[0] >= minX, (a, b) => lerpAt(a, b, 0, minX),
    (p) => p[0] <= maxX, (a, b) => lerpAt(a, b, 0, maxX),
    (p) => p[1] >= minZ, (a, b) => lerpAt(a, b, 1, minZ),
    (p) => p[1] <= maxZ, (a, b) => lerpAt(a, b, 1, maxZ),
  ];
  let out = ring;
  for (let e = 0; e < edges.length; e += 2) {
    const inside = edges[e];
    const cut = edges[e + 1];
    const input = out;
    out = [];
    if (!input.length) break;
    for (let i = 0; i < input.length; i += 1) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cut(prev, cur));
        out.push(cur);
      } else if (pi) {
        out.push(cut(prev, cur));
      }
    }
  }
  return out;
}

function lerpAt(a, b, axis, value) {
  const t = (value - a[axis]) / (b[axis] - a[axis]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const toPts = (geometry) =>
  (geometry ?? [])
    .filter((g) => g && Number.isFinite(g.lat) && Number.isFinite(g.lon))
    .map((g) => project(g.lat, g.lon));

const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;

/** Sambung potongan way outer dari relation menjadi ring tertutup. */
export function stitch(lines) {
  const pool = lines.filter((l) => l.length >= 2).map((l) => l.slice());
  const rings = [];
  while (pool.length) {
    let ring = pool.shift();
    let grown = true;
    while (!same(ring[0], ring.at(-1)) && grown) {
      grown = false;
      for (let i = 0; i < pool.length; i += 1) {
        const l = pool[i];
        if (same(ring.at(-1), l[0])) ring = ring.concat(l.slice(1));
        else if (same(ring.at(-1), l.at(-1))) ring = ring.concat(l.slice(0, -1).reverse());
        else continue;
        pool.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (ring.length >= 4 && same(ring[0], ring.at(-1))) rings.push(ring);
  }
  return rings;
}

function finishRing(pts, rect) {
  let ring = same(pts[0], pts.at(-1)) ? pts.slice(0, -1) : pts.slice();
  if (ring.length < 3) return null;
  ring = clipRing(ring, rect);
  if (ring.length < 3) return null;
  ring = simplify([...ring, ring[0]], 1.5).slice(0, -1);
  if (ring.length < 3 || ringArea(ring) < MIN_AREA) return null;
  return ring;
}

export function parseLanduse(elements, rect) {
  const areas = [];
  const trees = [];
  for (const el of elements) {
    if (el.type === 'node') {
      if (el.tags?.natural !== 'tree' || !Number.isFinite(el.lat)) continue;
      const [x, z] = project(el.lat, el.lon);
      if (x < rect[0] || x > rect[2] || z < rect[1] || z > rect[3]) continue;
      trees.push(round1(x), round1(z));
      continue;
    }
    const kind = classify(el.tags);
    if (!kind) continue;
    let rings = [];
    if (el.type === 'way') {
      rings = [toPts(el.geometry)];
    } else if (el.type === 'relation') {
      const outers = (el.members ?? []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === ''));
      rings = stitch(outers.map((m) => toPts(m.geometry)));
    }
    for (const pts of rings) {
      if (pts.length < 3) continue;
      const ring = finishRing(pts, rect);
      if (!ring) continue;
      areas.push({ k: kind, p: ring.flatMap(([x, z]) => [round1(x), round1(z)]) });
    }
  }
  areas.sort((a, b) => KIND_ORDER.indexOf(a.k) - KIND_ORDER.indexOf(b.k));
  return { areas, trees };
}
