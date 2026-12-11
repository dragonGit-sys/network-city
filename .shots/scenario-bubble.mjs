export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `B${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:advisors-off','1'); true`);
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
  await evaluate(`window.__jw.buildCable(window.__jw.topology.odcs[0].id, 'udara'); true`);
  await settle(`window.__jw.topology.odcs[0]?.fed === true`);
  await settle(`window.__jw.game.tickets.some((t) => t.type === 'rtnet')`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.paused = true; const t = g.tickets.find((x) => x.type === 'rtnet'); j.setTool('inspect'); j.rig.flyTo(t.payload.cx, t.payload.cz, 240); })()`);
  await sleep(2500);
  await shot(`${tag}-01-amber`);
  console.log('balon:', await evaluate(`window.__jw.bubbles.count()`));
  // ODP + distribusi → teal
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.paused = false; const t = g.tickets.find((x) => x.type === 'rtnet'); const h = g.housesById.get(t.payload.houseIds[0]); j.setTool('odp'); j.placeAt('odp', h.x, h.z); j.handleAction('confirm'); })()`);
  await settle(`window.__jw.topology.odps[0]?.status === 'built'`);
  await evaluate(`window.__jw.buildCable(window.__jw.topology.odps[0].id, 'galian'); true`);
  await settle(`window.__jw.topology.odps[0]?.fed === true`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.paused = true; j.setTool('inspect'); const t = g.tickets.find((x) => x.type === 'rtnet'); j.rig.flyTo(t.payload.cx, t.payload.cz, 240); })()`);
  await sleep(2500);
  await shot(`${tag}-02-teal`);
  // pasang dua rumah → centang hijau
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.paused = false; j.setTool('cable'); const t = g.tickets.find((x) => x.type === 'rtnet'); let n = 0; for (const id of t.payload.houseIds) { const h = g.housesById.get(id); if (h.odpId && n < 2) { j.handleHouseClick(h); n += 1; } } })()`);
  await sleep(2500);
  await evaluate(`(() => { const j = window.__jw; j.game.paused = true; j.setTool('inspect'); const o = j.topology.odps[0]; j.rig.flyTo(o.x, o.z, 200); })()`);
  await sleep(2500);
  await shot(`${tag}-03-customer`);
  console.log('pelanggan:', await evaluate(`window.__jw.game.subscribers`));
  // alarm NOC → silang merah + wajah Pak Antok
  await evaluate(`(() => { const j = window.__jw; const g = j.game; g.weather.kind = 'badai'; j.spawnTicket(g, { type: 'noc', odpId: j.topology.odps[0].id, symptom: 'los' }); j.drainOutbox(); })()`);
  await sleep(2500);
  await shot(`${tag}-04-offline`);
  console.log('alarm di game:', await evaluate(`window.__jw.game.tickets.filter((t) => t.type === 'noc').length`));
  // zoom jauh → centang hilang
  await evaluate(`window.__jw.rig.flyTo(window.__jw.topology.odps[0].x, window.__jw.topology.odps[0].z, 900); true`);
  await sleep(3000);
  await shot(`${tag}-05-jauh`);
  // klik balon sama dengan klik rumah: proyeksikan satu balon ke layar lalu klik
  const pt = await evaluate(`(() => { const j = window.__jw; j.game.paused = true; const b = [...j.bubbles.group.children].find((s) => s.visible && s.userData.bubble?.houseId); return b ? { id: b.userData.bubble.houseId } : null; })()`);
  console.log('balon rumah ada:', JSON.stringify(pt));
}
