/**
 * Menjaga elemen mengambang tidak saling tumpuk.
 *
 * Tinggi kartu panduan/saran (#guide-stack) berubah-ubah (teks, dikecilkan jadi potret),
 * jadi posisinya diterbitkan sebagai variabel CSS di :root:
 *   --guide-top     tepi atas tumpukan panduan (px dari atas layar)
 *   --guide-bottom  tepi bawahnya
 *   --guide-h       tingginya (0 bila tidak ada yang tampil)
 * CSS memakai nilai ini untuk menaruh toast di bawah panduan (ponsel) dan membatasi
 * tinggi panel supaya berhenti di atas panduan (desktop sempit).
 */
export function guardLayout(stack = document.getElementById('guide-stack'), target = document.documentElement) {
  if (!stack || typeof window === 'undefined') return () => {};
  let frame = 0;

  const visibleRect = () => {
    // Tumpukan sendiri bisa tetap memakan tempat walau semua anaknya tersembunyi.
    let top = Infinity;
    let bottom = -Infinity;
    for (const child of stack.children) {
      if (child.hidden || child.offsetParent === null) continue;
      const r = child.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      top = Math.min(top, r.top);
      bottom = Math.max(bottom, r.bottom);
    }
    return Number.isFinite(top) ? { top, bottom } : null;
  };

  const panel = document.getElementById('panel');

  const publish = () => {
    frame = 0;
    // Tepi atas panel bergantung pada media query; dibaca dari CSS, bukan ditebak.
    if (panel) {
      const top = parseFloat(getComputedStyle(panel).top);
      if (Number.isFinite(top)) target.style.setProperty('--panel-top', `${Math.round(top)}px`);
    }
    const r = visibleRect();
    target.style.setProperty('--guide-top', `${Math.round(r ? r.top : window.innerHeight)}px`);
    target.style.setProperty('--guide-bottom', `${Math.round(r ? r.bottom : 0)}px`);
    target.style.setProperty('--guide-h', `${Math.round(r ? r.bottom - r.top : 0)}px`);
    target.dataset.guide = r ? 'on' : 'off';
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(publish);
  };

  const resize = new ResizeObserver(schedule);
  resize.observe(stack);
  for (const child of stack.children) resize.observe(child);
  // Anak baru (mis. kartu saran ditambah belakangan) dan perubahan hidden/data-min.
  const mutate = new MutationObserver((records) => {
    for (const rec of records) for (const node of rec.addedNodes) if (node.nodeType === 1) resize.observe(node);
    schedule();
  });
  mutate.observe(stack, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-min', 'class'] });
  window.addEventListener('resize', schedule);
  publish();

  return () => {
    resize.disconnect();
    mutate.disconnect();
    window.removeEventListener('resize', schedule);
    if (frame) cancelAnimationFrame(frame);
  };
}
