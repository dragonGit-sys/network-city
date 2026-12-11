export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `K${W}`;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:advisors-off','1'); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-plain"]');
  await sleep(1200);
  await click('[data-action="region:pusat"]');
  await sleep(1200);
  await shot(`${tag}-01-kartu-tim`);
  await click('[data-action="team:responder"]');
  await sleep(1500);
  console.log('tim:', await evaluate(`JSON.stringify(window.__jw.game.crew.members.map((m) => m.skill + m.level))`));
  await evaluate(`(() => { const j = window.__jw; j.game.money = 20000000; j.selectNode('POP', false); true })()`);
  await sleep(600);
  await click('[data-action="dc-open"]');
  await sleep(1200);
  // Kunjungan pertama: dialog Pak Antok dulu, lalu "Lihat dashboard".
  await evaluate(`document.querySelector('[data-choice="0"]')?.click(); true`);
  await sleep(1000);
  await evaluate(`document.querySelector('[data-dc-tab="tim"]').click(); true`);
  await sleep(600);
  await shot(`${tag}-02-tab-tim`);
  await evaluate(`document.querySelector('[data-dc-act^="hire:"]').click(); true`);
  await sleep(600);
  console.log('setelah rekrut:', await evaluate(`window.__jw.game.crew.members.length`));
  await shot(`${tag}-03-rekrut`);
  await evaluate(`document.querySelector('[data-dc-tab="keuangan"]').click(); true`);
  await sleep(600);
  await shot(`${tag}-04-keuangan`);
  // percepat ke hari gajian lewat state dev (modal data center membekukan simulasi, jadi ditutup dulu)
  await evaluate(`document.querySelector('[data-dc-close]').click(); true`);
  await sleep(500);
  await evaluate(`(() => { const g = window.__jw.game; g.day = 5; g.dayTime = 239; true })()`);
  await sleep(2500);
  console.log('ledger:', await evaluate(`JSON.stringify(window.__jw.game.finance.ledger)`));
  await shot(`${tag}-05a-toast-gajian`);
  await evaluate(`window.__jw.handleAction('dc-open'); true`);
  await sleep(800);
  await evaluate(`document.querySelector('[data-dc-tab="keuangan"]').click(); true`);
  await sleep(600);
  await shot(`${tag}-05-gajian`);
}
