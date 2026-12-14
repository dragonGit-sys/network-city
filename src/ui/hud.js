import { rupiahShort, countdown, clockLabel } from '../util/format.js';
import { rulesFor, starsFor, starHints, targetLabel } from '../state/levels.js';
import { levelMap, levelResultView, starGlyphs, starHtml, progressLine, campaignSummary, freeEndView, recordsLine } from './level-view.js';
import { contactFor } from '../state/citizens.js';
import { challengeProgress, challengeStars, challengeStarLines } from '../state/challenges.js';
import { ADVISORS, portraitUrl } from './advisor-lines.js';
import { REGIONS, REGION_ORDER, DEFAULT_REGION, regionOf } from '../state/regions.js';
import { PRESETS, PRESET_ORDER, SKILLS } from '../state/crew.js';

/** Kartu panduan mengecil sendiri setelah selama ini tanpa langkah baru. */
const HINT_SHOW_MS = 30_000;
import { avatarSvg } from './citizen.js';
import { icon, starIcon } from './icons.js';
import { canMinimize, loadMinimized, saveMinimized, shouldAutoOpen } from './queue-state.js';

const $ = (id) => document.getElementById(id);

/** Baris bawah kartu antrean pasang baru: wajah + nama warga peminta. */
function rtnetMeta(ticket) {
  const person = contactFor(ticket);
  return `<span class="ticket-meta ticket-person"><span class="ticket-face">${avatarSvg(person, { size: 20 })}</span>${escapeHtml(person.display)} · ${ticket.id}</span>`;
}

const TYPE_LABEL = { rtnet: 'RT/RW net', noc: 'NOC', soc: 'SOC', config: 'Konfigurasi' };
const TYPE_TONE = { rtnet: 'var(--rtnet)', noc: 'var(--noc)', soc: 'var(--soc)', config: 'var(--config)' };
const LAB_LABEL = {
  off: 'Lab mati',
  on: 'Lab siap',
};

