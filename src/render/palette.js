import { Color } from 'three';

/**
 * Keyframe cahaya per jam. Siang dibuat cerah dan netral seperti foto udara;
 * fajar dan senja hangat; malam biru gelap dengan jendela menyala.
 * fog: warna kabut (≈ cakrawala), sun: warna matahari, sky/ground: hemisphere,
 * envI: kekuatan pantulan langit, night: 0..1 untuk lampu jendela.
 */
export const PALETTE = [
  { h: 0, fog: 0x1a2638, sun: 0x9fb4dc, sky: 0x4a5f86, ground: 0x1c2433, sunI: 0.55, hemiI: 0.75, exp: 1.08, fogD: 0.00034, envI: 0.12, night: 1 },
  { h: 5, fog: 0x1d2a3c, sun: 0x9fb4dc, sky: 0x4d6288, ground: 0x1e2635, sunI: 0.55, hemiI: 0.75, exp: 1.08, fogD: 0.00033, envI: 0.12, night: 1 },
  { h: 6.2, fog: 0xc79a84, sun: 0xffa772, sky: 0xa8a0b0, ground: 0x3a3226, sunI: 1.04, hemiI: 0.48, exp: 1.0, fogD: 0.00034, envI: 0.135, night: 0.45 },
  { h: 7.5, fog: 0xc6d4dc, sun: 0xffe2bd, sky: 0xc4dcef, ground: 0x4a5236, sunI: 2.08, hemiI: 0.57, exp: 1.0, fogD: 0.00026, envI: 0.24, night: 0 },
  { h: 12, fog: 0xc9dbe6, sun: 0xfff6e8, sky: 0xd2e6f6, ground: 0x56603e, sunI: 2.56, hemiI: 0.6, exp: 1.0, fogD: 0.00022, envI: 0.3, night: 0 },
  { h: 16, fog: 0xcfd9de, sun: 0xffe7c4, sky: 0xcfe0ee, ground: 0x545a3b, sunI: 2.32, hemiI: 0.57, exp: 1.0, fogD: 0.00024, envI: 0.27, night: 0 },
  { h: 17.8, fog: 0xe0ad86, sun: 0xff9a58, sky: 0xd3a890, ground: 0x3c2e22, sunI: 1.28, hemiI: 0.45, exp: 1.0, fogD: 0.0003, envI: 0.165, night: 0.25 },
  { h: 18.8, fog: 0x4a4760, sun: 0xb79cc4, sky: 0x5e5f86, ground: 0x221e2a, sunI: 0.6, hemiI: 0.62, exp: 1.04, fogD: 0.00032, envI: 0.12, night: 0.85 },
  { h: 20, fog: 0x1a2638, sun: 0x9fb4dc, sky: 0x4a5f86, ground: 0x1c2433, sunI: 0.55, hemiI: 0.75, exp: 1.08, fogD: 0.00034, envI: 0.12, night: 1 },
  { h: 24, fog: 0x1a2638, sun: 0x9fb4dc, sky: 0x4a5f86, ground: 0x1c2433, sunI: 0.55, hemiI: 0.75, exp: 1.08, fogD: 0.00034, envI: 0.12, night: 1 },
];

const COLOR_KEYS = ['fog', 'sun', 'sky', 'ground'];
const NUMBER_KEYS = ['sunI', 'hemiI', 'exp', 'fogD', 'envI', 'night'];

/** Jam apa pun (termasuk negatif atau ≥ 24) dibungkus ke [0, 24). */
export function wrapHour(hour) {
  return ((hour % 24) + 24) % 24;
}

export function samplePalette(hour, palette = PALETTE) {
  const h = wrapHour(hour);
  let a = palette[0];
  let b = palette[palette.length - 1];
  for (let i = 0; i < palette.length - 1; i += 1) {
    if (h >= palette[i].h && h <= palette[i + 1].h) {
      a = palette[i];
      b = palette[i + 1];
      break;
    }
  }
  const t = b.h === a.h ? 0 : (h - a.h) / (b.h - a.h);
  const out = { t, from: a.h, to: b.h };
  const tmp = new Color();
  for (const key of COLOR_KEYS) out[key] = new Color(a[key]).lerp(tmp.setHex(b[key]), t);
  for (const key of NUMBER_KEYS) out[key] = a[key] + (b[key] - a[key]) * t;
  return out;
}

/** Arah matahari (bukan ternormalisasi) dari jam: terbit 06:00 timur, terbenam 18:00 barat. */
export function sunDirection(hour) {
  const angle = ((wrapHour(hour) - 6) / 12) * Math.PI;
  const elev = Math.sin(angle);
  return {
    x: Math.cos(angle) * 640,
    y: 120 + Math.max(0, elev) * 840 + Math.min(0, elev) * 300,
    z: -260 + Math.sin(angle * 0.6) * 220,
    elev,
  };
}
