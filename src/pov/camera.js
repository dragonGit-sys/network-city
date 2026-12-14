/**
 * Hitungan kamera POV. Semua fungsi di sini bebas dari renderer; modul POV
 * yang memasang posisi ke `THREE.PerspectiveCamera`.
 */
import { PLAYER_RADIUS } from './player.js';

export const EYE_HEIGHT = 1.62;
export const HEAD_HEIGHT = 1.5;
export const BOOM_LENGTH = 3.4;
export const BOOM_MIN = 0.3;

/**
 * Berapa panjang boom orang ketiga yang masih bebas. Titik sampel di sepanjang
 * garis dari kepala ke belakang; berhenti sebelum sampel pertama yang menabrak
 * gedung/tiang. `blocked(x,z)` disuntikkan supaya mudah dites.
 */
export function boomFraction(hx, hz, bx, bz, blocked, { samples = 12, min = BOOM_MIN } = {}) {
  for (let i = 1; i <= samples; i += 1) {
    const t = i / samples;
    const x = hx + (bx - hx) * t;
    const z = hz + (bz - hz) * t;
    if (blocked(x, z)) return Math.max(min, (i - 1) / samples);
  }
  return 1;
}

/**
 * Posisi kamera dan titik pandang untuk satu frame.
 * @param {{x:number,z:number,yaw:number,pitch:number}} player
 * @param {'third'|'first'} view
 * @param {(x:number,z:number)=>boolean} blocked tabrakan untuk boom (radius kamera)
 * @returns {{pos:{x:number,y:number,z:number}, look:{x:number,y:number,z:number}, boom:number, headVisible:boolean}}
 */
export function cameraTargets(player, view, blocked) {
  const cp = Math.cos(player.pitch);
  const fx = -Math.sin(player.yaw) * cp;
  const fy = Math.sin(player.pitch);
  const fz = -Math.cos(player.yaw) * cp;

  if (view === 'first') {
    const px = player.x + fx * 0.12;
    const py = EYE_HEIGHT + fy * 0.12;
    const pz = player.z + fz * 0.12;
    return {
      pos: { x: px, y: py, z: pz },
      look: { x: px + fx * 3, y: py + fy * 3, z: pz + fz * 3 },
      boom: 0,
      headVisible: false,
    };
  }

  const hx = player.x;
  const hy = HEAD_HEIGHT;
  const hz = player.z;
  const bx = hx - fx * BOOM_LENGTH;
  const bz = hz - fz * BOOM_LENGTH;
  const boom = boomFraction(hx, hz, bx, bz, blocked);
  const px = hx + (bx - hx) * boom;
  const pz = hz + (bz - hz) * boom;
  const py = hy + 0.55 * boom + 0.12 * (1 - boom);
  let lookY = hy + fy * 2.2;
  // Boom pendek (gang sempit): bidik sedikit ke atas agar badan tidak menutupi layar.
  if (boom < 0.5) lookY += (0.5 - boom) * 1.6;
  return {
    pos: { x: px, y: py, z: pz },
    look: { x: hx + fx * 2.2, y: lookY, z: hz + fz * 2.2 },
    boom,
    headVisible: boom > 0.45,
  };
}

/** Tabrakan kamera memakai radius lebih kecil dari badan. */
export function cameraBlocked(site, x, z, radius = PLAYER_RADIUS * 0.8) {
  if (!site) return false;
  if (site.inBuilding?.(x, z, radius)) return true;
  for (const o of site.obstacles?.values?.() ?? []) {
    if (Math.hypot(o.x - x, o.z - z) < o.r + radius) return true;
  }
  return false;
}
