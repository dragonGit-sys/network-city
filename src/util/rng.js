/** Random deterministik: semua isi kota & tiket bisa direproduksi dari satu seed. */
export function mulberry32(a) {
  let t = a >>> 0;
  const next = function next() {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  /** Posisi internal, untuk simpan/muat: mulberry32(next.getState()) melanjutkan urutan yang sama. */
  next.getState = () => t;
  return next;
}

export const range = (rng, min, max) => min + rng() * (max - min);

export const intBetween = (rng, min, max) => Math.floor(min + rng() * (max - min + 1));

export const pick = (rng, list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

export function shuffle(rng, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
