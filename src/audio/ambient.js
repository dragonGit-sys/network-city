/**
 * Suara latar yang berjalan terus, dipanggil tiap frame dari main.js:
 *  - musik pelan generatif (pad akor + denting) saat cuaca normal
 *  - kicau burung siang / jangkrik malam
 *  - hujan (derau tersaring + tetesan), badai (angin + petir)
 *  - kru kerja: mesin + cangkul untuk galian, winch + dentang untuk kabel udara,
 *    dentang kunci saat tiang ODP / kabinet ODC dibangun
 * Volume kru mengecil kalau kamera jauh dari lokasi kerja.
 */
import { ensureContext, isUnlocked, bus, noiseSource } from './engine.js';
import { tone, clank, dig, ratchet, thud, thunder } from './sfx.js';

const midi = (n) => 440 * 2 ** ((n - 69) / 12);

// Progresi lambat D mayor: Dmaj9 → Bm9 → Gmaj9 → A6sus (nada MIDI).
const CHORDS = [
  [50, 57, 61, 64],
  [47, 54, 57, 61],
  [43, 50, 54, 57],
  [45, 52, 57, 59],
];
const CHORD_SECONDS = 9;
const PENTATONIC = [62, 64, 66, 69, 71, 74, 76, 78];

/** Target level per cuaca: musik, hujan, angin. */
const WEATHER_MIX = {
  cerah: { music: 1, rain: 0, wind: 0, birds: 1 },
  berawan: { music: 0.85, rain: 0, wind: 0.08, birds: 0.5 },
  hujan: { music: 0.35, rain: 0.65, wind: 0.15, birds: 0 },
  badai: { music: 0, rain: 1, wind: 0.7, birds: 0 },
};

const rand = (a, b) => a + Math.random() * (b - a);

