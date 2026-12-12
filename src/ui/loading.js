// Loading screen bergaya sampul game. Markup + CSS ada inline di index.html
// supaya langsung tampil; modul ini hanya mengisi progres, tips, dan menutupnya.

const TIPS = [
  '<b>Tip:</b> tiang ODP menjangkau rumah dalam radius 90 m. Pasang di tengah gang yang padat.',
  '<b>Tip:</b> saat menarik kabel, tekan <b>G</b> untuk ganti mode udara atau galian.',
  '<b>Tip:</b> WASD menggeser kamera, Q/E memutar, scroll untuk zoom.',
  '<b>Tip:</b> saat insiden SOC, tombol 1–4 memilih mitigasi sebelum timer habis.',
  '<b>Tip:</b> tekan <b>C</b> untuk mode render rendah kalau laptop mulai panas.',
  '<b>Tip:</b> Space menjeda simulasi. Tiket tetap menunggu, warga juga.',
];

const MIN_VISIBLE_MS = 1200;

export function createLoading() {
  const root = document.getElementById('loading');
  if (!root) return { set() {}, finish: async () => {}, fail() {} };

  const fill = document.getElementById('loading-fill');
  const pct = document.getElementById('loading-pct');
  const status = document.getElementById('loading-status');
  const tip = document.getElementById('loading-tip');
  const shownAt = performance.now();
  let value = 0;
  let tipIndex = 0;

  const tipTimer = window.setInterval(() => {
    tipIndex = (tipIndex + 1) % TIPS.length;
    tip.innerHTML = TIPS[tipIndex];
  }, 3200);

  function set(next, label) {
    value = Math.max(value, Math.min(100, Math.round(next)));
    fill.style.width = `${value}%`;
    pct.textContent = `${value}%`;
    root.setAttribute('aria-valuenow', String(value));
    if (label) status.textContent = label;
  }

  function close() {
    window.clearInterval(tipTimer);
    root.classList.add('is-done');
    root.addEventListener('transitionend', () => root.remove(), { once: true });
    // Jaring pengaman: bila transisi tidak pernah jalan (tab redup, browser uji),
    // tetap lepas dari DOM supaya tidak menutupi layar.
    window.setTimeout(() => root.remove(), 700);
  }

  /** Selesai: bar ke 100%, tunggu frame pertama tergambar, lalu memudar. */
  async function finish({ immediate = false } = {}) {
    set(100, 'Kota siap. Selamat bertugas.');
    if (immediate || navigator.webdriver) {
      close();
      return;
    }
    await new Promise((r) => {
      requestAnimationFrame(() => requestAnimationFrame(r));
      setTimeout(r, 120); // rAF berhenti di tab latar
    });
    const wait = MIN_VISIBLE_MS - (performance.now() - shownAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await new Promise((r) => setTimeout(r, 350));
    close();
  }

  /** Gagal: tutup loading screen supaya kartu error di overlay terlihat. */
  function fail() {
    close();
  }

  return { set, finish, fail };
}
