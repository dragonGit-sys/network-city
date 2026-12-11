export default async function ({ evaluate, size, shot, waitFor, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `D${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:tutorial-done','1'); true`);
  await open(`${BASE}?quality=low&level=5`);
  await click('[data-action="start-plain"]');
  await sleep(1500);
  const g = (expr) => evaluate(`(() => { const g = window.__jw.game; return ${expr}; })()`);
  const dayEnd = async () => {
    const before = await g('g.day');
    await evaluate(`(() => { const g = window.__jw.game; g.nextSpawn = 1e9; g.sla = 100; g.dayTime = 239.99; return true; })()`);
    await waitFor(`window.__jw.game.day !== ${before} || window.__jw.game.status !== 'playing'`, 30000);
  };
  await evaluate(`window.__jw.game.subscribers = 90; true`);
  for (let d = 0; d < 7; d += 1) await dayEnd();
  await click('[data-action="campaign-finish"]');
  await click('[data-action="free-start"]');
  await sleep(1200);
  await evaluate(`window.__jw.saveNow(true); true`);
  // muat ulang: kartu awal menawarkan tantangan hari ini
  await open(`${BASE}?quality=low&challenge=20261209`);
  await shot(`${tag}-01-start-card`);
  await click('[data-action="challenge-open"]');
  await sleep(600);
  await shot(`${tag}-02-challenge-card`);
  console.log('judul:', await evaluate(`document.querySelector('.level-card h1').textContent`));
  await click('[data-action="challenge-start"]');
  await sleep(2500);
  console.log('mode:', await g('g.mode'), 'hari', await g('g.day'), 'id', await g('g.challenge.id'), 'subs', await g('g.subscribers'));
  await shot(`${tag}-03-challenge-hud`);
  const id = await g('g.challenge.id');
  const mutate = {
    'no-galian': `g.stats.installed += 12`,
    'soc-streak': `g.stats.mitigated += 5`,
    'noc-sla': `g.stats.fixed += 6`,
    'short-drop': `g.stats.installed += 6; g.stats.dropMeters += 60`,
    'storm-cash': `g.money += 4000000`,
    thrifty: `g.stats.installed += 5; g.stats.dropCost += 400000`,
    'zero-expired': `g.today.completed = 9`,
    'rich-day': `g.today.income = 13000000`,
  }[id];
  if (mutate) await evaluate(`(() => { const g = window.__jw.game; ${mutate}; return true; })()`);
  await sleep(800);
  await shot(`${tag}-04-challenge-progress`);
  await evaluate(`(() => { const g = window.__jw.game; g.nextSpawn = 1e9; g.sla = 100; g.dayTime = 239.99; return true; })()`);
  await waitFor(`window.__jw.game.status !== 'playing'`, 30000);
  await sleep(800);
  await shot(`${tag}-05-challenge-end`);
  console.log('hasil: status', await g('g.status'), 'daily', await evaluate(`localStorage.getItem('jaringan-warga:daily:v1')`));
  console.log('simpanan mode bebas tidak tertimpa:', await evaluate(`JSON.parse(localStorage.getItem('jaringan-warga:save:v1')).game.mode`));
  // coba lagi → muat ulang → langsung tantangan
  await evaluate(`window.__marker = 1; true`);
  await click('[data-action="challenge-retry"]');
  await waitFor('window.__marker === undefined && Boolean(window.__jw?.game) && document.getElementById("loading")?.classList.contains("is-done")', 120000);
  await sleep(2500);
  console.log('coba lagi: mode', await g('g.mode'), 'hari', await g('g.day'), 'status', await g('g.status'));
  await evaluate(`(() => { const g = window.__jw.game; g.sla = 30; return true; })()`);
  await waitFor(`window.__jw.game.status !== 'playing'`, 30000);
  await sleep(800);
  await shot(`${tag}-06-challenge-gagal`);
  await evaluate(`window.__marker = 1; true`);
  await click('[data-action="challenge-exit"]');
  await sleep(6000);
  console.log('diagnosa:', await evaluate(`JSON.stringify({ marker: window.__marker, jw: Boolean(window.__jw?.game), loading: document.getElementById('loading')?.className, overlay: !document.getElementById('overlay').hidden, title: document.querySelector('#overlay-card h1')?.textContent })`).catch((e) => 'eval gagal ' + e.message));
  await waitFor('window.__marker === undefined && Boolean(window.__jw?.game) && document.getElementById("loading")?.classList.contains("is-done")', 60000);
  await sleep(800);
  await shot(`${tag}-07-kembali`);
  console.log('kartu awal setelah keluar:', await evaluate(`document.querySelector('.save-slot strong')?.textContent`));
}
