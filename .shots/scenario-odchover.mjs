export default async function ({ send, size, shot, open, sleep, evaluate, BASE }) {
  await size(1280, 800);
  await open(`${BASE}?quality=low&autostart=1&demo=1`);
  await sleep(1000);
  await evaluate(`(() => { const jw = window.__jw; jw.setTool('odc'); const p = jw.topology.pop; jw.rig.flyTo(p.x + 60, p.z + 40, 60); return true; })()`);
  await sleep(2500);
  for (const [x, y] of [[640, 400], [660, 410]]) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 });
    await sleep(300);
  }
  await sleep(800);
  await shot('odc-hover');
}
