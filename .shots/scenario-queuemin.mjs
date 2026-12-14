// Uji tombol kecilkan (–) dan Tutup di antrean, dengan tiket NOC terbuka.
export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('jaringan-warga:tutorial-done','1'); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-plain"]');
  await sleep(1200);
  await evaluate(`document.querySelector('[data-action="region:pusat"]')?.click(); true`);
  await sleep(1500);
  await evaluate(`document.querySelector('[data-action^="team:"]')?.click(); true`);
  await sleep(1200);
  // Tiket NOC palsu yang terbuka.
  await evaluate(`(() => { const g = window.__jw.game; g.tickets.push({ id: 'T-9001', type: 'noc', state: 'open', title: 'ODP-02 link down', targetId: 'ODP-02', deadline: g.elapsed + 900, createdAt: g.elapsed, resolvedAt: null, payload: { odpId: 'ODP-02', symptom: 'los' } }); true })()`);
  await sleep(600);
  const st = () => evaluate(`JSON.stringify({ queue: getComputedStyle(document.getElementById('queue')).display, chip: getComputedStyle(document.getElementById('queue-chip')).display })`);
  console.log('PROBE awal', await st());
  await click('#queue-min');
  await sleep(1200);
  console.log('PROBE setelah –', await st());
  await shot(`QM${W}-min`);
  await click('#queue-chip');
  await sleep(600);
  console.log('PROBE setelah klik chip', await st());
  await click('#queue-close');
  await sleep(1200);
  console.log('PROBE setelah Tutup', await st());
  // Tiket NOC baru masuk: antrean harus terbuka lagi.
  await evaluate(`(() => { const g = window.__jw.game; g.tickets.push({ id: 'T-9002', type: 'soc', state: 'open', title: 'Port scan', targetId: 'POP', deadline: g.elapsed + 900, createdAt: g.elapsed, resolvedAt: null, payload: { nodeId: 'POP', attack: 'scan', attempts: 0 } }); true })()`);
  await sleep(800);
  console.log('PROBE tiket SOC baru', await st(), await evaluate(`JSON.stringify({ chipCount: document.getElementById('queue-chip-count').textContent, open: window.__jw.game.tickets.filter((t) => t.state === 'open').map((t) => t.id + ':' + t.type), status: window.__jw.game.status, paused: window.__jw.game.paused })`));
}
