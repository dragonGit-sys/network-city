export default async function ({ evaluate, size, shot, waitFor, open, click, sleep, send, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `L${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low&tutorial=reset`);
  // bersihkan simpanan/progres lama supaya skenario terulang
  await evaluate(`localStorage.clear(); sessionStorage.clear(); true`);
  await open(`${BASE}?quality=low`);
  await shot(`${tag}-01-start-map`);

  await click('[data-action="start-plain"]');
  await sleep(1500);
  const g = (expr) => evaluate(`(() => { const g = window.__jw.game; return ${expr}; })()`);
  console.log('level', await g('g.level'), 'mode', await g('g.mode'), 'status', await g('g.status'));
  await evaluate(`window.__jw.game.subscribers = 5; true`);
  await sleep(500);
  await shot(`${tag}-02-hud-0star`);
  await evaluate(`window.__jw.game.subscribers = 9; true`);
  await sleep(500);
  const stars3 = await evaluate(`[...document.querySelectorAll('#m-stars [data-lit="true"]')].length`);
  console.log('bintang menyala (subs 9, kas 30jt, SLA 100):', stars3);
  await shot(`${tag}-03-hud-3star`);
  await evaluate(`window.__jw.game.sla = 70; true`);
  await sleep(600);
  console.log('bintang menyala (SLA 70):', await evaluate(`[...document.querySelectorAll('#m-stars [data-lit="true"]')].length`));
  await evaluate(`window.__jw.game.sla = 100; true`);

  // Selesaikan level 1 (3 hari): paksa akhir hari berulang.
  for (let d = 0; d < 3; d += 1) {
    const before = await g('g.day');
    await evaluate(`(() => { const g = window.__jw.game; g.nextSpawn = 1e9; g.dayTime = 239.99; return true; })()`);
    // layar kecil lebih lambat: tunggu sampai hari berganti atau level berakhir
    await waitFor(`window.__jw.game.day !== ${before} || window.__jw.game.status !== 'playing'`, 30000);
  }
  await sleep(800);
  console.log('status akhir level', await g('g.status'), 'day', await g('g.day'));
  await shot(`${tag}-04-level-won`);
  const money1 = await g('g.money');
  const subs1 = await g('g.subscribers');
  await click('[data-action="level-next"]');
  await sleep(1200);
  console.log('level', await g('g.level'), 'day', await g('g.day'), 'dMoney', (await g('g.money')) - money1, 'subs', await g('g.subscribers'), 'subs1', subs1);
  await shot(`${tag}-05-level2-hud`);
  console.log('progres', await evaluate(`localStorage.getItem('jaringan-warga:campaign:v1')`));

  // refresh: kartu awal menawarkan Lanjutkan dengan Level 2
  await evaluate(`window.__jw.saveNow(true); true`);
  await open(`${BASE}?quality=low`);
  await shot(`${tag}-06-continue-card`);
  await click('[data-action="continue"]');
  await sleep(2000);
  console.log('lanjut: level', await g('g.level'), 'day', await g('g.day'), 'paused', await g('g.paused'), 'snapshot', await g('Boolean(g.levelSnapshot)'));
  await shot(`${tag}-07-continued`);

  // gagal → kartu hasil → ulangi level (muat ulang otomatis)
  const snapMoney = await g('g.levelSnapshot.game.money');
  await evaluate(`(() => { const g = window.__jw.game; g.paused = false; g.money -= 4000000; g.sla = 50; return true; })()`);
  await sleep(1000);
  console.log('status setelah SLA 50:', await g('g.status'));
  await shot(`${tag}-08-level-failed`);
  await evaluate(`window.__marker = 1; true`);
  await click('[data-action="level-retry"]');
  await waitFor('window.__marker === undefined && Boolean(window.__jw?.game) && document.getElementById("loading")?.classList.contains("is-done")', 120000);
  await sleep(1500);
  console.log('ulang: level', await g('g.level'), 'day', await g('g.day'), 'money==snapshot', (await g('g.money')) === snapMoney, 'status', await g('g.status'), 'paused', await g('g.paused'));
  await shot(`${tag}-09-retried`);
  // Esc tidak boleh menutup kartu hasil
  await evaluate(`(() => { const g = window.__jw.game; g.sla = 50; return true; })()`);
  await sleep(800);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true`);
  await sleep(300);
  console.log('kartu hasil masih terbuka setelah Esc:', await evaluate(`!document.getElementById('overlay').hidden`));
}
