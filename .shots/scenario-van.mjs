// POV Fase 2: ikut van, ETA, Lewati (klik + tombol X), turun, perbaiki, jaring pengaman,
// van pulang, keluar di tengah perjalanan, dan van tunggal.
// W=390 H=844 node .shots/cdp.mjs van untuk tampilan ponsel.
export default async function ({ evaluate, size, shot, open, sleep, BASE }) {
  const W = process.env.W ? Number(process.env.W) : 1280;
  const H = process.env.H ? Number(process.env.H) : 800;
  const tag = `VAN${W}`;
  const url = `${BASE}?quality=low&autostart=1&tutorial=0&demo=1&pov=van`;
  const ok = (name, cond, extra = '') => console.log(`${cond ? 'OK  ' : 'GAGAL'} ${name}${extra ? ` · ${extra}` : ''}`);
  const key = (k) => evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })); return true; })()`);
  // Mesin tanpa GPU hanya menggambar ±0,5 fps, jadi jam game dan frame POV digerakkan langsung.
  const step = (sec) => evaluate(`(() => { for (let i = 0; i < ${Math.round(sec * 10)}; i += 1) window.__jw.update(0.1); return true; })()`);
  const frames = (n = 10) => evaluate(`(() => { for (let i = 0; i < ${n}; i += 1) window.__jw.pov.updateFrame(0.1, { blocked: false }); return true; })()`);
  const state = () =>
    evaluate(`JSON.stringify((() => {
      const j = window.__jw;
      const t = j.game.tickets.filter((x) => (x.type === 'noc' || x.type === 'feeder'));
      const eta = document.getElementById('pov-eta');
      const skip = document.getElementById('pov-skip');
      return {
        povActive: j.pov.isActive(), riding: j.pov.isRiding(), mode: j.pov.getMode(),
        rigOn: j.rig.enabled, van: j.van.state, returning: j.van.returning, hold: j.van.hold,
        tickets: t.map((x) => x.id + ':' + x.state + (x.payload.onSite ? ':onSite' : '') + (x.payload.ride ? ':ride' : '')),
        etaText: eta && !eta.hidden ? eta.textContent : null,
        skipShown: Boolean(skip && !skip.hidden),
        fallback: j.siteWork.fallback ? Math.round(j.siteWork.fallbackLeft(j.game.elapsed)) : null,
        pinned: [...document.querySelectorAll('.toast[data-pinned]')].map((e) => e.textContent),
        fixed: j.game.stats.fixed,
        focus: document.activeElement?.tagName + (document.activeElement?.className ? '.' + String(document.activeElement.className).split(' ')[0] : ''),
      };
    })())`);

  await size(W, H, W < 600);

  // ---- 1) ikut van: ETA tampil, tombol Lewati benar-benar bisa diklik
  await open(url);
  await sleep(1500);
  let s = JSON.parse(await state());
  console.log('awal', JSON.stringify(s));
  ok('menumpang van', s.riding && s.van === 'driving' && !s.returning);
  ok('ETA tampil di HUD', /^Menuju ODP-\d+ · \d+:\d{2}$/.test(s.etaText ?? ''), s.etaText);
  ok('tombol Lewati tampil', s.skipShown);
  const hit = await evaluate(`(() => {
    const b = document.getElementById('pov-skip').getBoundingClientRect();
    const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return Boolean(el?.closest('#pov-skip'));
  })()`);
  ok('Lewati paling atas di titik klik (pointer-events)', hit);
  await shot(`${tag}-01-eta`);

  // ---- 2) tombol X: van langsung tiba, pemain turun, panel menawarkan Perbaiki
  await key('x');
  await sleep(1500);
  s = JSON.parse(await state());
  console.log('setelah X', JSON.stringify(s));
  ok('X membuat van tiba dan pemain turun', s.van === 'arrived' && s.mode === 'walk' && !s.riding);
  ok('tiket ditandai di lokasi', s.tickets.some((t) => t.includes(':onSite')));
  ok('ETA dan Lewati hilang', s.etaText === null && !s.skipShown);
  const panel = await evaluate(`document.querySelector('[data-action="repair-noc"]')?.textContent?.trim() ?? null`);
  ok('panel menampilkan Perbaiki sekarang', /Perbaiki sekarang/.test(panel ?? ''), panel);
  await shot(`${tag}-02-lokasi`);

  // ---- 3) keluar POV tanpa memperbaiki: tidak error, kartu hitung mundur, van menyelesaikan sendiri
  await key('v');
  await frames();
  await step(0.1);
  s = JSON.parse(await state());
  console.log('setelah V', JSON.stringify(s));
  ok('keluar POV mengembalikan kamera atas (bug rideTicketId)', !s.povActive && s.rigOn);
  ok('jaring pengaman aktif', s.fallback !== null && s.fallback <= 10);
  ok('kartu hitung mundur tersemat', s.pinned.some((t) => /Selesaikan otomatis dalam/.test(t)), s.pinned[0]);
  await shot(`${tag}-03-fallback`);
  await step(11);
  s = JSON.parse(await state());
  console.log('setelah 11 dtk', JSON.stringify(s));
  ok('tiket selesai otomatis', s.tickets.every((t) => t.includes(':done')) && s.fixed >= 1, s.tickets.join(','));
  ok('van pulang, bukan hilang', s.van === 'driving' && s.returning);
  await sleep(700); // animasi keluar toast 260 ms
  s = JSON.parse(await state());
  ok('kartu hitung mundur hilang', s.pinned.length === 0, s.pinned.join('|'));
  await evaluate(`(() => { window.__jw.van.update(99999); return true; })()`);
  s = JSON.parse(await state());
  ok('van sampai di data center lalu idle', s.van === 'idle' && !s.returning);

  // ---- 4) perbaiki sekarang (4 dtk), lalu van pulang; dispatch kedua ditolak saat van bertugas
  await open(url);
  await sleep(1500);
  const second = await evaluate(`JSON.stringify((() => {
    const j = window.__jw;
    const other = j.topology.odps.find((o) => o.status === 'built' && o.fed && o.used >= 0 && !j.game.tickets.some((t) => t.state === 'open' && t.payload.odpId === o.id));
    if (!other) return { skipped: true };
    j.spawnTicket(j.game, { type: 'noc', odpId: other.id, symptom: 'los' });
    j.drainOutbox();
    const r = j.dispatchTechnician(other.id);
    return { skipped: false, ok: r.ok, reason: r.reason ?? null };
  })())`);
  const sec = JSON.parse(second);
  if (sec.skipped) console.log('LEWAT dispatch kedua: tidak ada ODP lain di demo');
  else ok('dispatch kedua ditolak saat van masih bertugas', sec.ok === false && /Van masih bertugas/.test(sec.reason ?? ''), sec.reason);
  await key('x');
  await sleep(1200);
  await evaluate(`(() => { window.__jw.handleAction('repair-noc'); return true; })()`);
  await step(0.1);
  s = JSON.parse(await state());
  const label = await evaluate(`document.querySelector('[data-live="repair-label"]')?.textContent?.trim() ?? null`);
  ok('perbaikan berjalan', /Memperbaiki/.test(label ?? ''), label);
  ok('jaring pengaman mati saat memperbaiki', s.fallback === null);
  await shot(`${tag}-04-memperbaiki`);
  await step(5);
  s = JSON.parse(await state());
  console.log('setelah perbaikan', JSON.stringify(s));
  ok('tiket selesai lewat perbaikan', s.tickets.some((t) => t.includes(':done')) && s.fixed >= 1, s.tickets.join(','));
  ok('van pulang setelah perbaikan', s.van === 'driving' && s.returning);

  // ---- 5) keluar di tengah perjalanan: van lanjut, tiket selesai otomatis saat tiba
  await open(url);
  await sleep(1500);
  await key('v');
  await frames();
  s = JSON.parse(await state());
  console.log('keluar saat menumpang', JSON.stringify(s));
  ok('keluar saat menumpang mengembalikan kamera atas', !s.povActive && s.rigOn);
  ok('van tetap berjalan tanpa ditahan', s.van === 'driving' && !s.hold);
  await evaluate(`(() => { window.__jw.van.update(99999); return true; })()`);
  await sleep(800);
  s = JSON.parse(await state());
  ok('tiket selesai otomatis saat van tiba', s.tickets.every((t) => t.includes(':done')) && s.fixed >= 1, s.tickets.join(','));
  await shot(`${tag}-05-selesai`);
}
