/**
 * Matematika kamera dan tampilan yang murni: dipakai kamera ortho, skala,
 * dan preview jam langit.
 */

/** Setengah tinggi frustum ortho yang setara dengan kamera perspektif sejauh `dist`. */
export function orthoHalfHeight(dist, fovDeg) {
  return dist * Math.tan((fovDeg * Math.PI) / 360);
}

/** Meter per piksel di titik fokus, untuk kedua jenis kamera (keduanya setara di fokus). */
export function metersPerPixel(dist, fovDeg, viewportHeight) {
  return (orthoHalfHeight(dist, fovDeg) * 2) / Math.max(1, viewportHeight);
}

/** Jam langit: preview (jam desimal) kalau ada, kalau tidak jam shift game. */
export function effectiveHour(gameClockMinutes, preview) {
  if (preview != null && Number.isFinite(preview)) return ((preview % 24) + 24) % 24;
  return (((gameClockMinutes ?? 0) / 60) % 24 + 24) % 24;
}

/** Panjang bilah skala yang "bulat" (10, 20, 50, 100 ...) untuk lebar target piksel. */
export function niceScale(mpp, targetPx = 90) {
  const raw = mpp * targetPx;
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-6)));
  const steps = [1, 2, 5, 10];
  let meters = pow;
  for (const s of steps) if (s * pow <= raw) meters = s * pow;
  return { meters, px: meters / mpp };
}

/** Titik pan di dalam lingkaran radius `radius` (meter), arahnya dipertahankan. */
export function clampToCircle(x, z, radius) {
  const len = Math.hypot(x, z);
  if (!(radius > 0) || len <= radius) return [x, z];
  return [(x / len) * radius, (z / len) * radius];
}
