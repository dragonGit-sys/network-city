// Phase 15 Fase 3: masuk POP, alur 8 tahap + kasus, PC NOC/Lab, keluar, uang tidak berubah.
// W=390 H=844 node .shots/cdp.mjs interior untuk ponsel.
export default async function ({ evaluate, size, shot, open, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `INT${W}`;
  const url = `${BASE}?quality=low&autostart=1&tutorial=0&demo=1&pov=interior`;
  const ok = (name, cond, extra = '') => console.log(`${cond ? 'OK  ' : 'GAGAL'} ${name}${extra ? ` · ${extra}` : ''}`);
  const key = (k) => evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);
  const frames = (n = 6) => evaluate(`(() => { for (let i = 0; i < ${n}; i += 1) window.__jw.interior.updateFrame(0.1); return true; })()`);
  const j = (code) => evaluate(`JSON.stringify((() => { ${code} })())`).then((s) => JSON.parse(s ?? 'null'));
  const tp = (id) => evaluate(`(() => { window.__jw.interior.debug.teleport(${JSON.stringify(id)}); for (let i=0;i<4;i++) window.__jw.interior.updateFrame(0.1); return true; })()`);
  const act = () => evaluate(`(() => { window.__jw.interior.debug.interact(); return true; })()`);
  const st = () => j(`const x = window.__jw, i = x.interior, s = i.session.state;
    return { active: i.isActive(), on: document.getElementById('app').classList.contains('interior-on'),
      elapsed: x.game.elapsed, money: x.game.money, phase: s.phase, target: s.target, step: s.step?.no ?? null,
      modal: i.isModalOpen(), done: s.done ?? null, labSessions: x.game.stats.labSessions ?? 0,
      overflowX: document.documentElement.scrollWidth > window.innerWidth };`);

  await size(W, H, W < 600);
  await open(url);
  await sleep(9000);
  let s = await st();
  ok('interior aktif', s.active && s.on);
  const t0 = s.elapsed; const m0 = s.money;
  await evaluate(`window.__jw.update(1)`);
  s = await st();
  ok('simulasi beku di dalam', s.elapsed === t0);
  await frames(5);
  await shot(`${tag}-01-masuk`);

  // Papan kasus: pilih kasus pertama.
  await tp('board');
  await act();
  s = await st();
  ok('papan kasus terbuka (modal)', s.modal);
  await shot(`${tag}-02-papan`);
  await evaluate(`document.querySelector('#int-board [data-case]:not([data-case=""])').click()`);
  s = await st();
  ok('kasus terpilih, modal tertutup', !s.modal);

  // Alur: ikuti target sesi sampai selesai, dengan batas aman.
  const log = [];
  for (let n = 0; n < 60; n += 1) {
    s = await st();
    if (s.modal) break;
    const tgt = s.target;
    if (!tgt) break;
    await tp(tgt);
    await act();
    await evaluate(`(() => { for (let i = 0; i < 40; i += 1) { window.__jw.interior.debug.tick(0.5); window.__jw.interior.updateFrame(0.05); } return true; })()`);
    const after = await st();
    log.push(`${tgt}:${after.phase}:${after.step}`);
    if (after.modal) break;
    if (n === 3) await shot(`${tag}-03-kerja`);
  }
  console.log('alur', log.join(' > '));
  s = await st();
  await shot(`${tag}-04-hasil`);
  ok('hasil tampil di akhir', s.modal);
  ok('tidak ada overflow horizontal', !s.overflowX);
  const resultOk = await j(`const r = document.getElementById('int-result'); return { shown: !r.hidden, text: r.textContent.replace(/\\s+/g,' ').slice(0,160) };`);
  console.log('hasil', JSON.stringify(resultOk));
  ok('statistik latihan tercatat', s.labSessions >= 1, String(s.labSessions));
  await evaluate(`document.querySelector('#int-result [data-close]:not([aria-label])').click()`);

  // PC NOC -> dashboard
  await tp('pcNoc');
  await act();
  await sleep(500);
  await evaluate(`[...document.querySelectorAll('button')].find((b) => /Lihat dashboard/.test(b.textContent))?.click()`);
  await sleep(500);
  const dash = await j(`return { open: window.__jw.dcUi.isOpen() };`);
  console.log('dashboard', JSON.stringify(dash));
  await shot(`${tag}-05-dashboard`);
  await evaluate(`window.__jw.dcUi.close({ silent: true })`);

  // PC Lab -> terminal, Esc menutup
  await tp('pcLab');
  await act();
  await sleep(300);
  s = await st();
  ok('terminal lab membuka modal', s.modal);
  await shot(`${tag}-06-terminal`);
  await evaluate(`(() => { const t = document.getElementById('int-terminal'); const inp = t.querySelector('input, textarea') ?? t; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
  s = await st();
  ok('Esc di terminal menutup modal', !s.modal);

  await key('v');
  await sleep(1500);
  s = await st();
  ok('keluar: interior mati', !s.active && !s.on);
  ok('uang tidak berubah', s.money === m0, `${m0} -> ${s.money}`);
  await shot(`${tag}-07-keluar`);
}
