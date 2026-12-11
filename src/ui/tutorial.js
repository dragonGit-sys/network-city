/**
 * Tampilan tutorial: kartu langkah (tidak memblokir peta), modal penjelasan
 * bergambar (menjeda simulasi selama terbuka), sorotan tombol, dan daftar
 * "Materi tutorial" untuk dibaca ulang.
 */
import { MODALS, MATERIAL_ORDER } from './tutorial-content.js';

const HIGHLIGHT = 'tut-highlight';

export function createTutorialUi({ root = document.getElementById('app'), onNext, onSkip, onInfo } = {}) {
  const card = document.createElement('section');
  card.className = 'tut-card';
  card.hidden = true;
  card.setAttribute('aria-live', 'polite');
  card.setAttribute('aria-label', 'Langkah tutorial');
  card.innerHTML = `
    <div class="tut-card-head">
      <img class="tut-adv" alt="" width="40" height="46" data-adv hidden />
      <span class="tut-step" data-step></span>
      <span class="tut-bar" aria-hidden="true"><i data-bar></i></span>
    </div>
    <h2 class="tut-title" data-title></h2>
    <p class="tut-text" data-text></p>
    <div class="tut-actions">
      <button class="btn btn-primary tut-next" type="button" data-next hidden></button>
      <button class="btn btn-ghost" type="button" data-info>Penjelasan</button>
      <button class="link-btn tut-skip" type="button" data-skip>Lewati tutorial</button>
    </div>`;
  root.appendChild(card);

  const modal = document.createElement('div');
  modal.className = 'tut-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="tut-modal-card" role="dialog" aria-modal="true" aria-labelledby="tut-modal-title" tabindex="-1">
      <figure class="tut-figure" data-figure><img alt="" data-img /></figure>
      <div class="tut-modal-body">
        <p class="eyebrow" data-kicker></p>
        <h2 id="tut-modal-title" data-mtitle></h2>
        <div class="tut-copy" data-body></div>
        <div class="overlay-actions" data-actions></div>
      </div>
    </div>`;
  root.appendChild(modal);
  // Gambar dimuat lebih dulu supaya modal tidak sempat tampil dengan panel kosong.
  const preloaded = [...new Set(Object.values(MODALS).map((m) => m.img).filter(Boolean))].map((src) => {
    const image = new Image();
    image.decoding = 'async';
    image.src = src;
    return image;
  });
  const modalCard = modal.querySelector('.tut-modal-card');

  const el = (box, key) => box.querySelector(`[data-${key}]`);
  const nextBtn = el(card, 'next');
  const skipBtn = el(card, 'skip');
  let skipArmed = 0;
  let rendered = '';
  let lit = [];
  /** Antrean modal: [{content, actions:[{label, primary, run}]}] */
  const queue = [];
  let current = null;
  let returnFocus = null;

  nextBtn.addEventListener('click', () => onNext?.());
  el(card, 'info').addEventListener('click', () => onInfo?.());
  skipBtn.addEventListener('click', () => {
    if (Date.now() - skipArmed < 4000) {
      skipArmed = 0;
      skipBtn.textContent = 'Lewati tutorial';
      onSkip?.();
      return;
    }
    skipArmed = Date.now();
    skipBtn.textContent = 'Yakin? Klik lagi (tanpa bonus)';
    window.setTimeout(() => {
      if (skipArmed && Date.now() - skipArmed >= 3900) {
        skipArmed = 0;
        skipBtn.textContent = 'Lewati tutorial';
      }
    }, 4000);
  });

  modal.addEventListener('click', (event) => {
    const button = event.target.closest('[data-modal-action]');
    if (!button || !current) return;
    const action = current.actions[Number(button.dataset.modalAction)];
    closeCurrent();
    action?.run?.();
  });
  modal.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && current) {
      event.stopPropagation();
      const fallback = current.actions.find((a) => a.escape) ?? current.actions[current.actions.length - 1];
      closeCurrent();
      fallback?.run?.();
    }
  });

  function renderModal(entry) {
    const { content } = entry;
    current = entry;
    modalCard.dataset.tone = content.tone ?? '';
    const figure = el(modal, 'figure');
    const image = el(modal, 'img');
    figure.hidden = !content.img;
    if (content.img) {
      image.src = content.img;
      image.alt = content.alt ?? '';
    }
    el(modal, 'kicker').textContent = content.kicker ?? 'Tutorial';
    el(modal, 'mtitle').textContent = content.title ?? '';
    el(modal, 'body').innerHTML = content.body ?? '';
    el(modal, 'actions').innerHTML = entry.actions
      .map(
        (a, i) =>
          `<button class="btn ${a.primary ? 'btn-primary' : 'btn-ghost'}" type="button" data-modal-action="${i}">${a.label}</button>`,
      )
      .join('');
    modal.hidden = false;
    returnFocus ??= document.activeElement;
    requestAnimationFrame(() => (modal.querySelector('.btn-primary') ?? modalCard).focus());
  }

  function closeCurrent() {
    current = null;
    if (queue.length) {
      renderModal(queue.shift());
      return;
    }
    modal.hidden = true;
    const back = returnFocus;
    returnFocus = null;
    if (back?.isConnected && typeof back.focus === 'function') back.focus();
  }

  /** Tambah modal ke antrean; tampil langsung bila tidak ada yang terbuka. */
  function openModal(content, actions = [{ label: 'Mengerti', primary: true }]) {
    const entry = { content, actions };
    if (current) queue.push(entry);
    else renderModal(entry);
  }

  function clearModals() {
    queue.length = 0;
    current = null;
    modal.hidden = true;
  }

  function isModalOpen() {
    return !modal.hidden;
  }

  /** Kartu langkah. `guide` = hasil stepGuide(). */
  function setStep(index, total, guide) {
    const signature = `${index}|${guide.title}|${guide.text}|${guide.next ?? ''}|${guide.advisor?.img ?? ''}`;
    card.hidden = false;
    if (signature === rendered) return;
    rendered = signature;
    // Pak Antok mendampingi langkah teknik, Bu Rina langkah warga dan bisnis.
    const adv = el(card, 'adv');
    adv.hidden = !guide.advisor;
    if (guide.advisor) {
      adv.src = guide.advisor.img;
      adv.alt = guide.advisor.name;
    }
    el(card, 'step').textContent = `Langkah ${index + 1}/${total}`;
    el(card, 'bar').style.width = `${Math.round(((index + 1) / total) * 100)}%`;
    el(card, 'title').textContent = guide.title;
    el(card, 'text').innerHTML = guide.text;
    nextBtn.hidden = !guide.next;
    nextBtn.textContent = guide.next ?? '';
  }

  function hideCard() {
    card.hidden = true;
    rendered = '';
    setHighlights([]);
  }

  /** Sorot elemen yang cocok dengan selector; yang lain dilepas. */
  function setHighlights(selectors = []) {
    const next = [];
    for (const sel of selectors) {
      for (const node of document.querySelectorAll(sel)) next.push(node);
    }
    for (const node of lit) if (!next.includes(node)) node.classList.remove(HIGHLIGHT);
    for (const node of next) node.classList.add(HIGHLIGHT);
    lit = next;
  }

  /** Daftar materi untuk dibaca ulang. Tidak mengubah state game. */
  function openMaterials({ onClose } = {}) {
    clearModals();
    const list = MATERIAL_ORDER.map(
      (key, i) => `<li><button class="tut-mat" type="button" data-modal-action="${i}"><b>${i + 1}.</b> ${MODALS[key].title}</button></li>`,
    ).join('');
    const actions = MATERIAL_ORDER.map((key) => ({
      label: '',
      run: () =>
        openModal(MODALS[key], [
          { label: 'Kembali ke daftar', run: () => openMaterials({ onClose }) },
          { label: 'Tutup', primary: true, escape: true, run: onClose },
        ]),
    }));
    actions.push({ label: 'Tutup', primary: true, escape: true, run: onClose });
    const entry = {
      content: {
        kicker: 'Materi tutorial',
        title: 'Baca ulang penjelasan',
        img: null,
        body: `<p>Semua penjelasan tutorial beserta gambarnya. Hanya untuk dibaca, permainan tidak berubah.</p><ol class="tut-mats">${list}</ol>`,
      },
      actions,
    };
    renderModal(entry);
    // Tombol daftar memakai indeks aksi yang sama; sembunyikan tombol aksi kosong di bawah.
    for (const b of modal.querySelectorAll('[data-actions] [data-modal-action]')) {
      if (!b.textContent.trim()) b.remove();
    }
  }

  void preloaded;
  return { setStep, hideCard, setHighlights, openModal, clearModals, isModalOpen, openMaterials };
}
