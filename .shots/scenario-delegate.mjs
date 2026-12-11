export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `G${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low&autostart=1&team=responder`);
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
  await evaluate(`(() => { const j = window.__jw; j.spawnTicket(j.game, { type: 'rtnet' }); j.drainOutbox(); })()`);
  await settle(`window.__jw.game.tickets.some((t) => t.type === 'rtnet')`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; const t = g.tickets.find((x) => x.type === 'rtnet'); const h = g.housesById.get(t.payload.houseIds[0]); j.setTool('odp'); j.placeAt('odp', h.x, h.z); j.handleAction('confirm'); })()`);
  await settle(`window.__jw.topology.odps[0]?.status === 'built'`);
  await evaluate(`window.__jw.buildCable(window.__jw.topology.odps[0].id, 'galian'); true`);
  await settle(`window.__jw.topology.odps[0]?.fed === true`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; j.setTool('cable'); const t = g.tickets.find((x) => x.type === 'rtnet'); let n = 0; for (const id of t.payload.houseIds) { const h = g.housesById.get(id); if (h.odpId && n < 1) { j.handleHouseClick(h); n += 1; } } })()`);
  await sleep(2500);
  // Tiket NOC dan SOC, lalu serahkan ke kru lewat panel.
  await evaluate(`(() => { const j = window.__jw; const g = j.game; j.setTool('inspect'); j.spawnTicket(g, { type: 'noc', odpId: j.topology.odps[0].id, symptom: 'los' }); j.drainOutbox(); const t = g.tickets.find((x) => x.type === 'noc'); j.selectTicket(t.id); })()`);
  await sleep(1500);
  await shot(`${tag}-01-noc-panel`);
  console.log('tombol:', await evaluate(`document.querySelector('[data-action^="delegate:"]')?.innerText`));
  await click('[data-action^="delegate:"]');
  await sleep(2500);
  await shot(`${tag}-02-noc-berangkat`);
  console.log('status:', await evaluate(`document.querySelector('.delegate-box')?.innerText?.replace(/\\s+/g, ' ')`));
  console.log('vans:', await evaluate(`window.__jw.game.crew.members.filter((m) => m.busy).map((m) => m.name + ':' + m.busy.label).join(', ')`));
  await sleep(9000);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; const d = g.tickets.find((x) => x.type === 'noc')?.payload.delegate; if (d) j.rig.flyTo(j.topology.odps[0].x, j.topology.odps[0].z, 120); })()`);
  await sleep(1500);
  await shot(`${tag}-03-noc-lokasi`);
  await evaluate(`(() => { const j = window.__jw; j.spawnTicket(j.game, { type: 'soc', attack: 'scan' }); j.drainOutbox(); const t = j.game.tickets.find((x) => x.type === 'soc'); j.selectTicket(t.id); })()`);
  await sleep(1200);
  await shot(`${tag}-04-soc-panel`);
  await click('[data-action^="delegate:"]');
  await sleep(1500);
  await shot(`${tag}-05-soc-berjalan`);
  await sleep(20000);
  console.log('tiket tersisa:', await evaluate(`window.__jw.game.tickets.filter((t) => t.state === 'open').map((t) => t.type + ':' + t.id).join(', ')`));
  console.log('uang:', await evaluate(`window.__jw.game.money`));
}
