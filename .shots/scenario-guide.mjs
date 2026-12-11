export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `G${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:tutorial-done','1'); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-plain"]');
  await sleep(2500);
  const state = () =>
    evaluate(`JSON.stringify({ card: !document.querySelector('.advisor').hidden, chip: !document.querySelector('.advisor-chip').hidden, hintMin: document.getElementById('hint').dataset.min, hintWho: document.getElementById('hint').dataset.who, overlapY: (() => { const a = document.querySelector('.advisor').getBoundingClientRect(); const h = document.getElementById('hint-card').getBoundingClientRect(); return a.height ? a.bottom <= h.top + 1 : null; })() })`);
  console.log('awal', await state());
  await shot(`${tag}-01-kartu-dan-panduan`);
  await click('.advisor-close');
  await sleep(300);
  console.log('setelah kecilkan saran', await state());
  await shot(`${tag}-02-saran-dikecilkan`);
  await click('.advisor-chip');
  await sleep(300);
  console.log('setelah klik potret saran', await state());
  await click('#hint-min');
  await sleep(300);
  console.log('setelah kecilkan panduan', await state());
  await shot(`${tag}-03-dua-potret`);
  await click('#hint-chip');
  await sleep(300);
  console.log('setelah klik potret panduan', await state());
  // Otomatis mengecil setelah 30 detik
  await sleep(31000);
  console.log('setelah 31 dtk', await state());
  await shot(`${tag}-04-otomatis-kecil`);
}
