let context = null;
let muted = false;

function ensureContext() {
  if (context) return context;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  context = new Ctor();
  return context;
}

function tone({ freq = 440, to = null, duration = 0.12, type = 'sine', gain = 0.05, delay = 0 }) {
  if (muted) return;
  const ctx = ensureContext();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + duration);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export const sfx = {
  unlock() {
    const ctx = ensureContext();
    if (ctx && ctx.state === 'suspended') ctx.resume();
  },
  mute(value) {
    muted = value;
  },
  click() {
    tone({ freq: 640, duration: 0.05, type: 'triangle', gain: 0.03 });
  },
  install() {
    tone({ freq: 320, to: 720, duration: 0.22, type: 'triangle', gain: 0.06 });
    tone({ freq: 960, duration: 0.16, type: 'sine', gain: 0.04, delay: 0.16 });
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
