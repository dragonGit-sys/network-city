/**
 * Efek suara singkat (one-shot). Disintesis Web Audio lewat engine.js.
 * Suara kerja berulang (galian, kru tiang) dan cuaca ada di ambient.js.
 */
import { ensureContext, unlock, isMuted, bus, noiseBuffer, setSoundMode } from './engine.js';

function ready() {
  if (isMuted()) return null;
  const ctx = ensureContext();
  if (!ctx || ctx.state !== 'running') return null;
  return ctx;
}

/** Envelope serang cepat lalu luruh eksponensial. */
function envelope(ctx, start, peak, duration, attack = 0.012) {
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  return amp;
}

export function tone({ freq = 440, to = null, duration = 0.12, type = 'sine', gain = 0.05, delay = 0, attack = 0.012, out = 'sfx' }) {
  const ctx = ready();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = envelope(ctx, start, gain, duration, attack);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + duration);
  osc.connect(amp).connect(bus(out));
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

/**
 * Ledakan derau tersaring: gesekan tanah, kerikil, petir.
 * `to` menggeser frekuensi filter sepanjang durasi.
 */
export function noiseBurst({ freq = 1000, to = null, q = 1, filter = 'bandpass', duration = 0.2, gain = 0.05, delay = 0, attack = 0.01, out = 'sfx' }) {
  const ctx = ready();
  const buffer = noiseBuffer();
  if (!ctx || !buffer) return;
  const start = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true; // buffer 2 dtk: gemuruh petir lebih panjang dari itu
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, start);
  if (to) f.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + duration);
  f.Q.value = q;
  const amp = envelope(ctx, start, gain, duration, attack);
  src.connect(f).connect(amp).connect(bus(out));
  src.start(start, Math.random() * 1.5);
  src.stop(start + duration + 0.05);
}

/** Dentang logam: parsial tak harmonis luruh cepat (kunci pas di tiang besi). */
export function clank({ delay = 0, gain = 0.035, pitch = 1, out = 'sfx' } = {}) {
  const partials = [
    [523, 0.45],
    [1371, 0.3],
    [2213, 0.18],
    [3170, 0.1],
  ];
  for (const [f, g] of partials) {
    tone({ freq: f * pitch, duration: 0.18 + g * 0.5, type: 'sine', gain: gain * g * 2, delay, attack: 0.002, out });
  }
  noiseBurst({ freq: 4200, filter: 'highpass', q: 0.7, duration: 0.03, gain: gain * 0.8, delay, attack: 0.001, out });
}

/** Debam berat: kabinet/tiang menyentuh tanah, cor beton. */
export function thud({ delay = 0, gain = 0.07, out = 'sfx' } = {}) {
  tone({ freq: 110, to: 42, duration: 0.28, type: 'sine', gain, delay, attack: 0.004, out });
  noiseBurst({ freq: 380, to: 120, filter: 'lowpass', q: 0.8, duration: 0.22, gain: gain * 0.7, delay, attack: 0.003, out });
}

/** Satu cangkulan/gali: gesekan tanah lalu kerikil jatuh. */
export function dig({ delay = 0, gain = 0.045, out = 'sfx' } = {}) {
  noiseBurst({ freq: 1400, to: 380, q: 1.4, duration: 0.34, gain, delay, attack: 0.03, out });
  for (let i = 0; i < 4; i += 1) {
    noiseBurst({
      freq: 2200 + Math.random() * 1600,
      q: 6,
      duration: 0.05,
      gain: gain * 0.5,
      delay: delay + 0.3 + i * 0.05 + Math.random() * 0.04,
      attack: 0.002,
      out,
    });
  }
  noiseBurst({ freq: 260, filter: 'lowpass', duration: 0.18, gain: gain * 0.8, delay: delay + 0.32, attack: 0.004, out });
}

/** Kunci ratchet: deretan klik cepat (baut kabinet ODC dikencangkan). */
export function ratchet({ delay = 0, gain = 0.03, clicks = 6, out = 'sfx' } = {}) {
  for (let i = 0; i < clicks; i += 1) {
    noiseBurst({ freq: 3200, q: 8, duration: 0.025, gain, delay: delay + i * 0.055, attack: 0.001, out });
  }
}

