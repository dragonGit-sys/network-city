import { createTerminal } from './terminal.js';
import { rupiah, countdown, decibel, clockLabel } from '../util/format.js';
import {
  SOC_OPTIONS,
  SOC_PLAYBOOK,
  cablePlan,
  planInfo,
  workFor,
  workProgress,
  networkStats,
  odcCapacity,
  fiberToOdp,
  ponUsed,
  configRewardFactor,
  buildProgress,
  delegationInfo,
} from '../state/game.js';
import { buildStageLabel } from '../world/construction-math.js';
import {
  OLT_PON_PORTS,
  FEEDER_CORES,
  DIST_CORES,
  ODC_SPLIT,
  ODP_SPLIT,
  linkBudget,
} from '../state/network.js';
import { ODP_RADIUS } from '../state/topology.js';
import { regionOf } from '../state/regions.js';
import { contactFor, stageOf, PLANS } from '../state/citizens.js';
import { avatarSvg, clockAt } from './citizen.js';
import { icon } from './icons.js';

const KIND_LABEL = { rtnet: 'RT/RW net', noc: 'NOC', soc: 'SOC', config: 'Konfigurasi' };
const SKILL_LABEL = { noc: 'Teknisi NOC', security: 'Security', engineer: 'Network Engineer' };
const TONE = { rtnet: 'var(--rtnet)', noc: 'var(--noc)', soc: 'var(--soc)', config: 'var(--config)' };
const MODE_LABEL = { udara: 'kabel udara', galian: 'galian tanah' };
const CABLE_LABEL = { feeder: `Feeder ${FEEDER_CORES} core`, distribusi: `Distribusi ${DIST_CORES} core` };
const NODE_TITLE = { pop: 'Data center', odc: 'ODC', odp: 'Tiang ODP' };

