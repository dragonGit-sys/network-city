export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-tutorial"]');
  await sleep(1500);
  for (let i = 0; i < 4 && (await evaluate('!document.querySelector(".tut-modal").hidden')); i += 1) {
    await click('.tut-modal [data-actions] .btn-primary');
    await sleep(300);
  }
  await click('.tut-card [data-next]');
  await sleep(1200);
  for (let i = 0; i < 4 && (await evaluate('!document.querySelector(".tut-modal").hidden')); i += 1) {
    await click('.tut-modal [data-actions] .btn-primary');
    await sleep(300);
  }
  await sleep(800);
  await shot(`T${W}-tutorial-card-antok`);
  console.log('advisor visible during tutorial:', await evaluate(`!document.querySelector('.advisor').hidden`));
  console.log('card portrait:', await evaluate(`document.querySelector('.tut-adv').getAttribute('src')`));
}
