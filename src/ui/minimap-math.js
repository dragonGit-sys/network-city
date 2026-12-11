/**
 * Transformasi dunia (meter) ↔ minimap (piksel), utara di atas.
 * Skala seragam supaya bentuk kota tidak gepeng; sisa ruang dibagi rata.
 */
export function makeMapTransform(bounds, size, pad = 6) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);
  const scale = (size - pad * 2) / Math.max(w, h);
  const offX = pad + (size - pad * 2 - w * scale) / 2;
  const offY = pad + (size - pad * 2 - h * scale) / 2;
  return {
    scale,
    toMap(x, z) {
      return [offX + (x - minX) * scale, offY + (z - minZ) * scale];
    },
    toWorld(u, v) {
      return [minX + (u - offX) / scale, minZ + (v - offY) / scale];
    },
  };
}