const esc = (text) =>
  String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function durasi(seconds) {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} dtk`;
  return `${Math.floor(seconds / 60)} mnt ${Math.round(seconds % 60)} dtk`;
}

/** Status tiap rumah di tiket area: belum terjangkau / ODP belum aktif / siap / terpasang. */
export function areaProgress(ctx, ticket) {
  const out = { total: 0, covered: 0, ready: 0, installed: ticket.payload.installed };
  for (const id of ticket.payload.houseIds) {
    const house = ctx.game.housesById.get(id);
    if (!house || house.installed) continue;
    out.total += 1;
    const odp = house.odpId ? ctx.topology.nodes.get(house.odpId) : null;
    if (odp) out.covered += 1;
    if (odp && odp.status === 'built' && odp.fed && odp.used < odp.ports) out.ready += 1;
  }
  return out;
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
        <button class="panel-close" data-action="close" aria-label="Tutup panel" type="button">${icon('close', { size: 15 })}</button>
      </div>`;
  }

  function ticketHeader(ticket) {
    return header(`${KIND_LABEL[ticket.type]} · ${ticket.id}`, ticket.title, TONE[ticket.type]);
  }

  function cell(label, value, live = '', wide = false) {
    return `<div class="readout-cell${wide ? ' wide' : ''}"><span>${label}</span><strong${live ? ` data-live="${live}"` : ''}>${value}</strong></div>`;
  }

  /** Bagian tarik kabel feeder (ke ODC) atau distribusi (ke ODP). */
  function cableSection(game, node) {
    const work = workFor(game, node.id);
    if (work) {
      return `
        <div class="backbone">
          <div class="backbone-head">
            <span class="backbone-kicker">${CABLE_LABEL[work.kind]} dikerjakan</span>
            <strong data-live="bb-eta">${durasi(work.doneAt - game.elapsed)}</strong>
          </div>
          <div class="progress"><div class="progress-track"><i data-live="bb-bar" style="width:0%"></i></div></div>
          <p class="backbone-note">${MODE_LABEL[work.mode]} ${work.meters} m dari ${work.from} → ${work.targetId}${work.poleSpots.length ? ` · ${work.poleSpots.length} tiang penyangga` : ''}.</p>
        </div>`;
    }
    if (node.fed) return '';
    const plan = cablePlan(game, node.id);
    if (!plan) return '';
    if (plan.blocked && !plan.udara) {
      return `<div class="backbone"><span class="backbone-kicker">Belum bisa ditarik</span><p class="backbone-note">${plan.blocked}</p></div>`;
    }
    const isFeeder = plan.kind === 'feeder';
    const core = isFeeder
      ? `Memakai 1 core feeder + 1 port PON OLT (${ponUsed(game)}/${OLT_PON_PORTS} terpakai).`
      : `Memakai 1 output splitter 1:${ODC_SPLIT} di ${plan.from} (${plan.odc.outputsUsed}/${plan.odc.outputs})${plan.module ? ` · output penuh, tambah modul splitter ${rupiah(plan.module.cost)}` : ''}.`;
    const poles = plan.udara.poles;
    return `
      <div class="backbone">
        <div class="backbone-head">
          <span class="backbone-kicker">${CABLE_LABEL[plan.kind]}</span>
          <strong>${plan.meters} m dari ${plan.from}</strong>
        </div>
        <p class="backbone-note">${core}</p>
        ${plan.blocked ? `<p class="backbone-note" data-tone="bad">${plan.blocked}</p>` : ''}
        <div class="choice-grid">
          <button class="choice" data-action="cable:udara" data-preview="udara" type="button" ${plan.blocked ? 'disabled' : ''}>
            <span><b>Kabel udara</b><em>${rupiah(plan.udara.cost)} · ${durasi(plan.udara.seconds)} · ${poles.fresh} tiang baru${poles.reused ? `, ${poles.reused} tiang kamu dipakai` : ''}</em></span>
          </button>
          <button class="choice" data-action="cable:galian" data-preview="galian" type="button" ${plan.blocked ? 'disabled' : ''}>
            <span><b>Galian tanah</b><em>${rupiah(plan.galian.cost)} · ${durasi(plan.galian.seconds)} · tanpa tiang, tahan cuaca</em></span>
          </button>
        </div>
        <div class="route-edit">
          <button class="btn" data-action="cable-flip" type="button" ${plan.blocked ? 'disabled' : ''} title="Pindahkan seluruh rute dan tiangnya ke bahu jalan seberang">${icon('swap', { size: 14 })} Pindah ke seberang jalan</button>
          ${plan.edited ? '<button class="btn btn-ghost" data-action="cable-reset" type="button">Kembalikan otomatis</button>' : ''}
        </div>
        <p class="backbone-note">${plan.edited ? '<b>Rute diatur manual.</b> ' : ''}Pita menyala = rute kabel di bahu jalan, tiang kuning = tiang baru. <b>Drag tiang kuning</b> di peta untuk menggesernya, misalnya ke bahu seberang supaya sejajar. Bisa juga tekan 5 lalu drag dari sumber ke sini.</p>
      </div>`;
  }

  function planBody(node, ctx) {
    const info = planInfo(ctx.game, node.id);
    const isOdp = node.kind === 'odp';
    const source = info?.source
      ? `${info.source.meters} m dari ${info.source.from}`
      : isOdp
        ? 'belum ada ODC aktif'
        : 'tidak ada rute';
    return `
      <div class="panel-body">
        <p class="panel-lede"><strong>Rencana.</strong> Drag ikon di peta untuk menggeser ke kiri/kanan jalan${isOdp ? ' sampai lingkaran jangkauan menutup rumah warga' : ''}. Belum dibayar sebelum dipasang.</p>
        <div class="readout">
          ${isOdp ? cell(`Rumah dalam ${ODP_RADIUS} m`, info.reach, 'reach') : cell('Port PON OLT', `${ponUsed(ctx.game)}/${OLT_PON_PORTS}`)}
          ${cell(isOdp ? 'Ke ODC aktif' : 'Rute ke data center', source, 'source')}
          ${cell('Biaya pasang', rupiah(info.cost))}
          ${cell('Kapasitas', isOdp ? `splitter 1:${ODP_SPLIT} · ${ODP_SPLIT} rumah` : `1:${ODC_SPLIT} × 12 modul`)}
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" data-action="confirm" type="button">Pasang ${isOdp ? 'tiang' : 'ODC'} · ${rupiah(info.cost)}</button>
          <button class="btn btn-ghost" data-action="cancel-plan" type="button">Batal</button>
        </div>
      </div>`;
  }

  function popBody(node, ctx) {
    const s = networkStats(ctx.game);
    return `
      <div class="panel-body">
        <p class="panel-lede">Data center pusat: OLT ${OLT_PON_PORTS} port PON, server NOC/SOC, chiller dan genset. Semua feeder ${FEEDER_CORES} core berangkat dari sini ke ODC.</p>
        <div class="readout">
          ${cell('Wilayah', regionOf(ctx.game.region).name, '', true)}
          ${cell('Tantangan', regionOf(ctx.game.region).traits.join(' · '), '', true)}
          ${cell('Port PON OLT', `${s.pon.used}/${s.pon.total}`)}
          ${cell('ODC aktif', `${s.odcsFed}/${s.odcs}`)}
          ${cell('Tiang ODP aktif', `${s.odpsFed}/${s.odps}`)}
          ${cell('Port rumah', `${s.ports.used}/${s.ports.total}`)}
          ${cell('Rasio split', `1:${ODC_SPLIT} × 1:${ODP_SPLIT} = 1:${ODC_SPLIT * ODP_SPLIT}`, '', true)}
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" data-action="dc-open" type="button">Masuk data center</button>
          <button class="btn" data-action="tool:odc" type="button">Bangun ODC</button>
          <button class="btn" data-action="focus" type="button">Fokus kamera</button>
        </div>
      </div>`;
  }

  function odcBody(node, ctx) {
    const cap = odcCapacity(node);
    const feeder = node.feeder ? `${MODE_LABEL[node.feeder.mode]} ${node.feeder.meters} m` : 'belum ada';
    const odps = ctx.topology.odps.filter((o) => o.odcId === node.id);
    return `
      <div class="panel-body">
        <p class="panel-lede">Optical Distribution Cabinet. Satu core feeder masuk ke splitter 1:${ODC_SPLIT}; tiap output jadi satu core distribusi ke tiang ODP.</p>
        <div class="readout">
          ${cell('Feeder dari DC', feeder, '', true)}
          ${cell('Core feeder', `${cap.feederUsed}/${cap.feederCores}`)}
          ${cell('Modul splitter', `${cap.modules}/${cap.maxModules}`)}
          ${cell('Output terpakai', `${cap.outputsUsed}/${cap.outputs}`)}
          ${cell('Tiang ODP', odps.length ? odps.map((o) => o.id).join(', ') : '—')}
        </div>
        ${cableSection(ctx.game, node)}
        <div class="btn-row">
          ${node.fed ? '<button class="btn btn-primary" data-action="tool:odp" type="button">Pasang tiang ODP</button>' : ''}
          <button class="btn" data-action="focus" type="button">Fokus kamera</button>
          <button class="btn btn-danger" data-action="demolish" type="button">Bongkar</button>
        </div>
      </div>`;
  }

  function odpBody(node, ctx) {
    const free = node.houses.filter((h) => !h.installed).length;
    const installed = node.houses.filter((h) => h.installed).length;
    const fiber = fiberToOdp(ctx.game, node);
    const budget = node.fed ? linkBudget({ ...fiber, drop: 0 }) : null;
    const active = ctx.game.tickets.find((t) => t.state === 'open' && t.payload.odpId === node.id);
    return `
      <div class="panel-body">
        <p class="panel-lede">Tiang ODP dengan splitter 1:${ODP_SPLIT}. Drop 1 core ke rumah dalam radius ${ODP_RADIUS} m.</p>
        <div class="readout">
          ${cell('Port terpakai', `${node.used}/${node.ports}`, 'ports')}
          ${cell('Rumah tersambung', installed)}
          ${cell('Calon dalam jangkauan', free)}
          ${cell('Core distribusi', node.distCore ? `#${node.distCore} dari ${node.odcId}` : '—')}
          ${cell('Redaman sampai ODP', budget ? decibel(budget.ont) : 'belum tersambung', '', true)}
        </div>
        ${cableSection(ctx.game, node)}
        <div class="btn-row">
          <button class="btn" data-action="focus" type="button">Fokus kamera</button>
          ${active ? `<button class="btn btn-primary" data-action="open-ticket:${active.id}" type="button">Buka ${active.id}</button>` : ''}
          <button class="btn btn-danger" data-action="demolish" type="button">Bongkar</button>
        </div>
      </div>`;
  }

  function buildingBody(node, ctx) {
    const p = buildProgress(ctx.game, node);
    const isOdp = node.kind === 'odp';
    return `
      <div class="panel-body">
        <p class="panel-lede"><strong>Sedang dibangun.</strong> ${isOdp ? 'Kru menggali pondasi, menegakkan tiang, lalu memasang kotak ODP dan splitter 1:' + ODP_SPLIT + '.' : 'Kru mengecor alas, memasang kabinet, lalu modul splitter 1:' + ODC_SPLIT + '.'} Kabel baru bisa ditarik setelah selesai.</p>
        <div class="backbone">
          <div class="backbone-head">
            <span class="backbone-kicker">${isOdp ? 'Tiang ODP' : 'Kabinet ODC'} dibangun</span>
            <strong data-live="build-eta">${durasi(p?.remaining ?? 0)}</strong>
          </div>
          <div class="progress"><div class="progress-track"><i data-live="build-bar" style="width:${Math.round((p?.ratio ?? 0) * 100)}%"></i></div></div>
          <p class="backbone-note" data-live="build-stage">${buildStageLabel(node.kind, p?.ratio ?? 0)}</p>
          <p class="backbone-note">${builderLine(ctx.game, node)}</p>
        </div>
        <div class="btn-row">
          <button class="btn" data-action="focus" type="button">Fokus kamera</button>
        </div>
      </div>`;
  }

  /** Siapa yang mengerjakan: kru Lapangan yang ditugaskan, atau keterangan bahwa tidak ada kru bebas. */
  function builderLine(game, node) {
    const member = game.crew.members.find((m) => m.id === node.build?.crewId);
    if (member) return `Dikerjakan ${member.name} (Lapangan ${'★'.repeat(member.level)}).`;
    return game.tutorial?.active ? '' : 'Tidak ada kru Lapangan yang bebas: dikerjakan lebih lambat.';
  }

  function nodeBody(node, ctx) {
    if (node.status === 'plan') return planBody(node, ctx);
    if (node.status === 'building') return buildingBody(node, ctx);
    if (node.kind === 'pop') return popBody(node, ctx);
    if (node.kind === 'odc') return odcBody(node, ctx);
    return odpBody(node, ctx);
  }

  function rtnetBody(ticket, ctx) {
    const p = areaProgress(ctx, ticket);
    return `
      <div class="panel-body">
        ${citizenStrip(ticket, ctx)}
        <p class="panel-lede">${ticket.summary}</p>
        <div class="progress">
          <div class="progress-track"><i data-live="progress" style="width:0%"></i></div>
          <span class="progress-label" data-live="progress-label">0/${ticket.payload.need}</span>
        </div>
        <ol class="steps">
          <li data-step="cover">Pasang tiang ODP yang lingkarannya menutup rumah ber-tanda (<span data-live="covered">${p.covered}</span>/${p.total} terjangkau)</li>
          <li data-step="fed">Tarik kabel distribusi dari ODC ke tiang itu (<span data-live="ready">${p.ready}</span> rumah siap)</li>
          <li data-step="drop">Alat Kabel: klik rumah bertanda teal untuk tarik drop</li>
          <li data-step="finish">Sambungkan ${ticket.payload.need} rumah</li>
        </ol>
        <div class="readout">
          ${cell('Jarak drop', '—', 'meters')}
          ${cell('Redaman ONT', '—', 'ont')}
          ${cell('Biaya material', '—', 'cost')}
          ${cell('Lewat ODP', '—', 'via')}
        </div>
        <div class="btn-row">
          <button class="btn${stageOf(ticket) === 'install' ? ' btn-primary' : ''}" data-action="focus" type="button">Fokus area</button>
          <button class="btn" data-action="tool:odp" type="button">Tiang ODP</button>
          <button class="btn" data-action="tool:cable" type="button">Kabel drop</button>
        </div>
      </div>`;
  }

  /** Perwakilan warga, tahap permintaan, dan janji jadwal di atas panel tiket pasang. */
  function citizenStrip(ticket, ctx) {
    const person = contactFor(ticket);
    const stage = stageOf(ticket);
    const p = ticket.payload;
    const plan = p.plan ? PLANS[p.plan] : null;
    const line = {
      request: 'Kak, kapan gang kami bisa disurvei?',
      survey: 'Jadi paket yang mana, Kak?',
      schedule: 'Kapan teknisinya datang, Kak?',
      install: p.installed ? 'Yang sudah nyambung senang sekali!' : 'Warga sudah siap di rumah, Kak.',
    }[stage];
    const steps = [
      ['Survei', stage !== 'request'],
      [plan ? plan.label.split(' ')[0] : 'Paket', Boolean(plan)],
      [p.promise ? `Janji ${clockAt(ctx.game, p.promise.at)}` : stage === 'install' ? 'Antre' : 'Jadwal', stage === 'install'],
    ];
    return `
      <div class="cz-strip">
        <span class="cz-face">${avatarSvg(person, { mood: stage === 'install' && p.installed ? 'happy' : 'neutral', size: 52 })}</span>
        <div class="cz-strip-copy">
          <b>${esc(person.display)}</b>
          <span>${esc(person.role)}</span>
          <p>“${line}”</p>
        </div>
      </div>
      <div class="cz-row">
        <ol class="cz-track">${steps.map(([label, done]) => `<li data-done="${done}">${esc(label)}</li>`).join('')}</ol>
        ${talkButton(ticket)}
      </div>
      ${p.promise ? '<p class="cz-promise" data-live="promise"></p>' : ''}`;
  }

  function talkButton(ticket) {
    const label = { request: 'Temui warga', survey: 'Lihat daftar rumah', schedule: 'Atur jadwal', install: 'Bicara dengan warga' }[stageOf(ticket)];
    return `<button class="btn${stageOf(ticket) === 'install' ? '' : ' btn-primary'}" data-action="citizen" type="button">${label}</button>`;
  }

  /** Pilihan "serahkan ke kru" untuk tiket NOC/SOC/konfigurasi, atau status kru yang sedang mengerjakannya. */
  function delegateBlock(ticket, ctx) {
    const d = ticket.payload.delegate;
    if (d) {
      const member = ctx.game.crew.members.find((m) => m.id === d.memberId);
      return `<div class="delegate-box" data-state="busy">
        <strong>${esc(member?.name ?? 'Kru')} sedang menangani</strong>
        <span data-live="delegate-left">—</span>
        <span class="crew-progress"><i data-live="delegate-bar" style="width:0%"></i></span>
      </div>`;
    }
    const info = delegationInfo(ctx.game, ticket.id);
    if (!info.ok) {
      if (info.reason === 'Latihan tutorial dikerjakan sendiri.' || info.reason === 'Tiket ini kamu tangani sendiri.') return '';
      return `<div class="delegate-box" data-state="off"><button class="btn btn-ghost" type="button" disabled>Serahkan ke kru</button><small>${esc(info.reason)}</small></div>`;
    }
    const m = info.member;
    return `<div class="delegate-box">
      <button class="btn" data-action="delegate:${esc(ticket.id)}" type="button">Serahkan ke ${esc(m.name)} (${esc(SKILL_LABEL[info.skill])} ${'★'.repeat(m.level)})</button>
      <small>±${info.seconds} dtk${info.success < 1 ? ` · peluang ${Math.round(info.success * 100)}%` : ''}${info.late ? ' · mungkin terlambat' : ''}${ticket.type === 'config' ? ' · hadiah 80%' : ''}</small>
    </div>`;
  }

  function nocBody(ticket, ctx) {
    const odp = ticket.payload.odpId;
    return `
      <div class="panel-body">
        <p class="panel-lede">${ticket.summary} Diagnosa dulu lewat terminal, lalu kirim teknisi.</p>
        ${delegateBlock(ticket, ctx)}
        <ol class="steps">
          <li data-step="alarms">Jalankan <strong>alarms</strong> untuk daftar gangguan</li>
          <li data-step="ping">Cek link dengan <strong>ping ${odp}</strong> atau <strong>traceroute ${odp}</strong></li>
          <li data-step="dispatch">Kirim teknisi dengan <strong>dispatch ${odp}</strong></li>
        </ol>
        <div class="readout">
          ${cell('Gejala', ticket.payload.symptom === 'los' ? 'LOS' : 'Latensi', 'symptom')}
          ${cell('Teknisi', 'Standby', 'van')}
        </div>
        <div class="panel-terminal-slot"></div>
        <div class="btn-row">
          <button class="btn btn-primary btn-block" data-action="dispatch" type="button">Kirim teknisi ke ${odp}</button>
        </div>
      </div>`;
  }

  function socBody(ticket, ctx) {
    const play = SOC_PLAYBOOK[ticket.payload.attack];
    return `
      <div class="panel-body">
        <p class="panel-lede">${play.intel}</p>
        ${delegateBlock(ticket, ctx)}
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

  function configBody(ticket, ctx) {
    const p = ticket.payload;
    return `
      <div class="panel-body">
        <p class="panel-lede">${esc(ticket.summary)}</p>
        ${delegateBlock(ticket, ctx)}
        <ol class="steps">
          ${p.objectives.map((label, i) => `<li data-step="obj-${i}">${esc(label)}</li>`).join('')}
        </ol>
        <div class="readout">
          ${cell('Sisa waktu', '—', 'cfg-time')}
          ${cell('Percobaan', '0', 'cfg-attempts')}
          ${cell('Petunjuk', `0/${p.hintCount}`, 'cfg-hints')}
          ${cell('Hadiah', rupiah(p.reward.money), 'cfg-reward')}
        </div>
        <div class="panel-terminal-slot"></div>
        <div class="btn-row">
          <button class="btn btn-primary" data-action="lab-open" type="button">${p.started ? 'Lanjut di lab' : 'Buka lab'}</button>
          <button class="btn" data-action="lab-submit" type="button" ${p.started ? '' : 'disabled'}>Kumpulkan</button>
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

  function render(next, ctx) {
    view = next;
    let html = '';
    if (next.kind === 'ticket') {
      const { ticket } = next;
      const body =
        ticket.type === 'rtnet'
          ? rtnetBody(ticket, ctx)
          : ticket.type === 'noc'
            ? nocBody(ticket, ctx)
            : ticket.type === 'config'
              ? configBody(ticket, ctx)
              : socBody(ticket, ctx);
      html = ticketHeader(ticket) + body;
    } else if (next.kind === 'terminal') {
      html = header('Terminal NOC', 'Perintah jaringan', 'var(--noc)') + terminalBody();
    } else if (next.kind === 'node') {
      const node = next.node;
      const kicker =
        node.status === 'plan'
          ? `${NODE_TITLE[node.kind]} · rencana`
          : node.status === 'building'
            ? `${NODE_TITLE[node.kind]} · dibangun`
            : NODE_TITLE[node.kind];
      const tone = node.kind === 'odp' ? 'var(--accent)' : node.kind === 'pop' ? 'var(--text)' : 'var(--amber)';
      html = header(kicker, node.id, tone) + nodeBody(node, ctx);
    }

    root.innerHTML = html;
    root.hidden = false;
    document.getElementById('app')?.classList.add('panel-open');

    const slot = root.querySelector('.panel-terminal-slot');
    if (slot) {
      slot.appendChild(terminal.el);
      terminal.focus();
    }
    refresh(ctx);
  }

  const setText = (key, text, tone) => {
    const el = root.querySelector(`[data-live="${key}"]`);
    if (!el) return;
    el.textContent = text;
    if (tone !== undefined) el.dataset.tone = tone;
  };

  function refreshWork(ctx, targetId) {
    const work = workFor(ctx.game, targetId);
    const bar = root.querySelector('[data-live="bb-bar"]');
    if (work && bar) {
      const progress = workProgress(ctx.game, work);
      bar.style.width = `${Math.round(progress.ratio * 100)}%`;
      setText('bb-eta', durasi(progress.remaining));
    }
  }

  function refresh(ctx) {
    if (!view) return;

    if (view.kind === 'node') {
      const node = view.node;
      if (node.status === 'plan') {
        const info = planInfo(ctx.game, node.id);
        if (info?.reach != null) setText('reach', String(info.reach), info.reach >= 4 ? 'ok' : info.reach ? 'warn' : 'bad');
        setText('source', info?.source ? `${info.source.meters} m dari ${info.source.from}` : node.kind === 'odp' ? 'belum ada ODC aktif' : 'tidak ada rute');
      }
      if (node.status === 'building') {
        const p = buildProgress(ctx.game, node);
        const bar = root.querySelector('[data-live="build-bar"]');
        if (p && bar) bar.style.width = `${Math.round(p.ratio * 100)}%`;
        if (p) {
          setText('build-eta', durasi(p.remaining));
          setText('build-stage', buildStageLabel(node.kind, p.ratio));
        }
      }
      refreshWork(ctx, node.id);
      if (node.kind === 'odp') setText('ports', `${node.used}/${node.ports}`);
    }

    if (view.kind === 'ticket' && view.ticket.type === 'rtnet') {
      const ticket = view.ticket;
      const p = areaProgress(ctx, ticket);
      const { installed, need } = ticket.payload;
      const bar = root.querySelector('[data-live="progress"]');
      if (bar) bar.style.width = `${Math.min(100, (installed / need) * 100)}%`;
      setText('progress-label', `${installed}/${need}`);
      const promise = ticket.payload.promise;
      if (promise) {
        const left = promise.at - ctx.game.elapsed;
        setText(
          'promise',
          left > 0 ? `Janji ke warga sebelum ${clockAt(ctx.game, promise.at)} · sisa ${countdown(left)}` : 'Janji jadwal lewat · reputasi akan turun',
          left <= 0 ? 'bad' : left < 25 ? 'warn' : '',
        );
      }
      setText('covered', String(p.covered));
      setText('ready', String(p.ready));
      const step = (name, done) => {
        const el = root.querySelector(`[data-step="${name}"]`);
        if (el) el.dataset.done = done ? 'true' : 'false';
      };
      step('cover', p.covered + installed >= need);
      step('fed', p.ready + installed >= need);
      step('drop', installed > 0);
      step('finish', installed >= need);

      if (ctx.preview) {
        setText('meters', `${Math.round(ctx.preview.meters)} m`);
        setText('ont', decibel(ctx.preview.budget.ont), ctx.preview.budget.ok ? 'ok' : 'bad');
        setText('cost', rupiah(ctx.preview.cost));
        setText('via', ctx.preview.odp.id);
      } else {
        setText('meters', '—');
        setText('ont', '—', '');
        setText('cost', '—');
        setText('via', '—');
      }
    }

    if (view.kind === 'ticket' && view.ticket.type === 'noc') {
      if (ctx.vanState) setText('van', ctx.vanState.text, ctx.vanState.tone ?? '');
      const step = (name, done) => {
        const el = root.querySelector(`[data-step="${name}"]`);
        if (el) el.dataset.done = done ? 'true' : 'false';
      };
      step('alarms', ctx.diagnosed);
      step('ping', ctx.diagnosed);
      step('dispatch', view.ticket.payload.dispatched);
    }

    if (view.kind === 'ticket' && view.ticket.type === 'config') {
      const p = view.ticket.payload;
      const remaining = Math.max(0, view.ticket.deadline - ctx.game.elapsed);
      setText('cfg-time', countdown(remaining), remaining < 30 ? 'bad' : remaining < 90 ? 'warn' : '');
      setText('cfg-attempts', String(p.attempts));
      setText('cfg-hints', `${p.hintsUsed}/${p.hintCount}`);
      setText('cfg-reward', rupiah(Math.round((p.reward.money * configRewardFactor(p.hintsUsed)) / 1000) * 1000));
      const done = new Map((p.results ?? []).map((r, i) => [i, r.ok]));
      p.objectives.forEach((_, i) => {
        const el = root.querySelector(`[data-step="obj-${i}"]`);
        if (el) el.dataset.done = done.get(i) ? 'true' : 'false';
      });
    }

    const delegate = view.kind === 'ticket' ? view.ticket.payload?.delegate : null;
    if (delegate) {
      const total = Math.max(1, delegate.doneAt - delegate.startAt);
      const left = Math.max(0, delegate.doneAt - ctx.game.elapsed);
      const phase = ctx.game.elapsed < delegate.travelUntil ? 'menuju lokasi' : 'bekerja';
      setText('delegate-left', `${phase} · sisa ${countdown(left)}`);
      const bar = root.querySelector('[data-live="delegate-bar"]');
      if (bar) bar.style.width = `${Math.round((1 - left / total) * 100)}%`;
    }

    if (view.kind === 'ticket' && view.ticket.type === 'soc') {
      const remaining = Math.max(0, view.ticket.deadline - ctx.game.elapsed);
      const total = 50;
      setText('countdown', countdown(remaining), remaining < 12 ? 'bad' : remaining < 25 ? 'warn' : '');
      const bar = root.querySelector('[data-live="timer"]');
      if (bar) {
        bar.style.width = `${Math.max(0, Math.min(100, (remaining / total) * 100))}%`;
        bar.style.background = remaining < 12 ? 'var(--danger)' : remaining < 25 ? 'var(--amber)' : 'var(--accent)';
      }
    }
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    onAction(button.dataset.action);
  });
  // Arahkan kursor ke pilihan kabel → pratinjau rute udara/galian di peta.
  root.addEventListener('mouseover', (event) => {
    const button = event.target.closest('[data-preview]');
    if (button) onAction(`preview:${button.dataset.preview}`);
  });

  return {
    render,
    refresh,
    hide() {
      view = null;
      root.hidden = true;
      root.innerHTML = '';
      document.getElementById('app')?.classList.remove('panel-open');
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
