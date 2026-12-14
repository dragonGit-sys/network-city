import { SPLICE_STEPS, STATION_NAMES, TOOL_NAMES, ACTIVE_FIBER, FIELD_CASES } from '../state/fiberlab.js';
import { QUALITY_LABEL } from '../state/lab-session.js';
import { icon } from '../ui/icons.js';

/**
 * HUD ruang POP: daftar 8 tahap, kartu tahap, bilah kerja, papan kasus, dan hasil. Pembangun
 * HTML di sini murni (string) supaya escape dan isi tahap bisa dites tanpa DOM; pengontrol di
 * bawah hanya menulis hasilnya ke elemen di `index.html`.
 */

export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

/** Daftar 8 tahap: selesai, sedang dikerjakan, atau menunggu. */
export function stepListHtml(state) {
  return SPLICE_STEPS.map((step, i) => {
    const done = Boolean(state.done[i]);
    const now = !done && i === state.stepIdx && !state.complete && state.phase !== 'diagnose';
    const cls = done ? 'done' : now ? 'now' : '';
    const mark = done ? icon('check', { size: 13, stroke: 2.4 }) : String(step.no);
    const station = esc(STATION_NAMES[step.station]);
    return `<li class="${cls}"${now ? ' aria-current="step"' : ''}><span class="int-no">${mark}</span><span class="int-title">${esc(step.title)}</span><em>${station}</em></li>`;
  }).join('');
}

/** Kartu tahap yang sedang aktif (deskripsi dan tip), atau pesan kosong. */
export function stepCardHtml(state) {
  const fiber = `<p class="int-fiber"><i style="background:${esc(ACTIVE_FIBER.hex)}"></i>Core ${ACTIVE_FIBER.coreNo} ${esc(ACTIVE_FIBER.colorId)} · ${esc(ACTIVE_FIBER.kind)}</p>`;
  if (state.phase === 'diagnose') {
    const c = state.case;
    return `${fiber}<h4>Diagnosa dulu</h4><p>${esc(c?.desc ?? '')}</p><p class="int-tip">${esc(c?.diagnoseHint ?? '')} Ukur di meja OPM.</p>`;
  }
  if (state.phase === 'verify') {
    return `${fiber}<h4>Verifikasi</h4><p>Sambungan sudah selesai. Ukur lagi di meja OPM untuk memastikan redamannya aman.</p>`;
  }
  const step = state.step;
  if (!step || state.complete) return `${fiber}<h4>Selesai</h4><p>Semua tahap sudah dikerjakan.</p>`;
  const held = state.held ? TOOL_NAMES[state.held] : state.hasCable ? TOOL_NAMES.kabel : 'tangan kosong';
  return `${fiber}<h4>Tahap ${step.no}: ${esc(step.title)}</h4><p>${esc(step.desc)}</p><p class="int-tip">Tip: ${esc(step.tip)}</p><p class="int-held">Di tangan: ${esc(held)}</p>`;
}

/** Isi modal papan kasus. */
export function boardHtml(selectedId) {
  const items = FIELD_CASES.map(
    (c, i) => `
      <button type="button" class="int-case-btn" data-case="${esc(c.id)}" aria-pressed="${c.id === selectedId}">
        <span class="int-case-no">${i + 1}</span>
        <span><b>${esc(c.title)}</b><em>${esc(c.desc)}</em></span>
      </button>`,
  ).join('');
  return `
    <div class="int-card">
      <div class="int-card-head"><h3>Papan kasus latihan</h3><button type="button" data-close aria-label="Tutup">${icon('close', { size: 16 })}</button></div>
      <p class="int-lede">Pilih kasus lapangan: diagnosa dengan OPM, splice ulang, lalu verifikasi. Latihan tidak memberi uang.</p>
      <div class="int-case-list">${items}</div>
      <button type="button" class="int-case-btn int-free" data-case="" aria-pressed="${!selectedId}">
        <span class="int-case-no">${icon('fiber', { size: 15 })}</span>
        <span><b>Latihan bebas</b><em>Hanya delapan tahap splicing, tanpa kasus.</em></span>
      </button>
    </div>`;
}

