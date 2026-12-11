export default async function ({ evaluate, size, shot, waitFor, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `F${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:tutorial-done','1'); true`);
  await open(`${BASE}?quality=low&level=5`);
  await click('[data-action="start-plain"]');
  await sleep(1500);
  const g = (expr) => evaluate(`(() => { const g = window.__jw.game; return ${expr}; })()`);
  console.log('level', await g('g.level'), 'mode', await g('g.mode'));
  const dayEnd = async () => {
    const before = await g('g.day');
    await evaluate(`(() => { const g = window.__jw.game; g.nextSpawn = 1e9; g.sla = 100; g.dayTime = 239.99; return true; })()`);
    await waitFor(`window.__jw.game.day !== ${before} || window.__jw.game.status !== 'playing'`, 30000);
  };
  await evaluate(`window.__jw.game.subscribers = 90; true`);
  for (let d = 0; d < 7; d += 1) await dayEnd();
  await sleep(800);
  console.log('status', await g('g.status'));
  await shot(`${tag}-01-level5-won`);
  await click('[data-action="campaign-finish"]');
  await sleep(800);
  await shot(`${tag}-02-tamat`);
  await click('[data-action="free-start"]');
  await sleep(1500);
  console.log('mode bebas:', await g('g.mode'), 'day', await g('g.day'), 'status', await g('g.status'), 'subs', await g('g.subscribers'));
  await shot(`${tag}-03-free-hud`);
  // hari 1..7 lewat batas level: tidak berakhir
  for (let d = 0; d < 7; d += 1) await dayEnd();
  console.log('setelah 7 hari bebas: status', await g('g.status'), 'day', await g('g.day'));
  await shot(`${tag}-04-free-day8`);
  console.log('rekor tersimpan:', await evaluate(`localStorage.getItem('jaringan-warga:free:v1') ? JSON.stringify(JSON.parse(localStorage.getItem('jaringan-warga:free:v1')).records) : null`));
  // kalah
  await evaluate(`(() => { const g = window.__jw.game; g.sla = 30; return true; })()`);
  await waitFor(`window.__jw.game.status === 'lost'`, 20000);
  await sleep(800);
  await shot(`${tag}-05-free-end`);
  console.log('rekor setelah kalah:', await evaluate(`JSON.stringify(JSON.parse(localStorage.getItem('jaringan-warga:free:v1')).records)`));
  console.log('progres kampanye utuh:', await evaluate(`localStorage.getItem('jaringan-warga:campaign:v1')`));
  await evaluate(`window.__marker = 1; true`);
  await click('[data-action="free-again"]');
  await waitFor('window.__marker === undefined && Boolean(window.__jw?.game) && document.getElementById("loading")?.classList.contains("is-done")', 120000);
  await sleep(1500);
  console.log('mulai lagi: mode', await g('g.mode'), 'day', await g('g.day'), 'status', await g('g.status'), 'paused', await g('g.paused'), 'subs', await g('g.subscribers'));
  await shot(`${tag}-06-free-again`);
}
