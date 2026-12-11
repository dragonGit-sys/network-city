/**
 * Dialog penasihat: potret Pak Antok atau Bu Rina dengan gelembung saran
 * di tumpukan panduan (di atas kartu panduan langkah). Tidak memblokir peta. Setelah 30 detik
 * atau lewat tombol –, kartu mengecil jadi potret; klik potret untuk menampilkannya lagi.
 * Bisa juga dimatikan permanen. Kalimatnya datang dari advisor-lines.js.
 */
import { ADVISORS, portraitUrl } from './advisor-lines.js';

const SHOW_MS = 30_000;
/** Saran otomatis (kejadian) tidak menimpa saran yang baru tampil. */
const EVENT_QUIET_MS = 8_000;

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Blok saran yang ditempel di kartu lain (mis. hasil level). */
export function advisorHtml(line) {
  if (!line) return '';
  return `
    <div class="advisor-inline" data-who="${line.who}">
      <img src="${line.img}" alt="${escapeHtml(line.name)}, ${escapeHtml(line.mood)}" width="64" height="75" />
      <div><b>${escapeHtml(line.name)}</b><span>${escapeHtml(line.role)}</span><p>${escapeHtml(line.text)}</p></div>
    </div>`;
}

export function createAdvisor({ root = document.getElementById('guide-stack') ?? document.getElementById('app'), enabled = true, onEnabledChange } = {}) {
  let on = enabled;
  let timer = 0;
  let lastShownAt = -Infinity;
  let lastLine = null;

  const el = document.createElement('aside');
  el.className = 'advisor';
  el.hidden = true;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <div class="advisor-portrait" data-portraits></div>
    <div class="advisor-bubble">
      <div class="advisor-who"><b data-name></b><span data-role></span></div>
      <p class="advisor-text" data-text></p>
      <button class="link-btn advisor-off" type="button" data-off>Matikan saran</button>
    </div>
    <button class="advisor-close" type="button" aria-label="Kecilkan saran" title="Kecilkan" data-close>–</button>`;
  root.prepend(el);

  // Potret kecil pengganti kartu saat dikecilkan; klik untuk membuka kartunya lagi.
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'advisor-chip';
  chip.hidden = true;
  chip.title = 'Tampilkan saran';
  chip.innerHTML = '<img alt="" width="44" height="51" />';
  root.prepend(chip);
  const $ = (key) => el.querySelector(`[data-${key}]`);

  // Kedelapan potret dipasang sekali dan hanya ditampilkan/disembunyikan. Mengganti `src`
  // satu <img> membuat gambar lama tertinggal di layar sampai yang baru selesai dimuat,
  // sehingga nama "Bu Rina" bisa tampil dengan wajah Pak Antok.
  const portraits = new Map();
  for (const [who, a] of Object.entries(ADVISORS)) {
    for (const mood of a.moods) {
      const image = document.createElement('img');
      image.src = portraitUrl(who, mood);
      image.width = 96;
      image.height = 112;
      image.alt = `${a.name}, ${mood}`;
      image.hidden = true;
      $('portraits').appendChild(image);
      portraits.set(`${who}/${mood}`, image);
    }
  }
  let shownPortrait = null;

  /** Sembunyikan sepenuhnya (kartu dan potret), mis. saat tutorial atau kartu hasil tampil. */
  function hide() {
    window.clearTimeout(timer);
    el.hidden = true;
    chip.hidden = true;
    lastLine = null;
  }

  /** Kecilkan jadi potret; saran terakhir tetap bisa dibuka lagi dengan klik. */
  function minimize() {
    window.clearTimeout(timer);
    if (!lastLine) return;
    el.hidden = true;
    chip.dataset.who = lastLine.who;
    chip.querySelector('img').src = lastLine.img;
    chip.querySelector('img').alt = `Tampilkan saran ${lastLine.name}`;
    chip.hidden = false;
  }

  function setEnabled(value) {
    on = Boolean(value);
    if (!on) hide();
    onEnabledChange?.(on);
  }

  /**
   * @param {{who:string, mood:string, text:string, name:string, role:string, img:string}|null} line
   * @param {{source?:'click'|'event'}} [opts] `event` = saran otomatis (diredam)
   */
  function say(line, { source = 'click' } = {}) {
    if (!on || !line) return false;
    const now = performance.now();
    if (source === 'event' && !el.hidden && now - lastShownAt < EVENT_QUIET_MS) return false;
    lastShownAt = now;
    lastLine = line;
    chip.hidden = true;
    el.dataset.who = line.who;
    const next = portraits.get(`${line.who}/${line.mood}`);
    if (shownPortrait && shownPortrait !== next) shownPortrait.hidden = true;
    if (next) next.hidden = false;
    shownPortrait = next ?? null;
    $('name').textContent = line.name;
    $('role').textContent = line.role;
    $('text').textContent = line.text;
    el.hidden = false;
    // Memicu ulang animasi masuk untuk tiap saran baru.
    el.classList.remove('advisor-in');
    void el.offsetWidth;
    el.classList.add('advisor-in');
    window.clearTimeout(timer);
    timer = window.setTimeout(minimize, SHOW_MS);
    return true;
  }

  el.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) minimize();
    if (event.target.closest('[data-off]')) setEnabled(false);
  });

  chip.addEventListener('click', () => {
    if (!lastLine) return;
    const line = lastLine;
    say(line);
  });

  return { say, hide, minimize, setEnabled, isEnabled: () => on, isVisible: () => !el.hidden };
}
