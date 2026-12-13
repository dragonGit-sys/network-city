// Dashboard data center: modal bertab (Dashboard, Pelanggan, Pemasukan, Monitoring).
// Angka dihitung di src/state/datacenter.js; modul ini hanya menyusun HTML-nya.
import { dcSnapshot } from '../state/datacenter.js';
import { rupiah, rupiahShort, countdown } from '../util/format.js';
import { icon } from './icons.js';

export const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'pelanggan', label: 'Pelanggan', icon: 'customer' },
  { id: 'pemasukan', label: 'Pemasukan', icon: 'revenue' },
  { id: 'monitoring', label: 'Monitoring', icon: 'monitor' },
  { id: 'tim', label: 'Tim', icon: 'team' },
  { id: 'pemasaran', label: 'Pemasaran', icon: 'marketing' },
  { id: 'keuangan', label: 'Keuangan', icon: 'wallet' },
];

export const FILTERS = [
  { id: 'semua', label: 'Semua' },
  { id: 'aktif', label: 'Aktif' },
  { id: 'masalah', label: 'Bermasalah' },
  { id: 'telat', label: 'Telat bayar' },
];

const STATUS_LABEL = { aktif: 'Aktif', putus: 'Putus', lambat: 'Lambat', telat: 'Telat bayar' };
const LEVEL_LABEL = { normal: 'Normal', waspada: 'Waspada', insiden: 'Insiden' };
const TIER_LABEL = { sehat: 'Sehat', tipis: 'Tipis', kritis: 'Kritis', mati: 'Mati' };
/** Daftar pelanggan dibatasi supaya DOM tetap ringan di jaringan besar. */
export const ROW_LIMIT = 150;

const esc = (text) =>
  String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const num = (n) => new Intl.NumberFormat('id-ID').format(Math.round(n));
const pct = (value, total) => (total > 0 ? Math.max(0, Math.min(100, (value / total) * 100)) : 0);

// ------------------------------------------------------------------ potongan kecil

function bar(value, total, tone = '') {
  return `<span class="dc-bar"${tone ? ` data-tone="${tone}"` : ''}><i style="width:${pct(value, total).toFixed(1)}%"></i></span>`;
}

function kpi(label, value, sub = '', tone = '') {
  return `<div class="dc-kpi"${tone ? ` data-tone="${tone}"` : ''}><span>${esc(label)}</span><strong>${value}</strong>${sub ? `<em>${sub}</em>` : ''}</div>`;
}

function gauge(label, valueText, value, total, tone = '') {
  return `<div class="dc-gauge"><div><span>${esc(label)}</span><b>${valueText}</b></div>${bar(value, total, tone)}</div>`;
}

const go = (target, text, cls = 'dc-go') => `<button class="${cls}" type="button" data-dc-go="${esc(target)}">${text}</button>`;

/** Grafik batang pemasukan (hijau) dan pengeluaran (kuning) per hari. */
export function chartHtml(series) {
  if (!series.length) return '<p class="dc-empty">Belum ada riwayat hari.</p>';
  const max = Math.max(1, ...series.flatMap((s) => [s.income, s.expense]));
  const cols = series
    .map((s) => {
      const label = `Hari ${s.day}${s.open ? ' (berjalan)' : ''}: masuk ${rupiah(s.income)}, keluar ${rupiah(s.expense)}`;
      return `<li class="dc-col${s.open ? ' is-open' : ''}" title="${esc(label)}">
        <span class="dc-pair"><i class="in" style="height:${pct(s.income, max).toFixed(1)}%"></i><i class="out" style="height:${pct(s.expense, max).toFixed(1)}%"></i></span>
        <small>H${s.day}${s.open ? '*' : ''}</small>
      </li>`;
    })
    .join('');
  return `<ul class="dc-chart" role="img" aria-label="Grafik pemasukan dan pengeluaran per hari, hari ini ditandai bintang">${cols}</ul>
    <p class="dc-legend"><span class="in"></span>Masuk <span class="out"></span>Keluar <span class="dc-faint">· * hari berjalan</span></p>`;
}

/** Filter + pencarian daftar pelanggan. */
export function filterCustomers(rows, filter = 'semua', query = '') {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (filter === 'aktif' && r.status !== 'aktif') return false;
    if (filter === 'masalah' && r.status !== 'putus' && r.status !== 'lambat') return false;
    if (filter === 'telat' && r.status !== 'telat') return false;
    if (!q) return true;
    return [r.name, r.fullName, r.role, r.plan, r.odpId ?? '', r.id].some((v) => String(v).toLowerCase().includes(q));
  });
}

export function customerRowsHtml(rows) {
  if (!rows.length) return '<li class="dc-empty">Tidak ada pelanggan yang cocok.</li>';
  const shown = rows.slice(0, ROW_LIMIT);
  const html = shown
    .map(
      (r) => `<li class="dc-row" data-status="${r.status}">
        <span class="dc-who"><b>${esc(r.name)}</b><small>${esc(r.role)}</small></span>
        <span class="dc-plan" data-plan="${r.planKey}">${esc(r.plan)}</span>
        <span class="dc-odp">${r.odpId ? go(`node:${r.odpId}`, esc(r.odpId), 'dc-link') : '—'}</span>
        <span class="dc-bill">${rupiahShort(r.daily)}<small>/hari</small></span>
        <span class="dc-status" data-status="${r.status}">${STATUS_LABEL[r.status]}</span>
      </li>`,
    )
    .join('');
  const more = rows.length > shown.length ? `<li class="dc-more">…dan ${rows.length - shown.length} pelanggan lain. Persempit dengan pencarian.</li>` : '';
  return html + more;
}

