/**
 * Tiga tingkat kualitas render:
 * - high: bayangan + AO + bloom
 * - mid: bayangan + bloom, tanpa AO
 * - low: tanpa post-processing dan bayangan, resolusi dibatasi
 */
export const QUALITY_LEVELS = ['low', 'mid', 'high'];

export const QUALITY_SETTINGS = {
  high: { shadows: true, ao: true, bloom: true, post: true, pixelRatio: 1.75 },
  mid: { shadows: true, ao: false, bloom: true, post: true, pixelRatio: 1.5 },
  low: { shadows: false, ao: false, bloom: false, post: false, pixelRatio: 1.25 },
};

/** Ambang rata-rata waktu frame (ms) sebelum turun satu tingkat. */
export const DOWNGRADE_MS = { high: 26, mid: 34 };

/**
 * Turun satu tingkat kalau frame lambat. Tidak pernah naik sendiri supaya
 * kualitas tidak naik-turun terus; pemain bisa menaikkannya lewat dock.
 */
export function nextQuality(avgMs, current) {
  if (!Number.isFinite(avgMs)) return current;
  if (current === 'high' && avgMs > DOWNGRADE_MS.high) return 'mid';
  if (current === 'mid' && avgMs > DOWNGRADE_MS.mid) return 'low';
  return current;
}

/** Renderer software (SwiftShader, llvmpipe) langsung ke low. */
export function isSoftwareGpu(name) {
  return /swiftshader|llvmpipe|software|basic render/i.test(String(name ?? ''));
}
