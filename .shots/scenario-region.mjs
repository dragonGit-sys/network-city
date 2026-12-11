export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `R${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:advisors-off','1'); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-plain"]');
  await sleep(1500);
  await shot(`${tag}-01-kartu-wilayah`);
  console.log('kartu:', await evaluate(`document.querySelectorAll('.region-option').length`));
  console.log('pop sebelum:', await evaluate(`JSON.stringify({x: Math.round(window.__jw.topology.pop.x), z: Math.round(window.__jw.topology.pop.z), money: window.__jw.game.money})`));
  await click('[data-action="region:utara"]');
  await sleep(2500);
  await shot(`${tag}-02-utara`);
  console.log('pop sesudah:', await evaluate(`JSON.stringify({x: Math.round(window.__jw.topology.pop.x), z: Math.round(window.__jw.topology.pop.z), money: window.__jw.game.money, region: window.__jw.game.region, locked: window.__jw.game.regionLocked})`));
  await evaluate(`window.__jw.saveNow(true); true`);
  await open(`${BASE}?quality=low`);
  await sleep(1500);
  await click('[data-action="continue"]');
  await sleep(2500);
  console.log('setelah muat:', await evaluate(`JSON.stringify({x: Math.round(window.__jw.topology.pop.x), z: Math.round(window.__jw.topology.pop.z), region: window.__jw.game.region})`));
  await shot(`${tag}-03-muat`);
}