// ------------------------------------------------------------------ tab

function attention(snap) {
  const m = snap.monitor;
  const items = [];
  for (const t of m.threats) {
    items.push({ tone: 'bad', text: `<b>${esc(t.label)}</b> menyasar data center · sisa ${countdown(t.left)}`, target: `ticket:${t.id}`, action: 'Tangani' });
  }
  for (const a of m.alarms) {
    items.push({
      tone: 'warn',
      text: `<b>${esc(a.odpId)}</b> ${a.symptom === 'los' ? 'putus' : 'lambat'} · sisa ${countdown(a.left)}${a.dispatched ? ' · teknisi jalan' : ''}`,
      target: `ticket:${a.id}`,
      action: 'Buka alarm',
    });
  }
  if (snap.revenue.arrears) {
    items.push({ tone: 'warn', text: `Tunggakan <b>${rupiahShort(snap.revenue.arrears.amount)}</b> dari ${snap.revenue.arrears.houses} rumah`, target: 'tab:pemasukan', action: 'Lihat' });
  }
  if (m.pon.used >= m.pon.total) {
    items.push({ tone: 'bad', text: `Port PON OLT penuh (${m.pon.used}/${m.pon.total})`, target: 'tab:monitoring', action: 'Lihat' });
  }
  if (snap.revenue.daysOfCash < 2) {
    items.push({ tone: 'bad', text: `Kas cukup untuk sekitar ${snap.revenue.daysOfCash} hari opex`, target: 'tab:pemasukan', action: 'Lihat' });
  }
  return items;
}

export function dashboardHtml(snap) {
  const c = snap.customers;
  const r = snap.revenue;
  const m = snap.monitor;
  const items = attention(snap);
  const slaTone = snap.sla < 70 ? 'bad' : snap.sla < 85 ? 'warn' : 'ok';
  const planRows = r.perPlan
    .map(
      (p) => `<li><span>${esc(p.label)}</span><b>${p.count}</b>${bar(p.count, Math.max(1, c.total))}<small>${rupiahShort(p.amount)}/hari</small></li>`,
    )
    .join('');
  return `
    <div class="dc-kpis">
      ${kpi('Pelanggan', `${c.total}${snap.targetSubs ? `<small>/${snap.targetSubs}</small>` : ''}`, c.total ? `${c.offline + c.slow} bermasalah · ${c.late} telat bayar` : 'Belum ada yang tersambung', c.offline ? 'bad' : '')}
      ${kpi('Tagihan harian', rupiahShort(r.daily), c.total ? `ARPU ${rupiahShort(c.arpu)}/hari` : 'Muncul setelah pelanggan pertama')}
      ${kpi('Kas', rupiahShort(snap.money), `${r.daysOfCash} hari opex`, r.daysOfCash < 2 ? 'bad' : '')}
      ${kpi('SLA', `${Math.round(snap.sla)}%`, `Reputasi ${Math.round(snap.reputation)}`, slaTone)}
    </div>
    <div class="dc-cols">
      <section class="dc-panel" aria-labelledby="dc-h-attn">
        <h3 id="dc-h-attn">Perlu perhatian</h3>
        ${
          items.length
            ? `<ul class="dc-attn">${items.map((i) => `<li data-tone="${i.tone}"><span>${i.text}</span>${go(i.target, i.action)}</li>`).join('')}</ul>`
            : '<p class="dc-empty">Tidak ada yang mendesak. Semua alarm padam.</p>'
        }
      </section>
      <section class="dc-panel" aria-labelledby="dc-h-plan">
        <h3 id="dc-h-plan">Paket pelanggan</h3>
        <ul class="dc-plans">${planRows}</ul>
      </section>
    </div>
    <div class="dc-cols">
      <section class="dc-panel" aria-labelledby="dc-h-chart">
        <h3 id="dc-h-chart">Pemasukan harian</h3>
        ${chartHtml(r.series)}
      </section>
      <section class="dc-panel" aria-labelledby="dc-h-cap">
        <h3 id="dc-h-cap">Kapasitas</h3>
        ${gauge('Port PON OLT', `${m.pon.used}/${m.pon.total}`, m.pon.used, m.pon.total, m.pon.used >= m.pon.total ? 'bad' : '')}
        ${gauge('Uplink', `${(m.uplink.mbps / 1000).toFixed(2)} / ${m.uplink.capacity / 1000} Gbps`, m.uplink.mbps, m.uplink.capacity, m.uplink.pct > 80 ? 'warn' : '')}
        ${gauge('Port rumah', `${snap.stats.ports.used}/${snap.stats.ports.total}`, snap.stats.ports.used, snap.stats.ports.total)}
        ${gauge('Tiang ODP aktif', `${snap.stats.odpsFed}/${snap.stats.odps}`, snap.stats.odpsFed, Math.max(1, snap.stats.odps))}
        ${snap.power ? gauge('ODC bertenaga menara', `${snap.power.powered}/${Math.max(1, snap.power.odcs)}`, snap.power.powered, Math.max(1, snap.power.odcs), snap.power.unpowered ? 'warn' : '') : ''}
        ${snap.power ? `<p class="dc-note">${snap.power.towers} menara SUTET · radius ${snap.power.radius} m · genset ${snap.power.gensetLabel}/hari${snap.power.planned ? ` · ${snap.power.planned} menara masih rencana` : ''}</p>` : ''}
      </section>
    </div>`;
}

