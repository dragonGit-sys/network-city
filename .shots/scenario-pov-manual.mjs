// Tangkapan POV dengan pose manual: loop otomatis berhenti setelah frame
// pertama, jadi kamera dipindah lalu dirender sekali lewat `__jw.viewport`.
export default async function ({ size, open, shot, evaluate, sleep, BASE }) {
  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&povView=third&demo=1`);
  await evaluate(`document.querySelector('.panel-close')?.click(); true`);

  const render = () =>
    evaluate(`(() => { __jw.viewport.render(__jw.pov.focus, { dist: 90 }); return true; })()`);

  // Vantage POP: cari bahu jalan 45–80 m dengan garis pandang ke menara.
  const popPose = await evaluate(`(() => {
    const j = __jw, pop = j.topology.pop, site = j.topology.site;
    let best = null;
    for (let r = 42; r <= 82; r += 4) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 18) {
        const x = pop.x + Math.cos(a) * r;
        const z = pop.z + Math.sin(a) * r;
        if (site.inBuilding(x, z, 0.5)) continue;
        const c = site.roadClearance(x, z, 80);
        if (c > 5) continue;
        let clear = true;
        for (let t = 0.08; t < 0.95; t += 0.06) {
          if (site.inBuilding(pop.x + (x - pop.x) * t, pop.z + (z - pop.z) * t, 0.4)) { clear = false; break; }
        }
        if (!clear) continue;
        const score = Math.abs(r - 64) + Math.max(0, c) * 3;
        if (!best || score < best.score) best = { x, z, r, c, score };
      }
    }
    if (!best) {
      const s = site.roadsideSpot(pop.x, pop.z, { radius: 0.4, margin: 1, maxSnap: 90 });
      best = { x: s.x, z: s.z, r: Math.hypot(s.x - pop.x, s.z - pop.z), c: 0 };
    }
    const yaw = Math.atan2(-(pop.x - best.x), -(pop.z - best.z));
    j.pov.setPose({ x: best.x, z: best.z, yaw, pitch: 0.12 });
    return JSON.stringify(best);
  })()`);
  console.log('POP vantage', popPose);
  await render();
  await shot('pov-manual-pop-third');

  await evaluate(`(() => { __jw.pov.setView('first'); __jw.pov.setPose({ pitch: 0.12 }); return true; })()`);
  await render();
  await shot('pov-manual-pop-first');

  // ODP: berdiri di bahu jalan, bukan di pusat tiang.
  const odpPose = await evaluate(`(() => {
    const j = __jw, site = j.topology.site;
    const n = j.topology.odps.find((o) => o.status === 'built') ?? j.topology.odps[0];
    const s = site.roadsideSpot(n.x, n.z, { radius: 0.4, margin: 1.2, maxSnap: 40 });
    const x = s ? s.x : n.x + 2.5;
    const z = s ? s.z : n.z;
    const yaw = Math.atan2(-(n.x - x), -(n.z - z));
    j.pov.setView('third');
    j.pov.setPose({ x, z, yaw, pitch: 0.02 });
    j.pov.setNearby({ id: n.id, label: n.id, distance: Math.hypot(n.x - x, n.z - z) - 0.9 });
    return JSON.stringify({ id: n.id, x, z, node: { x: n.x, z: n.z } });
  })()`);
  console.log('ODP pose', odpPose);
  await render();
  await shot('pov-manual-odp-third');

  await evaluate(`(() => { __jw.pov.setView('first'); __jw.pov.setPose({}); return true; })()`);
  await render();
  await shot('pov-manual-odp-first');
}
