export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `D${W}`;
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
  await evaluate(`(() => { const j = window.__jw; j.spawnTicket(j.game, { type: 'rtnet' }); j.drainOutbox(); })()`);
  await settle(`window.__jw.game.tickets.some((t) => t.type === 'rtnet')`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; const t = g.tickets.find((x) => x.type === 'rtnet'); const h = g.housesById.get(t.payload.houseIds[0]); j.setTool('odp'); j.placeAt('odp', h.x, h.z); j.handleAction('confirm'); })()`);
  await settle(`window.__jw.topology.odps[0]?.status === 'built'`);
  await evaluate(`window.__jw.buildCable(window.__jw.topology.odps[0].id, 'udara'); true`);
  await settle(`window.__jw.topology.odps[0]?.fed === true`);
  await evaluate(`(() => { const j = window.__jw; const g = j.game; j.setTool('cable'); const t = g.tickets.find((x) => x.type === 'rtnet'); let n = 0; for (const id of t.payload.houseIds) { const h = g.housesById.get(id); if (h.odpId && n < 2) { j.handleHouseClick(h); n += 1; } } })()`);
  await sleep(2500);
  await evaluate(`(() => { const j = window.__jw; j.setTool('inspect'); const o = j.topology.odps[0]; j.rig.flyTo(o.x, o.z, 200); j.selectNode(o.id, false); })()`);
  await sleep(2500);
  console.log('antes:', await evaluate(`JSON.stringify({ subs: window.__jw.game.subscribers, poles: window.__jw.topology.poles.length, used: window.__jw.topology.poles.filter((p) => p.used).length, money: window.__jw.game.money })`));
  await shot(`${tag}-01-panel`);
  // ODC sementara ditolak
  await evaluate(`window.__jw.handleAction('demolish'); true`);
  await sleep(600);
  await shot(`${tag}-02-confirm`);
  await click('[data-action="demolish-confirm"]');
  await sleep(1500);
  await shot(`${tag}-03-after-odp`);
  console.log('setelah ODP:', await evaluate(`JSON.stringify({ subs: window.__jw.game.subscribers, odps: window.__jw.topology.odps.length, poles: window.__jw.topology.poles.length, used: window.__jw.topology.poles.filter((p) => p.used).length, money: window.__jw.game.money, sla: window.__jw.game.sla })`));
  // ODC
  await evaluate(`(() => { const j = window.__jw; const o = j.topology.odcs[0]; j.selectNode(o.id, true); })()`);
  await sleep(1500);
  await evaluate(`window.__jw.handleAction('demolish'); true`);
  await sleep(600);
  await click('[data-action="demolish-confirm"]');
  await sleep(1500);
  await shot(`${tag}-04-after-odc`);
  console.log('setelah ODC:', await evaluate(`JSON.stringify({ odcs: window.__jw.topology.odcs.length, poles: window.__jw.topology.poles.length, used: window.__jw.topology.poles.filter((p) => p.used).length })`));
  // tiang sisa
  await evaluate(`(() => { const j = window.__jw; const p = j.topology.poles[0]; if (p) j.rig.flyTo(p.x, p.z, 120); })()`);
  await sleep(2000);
  await shot(`${tag}-05-poles`);
}