export function customersHtml(snap, { filter = 'semua', query = '' } = {}) {
  const c = snap.customers;
  const rows = filterCustomers(c.rows, filter, query);
  const chips = FILTERS.map(
    (f) => `<button class="dc-chip" type="button" role="radio" aria-checked="${f.id === filter}" data-dc-filter="${f.id}">${f.label}</button>`,
  ).join('');
  return `
    <div class="dc-kpis dc-kpis-3">
      ${kpi('Pelanggan aktif', String(c.total - c.offline - c.slow), `${c.total} terpasang`)}
      ${kpi('Bermasalah', String(c.offline + c.slow), c.offline ? `${c.offline} putus · ${c.slow} lambat` : 'Tidak ada alarm', c.offline ? 'bad' : c.slow ? 'warn' : 'ok')}
      ${kpi('Telat bayar', String(c.late), c.late ? 'Menunggu keputusan' : 'Semua lunas', c.late ? 'warn' : 'ok')}
    </div>
    <div class="dc-tools">
      <div class="dc-chips" role="radiogroup" aria-label="Saring pelanggan">${chips}</div>
      <label class="dc-search"><span class="sr-only">Cari pelanggan</span>
        <input type="search" data-dc-search placeholder="Cari nama, paket, ODP" value="${esc(query)}" autocomplete="off" />
      </label>
    </div>
    <p class="dc-count" data-dc-count aria-live="polite">${rows.length} dari ${c.total} pelanggan</p>
    <div class="dc-list-head" aria-hidden="true"><span>Pelanggan</span><span>Paket</span><span>ODP</span><span>Tagihan</span><span>Status</span></div>
    <ul class="dc-list" data-dc-rows>${c.total ? customerRowsHtml(rows) : '<li class="dc-empty">Belum ada pelanggan. Pasang tiket RT/RW net untuk mendapatkan yang pertama.</li>'}</ul>`;
}

export function revenueHtml(snap) {
  const r = snap.revenue;
  const c = snap.customers;
  const t = r.today;
  const planRows = r.perPlan
    .map((p) => `<tr><th scope="row">${esc(p.label)}</th><td>${p.count}</td><td>${rupiah(p.amount)}</td><td>${bar(p.amount, Math.max(1, r.daily))}</td></tr>`)
    .join('');
  return `
    <div class="dc-kpis">
      ${kpi('Masuk hari ini', rupiahShort(t.income), `${t.tickets} tiket selesai`, 'ok')}
      ${kpi('Keluar hari ini', rupiahShort(t.expense), 'Bangun, kabel, perbaikan')}
      ${kpi('Bersih hari ini', rupiahShort(t.net), 'Belum termasuk tagihan', t.net < 0 ? 'bad' : '')}
      ${kpi('Total berjalan', rupiahShort(r.total.income - r.total.expense), `${rupiahShort(r.total.income)} masuk`)}
    </div>
    <div class="dc-cols">
      <section class="dc-panel" aria-labelledby="dc-h-close">
        <h3 id="dc-h-close">Proyeksi tutup buku</h3>
        <dl class="dc-facts">
          <div><dt>Tagihan pelanggan</dt><dd>${rupiah(r.daily)}</dd></div>
          ${r.projected.carried ? `<div><dt>Tunggakan ditagih</dt><dd>${rupiah(r.projected.carried)}</dd></div>` : ''}
          <div><dt>Opex harian</dt><dd>−${rupiah(r.projected.opex)}</dd></div>
          <div data-tone="${r.projected.net < 0 ? 'bad' : 'ok'}"><dt>Bersih</dt><dd>${r.projected.net < 0 ? '−' : ''}${rupiah(Math.abs(r.projected.net))}</dd></div>
          <div><dt>Perkiraan telat bayar</dt><dd>~${rupiahShort(r.expectedLate)}</dd></div>
        </dl>
        ${r.arrears ? `<p class="dc-note" data-tone="warn">Tunggakan hari ${r.arrears.day}: ${rupiah(r.arrears.amount)} dari ${r.arrears.houses} rumah belum diputuskan.</p>` : ''}
      </section>
      <section class="dc-panel" aria-labelledby="dc-h-plans">
        <h3 id="dc-h-plans">Pendapatan per paket</h3>
        <table class="dc-table">
          <thead><tr><th scope="col">Paket</th><th scope="col">Rumah</th><th scope="col">Per hari</th><th scope="col"><span class="sr-only">Porsi</span></th></tr></thead>
          <tbody>${planRows}</tbody>
        </table>
        <p class="dc-note">ARPU ${c.total ? rupiah(c.arpu) : '—'}/hari · setara ${rupiahShort(r.monthly)}/bulan bila semua berlangganan penuh.</p>
      </section>
    </div>
    <section class="dc-panel" aria-labelledby="dc-h-hist">
      <h3 id="dc-h-hist">Masuk dan keluar per hari</h3>
      ${chartHtml(r.series)}
    </section>`;
}

