/**
 * Gerak pemain POV di kota. Modul ini sengaja murni (tanpa DOM/Three) supaya
 * tabrakan dan pencarian titik berdiri bisa dites dengan `node:test`.
 *
 * Kota memakai satuan meter, sumbu +x timur, +z selatan, y ke atas. Arah depan
 * untuk yaw 0 adalah -z (utara), sama seperti kamera di `CameraRig`.
 */

export const PLAYER_RADIUS = 0.34;
export const WALK_SPEED = 2.7;
export const RUN_SPEED = 4.4;
/** Sub-langkah tabrakan ≤15 cm: fps rendah tidak boleh membuat pemain menembus dinding. */
export const SUBSTEP = 0.15;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Interpolasi sudut lewat jalur terpendek (radian). */
export function angleLerp(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/** Yaw yang menghadap dari (x,z) ke (tx,tz). */
export function yawToFace(x, z, tx, tz) {
  return Math.atan2(-(tx - x), -(tz - z));
}

/** Vektor arah pandang dari yaw/pitch (yaw 0 = utara/-z). */
export function viewDirection(yaw, pitch = 0) {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/**
 * Titik (x,z) menabrak gedung, tiang, ODP/ODC, atau POP?
 * `site` cukup menyediakan `inBuilding(x,z,r)` dan `obstacles` (Map berisi {x,z,r}).
 */
export function isBlocked(site, x, z, radius = PLAYER_RADIUS) {
  if (!site) return false;
  if (site.inBuilding?.(x, z, radius)) return true;
  const obstacles = site.obstacles;
  if (!obstacles) return false;
  for (const o of obstacles.values()) {
    if (Math.hypot(o.x - x, o.z - z) < o.r + radius + 0.05) return true;
  }
  return false;
}

/**
 * Cari titik berdiri terdekat dari (x,z). Cincin dicari berurutan supaya
 * pemain muncul di sisi terdekat, bukan di seberang blok. Titik di trotoar/
 * bahu jalan sedikit diutamakan agar tidak muncul di tengah gedung.
 */
export function findSpawn(site, x, z, { radius = PLAYER_RADIUS, max = 36, step = 1.2 } = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (!isBlocked(site, x, z, radius)) return { x, z, clearance: site?.roadClearance?.(x, z, 40) ?? 0 };

  let best = null;
  let bestScore = Infinity;
  const rings = Math.ceil(max / step);
  for (let ring = 1; ring <= rings; ring += 1) {
    const r = ring * step;
    const steps = Math.max(8, Math.round((Math.PI * 2 * r) / 1.6));
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (isBlocked(site, px, pz, radius)) continue;
      const clearance = site?.roadClearance?.(px, pz, 40) ?? 0;
      // Dekat dengan klik, dan jelas di luar dinding. Trotoar (0..4 m dari aspal)
      // lebih disukai daripada taman di tengah blok.
      const roadPenalty = clearance > 6 ? (clearance - 6) * 0.08 : 0;
      const score = r + roadPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = { x: px, z: pz, clearance };
      }
    }
    // Cincin berikutnya lebih jauh; kalau sudah dapat titik di cincin ini,
    // tidak perlu mencari sampai batas maksimum.
    if (best && r >= step * 2) break;
  }
  return best;
}

/** Titik masih di dalam batas jelajah kerja? */
export function withinBounds(x, z, bounds) {
  if (!bounds || !(bounds.r > 0)) return true;
  return Math.hypot(x - bounds.x, z - bounds.z) <= bounds.r;
}

/**
 * Gerakkan pemain satu langkah. Mengembalikan arah gerak yang benar-benar
 * dipakai (untuk animasi dan rotasi badan).
 */
export function movePlayer(
  player,
  { forward = 0, strafe = 0, run = false, dt = 0, site = null, radius = PLAYER_RADIUS, bounds = null } = {},
) {
  const len = Math.hypot(forward, strafe);
  if (len < 0.01 || dt <= 0) return { moved: false, dx: 0, dz: 0, distance: 0 };

  const f = forward / Math.max(1, len);
  const s = strafe / Math.max(1, len);
  const sy = Math.sin(player.yaw);
  const cy = Math.cos(player.yaw);
  // maju = (-sin yaw, -cos yaw), kanan = (cos yaw, -sin yaw)
  const dirX = -sy * f + cy * s;
  const dirZ = -cy * f - sy * s;
  const speed = run ? RUN_SPEED : WALK_SPEED;
  const total = speed * dt * Math.min(1, len);
  const steps = Math.max(1, Math.ceil(total / SUBSTEP));
  const part = total / steps;
  const canStand = (x, z) => withinBounds(x, z, bounds) && !isBlocked(site, x, z, radius);
  let moved = 0;

  for (let i = 0; i < steps; i += 1) {
    const nx = player.x + dirX * part;
    const nz = player.z + dirZ * part;
    if (canStand(nx, nz)) {
      player.x = nx;
      player.z = nz;
      moved += part;
      continue;
    }
    // Geser di dinding: coba sumbu x lalu sumbu z.
    if (dirX && canStand(nx, player.z)) {
      player.x = nx;
      moved += Math.abs(dirX * part);
    }
    if (dirZ && canStand(player.x, nz)) {
      player.z = nz;
      moved += Math.abs(dirZ * part);
    }
  }

  return {
    moved: moved > 0.0001,
    dx: dirX,
    dz: dirZ,
    distance: moved,
  };
}

/** Batasi pitch supaya leher tidak menekuk terbalik. */
export function clampPitch(pitch) {
  return clamp(pitch, -1.15, 1.15);
}