export function createAmbient() {
  let nodes = null;
  let level = { music: 0, rain: 0, wind: 0, birds: 0 };
  let nextChordAt = 0;
  let chordIndex = 0;
  const timers = { bell: 3, drop: 0, thunder: rand(5, 10), bird: rand(2, 6), cricket: 1, dig: 0.6, aerial: 1.5, odp: 0.4, odc: 0.8 };

  function build(ctx) {
    const ambient = bus('ambient');
    const music = bus('music');
    const gain = (value = 0) => {
      const g = ctx.createGain();
      g.gain.value = value;
      return g;
    };
    const filter = (type, freq, q = 0.7) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      return f;
    };

    // ---- hujan: desis halus + lapis rendah (air di atap & aspal)
    const rainGain = gain(0);
    const hiss = noiseSource();
    hiss.connect(filter('highpass', 600)).connect(filter('lowpass', 6000)).connect(gain(0.55)).connect(rainGain);
    const patter = noiseSource();
    patter.connect(filter('lowpass', 900)).connect(gain(0.8)).connect(rainGain);
    rainGain.connect(ambient);
    hiss.start(0, 0.3);
    patter.start(0, 1.1);

    // ---- angin: derau band-pass yang frekuensinya diayun pelan
    const windGain = gain(0);
    const wind = noiseSource();
    const windBand = filter('bandpass', 420, 0.9);
    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.07;
    const windDepth = gain(260);
    windLfo.connect(windDepth).connect(windBand.frequency);
    wind.connect(windBand).connect(windGain).connect(ambient);
    wind.start(0, 0.7);
    windLfo.start();

    // ---- musik: pad → lowpass hangat → gema sederhana (delay umpan balik)
    const musicGain = gain(0);
    const warm = filter('lowpass', 1600, 0.4);
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.62;
    const feedback = gain(0.38);
    const wet = gain(0.32);
    musicGain.connect(warm);
    warm.connect(music);
    warm.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(filter('lowpass', 2200)).connect(wet).connect(music);

    // ---- mesin kru: sawtooth rendah, diberi "chug" diesel lewat LFO amplitudo
    const engineGain = gain(0);
    const engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    engine.frequency.value = 52;
    const engine2 = ctx.createOscillator();
    engine2.type = 'square';
    engine2.frequency.value = 26.3;
    const chug = gain(0.6);
    const chugLfo = ctx.createOscillator();
    chugLfo.frequency.value = 8.5;
    const chugDepth = gain(0.4);
    chugLfo.connect(chugDepth).connect(chug.gain);
    const engineTone = filter('lowpass', 240, 1.2);
    engine.connect(engineTone);
    engine2.connect(gain(0.5)).connect(engineTone);
    engineTone.connect(chug).connect(engineGain).connect(ambient);
    engine.start();
    engine2.start();
    chugLfo.start();

    return { rainGain, windGain, musicGain, warm, engineGain, engine, chugLfo };
  }

  function ramp(param, value, ctx, tc = 1.2) {
    param.setTargetAtTime(value, ctx.currentTime, tc);
  }

  // ------------------------------------------------------------ musik

  function scheduleChord(ctx, at, notes, gainScale) {
    const attack = 3;
    const hold = CHORD_SECONDS - 1;
    const release = 4.5;
    for (const n of notes) {
      const f = midi(n);
      for (const [type, detune, g] of [
        ['sine', 0, 0.011],
        ['triangle', 5, 0.006],
      ]) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = f;
        osc.detune.value = detune;
        const amp = ctx.createGain();
        amp.gain.setValueAtTime(0, at);
        amp.gain.linearRampToValueAtTime(g * gainScale, at + attack);
        amp.gain.setValueAtTime(g * gainScale, at + hold);
        amp.gain.linearRampToValueAtTime(0, at + hold + release);
        osc.connect(amp).connect(nodes.musicGain);
        osc.start(at);
        osc.stop(at + hold + release + 0.1);
      }
    }
  }

  function bell(ctx, night) {
    const n = PENTATONIC[Math.floor(Math.random() * (night ? 5 : PENTATONIC.length))];
    const at = ctx.currentTime + 0.05;
    for (const [mul, g, dur] of [
      [1, 0.022, 2.6],
      [2, 0.006, 1.2],
      [3.01, 0.003, 0.7],
    ]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = midi(n) * mul;
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0.0001, at);
      amp.gain.exponentialRampToValueAtTime(g, at + 0.02);
      amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(amp).connect(nodes.musicGain);
      osc.start(at);
      osc.stop(at + dur + 0.05);
    }
  }

  function updateMusic(ctx, dt, night) {
    const now = ctx.currentTime;
    if (level.music < 0.02) {
      nextChordAt = 0; // mulai lagi dari awal saat cuaca kembali normal
      return;
    }
    if (!nextChordAt || nextChordAt < now) nextChordAt = now + 0.2;
    if (nextChordAt - now < 1.5) {
      scheduleChord(ctx, nextChordAt, CHORDS[chordIndex % CHORDS.length], night ? 0.8 : 1);
      chordIndex += 1;
      nextChordAt += CHORD_SECONDS;
    }
    timers.bell -= dt;
    if (timers.bell <= 0) {
      timers.bell = night ? rand(5, 10) : rand(2.5, 6);
      bell(ctx, night);
      // Kadang dua denting berurutan, seperti frasa pendek.
      if (Math.random() < 0.3) setTimeout(() => nodes && bell(ctx, night), 450);
    }
  }

  // ------------------------------------------------------------ alam

  function chirp(base) {
    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i += 1) {
      const f = base * rand(0.92, 1.1);
      tone({ freq: f, to: f * rand(1.25, 1.5), duration: 0.07, type: 'sine', gain: 0.012, delay: i * rand(0.09, 0.14), attack: 0.005, out: 'ambient' });
    }
  }

  function updateNature(dt, night, mix) {
    if (!night && mix.birds > 0) {
      timers.bird -= dt;
      if (timers.bird <= 0) {
        timers.bird = rand(3, 9) / mix.birds;
        chirp(rand(2600, 3800));
      }
    }
    if (night && mix.rain === 0) {
      timers.cricket -= dt;
      if (timers.cricket <= 0) {
        timers.cricket = rand(0.9, 2.2);
        for (let i = 0; i < 3; i += 1) {
          tone({ freq: 4600, duration: 0.025, type: 'sine', gain: 0.005, delay: i * 0.045, attack: 0.003, out: 'ambient' });
        }
      }
    }
  }

  function updateRain(dt, weather) {
    if (level.rain < 0.05) return;
    timers.drop -= dt;
    if (timers.drop <= 0) {
      timers.drop = rand(0.04, 0.16) / level.rain;
      tone({ freq: rand(1800, 4200), to: rand(900, 1500), duration: 0.03, type: 'sine', gain: 0.007 * level.rain, attack: 0.002, out: 'ambient' });
    }
    if (weather === 'badai') {
      timers.thunder -= dt;
      if (timers.thunder <= 0) {
        timers.thunder = rand(7, 18);
        thunder();
      }
    }
  }

  // ------------------------------------------------------------ kru kerja

  function proximity(listener, points) {
    if (!listener || !points?.length) return 1;
    let best = Infinity;
    for (const p of points) best = Math.min(best, Math.hypot(p.x - listener.x, p.z - listener.z));
    const zoom = Math.min(1, Math.max(0.3, 1.25 - (listener.dist ?? 300) / 1400));
    return zoom / (1 + (best / 260) ** 2);
  }

  function updateCrew(ctx, dt, s) {
    let galian = 0;
    let udara = 0;
    for (const w of s.works ?? []) {
      const near = proximity(s.listener, w.points);
      if (w.mode === 'galian') galian = Math.max(galian, near);
      else udara = Math.max(udara, near);
    }
    let odp = 0;
    let odc = 0;
    for (const b of s.builds ?? []) {
      const near = proximity(s.listener, [b]);
      if (b.kind === 'odp') odp = Math.max(odp, near);
      else odc = Math.max(odc, near);
    }
    if (!s.active) galian = udara = odp = odc = 0;

    const engineLevel = Math.max(galian * 0.055, udara * 0.028, odc * 0.02);
    ramp(nodes.engineGain.gain, engineLevel, ctx, 0.4);
    // Galian: mesin ekskavator lebih berat dan "chug" lebih lambat.
    nodes.engine.frequency.setTargetAtTime(galian >= udara ? 46 : 64, ctx.currentTime, 0.5);
    nodes.chugLfo.frequency.setTargetAtTime(galian >= udara ? 7 : 11, ctx.currentTime, 0.5);

    const tick = (key, strength, min, max, play) => {
      if (strength < 0.03) {
        timers[key] = Math.min(timers[key], rand(0.2, 0.6));
        return;
      }
      timers[key] -= dt;
      if (timers[key] > 0) return;
      timers[key] = rand(min, max);
      play(strength);
    };
    tick('dig', galian, 1.3, 2.4, (g) => dig({ gain: 0.05 * g, out: 'ambient' }));
    tick('aerial', udara, 2.2, 4, (g) => {
      if (Math.random() < 0.5) tone({ freq: 200, to: 380, duration: 0.7, type: 'sawtooth', gain: 0.012 * g, out: 'ambient' });
      else clank({ gain: 0.03 * g, pitch: rand(0.95, 1.1), out: 'ambient' });
    });
    tick('odp', odp, 0.7, 1.4, (g) => clank({ gain: 0.032 * g, pitch: rand(0.94, 1.12), out: 'ambient' }));
    tick('odc', odc, 1.2, 2.2, (g) => {
      if (Math.random() < 0.6) ratchet({ gain: 0.025 * g, clicks: 3 + Math.floor(Math.random() * 4), out: 'ambient' });
      else thud({ gain: 0.05 * g, out: 'ambient' });
    });
  }

  /**
   * @param {number} dt detik nyata
   * @param {object} s
   * @param {string} s.weather cerah|berawan|hujan|badai
   * @param {number} s.hour jam langit 0..24
   * @param {boolean} s.active waktu game berjalan (tidak dijeda / tidak ada modal)
   * @param {Array<{mode:string, points:Array<{x,z}>}>} [s.works] pekerjaan kabel berjalan
   * @param {Array<{kind:string, x:number, z:number}>} [s.builds] ODC/ODP sedang dibangun
   * @param {{x:number, z:number, dist:number}} [s.listener] fokus kamera
   */
  function update(dt, s) {
    if (!isUnlocked()) return;
    const ctx = ensureContext();
    if (!ctx) return;
    if (!nodes) nodes = build(ctx);
    // Langkah besar (tab kembali dari latar) jangan memicu rentetan suara.
    const step = Math.min(dt, 0.25);

    const night = s.hour < 5.5 || s.hour >= 19;
    const mix = WEATHER_MIX[s.weather] ?? WEATHER_MIX.cerah;
    level = { music: mix.music, rain: mix.rain, wind: mix.wind, birds: mix.birds };

    ramp(nodes.rainGain.gain, 0.09 * mix.rain, ctx, 1.5);
    ramp(nodes.windGain.gain, 0.08 * mix.wind, ctx, 2);
    ramp(nodes.musicGain.gain, mix.music, ctx, 2.5);
    ramp(nodes.warm.frequency, night ? 1000 : 1700, ctx, 3);

    updateMusic(ctx, step, night);
    updateNature(step, night, mix);
    updateRain(step, s.weather);
    updateCrew(ctx, step, s);
  }

  return { update };
}