/** Isi modal hasil setelah tahap selesai (dan verifikasi bila ada kasus). */
export function resultHtml(result, caseInfo) {
  const q = result.quality;
  const verified = caseInfo
    ? result.verified
      ? `<p class="int-ok">${icon('check', { size: 14, stroke: 2.4 })} Terverifikasi: ${esc(caseInfo.goodReading)}</p>`
      : '<p class="int-warn">Belum diverifikasi. Ukur lagi di meja OPM.</p>'
    : '';
  const mins = Math.floor(result.seconds / 60);
  const secs = String(Math.round(result.seconds % 60)).padStart(2, '0');
  return `
    <div class="int-card">
      <div class="int-card-head"><h3>${esc(caseInfo ? caseInfo.title : 'Splicing selesai')}</h3><button type="button" data-close aria-label="Tutup">${icon('close', { size: 16 })}</button></div>
      <div class="int-grade" data-quality="${esc(q)}">${esc(QUALITY_LABEL[q] ?? q)}</div>
      <dl class="int-stats">
        <div><dt>Redaman sambungan</dt><dd>${result.lossDb.toFixed(3).replace('.', ',')} dB</dd></div>
        <div><dt>Kesalahan</dt><dd>${result.errors}</dd></div>
        <div><dt>Waktu</dt><dd>${mins}:${secs}</dd></div>
      </dl>
      ${verified}
      <p class="int-note">Latihan tidak memberi uang atau mengubah SLA.</p>
      <div class="int-btn-row">
        <button type="button" class="int-btn" data-again>Ulangi</button>
        <button type="button" class="int-btn primary" data-close>Lanjut</button>
      </div>
    </div>`;
}

/** Teks petunjuk kesalahan untuk toast kecil di layar. */
export function errorMessage(reason, extra = {}) {
  switch (reason) {
    case 'wrong-station':
      return `Bukan di sini. Tahap berikutnya di ${STATION_NAMES[extra.expected] ?? 'stasiun lain'}.`;
    case 'diagnose-first':
      return 'Diagnosa dulu: ukur dengan OPM di mejanya.';
    case 'repair-first':
      return 'Perbaiki sambungannya dulu, baru verifikasi.';
    case 'no-case':
      return 'Pilih kasus di papan kasus dulu.';
    case 'nothing-to-measure':
      return 'Tidak ada yang perlu diukur sekarang.';
    case 'finished':
      return 'Tahap sudah selesai. Ulangi atau pilih kasus lain.';
    case 'missing-tool':
      return 'Alat belum diambil.';
    case 'busy':
      return '';
    default:
      return 'Tidak bisa dilakukan sekarang.';
  }
}

/**
 * Pengontrol DOM. Semua elemen sudah ada di `index.html`; fungsi di sini hanya mengisi dan
 * menampilkannya.
 */
