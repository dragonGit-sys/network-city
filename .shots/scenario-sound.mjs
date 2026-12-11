// Uji suara: dock baris Suara (390/1280), audio context jalan, event bangun & cuaca tidak error.
export default async function ({ send, evaluate, size, shot, open, sleep, BASE: base }) {
  const BASE = process.env.JW_BASE ?? base;
  const gesture = (expr) =>
    send('Runtime.evaluate', { expression: expr, userGesture: true, awaitPromise: true, returnByValue: true }).then(
      (r) => r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description,
    );
  for (const [w, h, mobile] of [
    [1280, 800, false],
    [390, 844, true],
  ]) {
    await size(w, h, mobile);
    await open(`${BASE}?autostart=1`);
    await evaluate(`document.getElementById('dock').dataset.folded = 'false'`);
    await sleep(400);
    await shot(`${w}-sound-dock`);
    const box = await evaluate(`(() => {
      const row = document.querySelector('[aria-label="Suara"]');
      const r = row.getBoundingClientRect();
      const clipped = [...row.querySelectorAll('.seg-btn')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim());
      return { w: Math.round(r.width), right: Math.round(r.right), vw: innerWidth, clipped };
    })()`);
    console.log(w, JSON.stringify(box));
  }

  // Gestur → unlock, lalu picu suara bangun/kerja/cuaca.
  console.log('ctx', await gesture(`(async () => {
    document.querySelector('[data-sound="all"]').click();
    await new Promise((r) => setTimeout(r, 300));
    const jw = window.__jw;
    jw.game.money = 1e9;
    jw.game.weather.mode = 'badai'; jw.game.weather.kind = 'badai';
    return 'mode=' + localStorage.getItem('jaringan-warga:sound');
  })()`));
  await sleep(3000);
  await gesture(`document.querySelector('[data-sound="off"]').click()`);
  console.log('after off', await evaluate(`localStorage.getItem('jaringan-warga:sound')`));
  await gesture(`document.querySelector('[data-sound="all"]').click()`);
  const pressed = await evaluate(`[...document.querySelectorAll('[data-sound]')].map((b) => b.dataset.sound + ':' + b.getAttribute('aria-pressed')).join(' ')`);
  await sleep(500);
  console.log('pressed', pressed);
}