function odcCard(odc) {
  const state = odc.feederCut
    ? ['Feeder putus', 'bad']
    : odc.status === 'building'
      ? ['Dibangun', 'warn']
      : odc.fed
        ? ['Feeder aktif', 'ok']
        : ['Belum ada feeder', 'bad'];
  const odps = odc.odps.length
    ? odc.odps
        .map(
          (p) =>
            `<button class="dc-odp-chip" type="button" data-dc-go="node:${esc(p.id)}" data-alarm="${p.alarm}" data-fed="${p.fed}" title="${esc(p.id)} · ${p.used}/${p.ports} port${p.alarm ? ' · ALARM' : ''}">${esc(p.id)}<small>${p.used}/${p.ports}</small></button>`,
        )
        .join('')
    : '<span class="dc-faint">Belum ada tiang ODP</span>';
  const upstream = odc.upstream ?? 'POP';
  const cut = odc.feederCut
    ? `<p class="dc-note" data-tone="bad">Feeder ${esc(upstream)} → ${esc(odc.id)} putus · ${odc.feederCut.houses} pelanggan padam. ${go(`ticket:${odc.feederCut.id}`, 'Buka alarm')}</p>`
    : '';
  return `<article class="dc-odc" data-live="${odc.live}">
    <header><h4>${esc(odc.id)}</h4><span class="dc-pill" data-tone="${state[1]}">${state[0]}</span>${go(`node:${odc.id}`, 'Lihat di peta')}</header>
    ${cut}
    <dl class="dc-facts dc-facts-tight">
      <div><dt>Hulu</dt><dd>${esc(upstream)}${odc.tap ? ' · sadap' : ''}</dd></div>
      <div><dt>Feeder</dt><dd>${odc.feederMeters ? `${odc.feederMeters} m ${esc(odc.feederMode ?? '')}` : '—'}</dd></div>
      <div><dt>Cabang</dt><dd>${odc.branches}</dd></div>
      <div><dt>Core terpakai</dt><dd>${odc.coresUsed}/${odc.cores}</dd></div>
      <div><dt>Core mengalir</dt><dd>${odc.carried}</dd></div>
      <div><dt>Modul splitter</dt><dd>${odc.modules}/${odc.maxModules}</dd></div>
      <div><dt>Output</dt><dd>${odc.outputsUsed}/${odc.outputs}</dd></div>
      <div><dt>Pelanggan</dt><dd>${odc.customers}</dd></div>
    </dl>
    <div class="dc-odps">${odps}</div>
  </article>`;
}