/** Gemuruh petir; `near` menambah retakan tajam di awal. */
export function thunder({ near = Math.random() < 0.4, gain = 0.16 } = {}) {
  const delay = near ? 0 : 0.4 + Math.random() * 1.2;
  if (near) noiseBurst({ freq: 2400, filter: 'highpass', duration: 0.35, gain: gain * 0.5, attack: 0.002, out: 'ambient' });
  noiseBurst({ freq: 220, to: 60, filter: 'lowpass', q: 0.6, duration: 2.8 + Math.random() * 1.5, gain, delay, attack: near ? 0.02 : 0.25, out: 'ambient' });
  noiseBurst({ freq: 90, filter: 'lowpass', q: 0.5, duration: 3.6, gain: gain * 0.8, delay: delay + 0.15, attack: 0.4, out: 'ambient' });
}

export const sfx = {
  unlock,
  /** Kompatibilitas lama: true = senyap, false = semua suara. */
  mute(value) {
    setSoundMode(value ? 'off' : 'all');
  },
  click() {
    tone({ freq: 640, duration: 0.05, type: 'triangle', gain: 0.03 });
  },
  install() {
    tone({ freq: 320, to: 720, duration: 0.22, type: 'triangle', gain: 0.06 });
    tone({ freq: 960, duration: 0.16, type: 'sine', gain: 0.04, delay: 0.16 });
  },
  /** Mulai bangun (umum): dua ketukan palu rendah. */
  build() {
    tone({ freq: 150, to: 110, duration: 0.08, type: 'square', gain: 0.035 });
    tone({ freq: 160, to: 115, duration: 0.08, type: 'square', gain: 0.035, delay: 0.16 });
  },
  /** Tiang ODP mulai ditegakkan: debam tiang lalu dua dentang klem. */
  buildOdp() {
    thud({ gain: 0.08 });
    clank({ delay: 0.32, gain: 0.04 });
    clank({ delay: 0.6, gain: 0.035, pitch: 1.06 });
  },
  /** Kabinet ODC diturunkan: debam berat dan baut dikencangkan. */
  buildOdc() {
    thud({ gain: 0.1 });
    thud({ delay: 0.18, gain: 0.05 });
    ratchet({ delay: 0.5 });
  },
  /** Tiang/ODP berdiri: dentang terakhir lalu nada naik. */
  installNode(kind) {
    if (kind === 'odp') clank({ gain: 0.04, pitch: 1.12 });
    else ratchet({ clicks: 4 });
    tone({ freq: 320, to: 720, duration: 0.22, type: 'triangle', gain: 0.05, delay: 0.12 });
    tone({ freq: 960, duration: 0.16, type: 'sine', gain: 0.035, delay: 0.28 });
  },
  /** Tiang penyangga dipasang langsung. */
  pole() {
    thud({ gain: 0.06 });
    clank({ delay: 0.22, gain: 0.03, pitch: 0.92 });
  },
  /** Kru kabel berangkat: galian = cangkul pertama, udara = winch. */
  workStart(mode) {
    if (mode === 'galian') {
      dig({ gain: 0.06 });
      dig({ delay: 0.55, gain: 0.05 });
    } else {
      tone({ freq: 180, to: 420, duration: 0.6, type: 'sawtooth', gain: 0.018 });
      clank({ delay: 0.55, gain: 0.03 });
    }
  },
  success() {
    tone({ freq: 523, duration: 0.14, type: 'sine', gain: 0.05 });
    tone({ freq: 784, duration: 0.2, type: 'sine', gain: 0.05, delay: 0.1 });
  },
  fail() {
    tone({ freq: 220, to: 110, duration: 0.32, type: 'sawtooth', gain: 0.045 });
  },
  alarm() {
    tone({ freq: 880, duration: 0.14, type: 'square', gain: 0.035 });
    tone({ freq: 660, duration: 0.16, type: 'square', gain: 0.03, delay: 0.18 });
  },
  dispatch() {
    tone({ freq: 300, to: 520, duration: 0.3, type: 'sine', gain: 0.04 });
  },
  day() {
    tone({ freq: 392, duration: 0.18, type: 'sine', gain: 0.04 });
    tone({ freq: 587, duration: 0.26, type: 'sine', gain: 0.04, delay: 0.14 });
  },
};
