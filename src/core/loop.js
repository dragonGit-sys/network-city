/**
 * Loop tunggal: simulasi berjalan pada langkah tetap (20 Hz) supaya hasil
 * perhitungan tidak bergantung pada framerate, render mengikuti refresh layar.
 * Delta waktu di-clamp 100 ms agar tab yang lama tidak aktif tidak melompat.
 */
const FIXED_STEP = 1 / 20;
const MAX_FRAME_DELTA = 0.1;

export function startLoop({ onUpdate, onRender }) {
  let last = performance.now();
  let accumulator = 0;
  let frameId = 0;
  let running = true;

  function frame(now) {
    if (!running) return;
    frameId = requestAnimationFrame(frame);

    let delta = (now - last) / 1000;
    last = now;
    if (delta > MAX_FRAME_DELTA) delta = MAX_FRAME_DELTA;
    if (delta < 0) delta = 0;

    accumulator += delta;
    let guard = 0;
    while (accumulator >= FIXED_STEP && guard < 5) {
      onUpdate(FIXED_STEP);
      accumulator -= FIXED_STEP;
      guard += 1;
    }
    if (guard === 5) accumulator = 0;

    onRender(delta);
  }

  frameId = requestAnimationFrame(frame);

  return {
    stop() {
      running = false;
      cancelAnimationFrame(frameId);
    },
  };
}