export function monitorHtml(snap) {
  const m = snap.monitor;
  const slots = m.pon.slots
    .map((s) => `<li data-used="${Boolean(s.odcId)}" title="PON ${s.slot}${s.odcId ? ` · ${esc(s.odcId)}` : ' · kosong'}"><b>${s.slot}</b><small>${s.odcId ? esc(s.odcId) : '—'}</small></li>`)
    .join('');
  const alarms = m.alarms.length
    ? `<ul class="dc-attn">${m.alarms
        .map(
          (a) =>
            `<li data-tone="warn"><span><b>${esc(a.feeder ? `${a.odcId} FEEDER` : a.odpId)}</b> ${
              a.feeder ? `putus · ${a.houses} pelanggan padam` : a.symptom === 'los' ? 'link putus' : 'latensi tinggi'
            } · sisa ${countdown(a.left)}</span>${go(`ticket:${a.id}`, 'Buka alarm')}</li>`,
        )
        .join('')}</ul>`
    : '<p class="dc-empty">Tidak ada alarm NOC.</p>';
  const signalRows = (m.signal ?? []).length
    ? `<table class="dc-table dc-signal">
        <thead><tr><th scope="col">ODP</th><th scope="col">ODC</th><th scope="col">Rx</th><th scope="col">Panjang</th><th scope="col">Pelanggan</th><th scope="col">Status</th></tr></thead>
        <tbody>${m.signal
          .map(
            (s) =>
              `<tr data-tier="${s.tier}"><td><button class="dc-go" type="button" data-dc-go="node:${esc(s.odpId)}">${esc(s.odpId)}</button></td><td>${esc(s.odcId ?? '—')}</td><td>${s.rx != null ? `${s.rx.toFixed(1)} dBm` : '—'}</td><td>${s.meters} m</td><td>${s.customers}</td><td>${esc(TIER_LABEL[s.tier] ?? s.tier)}</td></tr>`,
          )
          .join('')}</tbody>
      </table>`
    : '<p class="dc-empty">Belum ada ODP terpasang untuk diukur.</p>';
  const threats = m.threats.length
    ? `<ul class="dc-attn">${m.threats
        .map((t) => `<li data-tone="bad"><span><b>${esc(t.label)}</b> · sisa ${countdown(t.left)}</span>${go(`ticket:${t.id}`, 'Tangani')}</li>`)
        .join('')}</ul>`
    : '<p class="dc-empty">Tidak ada insiden keamanan.</p>';
  const nav = [`<button class="dc-go" type="button" data-dc-go="node:POP">Data center</button>`]
    .concat(m.odcs.map((o) => `<button class="dc-go" type="button" data-dc-go="node:${esc(o.id)}">${esc(o.id)}</button>`))
    .join('');
  return `
    <div class="dc-status-line" data-level="${m.level}">
      <span class="dc-dot"></span><b>${LEVEL_LABEL[m.level]}</b>
      <span>${m.level === 'normal' ? 'Semua sistem berjalan.' : m.level === 'waspada' ? `${m.alarms.length} alarm aktif di lapangan.` : 'Insiden keamanan sedang berlangsung.'}</span>
    </div>
    <div class="dc-cols">
      <section class="dc-panel" aria-labelledby="dc-h-pon">
        <h3 id="dc-h-pon">Port PON OLT <small>${m.pon.used}/${m.pon.total}</small></h3>
        <ol class="dc-pon">${slots}</ol>
        <p class="dc-note">Satu modul splitter 1:4 di ODC memakai satu port PON.</p>
      </section>
      <section class="dc-panel" aria-labelledby="dc-h-sys">
        <h3 id="dc-h-sys">Sistem</h3>
        ${gauge('Uplink', `${(m.uplink.mbps / 1000).toFixed(2)} / ${m.uplink.capacity / 1000} Gbps`, m.uplink.mbps, m.uplink.capacity, m.uplink.pct > 80 ? 'warn' : '')}
        ${gauge('Beban jaringan', `${Math.round(m.load * 100)}%`, m.load, 1, m.load > 0.8 ? 'warn' : '')}
        <dl class="dc-facts dc-facts-tight">
          <div><dt>Listrik</dt><dd data-tone="${m.power.source === 'PLN' ? 'ok' : 'warn'}">${m.power.source}</dd></div>
          <div><dt>Daya</dt><dd>${m.power.kw} kW</dd></div>
          <div><dt>Suhu ruang</dt><dd data-tone="${m.power.hot ? 'warn' : 'ok'}">${m.power.tempC} °C</dd></div>
          <div><dt>Cuaca</dt><dd>${esc(m.weather.name)}</dd></div>
        </dl>
      </section>
    </div>
    <div class="dc-cols">
      <section class="dc-panel" aria-labelledby="dc-h-alarm"><h3 id="dc-h-alarm">Alarm NOC</h3>${alarms}</section>
      <section class="dc-panel" aria-labelledby="dc-h-sec"><h3 id="dc-h-sec">Keamanan (SOC)</h3>${threats}</section>
    </div>
    <section class="dc-panel" aria-labelledby="dc-h-nav">
      <h3 id="dc-h-nav">Navigasi jaringan</h3>
      <div class="dc-navrow">${nav}</div>
      ${m.odcs.length ? `<div class="dc-odcs">${m.odcs.map(odcCard).join('')}</div>` : '<p class="dc-empty">Belum ada ODC. Bangun ODC pertama dari data center ini.</p>'}
    </section>
    <section class="dc-panel" aria-labelledby="dc-h-sig">
      <h3 id="dc-h-sig">Kualitas sinyal <small>redaman rencana</small></h3>
      ${signalRows}
    </section>`;
}

const stars = (level) => '★'.repeat(level) + '☆'.repeat(3 - level);
const SKILL_ICON = { lapangan: 'pole', noc: 'monitor', security: 'warning', engineer: 'terminal', humas: 'marketing' };

function memberCard(m, snap) {
  const status = m.busy ? `Bertugas · ${esc(m.busy.label ?? m.busy.kind)}` : 'Siap kerja';
  const pay = m.free
    ? '<span class="dc-pill" data-tone="ok">Termasuk opex</span>'
    : m.paidDay != null && m.accrued === 0
      ? `<span class="dc-pill" data-tone="ok">Sudah digaji hari ${m.paidDay}</span>`
      : m.accrued === 0
        ? '<span class="dc-pill" data-tone="ok">Baru masuk</span>'
        : `<span class="dc-pill" data-tone="warn">Terutang ${rupiah(m.accrued)}</span>`;
  const fire = `<button class="btn btn-ghost crew-act" type="button" data-dc-act="fire:${esc(m.id)}"${m.busy ? ' disabled' : ''}>Berhentikan</button>`;
  return `<article class="crew-card" data-busy="${Boolean(m.busy)}" data-skill="${m.skill}">
    <span class="crew-avatar" aria-hidden="true"><b>${esc(m.name.slice(0, 1))}</b><i>${icon(SKILL_ICON[m.skill], { size: 12 })}</i></span>
    <div class="crew-main">
      <strong>${esc(m.name)}</strong>
      <span class="crew-skill">${esc(m.skillLabel)} <span class="crew-level" role="img" aria-label="Level ${m.level}">${stars(m.level)}</span></span>
      <span class="crew-status">${status}</span>
      ${m.busy ? `<span class="crew-progress" role="progressbar" aria-valuenow="${Math.round(m.busy.ratio * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${(m.busy.ratio * 100).toFixed(0)}%"></i></span>` : ''}
      <div class="crew-pay">${pay}<small>${m.free ? 'awal' : `${rupiahShort(m.salary)}/bulan`}</small></div>
    </div>
    ${m.free && snap.crew.members.length <= 1 ? '' : fire}
  </article>`;
}

