// Cari gang sempit (bangunan di kedua sisi) lalu potret dari ketinggian mata.
export default async function ({ size, open, shot, evaluate, BASE }) {
  await size(1280, 800, false);
  await open(`${BASE}?quality=low&autostart=1&tutorial=0&pov=1&povAt=odp&demo=1&povView=first`);
  await evaluate(`document.querySelector('.panel-close')?.click(); true`);

  const alley = await evaluate(`(() => {
    const site = __jw.topology.site;
    let best = null;
    for (const s of site.segments) {
      const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (len < 26 || s.half > 5.5) continue;
      const mx = (s.ax + s.bx) / 2;
      const mz = (s.az + s.bz) / 2;
      const ux = (s.bx - s.ax) / len;
      const uz = (s.bz - s.az) / len;
      const nx = -uz;
      const nz = ux;
      let left = false;
      let right = false;
      for (const d of [s.half + 2, s.half + 4, s.half + 6, s.half + 9, s.half + 12]) {
        if (site.inBuilding(mx + nx * d, mz + nz * d, 0)) right = true;
        if (site.inBuilding(mx - nx * d, mz - nz * d, 0)) left = true;
      }
      if (!left || !right) continue;
      const score = Math.abs(len - 45) + s.half * 4;
      if (!best || score < best.score) {
        best = {
          x: mx,
          z: mz,
          yaw: Math.atan2(-ux, -uz),
          score,
          half: s.half,
          len,
        };
      }
    }
    if (!best) return 'NONE';
    __jw.pov.setView('first');
    __jw.pov.setPose({ x: best.x, z: best.z, yaw: best.yaw, pitch: 0.02 });
    __jw.viewport.render(__jw.pov.focus, { dist: 90 });
    return JSON.stringify(best);
  })()`);
  console.log('alley', alley);
  await shot('pov-alley-first');

  await evaluate(`(() => { __jw.pov.setView('third'); __jw.pov.setPose({}); __jw.viewport.render(__jw.pov.focus, { dist: 90 }); return true; })()`);
  await shot('pov-alley-third');
}
