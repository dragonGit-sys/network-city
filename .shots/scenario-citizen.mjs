export default async function ({ size, shot, open, sleep, waitFor, evaluate, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 390;
  const H = process.env.H ? Number(process.env.H) : 844;
  await size(W, H, W < 600);
  const list = process.env.CZ ? process.env.CZ.split(',') : ['request', 'survey', 'schedule', 'bill', 'panel'];
  for (const c of list) {
    await open(`${BASE}?quality=low&autostart=1&demo=1&citizen=${c}`);
    await sleep(2500);
    const info = await evaluate(`(() => { const m = document.querySelector('.cz-modal'); const r = m && !m.hidden ? m.getBoundingClientRect() : null; return r ? [r.left, r.top, r.width, r.height, m.scrollHeight].map(Math.round).join(',') : 'no modal'; })()`);
    console.log(c, info);
    await shot(`cz-${W}-${c}`);
  }
}
