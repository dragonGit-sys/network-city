// Uji tampilan atur rute: ODC kedua tanpa kabel, pindah sisi, lalu drag satu tiang rencana.
export default async function ({ send, size, shot, open, sleep, evaluate, BASE }) {
  await size(1280, 800);
  await open(`${BASE}?quality=low&autostart=1&demo=1&pending=1`);
  await sleep(1500);
  const info = await evaluate(`(() => {
    const jw = window.__jw, g = jw.game;
    const n = g.topology.odcs.find((o) => o.status === 'built' && !o.fed);
    if (!n) return null;
    jw.selectNode(n.id, false);
    const p = jw.handleAction && null;
    const plan = jw.game && (window.__plan = null);
    return n.id;
  })()`);
  console.log('target', info);
  if (!info) return;
  const describe = `(async () => { const b = await import('/src/state/build.js'); const p = b.cablePlan(window.__jw.game, ${JSON.stringify(info)}); return p ? 'sisi ' + p.side + ' auto ' + p.autoSide + ' edited ' + p.edited + ' ' + p.meters + ' m, tiang ' + p.udara.poles.total + ' (baru ' + p.udara.poles.fresh + ')' : 'no plan'; })()`;
  console.log('awal:', await evaluate(describe));
  const fly = `(async () => { const b = await import('/src/state/build.js'); const p = b.cablePlan(window.__jw.game, ${JSON.stringify(info)}); const s = p.udara.poles.spots; const m = s[Math.floor(s.length / 2)]; window.__jw.rig.flyTo(m.x, m.z, 170); return true; })()`;
  await evaluate(fly);
  await sleep(2500);
  await shot('re-1-auto');
  await evaluate(`window.__jw.handleAction('cable-flip')`);
  await sleep(1200);
  console.log('flip:', await evaluate(describe));
  await shot('re-2-flip');
  // Drag tiang rencana ke-1 sejauh 14 m tegak lurus rute.
  const pos = await evaluate(`(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => null);
    const b = await import('/src/state/build.js');
    const jw = window.__jw;
    const p = b.cablePlan(jw.game, ${JSON.stringify(info)});
    const s = p.udara.poles.spots;
    const i = Math.floor(s.length / 2);
    const cam = jw.viewport.camera;
    const rect = document.querySelector('canvas').getBoundingClientRect();
    const proj = (x, y, z) => { const v = cam.position.clone().set(x, y, z).project(cam); return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height }; };
    const a = s[i - 1] ?? s[i], c = s[i + 1] ?? s[i];
    const dx = c.x - a.x, dz = c.z - a.z, L = Math.hypot(dx, dz) || 1;
    const nx = -dz / L * p.side * -1, nz = dx / L * p.side * -1;
    return { i, from: proj(s[i].x, 4, s[i].z), to: proj(s[i].x + nx * 14, 0, s[i].z + nz * 14), was: [s[i].x, s[i].z].map(Math.round) };
  })()`);
  console.log('drag', JSON.stringify(pos));
  const mouse = (type, p, buttons = 1) => send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', buttons, clickCount: 1 });
  await mouse('mouseMoved', pos.from, 0);
  await mouse('mousePressed', pos.from);
  for (let k = 1; k <= 10; k += 1) {
    await mouse('mouseMoved', { x: pos.from.x + ((pos.to.x - pos.from.x) * k) / 10, y: pos.from.y + ((pos.to.y - pos.from.y) * k) / 10 });
    await sleep(60);
  }
  await mouse('mouseReleased', pos.to, 0);
  await sleep(1000);
  console.log('drag:', await evaluate(describe));
  console.log('tiang', pos.i, 'sekarang', await evaluate(`(async () => { const b = await import('/src/state/build.js'); const s = b.cablePlan(window.__jw.game, ${JSON.stringify(info)}).udara.poles.spots[${pos.i}]; return [s.x, s.z].map(Math.round).join(','); })()`));
  await shot('re-3-drag');
}
