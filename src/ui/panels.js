import { createTerminal } from './terminal.js';
import { rupiah, countdown, decibel, clockLabel } from '../util/format.js';
import {
  SOC_OPTIONS,
  SOC_PLAYBOOK,
  backbonePlan,
  extensionPlan,
  workFor,
  workProgress,
} from '../state/game.js';
import { SERVER_EXTEND_PORTS } from '../state/network.js';
import { ODP_RADIUS } from '../state/topology.js';

const KIND_LABEL = { rtnet: 'RT/RW net', noc: 'NOC', soc: 'SOC' };
const TONE = { rtnet: 'var(--rtnet)', noc: 'var(--noc)', soc: 'var(--soc)' };
const MODE_LABEL = { udara: 'kabel udara', galian: 'galian tanah' };

function durasi(seconds) {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} dtk`;
  return `${Math.floor(seconds / 60)} mnt ${Math.round(seconds % 60)} dtk`;
}

export function createPanels(root, { onAction, onCommand }) {
  const terminal = createTerminal({ onSubmit: onCommand });

  let view = null;

  function header(kicker, title, tone) {
    return `
      <div class="panel-head" style="--tone:${tone}">
        <div class="panel-head-copy">
          <span class="panel-kicker">${kicker}</span>
          <h3>${title}</h3>
        </div>
        <button class="panel-close" data-action="close" aria-label="Tutup panel" type="button">✕</button>
      </div>`;
  }

  function ticketHeader(ticket) {
    return header(`${KIND_LABEL[ticket.type]} · ${ticket.id}`, ticket.title, TONE[ticket.type]);
  }

  function backboneSection(game, odpId) {
    const work = workFor(game, odpId);
    if (work) {
      const label = work.kind === 'extension' ? 'Server cabang' : `Jalur ${MODE_LABEL[work.mode]}`;
      return `
        <div class="backbone" data-live="backbone">
          <div class="backbone-head">
            <span class="backbone-kicker">Sedang dikerjakan</span>
            <strong data-live="bb-eta">${durasi(work.doneAt - game.elapsed)}</strong>
          </div>
          <div class="progress">
            <div class="progress-track"><i data-live="bb-bar" style="width:0%"></i></div>
          </div>
          <p class="backbone-note">${label} ${work.meters} m dari ${work.from} → ${work.odpId}.</p>
        </div>`;
    }

    const plan = backbonePlan(game, odpId);
    if (!plan) return '';

    return `
      <div class="backbone" data-live="backbone">
        <p class="backbone-note">
          <span class="backbone-kicker">Backbone belum ada</span><br />
          ${odpId} belum tersambung ke sumber · ${plan.meters} m dari ${plan.from}. Tarik jalur dulu, baru drop ke rumah bisa dipasang.
        </p>
        <div class="choice-grid">
          <button class="choice" data-action="backbone:udara" type="button">
            <span><b>Kabel udara</b><em>${rupiah(plan.udara.cost)} · ${durasi(plan.udara.seconds)}</em></span>
          </button>
          <button class="choice" data-action="backbone:galian" type="button">
            <span><b>Galian tanah</b><em>${rupiah(plan.galian.cost)} · ${durasi(plan.galian.seconds)}</em></span>
          </button>
        </div>
      </div>`;
  }

  function candidateList(ticket) {
    const candidates = ticket.payload.candidates ?? [];
    if (!candidates.length) return '';
    const selected = ticket.payload.odpId;
    const locked = ticket.payload.installed > 0;
    return `
      <div class="cand-block">
        <div class="cand-head">
          <span>Calon area</span>
          <em>diurutkan dari yang terdekat ke data center</em>
        </div>
        <div class="cand-list">
          ${candidates
            .map((c, index) => {
              const meters = Number.isFinite(c.meters) ? `${c.meters} m` : '—';
              return `
              <button class="cand${c.odpId === selected ? ' is-on' : ''}" data-action="pick-odp:${c.odpId}" type="button" ${locked ? 'disabled' : ''}>
                <span class="cand-rank">${index + 1}</span>
                <span class="cand-copy"><b>${c.odpId}</b><em>${meters} dari DC · ${c.houses} rumah</em></span>
              </button>`;
            })
            .join('')}
        </div>
      </div>`;
  }

  function needStepper(ticket, ctx) {
    const odp = ctx.topology.nodes.get(ticket.payload.odpId);
    const freeHouses = odp?.houses?.filter((h) => !h.installed).length ?? 0;
    const max = Math.max(1, Math.min(freeHouses, (odp?.ports ?? 1) - (odp?.used ?? 0)));
    const need = ticket.payload.need;
    return `
      <div class="need-row">
        <span class="need-label">Target pasang</span>
        <div class="stepper">
          <button class="step-btn" data-action="need:-1" type="button" aria-label="Kurangi target" ${need <= 1 ? 'disabled' : ''}>−</button>
          <strong data-live="need">${need}</strong>
          <button class="step-btn" data-action="need:+1" type="button" aria-label="Tambah target" ${need >= max ? 'disabled' : ''}>+</button>
        </div>
        <em data-live="need-max">maks ${max} rumah</em>
      </div>`;
  }

  function rtnetBody(ticket, ctx) {
    const odp = ctx.topology.nodes.get(ticket.payload.odpId);
    const fed = odp?.fed;
    return `
      <div class="panel-body">
        <p class="panel-lede">${ticket.summary}</p>
        ${candidateList(ticket)}
        ${needStepper(ticket, ctx)}
        ${backboneSection(ctx.game, ticket.payload.odpId)}
        <div class="progress">
          <div class="progress-track"><i data-live="progress" style="width:0%"></i></div>
          <span class="progress-label" data-live="progress-label">0/${ticket.payload.need}</span>
        </div>
        <ol class="steps">
          <li data-step="area">Pilih satu area calon</li>
          <li data-step="backbone">Pastikan backbone <span data-live="bb-target">${ticket.targetId}</span> tersambung</li>
          <li data-step="house">Fokus lalu klik rumah warga dalam radius ${ODP_RADIUS} m</li>
          <li data-step="finish">Sambungkan sampai target terpenuhi</li>
        </ol>
        <div class="readout">
          <div class="readout-cell"><span>Jarak drop</span><strong data-live="meters">—</strong></div>
          <div class="readout-cell"><span>Redaman ONT</span><strong data-live="ont">—</strong></div>
          <div class="readout-cell"><span>Biaya material</span><strong data-live="cost">—</strong></div>
          <div class="readout-cell"><span>Port <span data-live="port-target">${ticket.targetId}</span></span><strong data-live="ports">—</strong></div>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" data-action="focus" type="button">Fokus ke ${ticket.targetId}</button>
          <button class="btn btn-ghost" data-action="tool:cable" type="button" ${fed ? '' : 'disabled'}>Alat kabel</button>
        </div>
      </div>`;
  }

  function nocBody(ticket) {
    const odp = ticket.payload.odpId;
    return `
      <div class="panel-body">
        <p class="panel-lede">${ticket.summary} Diagnosa dulu lewat terminal, lalu kirim teknisi.</p>
        <ol class="steps">
          <li data-step="alarms">Jalankan <strong>alarms</strong> untuk daftar gangguan</li>
          <li data-step="ping">Cek link dengan <strong>ping ${odp}</strong> atau <strong>traceroute ${odp}</strong></li>
          <li data-step="dispatch">Kirim teknisi dengan <strong>dispatch ${odp}</strong></li>
        </ol>
        <div class="readout">
          <div class="readout-cell"><span>Gejala</span><strong data-live="symptom">${ticket.payload.symptom === 'los' ? 'LOS' : 'Latensi'}</strong></div>
          <div class="readout-cell"><span>Teknisi</span><strong data-live="van">Standby</strong></div>
        </div>
        <div class="panel-terminal-slot"></div>
        <div class="btn-row">
          <button class="btn btn-primary btn-block" data-action="dispatch" type="button">Kirim teknisi ke ${odp}</button>
        </div>
      </div>`;
  }

  function socBody(ticket) {
    const play = SOC_PLAYBOOK[ticket.payload.attack];
    return `
      <div class="panel-body">
        <p class="panel-lede">${play.intel}</p>
        <div class="progress">
          <div class="progress-track"><i data-live="timer" style="width:100%"></i></div>
          <span class="progress-label" data-live="countdown">—</span>
        </div>
        <div class="choice-grid">
          ${SOC_OPTIONS.map(
            (option, index) => `
            <button class="choice" data-action="soc:${option.key}" type="button">
              <span class="choice-key">${index + 1}</span>
              <span><b>${option.label}</b><em>${option.detail}</em></span>
            </button>`,
          ).join('')}
        </div>
      </div>`;
  }

  function terminalBody() {
    return `
      <div class="panel-body">
        <p class="panel-lede">Semua perintah jaringan lewat sini. Ketik <strong>help</strong> untuk daftar perintah.</p>
        <div class="panel-terminal-slot"></div>
      </div>`;
  }

  function odpBody(node, ctx) {
    const installed = node.houses?.filter((h) => h.installed).length ?? 0;
    const active = ctx.game.tickets.find(
      (t) => t.state === 'open' && (t.payload.odpId === node.id || t.payload.nodeId === node.id),
    );
    const isOdp = node.kind === 'odp';
    const work = isOdp ? workFor(ctx.game, node.id) : null;
    const plan = isOdp && !work ? backbonePlan(ctx.game, node.id) : null;
    const extension = isOdp && !work ? extensionPlan(ctx.game, node.id) : null;
    const backboneText = node.fed
      ? `${node.backbone?.from ?? 'sumber'} · ${MODE_LABEL[node.backbone?.mode ?? 'udara']} · ${node.backbone?.meters ?? 0} m`
      : work
        ? `${MODE_LABEL[work.mode]} ${work.meters} m · ${durasi(work.doneAt - ctx.game.elapsed)} lagi`
        : plan
          ? `belum ada · ${plan.meters} m dari ${plan.from}`
          : 'belum ada';

    return `
      <div class="panel-body">
        <p class="panel-lede">${isOdp ? 'Titik distribusi optik. Menampung drop fiber ke rumah di sekitarnya.' : node.kind === 'odc' ? 'Titik kabel optik. Membagi feeder ke beberapa ODP.' : 'Point of Presence. Pusat uplink, server, dan perangkat keamanan.'}</p>
        <div class="readout">
          <div class="readout-cell"><span>Port terpakai</span><strong data-live="ports">${node.used ?? 0}/${node.ports ?? '—'}</strong></div>
          <div class="readout-cell"><span>Rumah tersambung</span><strong>${installed}</strong></div>
          <div class="readout-cell"><span>Kandidat</span><strong>${node.houses?.length ?? 0}</strong></div>
          <div class="readout-cell"><span>Tiket aktif</span><strong>${active ? active.id : '—'}</strong></div>
        </div>
        ${isOdp ? `<div class="readout"><div class="readout-cell wide"><span>Backbone</span><strong data-live="bb-detail">${backboneText}</strong></div></div>` : ''}
        ${
          node.kind === 'pop'
            ? `<div class="readout">
                 <div class="readout-cell"><span>ODP tersambung</span><strong>${ctx.topology.odps.filter((o) => o.fed).length}/${ctx.topology.odps.length}</strong></div>
                 <div class="readout-cell"><span>Port pelanggan</span><strong>${ctx.topology.odps.reduce((a, o) => a + o.used, 0)}/${ctx.topology.odps.reduce((a, o) => a + o.ports, 0)}</strong></div>
                 <div class="readout-cell"><span>ODC</span><strong>${ctx.topology.odcs.length}</strong></div>
                 <div class="readout-cell"><span>Uplink</span><strong>10 Gbps</strong></div>
               </div>
               <p class="backbone-note">Data center pusat: OLT, server NOC/SOC, chiller dan genset. Semua feeder ODC berangkat dari sini.</p>`
            : ''
        }
        ${
          isOdp && node.extension
            ? `<p class="backbone-note">Server cabang aktif: melayani ODP tetangga dan menambah ${SERVER_EXTEND_PORTS} port.</p>`
            : ''
        }
        <div class="btn-row">
          <button class="btn" data-action="focus" type="button">Fokus kamera</button>
          ${active ? `<button class="btn btn-primary" data-action="open-ticket:${active.id}" type="button">Buka ${active.id}</button>` : ''}
        </div>
        ${
          extension
            ? `<div class="backbone">
                 <div class="backbone-head">
                   <span class="backbone-kicker">Server cabang</span>
                   <strong>${rupiah(extension.cost)}</strong>
                 </div>
                 <p class="backbone-note">Jadikan ${node.id} server cabang: menambah ${SERVER_EXTEND_PORTS} port dan memperpendek backbone ODP tetangga. Termasuk tarik ${extension.meters} m dari ${extension.from} · ${durasi(extension.seconds)}.</p>
                 <div class="btn-row">
                   <button class="btn btn-primary" data-action="extend-server" type="button">Pasang server cabang</button>
                 </div>
               </div>`
            : ''
        }
      </div>`;
  }

  function render(next, ctx) {
    view = next;
    let html = '';
    if (next.kind === 'ticket') {
      const { ticket } = next;
      const body =
        ticket.type === 'rtnet' ? rtnetBody(ticket, ctx) : ticket.type === 'noc' ? nocBody(ticket) : socBody(ticket);
      html = ticketHeader(ticket) + body;
    } else if (next.kind === 'terminal') {
      html = header('Terminal NOC', 'Perintah jaringan', 'var(--noc)') + terminalBody();
    } else if (next.kind === 'node') {
      html = header(
        next.node.kind.toUpperCase(),
        next.node.id,
        next.node.kind === 'odp' ? 'var(--accent)' : 'var(--amber)',
      ) + odpBody(next.node, ctx);
    }

    root.innerHTML = html;
    root.hidden = false;

    const slot = root.querySelector('.panel-terminal-slot');
    if (slot) {
      slot.appendChild(terminal.el);
      terminal.focus();
    }
    refresh(ctx);
  }

  function refresh(ctx) {
    if (!view) return;

    if (view.kind === 'ticket' && view.ticket.type === 'rtnet') {
      const ticket = view.ticket;
      const odp = ctx.topology.nodes.get(ticket.payload.odpId);
      const installed = ticket.payload.installed;
      const need = ticket.payload.need;
      const bar = root.querySelector('[data-live="progress"]');
      const label = root.querySelector('[data-live="progress-label"]');
      if (bar) bar.style.width = `${Math.min(100, (installed / need) * 100)}%`;
      if (label) label.textContent = `${installed}/${need}`;

      const stepArea = root.querySelector('[data-step="area"]');
      if (stepArea) stepArea.dataset.done = 'true';
      const stepBackbone = root.querySelector('[data-step="backbone"]');
      if (stepBackbone) stepBackbone.dataset.done = odp?.fed ? 'true' : 'false';
      const stepHouse = root.querySelector('[data-step="house"]');
      if (stepHouse) stepHouse.dataset.done = installed > 0 ? 'true' : 'false';
      const stepFinish = root.querySelector('[data-step="finish"]');
      if (stepFinish) stepFinish.dataset.done = installed >= need ? 'true' : 'false';

      const needLabel = root.querySelector('[data-live="need"]');
      if (needLabel) needLabel.textContent = String(need);
      root.querySelectorAll('.cand').forEach((button) => {
        const id = button.dataset.action.slice(9);
        button.classList.toggle('is-on', id === ticket.payload.odpId);
        button.disabled = installed > 0;
      });
      const focusBtn = root.querySelector('[data-action="focus"]');
      if (focusBtn) focusBtn.textContent = `Fokus ke ${ticket.payload.odpId}`;
      const bbTarget = root.querySelector('[data-live="bb-target"]');
      if (bbTarget) bbTarget.textContent = ticket.payload.odpId;
      const portTarget = root.querySelector('[data-live="port-target"]');
      if (portTarget) portTarget.textContent = ticket.payload.odpId;
      const minus = root.querySelector('[data-action="need:-1"]');
      if (minus) minus.disabled = need <= Math.max(1, installed);
      const plus = root.querySelector('[data-action="need:+1"]');
      if (plus && odp) {
        const freeHouses = odp.houses.filter((h) => !h.installed).length;
        const max = Math.max(1, Math.min(freeHouses, odp.ports - odp.used));
        plus.disabled = need >= max;
        const needMax = root.querySelector('[data-live="need-max"]');
        if (needMax) needMax.textContent = `maks ${max} rumah`;
      }

      const meters = root.querySelector('[data-live="meters"]');
      const ont = root.querySelector('[data-live="ont"]');
      const cost = root.querySelector('[data-live="cost"]');
      const ports = root.querySelector('[data-live="ports"]');

      if (ctx.preview) {
        meters.textContent = `${Math.round(ctx.preview.meters)} m`;
        ont.textContent = decibel(ctx.preview.budget.ont);
        ont.dataset.tone = ctx.preview.budget.ok ? 'ok' : 'bad';
        cost.textContent = rupiah(ctx.preview.cost);
      } else {
        meters.textContent = '—';
        ont.textContent = '—';
        ont.dataset.tone = '';
        cost.textContent = '—';
      }
      if (odp) ports.textContent = `${odp.used}/${odp.ports}`;

      const bbWork = workFor(ctx.game, ticket.payload.odpId);
      const bbBar = root.querySelector('[data-live="bb-bar"]');
      const bbEta = root.querySelector('[data-live="bb-eta"]');
      if (bbWork && bbBar && bbEta) {
        const progress = workProgress(ctx.game, bbWork);
        bbBar.style.width = `${Math.round(progress.ratio * 100)}%`;
        bbEta.textContent = durasi(progress.remaining);
      }
    }

    if (view.kind === 'node') {
      const work = workFor(ctx.game, view.node.id);
      const detail = root.querySelector('[data-live="bb-detail"]');
      if (detail && work) {
        detail.textContent = `${MODE_LABEL[work.mode]} ${work.meters} m · ${durasi(work.doneAt - ctx.game.elapsed)} lagi`;
      }
    }

    if (view.kind === 'ticket' && view.ticket.type === 'noc') {
      const van = root.querySelector('[data-live="van"]');
      if (van && ctx.vanState) {
        van.textContent = ctx.vanState.text;
        van.dataset.tone = ctx.vanState.tone ?? '';
      }
      const stepAlarms = root.querySelector('[data-step="alarms"]');
      if (stepAlarms) stepAlarms.dataset.done = ctx.diagnosed ? 'true' : 'false';
      const stepPing = root.querySelector('[data-step="ping"]');
      if (stepPing) stepPing.dataset.done = ctx.diagnosed ? 'true' : 'false';
      const stepDispatch = root.querySelector('[data-step="dispatch"]');
      if (stepDispatch) stepDispatch.dataset.done = view.ticket.payload.dispatched ? 'true' : 'false';
    }

    if (view.kind === 'ticket' && view.ticket.type === 'soc') {
      const remaining = Math.max(0, view.ticket.deadline - ctx.game.elapsed);
      const total = 50;
      const cd = root.querySelector('[data-live="countdown"]');
      const bar = root.querySelector('[data-live="timer"]');
      if (cd) {
        cd.textContent = countdown(remaining);
        cd.dataset.tone = remaining < 12 ? 'bad' : remaining < 25 ? 'warn' : '';
      }
      if (bar) {
        bar.style.width = `${Math.max(0, Math.min(100, (remaining / total) * 100))}%`;
        bar.style.background = remaining < 12 ? 'var(--danger)' : remaining < 25 ? 'var(--amber)' : 'var(--accent)';
      }
    }
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    onAction(button.dataset.action);
  });

  return {
    render,
    refresh,
    hide() {
      view = null;
      root.hidden = true;
      root.innerHTML = '';
    },
    get view() {
      return view;
    },
    terminal,
    markResolved(ticket) {
      if (view?.kind !== 'ticket' || view.ticket.id !== ticket.id) return;
      terminal.print(`${clockLabel(0)} ${ticket.id} selesai.`, 'ok');
    },
  };
}
