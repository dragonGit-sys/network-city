// Uji alur POV Teknisi: kirim van, ikut van, tiba, perbaiki 4 dtk.
export default async function ({ size, open, shot, evaluate, sleep, BASE }) {
  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=pop&povView=third&demo=1`);
  await evaluate(`document.querySelector('.panel-close')?.click(); true`);

  const info = await evaluate(`(() => {
    const j = window.__jw;
    const g = j.game;
    const house = j.topology.houses.find((h) => h.installed && h.odpId);
    const odp = house?.odpId ?? j.topology.odps[0].id;
    j.spawnTicket(g, { type: 'noc', odpId: odp, symptom: 'los' });
    j.drainOutbox();
    const t = g.tickets.find((x) => x.type === 'noc' && x.state === 'open');
    j.selectTicket(t.id);
    return JSON.stringify({ ticket: t.id, odp });
  })()`);
  console.log('ticket', info);

  await evaluate(`(() => { window.__jw.handleAction('dispatch'); return true; })()`);
  await sleep(400);
  await evaluate(`(() => { window.__jw.handleAction('join-van'); return true; })()`);
  await sleep(400);
  const joined = await evaluate(`JSON.stringify({ active: __jw.pov.isActive(), riding: __jw.pov.isRiding(), mode: __jw.pov.getMode(), van: __jw.van.state, eta: __jw.van.eta })`);
  console.log('joined', joined);
  await evaluate(`(() => { __jw.pov.updateFrame(0.016, { blocked: false }); __jw.viewport.render(__jw.pov.focus, { dist: 90 }); return true; })()`);
  await shot('pov-ride-chase');

  await evaluate(`(() => { __jw.pov.setView('first'); __jw.pov.updateFrame(0.016, { blocked: false }); __jw.viewport.render(__jw.pov.focus, { dist: 90 }); return true; })()`);
  await shot('pov-ride-cabin');

  // Van langsung tiba supaya uji tidak menunggu ETA puluhan detik.
  const arrived = await evaluate(`(() => {
    const j = window.__jw;
    j.van.update(99999);
    j.pov.updateFrame(0.016, { blocked: false });
    j.viewport.render(j.pov.focus, { dist: 90 });
    return JSON.stringify({ mode: j.pov.getMode(), riding: j.pov.isRiding(), van: j.van.state, panel: document.querySelector('.panel-title')?.textContent ?? null });
  })()`);
  console.log('arrived', arrived);
  await shot('pov-ride-site');

  const repair = await evaluate(`(() => {
    const j = window.__jw;
    j.handleAction('repair-noc');
    j.game.elapsed += 5;
    return true;
  })()`);
  await sleep(800);
  const done = await evaluate(`(() => ({ left: __jw.game.tickets.filter((t) => t.state === 'open' && t.type === 'noc').length, reward: __jw.game.stats.fixed, van: __jw.van.state }))()`);
  console.log('repair', repair, done);
  await shot('pov-ride-done');
}
