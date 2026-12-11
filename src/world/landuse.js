import * as THREE from 'three';
import { kindColor, unflatten, triangulateRing, LANDUSE_Y } from './landuse-geo.js';

export async function loadLanduse(url = 'data/landuse.json') {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    // Tanpa landuse kota tetap bisa dimainkan; tanahnya saja yang polos.
    return null;
  }
}

/**
 * Taman, lapangan, parkir dan landuse lain sebagai satu mesh datar ber-vertex
 * color; air dipisah karena butuh material yang memantulkan langit.
 */
export function buildLanduse(data) {
  const group = new THREE.Group();
  group.name = 'landuse';
  const areas = (data?.areas ?? []).map((a) => ({ kind: a.k, ring: unflatten(a.p) }));
  const trees = data?.trees ?? [];
  if (!areas.length) return { group, areas, trees };

  const land = { pos: [], col: [] };
  const water = { pos: [] };
  const color = new THREE.Color();

  areas.forEach((area, index) => {
    const tris = triangulateRing(area.ring);
    if (!tris.length) return;
    // Selisih kecil per area mencegah z-fighting antar poligon sejenis yang bertumpuk.
    const y = (LANDUSE_Y[area.kind] ?? 0.05) + (index % 7) * 0.001;
    if (area.kind === 'water') {
      for (const i of tris) water.pos.push(area.ring[i][0], y, area.ring[i][1]);
      return;
    }
    color.setHex(kindColor(area.kind));
    const jitter = 0.94 + ((index * 53) % 13) / 100;
    for (const i of tris) {
      land.pos.push(area.ring[i][0], y, area.ring[i][1]);
      land.col.push(color.r * jitter, color.g * jitter, color.b * jitter);
    }
  });

  const flatGeometry = (positions) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.computeBoundingSphere();
    return geometry;
  };

  if (land.pos.length) {
    const geometry = flatGeometry(land.pos);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(land.col, 3));
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    mesh.receiveShadow = true;
    mesh.name = 'landuse-darat';
    group.add(mesh);
  }

  if (water.pos.length) {
    const mesh = new THREE.Mesh(
      flatGeometry(water.pos),
      new THREE.MeshStandardMaterial({
        color: kindColor('water'),
        roughness: 0.12,
        metalness: 0.15,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    mesh.receiveShadow = true;
    mesh.name = 'air';
    group.add(mesh);
  }

  return { group, areas, trees };
}