function candidateCard(c) {
  const hire = `<button class="btn btn-primary crew-act" type="button" data-dc-act="hire:${esc(c.id)}"${c.affordable ? '' : ' disabled'}>Rekrut</button>`;
  return `<article class="crew-card crew-cand" data-skill="${c.skill}">
    <span class="crew-avatar" aria-hidden="true"><b>${esc(c.name.slice(0, 1))}</b><i>${SKILL_ICON[c.skill]}</i></span>
    <div class="crew-main">
      <strong>${esc(c.name)}</strong>
      <span class="crew-skill">${esc(c.skillLabel)} <span class="crew-level" role="img" aria-label="Level ${c.level}">${stars(c.level)}</span></span>
      <div class="crew-pay"><span class="dc-pill" data-tone="${c.tight ? 'warn' : 'ok'}">${rupiahShort(c.salary)}/bulan</span>
        <small>${c.affordable ? (c.tight ? 'Kas pas-pasan' : 'Kas cukup') : 'Kas kurang'}</small></div>
    </div>
    ${hire}
  </article>`;
}

export function crewHtml(snap) {
  const c = snap.crew;
  const level = (skill) => c.members.filter((m) => m.skill === skill).length;
  const missing = ['lapangan', 'noc', 'security', 'engineer', 'humas'].filter((k) => level(k) === 0);
  const note = missing.length
    ? `Belum ada kru ${missing.map((k) => ({ lapangan: 'Lapangan', noc: 'Teknisi NOC', security: 'Security', engineer: 'Network Engineer', humas: 'Humas' })[k]).join(', ')}: pekerjaan itu tetap jalan tapi lebih lambat.`
    : 'Semua bidang punya kru.';
  return `
    <div class="dc-kpis">
      ${kpi('Kru', String(c.members.length), `${c.members.filter((m) => m.busy).length} sedang bertugas`)}
      ${kpi('Gaji harian', rupiahShort(c.dailyCost), 'hanya kru rekrutan')}
      ${kpi('Gajian berikutnya', `Hari ${c.nextPayday}`, c.daysToPayday <= 1 ? 'hari ini' : `${c.daysToPayday} hari lagi`)}
    </div>
    <p class="dc-note">${note}</p>
    <section class="dc-panel" aria-labelledby="dc-h-crew">
      <h3 id="dc-h-crew">Kru perusahaan</h3>
      <div class="crew-grid">${c.members.map((m) => memberCard(m, snap)).join('') || '<p class="dc-empty">Belum ada kru.</p>'}</div>
    </section>
    <section class="dc-panel" aria-labelledby="dc-h-cand">
      <h3 id="dc-h-cand">Kandidat <small>diperbarui tiap gajian</small></h3>
      <div class="crew-grid">${c.candidates.map(candidateCard).join('') || '<p class="dc-empty">Belum ada kandidat. Tunggu gajian berikutnya.</p>'}</div>
      <p class="dc-note">Rekrut butuh kas minimal satu gaji bulanan. Gaji dihitung sejak hari masuk dan dibayar penuh saat gajian.</p>
    </section>`;
}

export function marketingHtml(snap) {
  const mk = snap.marketing;
  if (!mk) return '<p class="dc-empty">Data pemasaran belum tersedia.</p>';
  const pct = Math.round(mk.awareness);
  const active = mk.active
    ? `<div class="dc-panel"><h3 id="dc-h-active">Pemicu berjalan</h3>
        <p class="dc-note">${esc(mk.active.label)} · kluster ${esc(mk.active.clusterId)} · sisa ${Math.ceil(mk.active.remaining)} detik</p>
        <div class="dc-bar" data-tone="ok"><i style="width:${Math.round(mk.active.progress * 100)}%"></i></div></div>`
    : '';
  const clusters = mk.clusters
    .map(
      (c) => `<div class="dc-cluster">
        <span><b>${esc(c.label)}</b> · ${c.count} rumah tercover · ${c.freePorts} port bebas</span>
        <span class="dc-cluster-acts">
          <button type="button" class="dc-go" data-dc-act="peta:${esc(c.id)}">Lihat di peta</button>
          ${mk.levels
            .map(
              (l) => `<button type="button" class="dc-go" data-dc-act="pemicu:${esc(c.id)}:${esc(l.id)}"
                ${l.affordable && !mk.active ? '' : 'disabled'} title="${esc(l.detail)}">${esc(l.label)} · ${l.duration}s</button>`,
            )
            .join(' ')}
        </span>
      </div>`,
    )
    .join('');
  const humas = mk.humas.length
    ? mk.humas.map((m) => `${esc(m.name)} (level ${m.level})`).join(', ')
    : 'Belum ada kru Humas: pemicu tetap bisa jalan, tapi lebih lambat.';
  return `
    <div class="dc-kpis">
      ${kpi('Kesadaran merek', `${pct}%`, 'makin tinggi, makin cepat')}
      ${kpi('Pasang lebih cepat', `${Math.round((1 - mk.effect.durationMul) * 100)}%`, 'karena kesadaran merek')}
      ${kpi('Kluster siap', String(mk.clusters.length), 'ODP dengan feeder')}
    </div>
    ${active}
    <section class="dc-panel" aria-labelledby="dc-h-pemicu">
      <h3 id="dc-h-pemicu">Pemicu permintaan wilayah</h3>
      ${clusters || '<p class="dc-empty">Belum ada kluster tercover. Bangun ODC, tarik feeder, lalu ODP-nya otomatis jadi kluster.</p>'}
    </section>
    <section class="dc-panel" aria-labelledby="dc-h-humas">
      <h3 id="dc-h-humas">Tim Humas</h3>
      <p class="dc-note">${humas}</p>
    </section>`;
}

