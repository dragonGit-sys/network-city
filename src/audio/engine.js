/**
 * Mesin audio bersama: satu AudioContext, tiga bus (efek, ambien, musik) ke
 * master. Semua suara disintesis Web Audio, tidak ada berkas audio.
 *
 * Mode suara (disimpan di localStorage):
 *   'all'  : efek + ambien (hujan, kru kerja) + musik pelan
 *   'sfx'  : tanpa musik
 *   'off'  : senyap
 */
const SOUND_KEY = 'jaringan-warga:sound';
export const SOUND_MODES = ['all', 'sfx', 'off'];

let context = null;
let master = null;
const buses = { sfx: null, ambient: null, music: null };
let noise = null;
let mode = readMode();

function readMode() {
  try {
    const v = window.localStorage?.getItem(SOUND_KEY);
    return SOUND_MODES.includes(v) ? v : 'all';
  } catch {
    return 'all';
  }
}

function writeMode(v) {
  try {
    window.localStorage?.setItem(SOUND_KEY, v);
  } catch {
    /* abaikan */
  }
}

/** Context dibuat malas; null bila browser tidak mendukung Web Audio. */
export function ensureContext() {
  if (context) return context;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  context = new Ctor();
  master = context.createGain();
  // Kompresor lembut supaya tumpukan suara (badai + galian + efek) tidak pecah.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 10;
  limiter.ratio.value = 4;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.25;
  master.connect(limiter).connect(context.destination);
  for (const key of Object.keys(buses)) {
    buses[key] = context.createGain();
    buses[key].connect(master);
  }
  applyMode(true);
  // Tab di latar: hentikan audio, lanjut lagi saat kembali.
  document.addEventListener('visibilitychange', () => {
    if (!context) return;
    if (document.hidden) context.suspend?.();
    else if (unlocked) context.resume?.();
  });
  return context;
}

let unlocked = false;
/** Dipanggil dari gestur pengguna (klik Mulai/Lanjutkan). */
export function unlock() {
  const ctx = ensureContext();
  if (!ctx) return;
  unlocked = true;
  if (ctx.state === 'suspended') ctx.resume();
}

export function isUnlocked() {
  return unlocked && context?.state === 'running';
}

function applyMode(instant = false) {
  if (!context) return;
  const t = context.currentTime;
  const set = (node, value) => {
    if (instant) node.gain.setValueAtTime(value, t);
    else node.gain.setTargetAtTime(value, t, 0.08);
  };
  set(master, mode === 'off' ? 0 : 1);
  set(buses.sfx, 1);
  set(buses.ambient, 1);
  set(buses.music, mode === 'all' ? 1 : 0);
}

export function getSoundMode() {
  return mode;
}

export function setSoundMode(next) {
  if (!SOUND_MODES.includes(next)) return false;
  mode = next;
  writeMode(next);
  applyMode();
  return true;
}

export function isMuted() {
  return mode === 'off';
}

/** Bus tujuan: 'sfx' | 'ambient' | 'music'. */
export function bus(name) {
  ensureContext();
  return buses[name] ?? master;
}

/** Buffer derau putih 2 detik, dipakai ulang untuk hujan, galian, petir. */
export function noiseBuffer() {
  const ctx = ensureContext();
  if (!ctx) return null;
  if (noise) return noise;
  const length = ctx.sampleRate * 2;
  noise = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return noise;
}

/** Sumber derau berulang (belum di-start). */
export function noiseSource() {
  const ctx = ensureContext();
  const buffer = noiseBuffer();
  if (!ctx || !buffer) return null;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  return src;
}
