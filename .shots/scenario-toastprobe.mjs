// Cek tumpang tindih toast dengan kartu panduan/saran dan panel di beberapa lebar layar.
export default async function ({ evaluate, size, shot, open, click, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  await size(W, H, W < 600);
  await open(`${BASE}?quality=low`);
  await evaluate(`localStorage.clear(); sessionStorage.clear(); true`);
  await open(`${BASE}?quality=low`);
  await click('[data-action="start-plain"]');
  await sleep(1200);
  await click('[data-action="region:pusat"]');
  await sleep(2500);
  // Kartu lain (tim, dsb.) yang mungkin masih terbuka.
  await evaluate(`document.querySelector('[data-action^="team:"]')?.click(); true`);
  await sleep(1500);
  // Pastikan kartu panduan terbuka, lalu munculkan dua toast.
  await evaluate(`(() => { const h = document.getElementById('hint'); if (h?.dataset.min === 'true') document.getElementById('hint-chip')?.click(); true })()`);
  await sleep(300);
  await evaluate(`(() => { window.__jw.selectNode('POP', false); true })()`);
  await sleep(400);
  await evaluate(`(() => { const t = document.getElementById('toasts'); for (const s of ['Teknisi berangkat', 'Tiket baru · T-1002']) { const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = '<strong>' + s + '</strong><span>Menuju ODP-01 · 17 detik</span>'; t.appendChild(el); } true })()`);
  await sleep(500);
  const report = await evaluate(`JSON.stringify((() => {
    const r = (el) => { if (!el || el.hidden || el.offsetParent === null) return null; const b = el.getBoundingClientRect(); return b.width && b.height ? b : null; };
    const toast = r(document.getElementById('toasts'));
    const others = { guide: r(document.querySelector('.guide-stack')), hint: r(document.getElementById('hint-card')), advisor: r(document.querySelector('.advisor')), panel: r(document.getElementById('panel')), queue: r(document.getElementById('queue')), topbar: r(document.querySelector('.topbar')), toolbar: r(document.querySelector('.toolbar')), dock: r(document.getElementById('dock')) };
    const hit = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const cards = [...document.querySelectorAll('#guide-stack > *')].map(r).filter(Boolean);
    const panelHitsGuide = cards.some((c) => hit(others.panel, c));
    return { W: ${W}, toast: toast && [Math.round(toast.left), Math.round(toast.top), Math.round(toast.right), Math.round(toast.bottom)], overlaps: Object.entries(others).filter(([k, b]) => k !== 'guide' && hit(toast, b)).map(([k]) => k), toastHitsCard: cards.some((c) => hit(toast, c)), panelHitsGuide };
  })())`);
  console.log('PROBE', report);
  await shot(`TP${W}-toast`);
}