export function createInteriorHud({ onCase, onAgain, onBoardClose, onResultClose, onTerminalClose, onE, onF, onV } = {}) {
  const $ = (id) => document.getElementById(id);
  const root = $('interior-hud');
  const steps = $('int-steps');
  const caseLine = $('int-case');
  const list = $('int-step-list');
  const card = $('int-step-card');
  const prompt = $('int-prompt');
  const promptText = $('int-prompt-text');
  const work = $('int-work');
  const workText = $('int-work-text');
  const workBar = $('int-work-bar');
  const reading = $('int-reading');
  const board = $('int-board');
  const result = $('int-result');
  const terminal = $('int-terminal');
  const terminalSlot = $('int-terminal-slot');
  const terminalTitle = $('int-terminal-title');
  const viewLabel = $('int-view-label');
  const stickKnob = $('int-stick-knob');
  let readingTimer = 0;
  let last = { list: '', card: '', caseLine: '' };

  board.addEventListener('click', (event) => {
    const pick = event.target.closest('[data-case]');
    if (pick) return onCase?.(pick.dataset.case || null);
    if (event.target.closest('[data-close]') || event.target === board) onBoardClose?.();
  });
  result.addEventListener('click', (event) => {
    if (event.target.closest('[data-again]')) onAgain?.();
    else if (event.target.closest('[data-close]') || event.target === result) onResultClose?.();
  });
  $('int-terminal-close')?.addEventListener('click', () => onTerminalClose?.());
  // Esc di dalam kolom terminal tidak sampai ke pendengar global; tutup di sini.
  terminal?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onTerminalClose?.();
  }, true);
  $('int-btn-e')?.addEventListener('click', () => onE?.());
  $('int-btn-f')?.addEventListener('click', () => onF?.());
  $('int-btn-v')?.addEventListener('click', () => onV?.());

  const modalOpen = () => !board.hidden || !result.hidden || !terminal.hidden;

  return {
    show() {
      root.hidden = false;
    },
    hide() {
      root.hidden = true;
      prompt.hidden = true;
      work.hidden = true;
      reading.hidden = true;
      board.hidden = true;
      result.hidden = true;
      terminal.hidden = true;
      window.clearTimeout(readingTimer);
    },
    isModalOpen: modalOpen,
    setView(view) {
      root.dataset.view = view;
      if (viewLabel) viewLabel.textContent = view === 'first' ? 'Orang ke-1' : 'Orang ke-3';
    },
    setStick(x, y) {
      if (stickKnob) stickKnob.style.transform = `translate(${Math.round(x * 26)}px, ${Math.round(y * 26)}px)`;
    },

    /** Panel langkah di kiri; ditulis ulang hanya saat isinya berubah. */
    setSession(state) {
      steps.hidden = false;
      const l = stepListHtml(state);
      if (l !== last.list) {
        list.innerHTML = l;
        last.list = l;
      }
      const c = stepCardHtml(state);
      if (c !== last.card) {
        card.innerHTML = c;
        last.card = c;
      }
      const label = state.case ? `Kasus: ${state.case.title}` : '';
      if (label !== last.caseLine) {
        caseLine.hidden = !label;
        caseLine.textContent = label;
        last.caseLine = label;
      }
    },

    setPrompt(info) {
      if (!info || modalOpen()) {
        prompt.hidden = true;
        return;
      }
      prompt.hidden = false;
      prompt.dataset.enabled = String(info.enabled !== false);
      promptText.textContent = info.label;
    },

    setWork(info) {
      if (!info) {
        work.hidden = true;
        return;
      }
      work.hidden = false;
      workText.textContent = info.text;
      workBar.style.width = `${Math.round(info.progress * 100)}%`;
    },

    /** Pesan singkat di tengah layar (hasil OPM, kesalahan). */
    flash(text, tone = '', ms = 4200) {
      window.clearTimeout(readingTimer);
      if (!text) {
        reading.hidden = true;
        return;
      }
      reading.hidden = false;
      reading.dataset.tone = tone;
      reading.textContent = text;
      readingTimer = window.setTimeout(() => { reading.hidden = true; }, ms);
    },

    openBoard(selectedId) {
      board.innerHTML = boardHtml(selectedId);
      board.hidden = false;
      board.querySelector('[data-case]')?.focus({ preventScroll: true });
    },
    closeBoard() {
      board.hidden = true;
    },
    openResult(res, caseInfo) {
      result.innerHTML = resultHtml(res, caseInfo);
      result.hidden = false;
      result.querySelector('[data-close]:not([aria-label])')?.focus({ preventScroll: true });
    },
    closeResult() {
      result.hidden = true;
    },
    openTerminal(title, el) {
      terminalTitle.textContent = title;
      terminalSlot.textContent = '';
      terminalSlot.appendChild(el);
      terminal.hidden = false;
    },
    closeTerminal() {
      terminal.hidden = true;
    },
  };
}
