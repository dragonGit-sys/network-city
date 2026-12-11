export default async function ({ evaluate, size, shot, waitFor, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 390;
  const H = process.env.H ? Number(process.env.H) : 844;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); true`);
  await open(`${BASE}?quality=low&level=2`);
  await click('[data-action="start-plain"]');
  await sleep(1500);
  await shot(`F${W}-01-level2-hud`);
  await evaluate(`(() => { const g = window.__jw.game; g.sla = 50; return true; })()`);
  await waitFor(`window.__jw.game.status !== 'playing'`, 30000);
  await sleep(600);
  await shot(`F${W}-02-failed`);
  await evaluate(`document.getElementById('overlay-card').scrollTop = 99999; true`);
  await sleep(200);
  await shot(`F${W}-03-failed-bottom`);
  console.log('overlay scrollHeight/clientHeight', await evaluate(`(() => { const o = document.getElementById('overlay'); return o.scrollHeight + '/' + o.clientHeight; })()`));
}
