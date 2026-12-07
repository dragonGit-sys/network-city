import { rupiahShort, countdown, clockLabel } from '../util/format.js';
import { DAYS } from '../state/game.js';

const $ = (id) => document.getElementById(id);

const TYPE_LABEL = { rtnet: 'RT/RW net', noc: 'NOC', soc: 'SOC' };
const TYPE_TONE = { rtnet: 'var(--rtnet)', noc: 'var(--noc)', soc: 'var(--soc)' };

export function createHud({ onStart, onPause, onSpeed, onToggleQueue, onSelectTicket, onTool, onHelp, onRestart, onCloseOverlay }) {
  const money = $('m-money');
  const sla = $('m-sla');
  const slaBar = $('m-sla-bar');
  const rep = $('m-rep');
  const subs = $('m-subs');
  const day = $('m-day');
  const clock = $('m-clock');
  const weatherEl = $('m-weather');
  const ticketCount = $('m-ticket-count');
  const queue = $('queue');
  const queueList = $('queue-list');
  const queueEmpty = $('queue-empty');
  const toasts = $('toasts');
  const hintText = $('hint-text');
  const overlay = $('overlay');
  const overlayCard = $('overlay-card');
  const pauseBtn = $('btn-pause');
  const pauseGlyph = $('pause-glyph');
  const speedBtn = $('btn-speed');
  const tools = [...document.querySelectorAll('.tool')];

  let renderedSignature = '';
  let timerNodes = [];

  $('btn-tickets').addEventListener('click', onToggleQueue);
  $('queue-close').addEventListener('click', onToggleQueue);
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
    if (action === 'start' || action === 'resume') {
      // Kartu ditutup sesudah event klik selesai: menghilangkan tombol yang
      // sedang diklik di tengah event membuat browser menganggap klik batal.
      setTimeout(hideOverlay, 100);
      onStart();
    }
    if (action === 'restart') { hideOverlay(); onRestart(); }
    if (action === 'close') { hideOverlay(); onCloseOverlay?.(); }
    if (action === 'guide') showGuide();
  });

  function update(game, meta = {}) {
    money.textContent = rupiahShort(game.money);
    sla.textContent = `${Math.round(game.sla)}%`;
    rep.textContent = String(Math.round(game.reputation));
    subs.textContent = String(game.subscribers);
    day.innerHTML = `${game.day}<span>/${DAYS}</span>`;
    clock.textContent = clockLabel(game.clock);
    if (weatherEl) weatherEl.textContent = meta.weather ?? 'Cerah';

    slaBar.style.width = `${Math.max(0, Math.min(100, game.sla))}%`;
    slaBar.dataset.tone = game.sla < 65 ? 'bad' : game.sla < 82 ? 'warn' : '';

    const open = game.tickets.filter((t) => t.state === 'open');
    ticketCount.textContent = String(open.length);
    ticketCount.dataset.empty = open.length === 0 ? 'true' : 'false';

    pauseBtn.setAttribute('aria-pressed', String(game.paused));
    pauseGlyph.textContent = game.paused ? '▶' : '❚❚';
    speedBtn.textContent = `${game.speed}×`;

    setTickets(game);
  }

  function setTickets(game) {
    const open = game.tickets.filter((t) => t.state === 'open');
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
          <span class="ticket-meta">${escapeHtml(ticket.targetId ?? '')} · ${ticket.id}</span>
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

  function setHint(text) {
    hintText.textContent = text;
  }

  function toggleQueue(force) {
    const open = force ?? !queue.classList.contains('open');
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
    while (toasts.children.length > 4) toasts.firstElementChild.remove();
    window.setTimeout(() => {
      el.classList.add('leaving');
      window.setTimeout(() => el.remove(), 260);
    }, 5200);
  }

  function showOverlay(html) {
    overlayCard.innerHTML = html;
    overlay.hidden = false;
  }

  function hideOverlay() {
    overlay.hidden = true;
  }

  function isOverlayOpen() {
    return !overlay.hidden;
  }

  function startCard() {
    showOverlay(`
      <p class="eyebrow">Simulator jaringan · Kebayoran Baru</p>
      <h1>Jaringan Warga</h1>
      <p class="lede">Kamu yang pegang RT/RW net di satu kecamatan. Tujuh hari untuk memasang sambungan warga, menjaga link NOC tetap hidup, dan menahan serangan di SOC.</p>
      <ul class="roles">
        <li><span class="tag tag-rtnet">RT/RW net</span><span>Tarik fiber dari ODP ke rumah warga. Biaya material dipotong dari kas, biaya pasang masuk sebagai pendapatan.</span></li>
        <li><span class="tag tag-noc">NOC</span><span>Alarm berbunyi, kamu diagnosa lewat terminal, lalu kirim van teknisi menyusuri jalan.</span></li>
        <li><span class="tag tag-soc">SOC</span><span>Serangan masuk. Pilih mitigasi yang tepat sebelum timer habis, atau SLA-nya yang bayar.</span></li>
      </ul>
      <div class="overlay-actions">
        <button class="btn btn-primary" data-action="start" type="button">Mulai shift</button>
        <button class="btn btn-ghost" data-action="guide" type="button">Kontrol</button>
      </div>
      <p class="fine">Peta: © OpenStreetMap contributors, ODbL. Data diambil sekali saat build, bukan live.</p>
    `);
  }

  function showGuide() {
    showOverlay(`
      <p class="eyebrow">Kontrol</p>
      <h1>Cara main</h1>
      <ul class="roles">
        <li><span class="tag">Kamera</span><span>Drag kiri geser peta, drag kanan putar, scroll zoom. WASD juga menggeser, Q/E memutar.</span></li>
        <li><span class="tag">Pilih</span><span>Klik ODP, ODC, atau rumah untuk melihat detail. Klik tiket di antrean untuk membuka kasusnya.</span></li>
        <li><span class="tag">Kabel</span><span>Tekan 2 atau tombol Kabel, klik ODP lalu klik rumah di dalam lingkaran jangkauan.</span></li>
        <li><span class="tag">Terminal</span><span>Tekan 3. Perintah: alarms, ping, traceroute, dispatch, status, help.</span></li>
        <li><span class="tag">Jeda</span><span>Space menjeda, Esc menutup panel, 1–4 memilih mitigasi saat insiden SOC.</span></li>
      </ul>
      <div class="overlay-actions">
        <button class="btn btn-primary" data-action="close" type="button">Lanjut</button>
      </div>
    `);
  }

  function endCard(game, reason) {
    const won = game.status === 'won';
    const grade = won ? grade(game) : '—';
    showOverlay(`
      <p class="eyebrow">${won ? 'Kontrak selesai' : 'Kontrak berhenti'}</p>
      <h1>${won ? 'Tujuh hari, jaringan tetap hidup' : 'Jaringan tumbang'}</h1>
      ${won ? '' : `<p class="lede">${escapeHtml(reason ?? '')}</p>`}
      <div class="grade" aria-hidden="true">${grade}</div>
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
    toast,
    toggleQueue,
    closeQueue,
    showOverlay,
    hideOverlay,
    isOverlayOpen,
    startCard,
    showGuide,
    endCard,
  };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}