export function financeHtml(snap) {
  const c = snap.crew;
  const slips = c.members
    .map((m) => {
      const state = m.free
        ? 'Termasuk opex'
        : m.paidDay != null && m.accrued === 0
          ? `Sudah digaji hari ${m.paidDay}`
          : m.accrued === 0
            ? 'Baru masuk'
            : `Terutang ${rupiah(m.accrued)}`;
      return `<tr><th scope="row">${esc(m.name)}</th><td>${esc(m.skillLabel)} ${stars(m.level)}</td><td>${m.free ? '—' : rupiahShort(m.salary)}</td><td>${esc(state)}</td></tr>`;
    })
    .join('');
  const ledger = c.ledger.length
    ? c.ledger
        .map(
          (r) =>
            `<tr><th scope="row">Hari ${r.day}</th><td>${r.kind === 'gaji' ? 'Gajian' : 'Berhenti'}</td><td>${rupiah(r.total)}</td><td>${esc(r.lines.map((l) => l.name).join(', '))}</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="4" class="dc-empty">Belum ada gajian. Kru awal tidak digaji; gaji muncul setelah ada rekrutan.</td></tr>';
  return `
    <div class="dc-kpis">
      ${kpi('Gaji terutang', rupiahShort(c.owed), c.owed ? `dibayar hari ${c.nextPayday}` : 'tidak ada', c.owed ? 'warn' : 'ok')}
      ${kpi('Gajian berikutnya', `Hari ${c.nextPayday}`, c.daysToPayday <= 1 ? 'hari ini' : `${c.daysToPayday} hari lagi`)}
      ${kpi('Gaji harian', rupiahShort(c.dailyCost), `1 bulan = ${c.monthDays} hari game`)}
      ${kpi('Total gaji dibayar', rupiahShort(c.paidTotal), c.lastPayday ? `terakhir hari ${c.lastPayday}` : 'belum ada')}
    </div>
    <div class="dc-cols">
      <section class="dc-panel" aria-labelledby="dc-h-slip">
        <h3 id="dc-h-slip">Slip gaji</h3>
        <table class="dc-table">
          <thead><tr><th scope="col">Pegawai</th><th scope="col">Bidang</th><th scope="col">Gaji</th><th scope="col">Status</th></tr></thead>
          <tbody>${slips}</tbody>
        </table>
      </section>
      <section class="dc-panel" aria-labelledby="dc-h-ledger">
        <h3 id="dc-h-ledger">Riwayat gajian</h3>
        <table class="dc-table">
          <thead><tr><th scope="col">Hari</th><th scope="col">Jenis</th><th scope="col">Total</th><th scope="col">Pegawai</th></tr></thead>
          <tbody>${ledger}</tbody>
        </table>
      </section>
    </div>`;
}

const BUILDERS = {
  dashboard: dashboardHtml,
  pelanggan: customersHtml,
  pemasukan: revenueHtml,
  monitoring: monitorHtml,
  tim: crewHtml,
  pemasaran: marketingHtml,
  keuangan: financeHtml,
};

export function tabHtml(snap, tab, view = {}) {
  return (BUILDERS[tab] ?? dashboardHtml)(snap, view);
}

export function chipsHtml(snap) {
  const m = snap.monitor;
  return `
    <span class="dc-chip-info" data-level="${m.level}"><i class="dc-dot"></i>${LEVEL_LABEL[m.level]}</span>
    <span class="dc-chip-info">Hari ${snap.day}${snap.days ? `/${snap.days}` : ''}</span>
    <span class="dc-chip-info">${esc(snap.clock)}</span>`;
}

// ------------------------------------------------------------------ modal

/**
 * @param {{root?: HTMLElement, getGame: () => any, onGo?: (kind:'node'|'ticket', id:string) => void,
 *   onClose?: () => void, onAction?: (kind:string, id:string) => void}} deps
 */
export function createDataCenter({ root = document.getElementById('app'), getGame, onGo, onClose, onAction } = {}) {
  const modal = document.createElement('div');
  modal.className = 'dc-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="dc-card" role="dialog" aria-modal="true" aria-labelledby="dc-title" tabindex="-1">
      <header class="dc-head">
        <div class="dc-titlebox">
          <span class="dc-kicker">Data center · POP</span>
          <h2 id="dc-title">Ruang kendali Kebayoran Baru</h2>
        </div>
        <div class="dc-chips-info" data-dc-chips></div>
        <button class="dc-x" type="button" data-dc-close aria-label="Keluar dari data center">${icon('close', { size: 16 })}</button>
      </header>
      <nav class="dc-nav" role="tablist" aria-label="Isi data center">
        ${TABS.map((t) => `<button class="dc-tab" type="button" role="tab" id="dc-tab-${t.id}" aria-controls="dc-body" data-dc-tab="${t.id}" aria-hidden="false">${icon(t.icon, { size: 15 })}${t.label}</button>`).join('')}
      </nav>
      <div class="dc-body" id="dc-body" role="tabpanel" tabindex="0" data-dc-body></div>
      <footer class="dc-foot">
        <span>Simulasi dijeda selama kamu berada di dalam.</span>
        <button class="btn btn-primary" type="button" data-dc-close>Keluar <kbd>Esc</kbd></button>
      </footer>
    </div>`;
  root.appendChild(modal);

  const card = modal.querySelector('.dc-card');
  const body = modal.querySelector('[data-dc-body]');
  const chips = modal.querySelector('[data-dc-chips]');
  const tabs = [...modal.querySelectorAll('[data-dc-tab]')];
  const state = { tab: 'dashboard', filter: 'semua', query: '' };
  let snap = null;
  let returnFocus = null;

  function render() {
    snap = dcSnapshot(getGame());
    card.dataset.level = snap.monitor.level;
    chips.innerHTML = chipsHtml(snap);
    for (const t of tabs) {
      const on = t.dataset.dcTab === state.tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    }
    body.setAttribute('aria-labelledby', `dc-tab-${state.tab}`);
    body.innerHTML = tabHtml(snap, state.tab, state);
    body.scrollTop = 0;
  }

  function renderRows() {
    const rows = filterCustomers(snap.customers.rows, state.filter, state.query);
    const list = body.querySelector('[data-dc-rows]');
    if (list) list.innerHTML = customerRowsHtml(rows);
    const count = body.querySelector('[data-dc-count]');
    if (count) count.textContent = `${rows.length} dari ${snap.customers.total} pelanggan`;
    for (const b of body.querySelectorAll('[data-dc-filter]')) b.setAttribute('aria-checked', String(b.dataset.dcFilter === state.filter));
  }

  function setTab(tab) {
    if (!BUILDERS[tab]) return;
    state.tab = tab;
    render();
  }

  function open({ tab = 'dashboard' } = {}) {
    if (!getGame()) return;
    if (modal.hidden) returnFocus = document.activeElement;
    state.tab = BUILDERS[tab] ? tab : 'dashboard';
    state.filter = 'semua';
    state.query = '';
    render();
    modal.hidden = false;
    requestAnimationFrame(() => (modal.querySelector('.dc-tab[aria-selected="true"]') ?? card).focus());
  }

  function close({ silent = false } = {}) {
    if (modal.hidden) return;
    modal.hidden = true;
    const back = returnFocus;
    returnFocus = null;
    if (back?.isConnected && typeof back.focus === 'function') back.focus();
    if (!silent) onClose?.();
  }

  modal.addEventListener('click', (event) => {
    const t = event.target;
    if (t === modal || t.closest('[data-dc-close]')) {
      close();
      return;
    }
    const tab = t.closest('[data-dc-tab]');
    if (tab) {
      setTab(tab.dataset.dcTab);
      tab.focus();
      return;
    }
    const act = t.closest('[data-dc-act]');
    if (act) {
      const [kind, ...rest] = act.dataset.dcAct.split(':');
      onAction?.(kind, rest.join(':'));
      const top = body.scrollTop;
      render();
      body.scrollTop = top; // daftar tidak lompat ke atas setelah rekrut/berhentikan
      return;
    }
    const filter = t.closest('[data-dc-filter]');
    if (filter) {
      state.filter = filter.dataset.dcFilter;
      renderRows();
      return;
    }
    const target = t.closest('[data-dc-go]');
    if (!target) return;
    const [kind, ...rest] = target.dataset.dcGo.split(':');
    const id = rest.join(':');
    if (kind === 'tab') setTab(id);
    else {
      close({ silent: true });
      onGo?.(kind, id);
    }
  });

  modal.addEventListener('input', (event) => {
    if (!event.target.matches('[data-dc-search]')) return;
    state.query = event.target.value;
    renderRows();
  });

  modal.addEventListener('keydown', (event) => {
    if (modal.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    const current = tabs.findIndex((t) => t === document.activeElement);
    if (current >= 0 && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      event.preventDefault();
      const next = tabs[(current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      setTab(next.dataset.dcTab);
      next.focus();
      return;
    }
    if (event.key === 'Tab') {
      // Fokus tidak keluar dari modal.
      const list = [...card.querySelectorAll('button:not([disabled]), input, [tabindex="0"]')].filter((el) => el.offsetParent !== null);
      if (!list.length) return;
      const first = list[0];
      const last = list.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  return { open, close, setTab, isOpen: () => !modal.hidden, refresh: () => !modal.hidden && render() };
}