export function createHud({
  onStart,
  onContinue,
  onNewGame,
  onMaterials,
  onNextLevel,
  onRetryLevel,
  onCampaignRestart,
  onCampaignFinish,
  onFreeStart,
  onFreeAgain,
  onChallengeOpen,
  onChallengeStart,
  onChallengeRetry,
  onChallengeExit,
  onDemolishConfirm,
  onRegionChoose,
  onTeamChoose,
  isAdvisorOn,
  onToggleAdvisor,
  onPause,
  onSpeed,
  onToggleQueue,
  onSelectTicket,
  onTool,
  onHelp,
  onRestart,
  onCloseOverlay,
}) {
  const money = $('m-money');
  const sla = $('m-sla');
  const slaBar = $('m-sla-bar');
  const rep = $('m-rep');
  const subs = $('m-subs');
  const day = $('m-day');
  const clock = $('m-clock');
  const weatherEl = $('m-weather');
  const regionEl = $('loc-region');
  const ticketCount = $('m-ticket-count');
  const queue = $('queue');
  const queueList = $('queue-list');
  const queueEmpty = $('queue-empty');
  const queueChip = $('queue-chip');
  const queueChipCount = $('queue-chip-count');
  const toasts = $('toasts');
  const hintText = $('hint-text');
  const overlay = $('overlay');
  const overlayCard = $('overlay-card');
  const pauseBtn = $('btn-pause');
  const pauseGlyph = $('pause-glyph');
  const speedBtn = $('btn-speed');
  const tools = [...document.querySelectorAll('.tool')];
  const slaBox = sla.closest('.metric');
  const starsEl = $('m-stars');
  const starEls = [...starsEl.querySelectorAll('[data-star]')];
  starEls.forEach((el) => { el.innerHTML = starIcon(true); });
  const levelBox = $('m-level-box');
  const levelLabel = $('m-level-label');
  const goalEl = $('m-goal');
  const levelName = $('m-level-name');

  let renderedSignature = '';
  let lastGame = null;
  let minimized = canMinimize(window.innerWidth) && loadMinimized((key) => localStorage.getItem(key));

  function applyQueueMin() {
    queue.dataset.min = String(minimized);
    if (queueChip) queueChip.hidden = !minimized;
  }

  // Tiket yang sudah ada saat antrean dikecilkan: tidak membuka antrean lagi.
  let seenWhenMin = new Set();

  function minimizeQueue(next) {
    minimized = canMinimize(window.innerWidth) ? next : false;
    if (minimized) seenWhenMin = new Set((lastGame?.tickets ?? []).filter((t) => t.state === 'open').map((t) => t.id));
    saveMinimized((key, value) => localStorage.setItem(key, value), minimized);
    applyQueueMin();
  }
  applyQueueMin();  let goalSignature = '';
  let lastStars = 0;
  let timerNodes = [];

  $('btn-tickets').addEventListener('click', onToggleQueue);
  // Di desktop antrean selalu tampil (kelas `open` hanya berlaku di ponsel), jadi
  // "Tutup" di desktop mengecilkannya ke tombol "Antrean".
  $('queue-close').addEventListener('click', () => {
    if (canMinimize(window.innerWidth)) minimizeQueue(true);
    else onToggleQueue();
  });
  $('queue-min')?.addEventListener('click', () => minimizeQueue(true));
  queueChip?.addEventListener('click', () => {
    minimizeQueue(false);
    toggleQueue(true);
  });
  pauseBtn.addEventListener('click', onPause);
  speedBtn.addEventListener('click', onSpeed);
  $('btn-help').addEventListener('click', onHelp);
  tools.forEach((button) => button.addEventListener('click', () => onTool(button.dataset.tool)));

  queueList.addEventListener('click', (event) => {
    const card = event.target.closest('.ticket');
    if (card) onSelectTicket(card.dataset.id);
  });

  overlay.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'start' || action === 'start-tutorial' || action === 'start-plain' || action === 'resume') {
      // Kartu ditutup sesudah event klik selesai: menghilangkan tombol yang
      // sedang diklik di tengah event membuat browser menganggap klik batal.
      // Kecuali onStart membuka kartu lain (misalnya pilih wilayah): kartu baru itu tidak boleh ikut tertutup.
      closeStartCardSoon();
      startShown = false;
      onStart({ tutorial: action === 'start-tutorial' ? true : action === 'start-plain' ? false : null });
    }
    if (action === 'continue') {
      closeStartCardSoon();
      startShown = false;
      onContinue?.();
    }
    if (action === 'new') confirmNew();
    if (action === 'new-confirm') {
      onNewGame?.();
      startCard({ tutorialDone: lastStart.tutorialDone, progress: lastStart.progress, free: lastStart.free, challenge: lastStart.challenge });
    }
    if (action === 'start-card') startCard(lastStart);
    if (action === 'advisor-toggle') {
      onToggleAdvisor?.();
      showGuide(); // gambar ulang supaya label tombolnya ikut berubah
    }
    if (action === 'level-next') { hideOverlay(); onNextLevel?.(); }
    if (action === 'level-retry') { hideOverlay(); onRetryLevel?.(); }
    if (action === 'campaign-restart') { hideOverlay(); onCampaignRestart?.(); }
    if (action === 'campaign-finish') onCampaignFinish?.();
    if (action === 'free-start') { hideOverlay(); onFreeStart?.(); }
    if (action === 'free-again') { hideOverlay(); onFreeAgain?.(); }
    if (action === 'challenge-open') onChallengeOpen?.();
    if (action === 'challenge-start') { hideOverlay(); onChallengeStart?.(); }
    if (action === 'challenge-retry') { hideOverlay(); onChallengeRetry?.(); }
    if (action === 'challenge-exit') { hideOverlay(); onChallengeExit?.(); }
    if (action === 'demolish-confirm') { hideOverlay(); onDemolishConfirm?.(); }
    if (action.startsWith('region:')) { hideOverlay(); onRegionChoose?.(action.slice(7)); }
    if (action.startsWith('team:')) { hideOverlay(); onTeamChoose?.(action.slice(5)); }
    if (action === 'restart') { hideOverlay(); onRestart(); }
    if (action === 'close') { hideOverlay(); onCloseOverlay?.(); }
    if (action === 'guide') showGuide();
    if (action === 'materials') {
      const fromStart = startShown;
      hideOverlay();
      onMaterials?.({ fromStart });
    }
  });

  function update(game, meta = {}) {
    money.textContent = rupiahShort(game.money);
    sla.textContent = `${Math.round(game.sla)}%`;
    rep.textContent = String(Math.round(game.reputation));
    subs.textContent = String(game.subscribers);
    const rules = rulesFor(game);
    day.innerHTML = Number.isFinite(rules.days) ? `${game.day}<span>/${rules.days}</span>` : String(game.day);
    clock.textContent = clockLabel(game.clock);
    if (regionEl) regionEl.textContent = regionOf(game.region).name;
    updateGoal(game, rules);
    if (weatherEl) weatherEl.textContent = game.tutorial?.active ? 'Tutorial' : meta.weather ?? 'Cerah';

    slaBar.style.width = `${Math.max(0, Math.min(100, game.sla))}%`;
    slaBar.dataset.tone = game.sla < 65 ? 'bad' : game.sla < 82 ? 'warn' : '';

    const open = game.tickets.filter((t) => t.state === 'open');
    ticketCount.textContent = String(open.length);
    ticketCount.dataset.empty = open.length === 0 ? 'true' : 'false';

    pauseBtn.setAttribute('aria-pressed', String(game.paused));
    pauseGlyph.innerHTML = icon(game.paused ? 'play' : 'pause', { size: 14 });
    speedBtn.textContent = `${game.speed}×`;

    setTickets(game);
  }

  /** Bintang di bawah SLA, metrik target level, dan tooltip syaratnya. */
  function updateGoal(game, rules) {
    // Tantangan harian: bintang hidup + progres syarat di chip.
    if (game.mode === 'challenge' && game.challenge) {
      const p = challengeProgress(game);
      const stars = challengeStars(game);
      const signature = `ch|${p?.label}|${stars}`;
      if (signature === goalSignature) return;
      goalSignature = signature;
      const hints = challengeStarLines(game).map((t, i) => `${'★'.repeat(i + 1)} ${t}`);
      starsEl.hidden = false;
      starEls.forEach((el, i) => {
        el.dataset.lit = String(i < stars);
      });
      starsEl.dataset.pop = String(stars > lastStars);
      lastStars = stars;
      slaBox.title = hints.join('\n');
      starsEl.setAttribute('aria-label', `${stars} dari 3 bintang. ${hints.join('. ')}`);
      levelBox.hidden = false;
      levelLabel.textContent = 'Tantangan';
      const money = !p || p.target === 0 || p.target >= 100000;
      goalEl.innerHTML = money ? escapeHtml(rupiahShort(p?.value ?? 0)) : `${p.value}<span>/${p.target}</span>`;
      levelName.textContent = p?.label ?? '';
      levelBox.title = `${game.challenge.title}\n${p?.label ?? ''}`;
      return;
    }
    // Mode bebas: tanpa bintang, chip menunjukkan tingkat kesulitan dan jumlah pelanggan.
    if (game.mode === 'free' && game.level != null) {
      const signature = `free|${game.subscribers}|${rules.tier}`;
      if (signature === goalSignature) return;
      goalSignature = signature;
      starsEl.hidden = true;
      slaBox.removeAttribute('title');
      levelBox.hidden = false;
      levelLabel.textContent = 'Mode bebas';
      goalEl.innerHTML = `${game.subscribers}<span> pel.</span>`;
      levelName.textContent = `Tingkat ${(rules.tier ?? 0) + 1}`;
      levelBox.title = `${targetLabel(game)} · kesulitan naik tiap 2 hari`;
      return;
    }
    const hasGoal = game.level != null && game.mode === 'campaign' && rules.targetSubs > 0;
    const stars = hasGoal ? starsFor(game) : 0;
    const signature = `${hasGoal}|${game.level}|${game.subscribers}|${stars}`;
    if (signature === goalSignature) return;
    goalSignature = signature;
    starsEl.hidden = !hasGoal;
    levelBox.hidden = !hasGoal;
    if (!hasGoal) return;
    starEls.forEach((el, i) => {
      el.dataset.lit = String(i < stars);
    });
    starsEl.dataset.pop = String(stars > lastStars);
    lastStars = stars;
    const hints = starHints(game);
    slaBox.title = hints.join('\n');
    starsEl.setAttribute('aria-label', `${stars} dari 3 bintang. ${hints.join('. ')}`);
    levelLabel.textContent = `Level ${rules.id}`;
    goalEl.innerHTML = `${game.subscribers}<span>/${rules.targetSubs}</span>`;
    levelName.textContent = rules.name;
    levelBox.title = targetLabel(game);
  }

  function setTickets(game) {
    const open = game.tickets.filter((t) => t.state === 'open');
    if (queueChipCount) queueChipCount.textContent = String(open.length);
    // Antrean dikecilkan sejak muat ulang: tiket yang sudah ada dianggap terlihat.
    if (minimized && !lastGame) seenWhenMin = new Set(open.map((t) => t.id));
    lastGame = game;
    if (shouldAutoOpen(minimized, open, seenWhenMin)) {
      minimizeQueue(false);
      toggleQueue(true);
    }
    const signature = `${open.map((t) => `${t.id}:${t.type}`).join('|')}#${game.activeId}#${open.length}`;
    if (signature !== renderedSignature) {
      renderedSignature = signature;
      timerNodes = [];
      queueList.textContent = '';
      for (const ticket of open) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'ticket';
        card.dataset.id = ticket.id;
        card.style.setProperty('--tone', TYPE_TONE[ticket.type]);
        card.setAttribute('aria-current', ticket.id === game.activeId ? 'true' : 'false');
        card.innerHTML = `
          <span class="ticket-kind">${TYPE_LABEL[ticket.type]}</span>
          <span class="ticket-timer" data-timer>—</span>
          <span class="ticket-title">${escapeHtml(ticket.title)}</span>
          ${ticket.type === 'rtnet' ? rtnetMeta(ticket) : `<span class="ticket-meta">${escapeHtml(ticket.targetId ?? '')} · ${ticket.id}</span>`}
        `;
        queueList.appendChild(card);
        timerNodes.push({ card, element: card.querySelector('[data-timer]'), ticket });
      }
      queueEmpty.hidden = open.length > 0;
    }

    for (const entry of timerNodes) {
      const remaining = Math.max(0, entry.ticket.deadline - game.elapsed);
      entry.element.textContent = countdown(remaining);
      const tone = remaining < 15 ? 'bad' : remaining < 35 ? 'warn' : '';
      entry.element.dataset.tone = tone;
      entry.card.dataset.urgent = remaining < 15 ? 'true' : 'false';
    }
  }

  function setTool(tool) {
    tools.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
  }

  // Kartu panduan langkah: potret penasihat + teks. Mengecil jadi potret setelah 30 detik
  // atau lewat tombol –; klik potret untuk menampilkannya lagi.
  const hintEl = $('hint');
  const hintPortrait = $('hint-portrait');
  const hintChipImg = $('hint-chip-img');
  let hintTimer = 0;
  let hintKey = '';

  function minimizeHint(min) {
    window.clearTimeout(hintTimer);
    hintEl.dataset.min = String(min);
    if (!min) hintTimer = window.setTimeout(() => minimizeHint(true), HINT_SHOW_MS);
  }

  $('hint-min').addEventListener('click', () => minimizeHint(true));
  $('hint-chip').addEventListener('click', () => minimizeHint(false));

  /**
   * @param {string} text
   * @param {{who?: 'antok'|'rina', transient?: boolean}} [opts] `transient` = petunjuk sesaat
   *   (mis. jumlah rumah di bawah kursor): teks diganti tanpa membuka kartu yang sedang dikecilkan.
   */
  function setHint(text, { who = 'antok', transient = false } = {}) {
    hintText.textContent = text;
    const src = portraitUrl(who, who === 'rina' ? 'serius' : 'senang');
    hintEl.dataset.who = who;
    if (hintPortrait.getAttribute('src') !== src) {
      hintPortrait.setAttribute('src', src);
      hintPortrait.alt = ADVISORS[who].name;
      hintChipImg.setAttribute('src', src);
    }
    const key = `${who}|${text}`;
    if (transient || key === hintKey) return;
    // Langkah baru: kartu terbuka lagi dan hitungan 30 detik mulai dari awal.
    hintKey = key;
    minimizeHint(false);
  }

  /** Indikator lab konfigurasi: 'on' bila backend dan CHR siap. */
  function setLab(state, detail = '') {
    const pill = $('m-lab');
    if (!pill) return;
    pill.dataset.state = state;
    pill.querySelector('.lab-text').textContent = LAB_LABEL[state] ?? LAB_LABEL.off;
    pill.title = detail || (state === 'on' ? 'Backend lab dan CHR siap. Tiket konfigurasi aktif.' : 'Jalankan `npm run lab` dan nyalakan CHR agar tiket konfigurasi muncul.');
  }

  function toggleQueue(force) {
    const open = force ?? !queue.classList.contains('open');
    if (open && minimized) minimizeQueue(false);
    queue.classList.toggle('open', open);
    $('btn-tickets').setAttribute('aria-expanded', String(open));
  }

  function closeQueue() {
    queue.classList.remove('open');
  }

  function toast(title, body = '', tone = '') {
    const el = document.createElement('div');
    el.className = 'toast';
    if (tone) el.dataset.tone = tone;
    el.innerHTML = `<strong>${escapeHtml(title)}</strong>${body ? `<span>${escapeHtml(body)}</span>` : ''}`;
    toasts.appendChild(el);
    // Toast yang disematkan (pin) tidak ikut terbuang oleh batas empat toast.
    while (toasts.children.length > 4) {
      const old = [...toasts.children].find((c) => !c.hasAttribute('data-pinned'));
      if (!old) break;
      old.remove();
    }
    window.setTimeout(() => {
      el.classList.add('leaving');
      window.setTimeout(() => el.remove(), 260);
    }, 5200);
  }

  const pinned = new Map();

  /**
   * Toast yang menetap dan isinya bisa diperbarui (mis. hitung mundur). Dibuat saat
   * pertama dipanggil dengan `key` itu; panggilan berikutnya hanya menulis ulang teks.
   */
  function pinToast(key, title, body = '', tone = '') {
    let el = pinned.get(key);
    if (!el || !el.isConnected) {
      el = document.createElement('div');
      el.className = 'toast';
      el.dataset.pinned = key;
      el.innerHTML = '<strong></strong><span></span>';
      toasts.appendChild(el);
      pinned.set(key, el);
    }
    if (tone) el.dataset.tone = tone;
    else delete el.dataset.tone;
    const strong = el.firstElementChild;
    const span = el.lastElementChild;
    if (strong.textContent !== title) strong.textContent = title;
    if (span.textContent !== body) span.textContent = body;
  }

  function unpinToast(key) {
    const el = pinned.get(key);
    pinned.delete(key);
    if (!el) return;
    el.classList.add('leaving');
    window.setTimeout(() => el.remove(), 260);
  }

  let overlayToken = 0;

  function showOverlay(html) {
    overlayToken += 1;
    overlayCard.innerHTML = html;
    overlay.hidden = false;
    syncIntroChrome();
  }

  /** Tutup kartu awal setelah klik selesai, bila isi overlay belum diganti kartu lain. */
  function closeStartCardSoon() {
    const token = overlayToken;
    setTimeout(() => {
      if (token === overlayToken) hideOverlay();
    }, 100);
  }

  function hideOverlay() {
    overlay.hidden = true;
    syncIntroChrome();
  }

  /** Layar judul: sembunyikan chrome HUD di belakang kartu awal. */
  function syncIntroChrome() {
    const intro = !overlay.hidden && !!overlayCard.querySelector('[data-action^="start"]');
    document.getElementById('app')?.classList.toggle('intro-open', intro);
  }

  function isOverlayOpen() {
    return !overlay.hidden;
  }

  let lastStart = {};
  /** true selama shift belum dimulai (kartu awal adalah "rumah" overlay). */
  let startShown = false;

  /**
   * Kartu awal. `summary` (dari saveSummary) menampilkan Lanjutkan + Mulai baru;
   * `tutorialDone` mengganti tombol utama jadi shift tanpa tutorial.
   */
  function startCard({ summary = null, tutorialDone = false, progress = null, free = null, challenge = null } = {}) {
    lastStart = { summary, tutorialDone, progress, free, challenge };
    startShown = true;
    // Kampanye sudah tamat dan tidak ada simpanan: mode bebas bisa dimulai lagi dari simpanan awalnya.
    const freeButton = free?.snapshot
      ? '<button class="btn btn-ghost" data-action="free-again" type="button">Mode bebas</button>'
      : '';
    // Tantangan harian terbuka setelah kampanye tamat.
    const challengeButton = challenge
      ? `<button class="btn btn-ghost" data-action="challenge-open" type="button">Tantangan hari ini ${challenge.stars != null ? starHtml(challenge.stars) : ''}</button>`
      : '';
    let actions;
    if (summary) {
      const saved = summary.savedAt ? new Date(summary.savedAt) : null;
      const when = saved
        ? saved.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
        : '';
      actions = `
        <div class="save-slot">
          <span class="save-slot-label">Simpanan terakhir${when ? ` · ${escapeHtml(when)}` : ''}</span>
          <strong>${summary.tutorial ? 'Tutorial · ' : ''}${summary.mode === 'free' ? 'Mode bebas · ' : summary.level ? `Level ${summary.level} · ` : ''}Hari ${summary.day} · ${clockLabel(summary.clock)} · ${rupiahShort(summary.money)} · ${summary.subscribers} pelanggan</strong>
        </div>
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="continue" type="button">Lanjutkan</button>
          <button class="btn btn-ghost" data-action="new" type="button">Mulai baru</button>
          ${challengeButton}
          <button class="btn btn-ghost" data-action="guide" type="button">Kontrol</button>
        </div>`;
    } else if (tutorialDone) {
      actions = `
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="start-plain" type="button">Mulai shift</button>
          ${freeButton}
          ${challengeButton}
          <button class="btn btn-ghost" data-action="start-tutorial" type="button">Ulangi tutorial</button>
          <button class="btn btn-ghost" data-action="guide" type="button">Kontrol</button>
        </div>`;
    } else {
      actions = `
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="start-tutorial" type="button">Mulai shift + tutorial</button>
          <button class="btn btn-ghost" id="intro-skip" data-action="start-plain" type="button">Lewati tutorial</button>
          ${freeButton}
          ${challengeButton}
          <button class="btn btn-ghost" data-action="guide" type="button">Kontrol</button>
        </div>
        <p class="fine">Tutorial 11 langkah memandu membangun ODC, tiang ODP dan pelanggan pertama, lalu latihan NOC dan SOC. Semua yang dibangun tetap dipakai.</p>`;
    }
    showOverlay(`
      <svg class="signal-line" viewBox="0 0 320 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 8h96l14-6 16 12 16-12 16 12 14-6h148" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle class="sig-node" cx="96" cy="8" r="2.4"/><circle class="sig-node" cx="224" cy="8" r="2.4"/></svg>
      <p class="eyebrow">Simulator jaringan · Kebayoran Baru</p>
      <h1>Jaringan Warga</h1>
      <p class="lede">Kamu yang pegang RT/RW net di satu kecamatan. Jaringan mulai dari nol: hanya data center di pusat. Lima level, dari gang pertama sampai kota penuh: bangun FTTH, jaga link NOC tetap hidup, dan tahan serangan di SOC. Jaringan dan kasmu terbawa ke level berikutnya.</p>
      <ul class="roles">
        <li><span class="tag tag-rtnet">Bangun</span><span>Data center → ODC (feeder 96 core, splitter 1:4) → tiang ODP yang kamu geser sendiri (splitter 1:8) → drop 1 core ke rumah.</span></li>
        <li><span class="tag tag-rtnet">RT/RW net</span><span>Tiket datang setelah ODC pertama aktif. Tutup rumah peminta dengan jangkauan tiang ODP, lalu tarik drop.</span></li>
        <li><span class="tag tag-noc">NOC</span><span>Alarm berbunyi, kamu diagnosa lewat terminal, lalu kirim van teknisi menyusuri jalan.</span></li>
        <li><span class="tag tag-soc">SOC</span><span>Serangan masuk. Pilih mitigasi yang tepat sebelum timer habis, atau SLA-nya yang bayar.</span></li>
      </ul>
      ${levelMapHtml(progress, free)}
      ${actions}
      <p class="fine">Peta: © OpenStreetMap contributors, ODbL. Data diambil sekali saat build, bukan live.</p>
    `);
  }

  /** Peta level di kartu awal: bintang terbaik tiap level dan mana yang terkunci. */
  function levelMapHtml(progress, free = null) {
    if (!progress) return '';
    const items = levelMap(progress)
      .map(
        (l) =>
          `<li data-state="${l.state}" title="${escapeHtml(`${l.name} · ${l.days} hari · ${l.targetSubs} pelanggan`)}"><b>${l.id}</b><span>${escapeHtml(l.name)}</span><em role="img" aria-label="${l.stars} bintang">${starHtml(l.stars)}</em></li>`,
      )
      .join('');
    const best = recordsLine(free?.records);
    return `<p class="eyebrow">Kampanye · ${progressLine(progress)}</p><ul class="level-map">${items}</ul>${best ? `<p class="fine records">${escapeHtml(best)}</p>` : ''}`;
  }

  /** Kartu akhir level (menang atau gagal). `extra` = HTML tambahan (mis. komentar tokoh). */
  function levelCard(outcome, progress, { extra = '' } = {}) {
    const v = levelResultView(outcome, progress);
    const primary =
      v.action === 'next'
        ? `<button class="btn btn-primary" data-action="level-next" type="button">Lanjut ke Level ${v.level + 1} · ${escapeHtml(v.nextName)}</button>`
        : v.action === 'finish'
          ? `<button class="btn btn-primary" data-action="campaign-finish" type="button">Selesaikan kampanye</button>`
          : `<button class="btn btn-primary" data-action="level-retry" type="button">Ulangi level</button>`;
    const retry =
      v.won && v.action === 'next'
        ? '<button class="btn btn-ghost" data-action="level-retry" type="button">Ulangi level ini</button>'
        : '';
    const stars = [1, 2, 3].map((n) => `<i data-lit="${n <= v.stars}">${starIcon(n <= v.stars)}</i>`).join('');
    const lines = v.lines.map((l, i) => `<li data-ok="${v.won ? l.ok : false}">${starIcon(true).repeat(i + 1)} ${escapeHtml(l.text)}</li>`).join('');
    showOverlay(`
      <div class="level-card">
        <p class="eyebrow">Level ${v.level} · ${escapeHtml(v.name)}</p>
        <h1>${escapeHtml(v.title)}</h1>
        <div class="stars-big" role="img" aria-label="${v.stars} dari 3 bintang">${stars}</div>
        <p class="lede">${escapeHtml(v.lede)}</p>
        ${extra}
        <ul class="star-lines">${lines}</ul>
        <div class="score-grid">${v.stats.map((s) => `<div><span>${escapeHtml(s.label)}</span><strong>${escapeHtml(s.value)}</strong></div>`).join('')}</div>
        <div class="overlay-actions">${primary}${retry}</div>
      </div>
    `);
  }

  /** Kalender tujuh hari terakhir: bintang terbaik tiap tanggal (· = belum dicoba). */
  function calendarHtml(calendar) {
    const cells = calendar
      .map(
        (c) =>
          `<li data-today="${c.today}" data-played="${c.stars != null}"><span>${escapeHtml(c.label)}</span><em role="img" aria-label="${c.stars ?? 0} bintang">${c.stars != null ? starHtml(c.stars) : '·'}</em></li>`,
      )
      .join('');
    return `<ul class="daily-calendar" aria-label="Tujuh hari terakhir">${cells}</ul>`;
  }

  /** Kartu "Tantangan hari ini": tugas, syarat bintang, kalender, dan komentar tokoh pembukanya. */
  function challengeCard(challenge, { best = null, calendar = [], extra = '' } = {}) {
    const lines = challenge.starLines.map((t, i) => `<li data-ok="${best != null && best > i}">${starIcon(true).repeat(i + 1)} ${escapeHtml(t)}</li>`).join('');
    showOverlay(`
      <div class="level-card">
        <p class="eyebrow">Tantangan hari ini${best != null ? ` · terbaik ${starGlyphs(best)}` : ''}</p>
        <h1>${escapeHtml(challenge.title)}</h1>
        ${extra}
        <ul class="star-lines">${lines}</ul>
        ${calendarHtml(calendar)}
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="challenge-start" type="button">Mulai tantangan</button>
          <button class="btn btn-ghost" data-action="start-card" type="button">Kembali</button>
        </div>
        <p class="fine">Satu hari game di salinan jaringan mode bebasmu. Hasilnya tidak mengubah jaringan aslimu.</p>
      </div>
    `);
  }

  /** Kartu hasil tantangan. `improved` = bintang terbaik tanggal ini bertambah. */
  function challengeEndCard(outcome, { improved = false, best = null, calendar = [], extra = '' } = {}) {
    const stars = [1, 2, 3].map((n) => `<i data-lit="${n <= outcome.stars}">${starIcon(n <= outcome.stars)}</i>`).join('');
    const lines = outcome.lines.map((l, i) => `<li data-ok="${l.ok}">${starIcon(true).repeat(i + 1)} ${escapeHtml(l.text)}</li>`).join('');
    showOverlay(`
      <div class="level-card">
        <p class="eyebrow">Tantangan hari ini${improved ? ' · bintang terbaik baru' : ''}</p>
        <h1>${escapeHtml(outcome.title)}</h1>
        <div class="stars-big" role="img" aria-label="${outcome.stars} dari 3 bintang">${stars}</div>
        <p class="lede">${escapeHtml(outcome.passed ? outcome.progress : outcome.reason ?? outcome.progress)}</p>
        ${extra}
        <ul class="star-lines">${lines}</ul>
        ${calendarHtml(calendar)}
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="challenge-retry" type="button">Coba lagi</button>
          <button class="btn btn-ghost" data-action="challenge-exit" type="button">Kembali ke mode bebas</button>
        </div>
        ${best != null ? `<p class="fine">Bintang terbaik tanggal ini: ${starGlyphs(best)}</p>` : ''}
      </div>
    `);
  }

  /** Kartu tamat kampanye: rekap bintang, ucapan kedua tokoh, lalu mode bebas atau ulang kampanye. */
  function campaignCard(progress, { extra = '', records = null } = {}) {
    const s = campaignSummary(progress);
    const rows = s.lines
      .map((l) => `<li><span>${l.id}. ${escapeHtml(l.name)}</span><em role="img" aria-label="${l.stars} bintang">${starHtml(l.stars)}</em></li>`)
      .join('');
    const best = recordsLine(records);
    showOverlay(`
      <div class="level-card">
        <p class="eyebrow">Kampanye tamat</p>
        <h1>Kebayoran Baru terhubung</h1>
        <div class="stars-total" role="img" aria-label="${s.total} dari ${s.max} bintang"><b>${s.total}</b><span>/${s.max} bintang</span></div>
        <ul class="camp-lines">${rows}</ul>
        ${extra}
        ${best ? `<p class="fine records">${escapeHtml(best)}</p>` : ''}
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="free-start" type="button">Lanjut ke mode bebas</button>
          <button class="btn btn-ghost" data-action="campaign-restart" type="button">Ulang kampanye dari Level 1</button>
        </div>
        <p class="fine">Mode bebas memakai jaringanmu: tanpa batas hari, tiket makin sering dan tenggat makin ketat tiap dua hari.</p>
      </div>
    `);
  }

  /** Kartu "mode bebas berakhir": hasil proses ini dan rekor. */
  function freeEndCard(run, records, broke, { extra = '' } = {}) {
    const v = freeEndView(run, records, broke);
    showOverlay(`
      <div class="level-card">
        <p class="eyebrow">Mode bebas${v.newRecord ? ' · rekor baru' : ''}</p>
        <h1>${escapeHtml(v.title)}</h1>
        ${v.reason && !extra ? `<p class="lede">${escapeHtml(v.reason)}</p>` : ''}
        ${extra}
        <div class="score-grid">${v.stats
          .map(
            (s) =>
              `<div data-record="${s.record}"><span>${escapeHtml(s.label)}</span><strong>${escapeHtml(s.value)}</strong><small>${s.record ? 'rekor baru!' : escapeHtml(s.best)}</small></div>`,
          )
          .join('')}</div>
        <div class="overlay-actions">
          <button class="btn btn-primary" data-action="free-again" type="button">Mulai lagi mode bebas</button>
          <button class="btn btn-ghost" data-action="campaign-restart" type="button">Ulang kampanye dari Level 1</button>
        </div>
      </div>
    `);
  }

  /**
   * Kartu pilih wilayah data center. `hasNetwork`: ada jaringan tutorial di Pusat Kota yang
   * dibongkar bila pemain memilih wilayah lain.
   */
  function regionCard({ hasNetwork = false, level = null } = {}) {
    const options = REGION_ORDER.map((id) => {
      const r = REGIONS[id];
      const note =
        id === DEFAULT_REGION
          ? hasNetwork ? 'Jaringan tutorial dipakai · tanpa bonus' : 'Mulai dari nol · tanpa bonus'
          : `Bonus ${rupiahShort(r.bonus)}${hasNetwork ? ' · jaringan tutorial dibongkar' : ''}`;
      return `
        <button class="region-option" data-action="region:${id}" type="button">
          <strong>${escapeHtml(r.name)}</strong>
          <span class="region-blurb">${escapeHtml(r.blurb)}</span>
          <ul>${r.traits.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
          <em class="region-note" data-bonus="${r.bonus > 0}">${escapeHtml(note)}</em>
        </button>`;
    }).join('');
    showOverlay(`
      <p class="eyebrow">Lokasi data center${level ? ` · Level ${level.no} · ${escapeHtml(level.name)}` : ''}</p>
      <h1>Di mana data center berdiri?</h1>
      <p class="lede">Pilihan ini dipakai sepanjang kampanye dan tidak bisa diubah. Tiap wilayah punya tantangan sendiri.</p>
      <div class="region-grid">${options}</div>
    `);
  }

  /** Kartu pilih tim awal (tiga paket kru). Gaji kru awal sudah termasuk biaya operasional. */
  function teamCard({ level = null } = {}) {
    const options = PRESET_ORDER.map((key) => {
      const p = PRESETS[key];
      const rows = p.members
        .map((m) => `<li>${escapeHtml(SKILLS[m.skill].label)} <span class="crew-level">${starHtml(m.level)}</span></li>`)
        .join('');
      return `
        <button class="team-option" data-action="team:${key}" type="button">
          <strong>${escapeHtml(p.label)}</strong>
          <span class="region-blurb">${escapeHtml(p.blurb)}</span>
          <ul>${rows}</ul>
        </button>`;
    }).join('');
    showOverlay(`
      <p class="eyebrow">Kru awal${level ? ` · Level ${level.no} · ${escapeHtml(level.name)}` : ''}</p>
      <h1>Pilih tim pertamamu</h1>
      <p class="lede">Tiga orang ini sudah termasuk biaya operasional. Rekrut spesialis lain nanti dari data center, dengan gaji bulanan.</p>
      <div class="team-grid">${options}</div>
    `);
  }

  function confirmNew() {
    const s = lastStart.summary;
    showOverlay(`
      <p class="eyebrow">Mulai baru</p>
      <h1>Hapus simpanan?</h1>
      <p class="lede">Jaringan dan kas dari simpanan${s ? ` (Hari ${s.day}, ${rupiahShort(s.money)}, ${s.subscribers} pelanggan)` : ''} akan dihapus. Ini tidak bisa dibatalkan.</p>
      <div class="overlay-actions">
        <button class="btn btn-danger" data-action="new-confirm" type="button">Hapus &amp; mulai baru</button>
        <button class="btn btn-ghost" data-action="start-card" type="button">Batal</button>
      </div>
    `);
  }

  function showGuide() {
    // Dibuka dari kartu awal: tombolnya kembali ke kartu awal, bukan menutup overlay.
    const guideBack = startShown;
    showOverlay(`
      <p class="eyebrow">Kontrol</p>
      <h1>Cara main</h1>
      <ul class="roles">
        <li><span class="tag">Kamera</span><span>Drag kiri geser peta, drag kanan putar, scroll zoom. WASD juga menggeser, Q/E memutar.</span></li>
        <li><span class="tag">Shop</span><span>Tekan 2 untuk membuka Shop: tab Jaringan, Kabel, Daya, Hardware &amp; Software. Angka 1–9 memilih barang di tab yang terbuka, lalu alatnya aktif dan barang dipasang di peta. Uang keluar saat dipasang. Barang terbuka bertahap mengikuti level.</span></li>
        <li><span class="tag">ODC</span><span>Shop › ODC, klik di dekat jalan, drag untuk menggeser, Pasang. Kru membangunnya 14 detik. Setelah berdiri, di panel ODC tarik feeder dari data center (udara pakai tiang tiap ±40 m, atau galian).</span></li>
        <li><span class="tag">Tiang ODP</span><span>Shop › Tiang ODP. Lingkar kuning menunjukkan rumah yang terjangkau 90 m. Rencana bisa di-drag sebelum dipasang. Tiang ditegakkan kru 9 detik, lalu tarik distribusi dari ODC terdekat.</span></li>
        <li><span class="tag">Tiang</span><span>Shop › Tiang penyangga untuk tiang sendiri. Kabel udara yang lewat memakainya ulang. Tiang yang belum dipakai bisa di-drag.</span></li>
        <li><span class="tag">Kabel</span><span>Tiga jenis, masing-masing untuk satu sambungan: <b>feeder</b> data center ke ODC (boleh sadap dari ODC lain), <b>distribusi</b> ODC ke tiang ODP, <b>drop</b> ODP ke rumah. Drag untuk dua yang pertama, klik rumah untuk drop. Rute menempel bahu jalan; G ganti udara/galian.</span></li>
        <li><span class="tag">Menara SUTET</span><span>Shop › Daya › Menara SUTET (terbuka di Level 3): ODC dalam radius 420 m memakai listrik jaringan, di luar itu ODC menyalakan genset Rp 350 rb/hari. Kabel udara di 120 m sekitar menara tak perlu tiang.</span></li>
        <li><span class="tag">Drop rumah</span><span>Shop › Kabel drop, klik rumah dengan balon WiFi teal di area tiket (amber = belum terjangkau tiang ODP, abu-abu = belum mau, bisa dibujuk dengan promo; silang merah = pelanggan offline, wajah kesal lalu marah = gangguan dibiarkan, centang hijau = pelanggan aktif).</span></li>
        <li><span class="tag">Blueprint</span><span>Tekan B (atau tombol di dock) untuk tampilan kota putih dengan jaringan biru. Menyala sendiri saat alat kabel atau drop dipakai.</span></li>
        <li><span class="tag">Level</span><span>Lima level dengan target pelanggan dan 1–3 bintang (target, SLA 85%, kas). Jaringanmu terbawa ke level berikutnya. Setelah level 5: mode bebas tanpa batas hari dan tantangan harian.</span></li>
        <li><span class="tag">Terminal</span><span>Tekan 3. Perintah: alarms, ping, traceroute, dispatch, kabel, core, status, help.</span></li>
        <li><span class="tag">Jeda</span><span>Space menjeda, Esc menutup panel, 1–4 memilih mitigasi saat insiden SOC.</span></li>
        <li><span class="tag">Warga</span><span>Tiket pasang dibuka dengan dialog warga: survei lokasi (tiap rumah punya kemauan dan paketnya sendiri, yang menentukan tagihannya), lalu janji jadwal. Angka 1–4 memilih jawaban. Tiap tutup buku, tunggakan tagihan menunggu keputusanmu.</span></li>
        <li><span class="tag">Data center</span><span>Klik data center (POP) untuk masuk: dashboard, pelanggan, pemasukan, monitoring, Tim, dan Keuangan. Simulasi dijeda selama kamu di dalam. Kalau ada kejadian penting (badai, serangan, alarm), penasihat membuka dengan dialog dulu.</span></li>
        <li><span class="tag">Kru</span><span>Tiga kru awal tidak digaji. Rekrut spesialis (Lapangan, Teknisi NOC, Security, Network Engineer) di tab Tim; gajinya dibayar tiap 5 hari game. Kru Lapangan mempercepat bangunan dan kabel. Di tiket NOC, SOC, dan konfigurasi ada tombol Serahkan ke kru. Tanpa kru berskill pekerjaan tetap jalan, hanya lebih lambat.</span></li>
        <li><span class="tag">Bongkar</span><span>Tombol Bongkar di panel ODC/ODP, atau Delete untuk node dan tiang terpilih. Dana kembali 40%; pelanggan yang putus memotong SLA dan reputasi.</span></li>
        <li><span class="tag">Peta</span><span>Kartu merek dan peta mini di kanan bawah: tombol –, S, L untuk memperkecil atau memperbesar peta.</span></li>
        <li><span class="tag">Penasihat</span><span>Pak Antok (teknik) dan Bu Rina (pelanggan dan bisnis) memberi saran saat kamu memeriksa ODC, tiang, atau rumah. <button class="link-btn advisor-toggle" type="button" data-action="advisor-toggle">${isAdvisorOn?.() ? 'Matikan saran' : 'Nyalakan saran'}</button></span></li>
        <li><span class="tag">Simpan</span><span>Progres tersimpan otomatis di browser ini. Saat dibuka lagi, pilih Lanjutkan.</span></li>
      </ul>
      <div class="overlay-actions">
        <button class="btn btn-primary" data-action="${guideBack ? 'start-card' : 'close'}" type="button">${guideBack ? 'Kembali' : 'Lanjut'}</button>
        <button class="btn btn-ghost" data-action="materials" type="button">Materi tutorial</button>
      </div>
    `);
  }

  function endCard(game, reason) {
    const won = game.status === 'won';
    // Jangan beri nama `grade`: const lokal itu menutupi fungsi grade() dan
    // memicu ReferenceError (TDZ) tepat saat pemain menang.
    const letter = won ? grade(game) : '—';
    showOverlay(`
      <p class="eyebrow">${won ? 'Kontrak selesai' : 'Kontrak berhenti'}</p>
      <h1>${won ? 'Tujuh hari, jaringan tetap hidup' : 'Jaringan tumbang'}</h1>
      ${won ? '' : `<p class="lede">${escapeHtml(reason ?? '')}</p>`}
      <div class="grade" aria-hidden="true">${letter}</div>
      <div class="score-grid">
        <div><span>Hari tercapai</span><strong>${Math.min(game.day, DAYS)}/${DAYS}</strong></div>
        <div><span>Kas akhir</span><strong>${rupiahShort(game.money)}</strong></div>
        <div><span>Pelanggan</span><strong>${game.subscribers}</strong></div>
        <div><span>SLA</span><strong>${Math.round(game.sla)}%</strong></div>
        <div><span>Tiket selesai</span><strong>${game.history.reduce((s, d) => s + d.completed, 0)}</strong></div>
        <div><span>Gangguan gagal</span><strong>${game.stats.expired}</strong></div>
      </div>
      <div class="overlay-actions">
        <button class="btn btn-primary" data-action="restart" type="button">Mulai shift baru</button>
      </div>
      <p class="fine">Data peta © OpenStreetMap contributors, ODbL.</p>
    `);
  }

  function grade(game) {
    const score = game.sla * 0.6 + Math.min(100, game.subscribers * 2) * 0.2 + game.reputation * 0.2;
    if (score >= 85) return 'A';
    if (score >= 72) return 'B';
    if (score >= 60) return 'C';
    return 'D';
  }

  return {
    update,
    setTool,
    setHint,
    setLab,
    toast,
    pinToast,
    unpinToast,
    toggleQueue,
    closeQueue,
    showOverlay,
    hideOverlay,
    isOverlayOpen,
    startCard,
    regionCard,
    teamCard,
    levelCard,
    campaignCard,
    freeEndCard,
    challengeCard,
    challengeEndCard,
    reopenStart: () => startCard(lastStart),
    showGuide,
    endCard,
  };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}
