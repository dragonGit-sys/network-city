export default async function ({ evaluate, size, shot, waitFor, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `A${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-plain"]');
  await sleep(1500);
  const ff = `(() => { const g = window.__jw.game; for (const id of g.builds) { const n = g.topology.nodes.get(id); if (n?.build) n.build.doneAt = g.elapsed; } for (const w of g.works) w.doneAt = g.elapsed; })()`;
  const settle = async (cond) => {
    for (let i = 0; i < 120; i += 1) {
      if (await evaluate(cond)) return;
      await evaluate(ff);
      await sleep(250);
    }
    throw new Error('stuck ' + cond);
  };
  await evaluate(`(() => { const j = window.__jw; const t = j.topology; let best = null; for (const id of t.component.ids) { const n = t.graph.nodes[id]; const err = Math.abs(Math.hypot(n.x - t.pop.x, n.z - t.pop.z) - 170); if (!best || err < best.err) best = { n, err }; } j.placeAt('odc', best.n.x, best.n.z); j.handleAction('confirm'); })()`);
  await settle(`window.__jw.topology.odcs[0]?.status === 'built'`);
  // ODC belum dapat feeder → Pak Antok sedih
  await evaluate(`window.__jw.selectNode(window.__jw.topology.odcs[0].id, false); true`);
  await sleep(700);
  await shot(`${tag}-01-antok-sedih-odc`);
  await evaluate(`window.__jw.buildCable(window.__jw.topology.odcs[0].id, 'udara'); true`);
  await settle(`window.__jw.topology.odcs[0]?.fed === true`);
  await settle(`window.__jw.game.tickets.some((t) => t.type === 'rtnet')`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; const t = g.tickets.find((x) => x.type === 'rtnet'); const h = g.housesById.get(t.payload.houseIds[0]); j.setTool('odp'); j.placeAt('odp', h.x, h.z); j.handleAction('confirm'); })()`);
  await settle(`window.__jw.topology.odps[0]?.status === 'built'`);
  await evaluate(`window.__jw.buildCable(window.__jw.topology.odps[0].id, 'galian'); true`);
  await settle(`window.__jw.topology.odps[0]?.fed === true`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; const t = g.tickets.find((x) => x.type === 'rtnet'); j.setTool('inspect'); const odp = j.topology.odps[0]; j.selectNode(odp.id, false); })()`);
  await sleep(700);
  await shot(`${tag}-02-antok-odp`);
  // rumah peminta yang siap → Bu Rina senang
  await evaluate(`(() => { const j = window.__jw; const g = j.game; const t = g.tickets.find((x) => x.type === 'rtnet'); const h = t.payload.houseIds.map((id) => g.housesById.get(id)).find((x) => x.odpId); g.paused = true; j.setTool('terminal'); j.setTool('inspect'); window.__house = h; return h?.id; })()`);
  await evaluate(`(() => { const g = window.__jw.game; const h = window.__house; const adv = window.__jw; return true; })()`);
  // handleHouseClick memasang drop bila ada tiket; pakai alat peta lain supaya hanya saran yang muncul
  await evaluate(`(() => { window.__jw.setTool('odc'); window.__jw.handleHouseClick(window.__house); })()`);
  await sleep(700);
  await shot(`${tag}-03-rina-rumah`);
  console.log('dialog:', await evaluate(`document.querySelector('.advisor [data-name]').textContent + ' | ' + document.querySelector('.advisor [data-text]').textContent`));
  // ODP hampir penuh → Antok sedih
  await evaluate(`(() => { const j = window.__jw; j.setTool('inspect'); j.topology.odps[0].used = 7; j.selectNode(j.topology.odps[0].id, false); })()`);
  await sleep(700);
  await shot(`${tag}-04-antok-7dari8`);
  console.log('dialog:', await evaluate(`document.querySelector('.advisor [data-name]').textContent + ' | ' + document.querySelector('.advisor [data-text]').textContent`));
  // Alarm saat badai → Antok marah
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.weather.kind = 'badai'; j.topology.odps[0].used = 3; })()`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.paused = false; return true; })()`);
  // Kontrol: tombol matikan saran
  await evaluate(`document.getElementById('btn-help').click(); true`);
  await sleep(500);
  await shot(`${tag}-05-kontrol`);
  console.log('toggle label:', await evaluate(`document.querySelector('.advisor-toggle')?.textContent`));
  await click('.advisor-toggle');
  console.log('toggle label setelah klik:', await evaluate(`document.querySelector('.advisor-toggle')?.textContent`), 'tersimpan:', await evaluate(`localStorage.getItem('jaringan-warga:advisors-off')`));
  await click('.advisor-toggle');
  console.log('dinyalakan lagi:', await evaluate(`localStorage.getItem('jaringan-warga:advisors-off')`));
}
