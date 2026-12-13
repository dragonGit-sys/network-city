import { findPath } from './pathfind.js';
import { rupiahShort } from '../util/format.js';
import { SOC_PLAYBOOK, networkStats, odcCapacity } from '../state/game.js';
import { tapOptions } from '../state/feeder-plan.js';
import { coresCarried, odpSignal } from '../state/build.js';
import { alarmNodeId } from '../state/dependency.js';

const signalText = (game, node) => {
  if (!node || node.kind !== 'odp') return '';
  const sig = odpSignal(game, node);
  if (!sig) return '';
  const loss = sig.tier === 'mati' ? 100 : sig.tier === 'kritis' ? 12 : sig.tier === 'tipis' ? 2 : 0;
  return `Rx ${sig.effective.toFixed(1)} dBm · loss ${loss}%`;
};

const HELP = [
  { text: 'Perintah tersedia:', tone: 'dim' },
  { text: '  alarms              daftar alarm NOC aktif', tone: 'dim' },
  { text: '  ping <titik>        cek jangkauan, contoh: ping ODP-03', tone: 'dim' },
  { text: '  traceroute <titik>  lacak hop dari POP', tone: 'dim' },
  { text: '  dispatch <titik>    kirim teknisi ke lokasi alarm', tone: 'dim' },
  { text: '  kabel <odc|odp> <udara|galian> [dari <odc> di tiang <id>]', tone: 'dim' },
  { text: '  sadap <odc>         daftar tiang untuk menyadap feeder', tone: 'dim' },
  { text: '  upgrade <odc> <8|16|48|96>|galian', tone: 'dim' },
  { text: '  core                kapasitas OLT, feeder, splitter', tone: 'dim' },
  { text: '  lab connect         buka lab konfigurasi RouterOS (butuh npm run lab)', tone: 'dim' },
  { text: '  status              ringkasan jaringan & kas', tone: 'dim' },
  { text: '  clear               bersihkan layar', tone: 'dim' },
];

function normalizeId(raw) {
  const value = raw.toUpperCase();
  if (value === 'POP') return 'POP';
  const odp = value.match(/^ODP-?(\d{1,2})$/);
  if (odp) return `ODP-${odp[1].padStart(2, '0')}`;
  const odc = value.match(/^ODC-?(\d{1,2})$/);
  if (odc) return `ODC-${odc[1]}`;
  if (value === 'ALL' || value === '') return null;
  return value;
}

export function runCommand(game, raw, ctx) {
  const input = raw.trim();
  const [command, ...rest] = input.split(/\s+/);
  const arg = rest[0];

  switch (command.toLowerCase()) {
    case 'help':
    case '?':
      return { lines: HELP };

    case 'clear':
      return { clear: true, lines: [] };

    case 'alarms': {
      const alarms = game.tickets.filter((t) => t.state === 'open' && (t.type === 'noc' || t.type === 'feeder'));
      if (!alarms.length) return { lines: [{ text: 'Tidak ada alarm aktif. Jaringan tenang.', tone: 'ok' }] };
      const lines = [{ text: `${alarms.length} alarm aktif:`, tone: 'warn' }];
      for (const ticket of alarms) {
        ticket.payload.diagnosed = true;
        const left = Math.max(0, Math.round(ticket.deadline - game.elapsed));
        const node = ctx.topology.nodes.get(alarmNodeId(ticket));
        const sig = signalText(game, node);
        const feeder = ticket.type === 'feeder' ? `${ticket.payload.odpIds.length} ODP` : '';
        const label = ticket.type === 'feeder' ? `${ticket.payload.odcId} FEEDER` : ticket.payload.odpId;
        lines.push({
          text: `  ${label.padEnd(13)} ${ticket.payload.symptom === 'los' ? 'LINK DOWN' : 'HIGH LATENCY'}  ${left}s  ${sig}${feeder ? ` · ${feeder}` : ''}  ${ticket.id}`,
          tone: 'warn',
        });
      }
      return { lines };
    }

    case 'ping': {
      const id = normalizeId(arg ?? '');
      if (!id) return { lines: [{ text: 'Pakai: ping ODP-03', tone: 'dim' }] };
      const node = ctx.topology.nodes.get(id);
      if (!node) return { lines: [{ text: `Titik ${id} tidak ada di topologi.`, tone: 'bad' }] };

      const ticket = game.tickets.find(
        (t) => t.state === 'open' && (t.type === 'noc' || t.type === 'feeder') && alarmNodeId(t) === id,
      );
      if (ticket) ticket.payload.diagnosed = true;
      const sig = signalText(game, node);

      if (ticket?.payload.symptom === 'los') {
        return {
          lines: [
            { text: `PING ${id} (10.20.${node.id.length}.1) 56(84) bytes of data.`, tone: 'dim' },
            { text: 'Request timeout for icmp_seq 0', tone: 'bad' },
            { text: 'Request timeout for icmp_seq 1', tone: 'bad' },
            { text: 'Request timeout for icmp_seq 2', tone: 'bad' },
            { text: `3 packets transmitted, 0 received, 100% packet loss${sig ? ` · ${sig}` : ''}`, tone: 'bad' },
            {
              text:
                ticket.type === 'feeder'
                  ? `→ Feeder ${ticket.payload.odcId} putus: ${ticket.payload.odpIds.length} ODP ikut padam.`
                  : '→ Link down. Serat putus atau SFP mati. Kirim teknisi.',
              tone: 'warn',
            },
          ],
        };
      }

      const base = ticket?.payload.symptom === 'latency' ? 320 : 4;
      const lines = [{ text: `PING ${id} (10.20.${node.id.length}.1) 56(84) bytes of data.`, tone: 'dim' }];
      const samples = [];
      for (let i = 0; i < 4; i += 1) {
        const ms = base + Math.round(Math.random() * (ticket ? 60 : 3));
        samples.push(ms);
        lines.push({ text: `64 bytes from ${id}: icmp_seq=${i} ttl=62 time=${ms} ms`, tone: ticket ? 'warn' : '' });
      }
      const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
      lines.push({
        text: ticket
          ? `4 packets transmitted, 4 received, avg ${avg} ms — di atas ambang 50 ms${sig ? ` · ${sig}` : ''}.`
          : `4 packets transmitted, 4 received, 0% packet loss${sig ? ` · ${sig}` : ''}`,
        tone: ticket ? 'warn' : 'ok',
      });
      return { lines };
    }

    case 'traceroute': {
      const id = normalizeId(arg ?? 'POP');
      const node = ctx.topology.nodes.get(id);
      if (!node) return { lines: [{ text: `Titik ${id} tidak ada.`, tone: 'bad' }] };
      if (node.kind !== 'pop' && !node.fed) {
        return {
          lines: [
            { text: `${id} belum tersambung${node.kind === 'odp' ? ' ke ODC' : ' ke data center'}.`, tone: 'bad' },
            { text: `→ Tarik kabel dulu: kabel ${id} udara|galian`, tone: 'warn' },
          ],
        };
      }
      if (node.kind === 'odp') {
        const odc = ctx.topology.nodes.get(node.odcId);
        const ticket0 = game.tickets.find(
          (t) => t.state === 'open' && (t.type === 'noc' || t.type === 'feeder') && alarmNodeId(t) === id,
        );
        if (ticket0) ticket0.payload.diagnosed = true;
        const lines = [
          { text: `traceroute ke ${id} (optik):`, tone: 'dim' },
          { text: ` 1  OLT data center   PON #${odc?.splitters ?? 1}`, tone: 'dim' },
          { text: ` 2  ${odc?.id ?? 'ODC'} splitter 1:4   ${odc?.feeder?.meters ?? 0} m feeder`, tone: 'dim' },
        ];
        if (ticket0?.payload.symptom === 'los') {
          lines.push({ text: ` 3  * * *  ${id} tidak menjawab (core #${node.distCore})`, tone: 'bad' });
          lines.push({ text: '→ Putus di kabel distribusi. Jalankan dispatch untuk kirim teknisi.', tone: 'warn' });
        } else {
          lines.push({ text: ` 3  ${id} splitter 1:8   ${node.backbone?.meters ?? 0} m distribusi · core #${node.distCore}`, tone: ticket0 ? 'warn' : 'ok' });
        }
        return { lines };
      }
      if (node.kind === 'odc') {
        const cut = game.tickets.find((t) => t.state === 'open' && t.type === 'feeder' && t.payload.odcId === id);
        if (cut) cut.payload.diagnosed = true;
        return {
          lines: [
            { text: `traceroute ke ${id} (feeder):`, tone: 'dim' },
            { text: ' 1  OLT data center', tone: 'dim' },
            cut
              ? { text: ` 2  * * *  ${id} tidak menjawab (feeder ${node.feeder?.from ?? 'POP'} putus)`, tone: 'bad' }
              : {
                  text: ` 2  ${id}  ${node.feeder?.meters ?? 0} m feeder · ${node.feeder?.cores ?? 0} core`,
                  tone: 'ok',
                },
            cut
              ? { text: `→ ${cut.payload.odpIds.length} ODP padam. dispatch ${id} untuk kirim teknisi.`, tone: 'warn' }
              : { text: '→ Feeder sehat; latensi normal.', tone: 'ok' },
          ],
        };
      }
      const path = findPath(game.topology.graph, game.topology.pop.nodeId, node.nodeId);
      if (!path) return { lines: [{ text: 'POP tidak menemukan rute ke titik itu.', tone: 'bad' }] };
      const ticket = game.tickets.find(
        (t) => t.state === 'open' && (t.type === 'noc' || t.type === 'feeder') && alarmNodeId(t) === id,
      );
      if (ticket) ticket.payload.diagnosed = true;
      const lines = [{ text: `traceroute ke ${id}, maksimal 30 hop:`, tone: 'dim' }];
      const steps = Math.min(5, path.length);
      for (let i = 0; i < steps; i += 1) {
        lines.push({ text: ` ${i + 1}  10.20.${i}.1   1.${i + 1} ms`, tone: 'dim' });
      }
      if (ticket?.payload.symptom === 'los') {
        lines.push({ text: ` ${steps + 1}  * * *  tujuan tidak menjawab`, tone: 'bad' });
        lines.push({ text: '→ Putus di ujung distribusi. Jalankan dispatch untuk kirim teknisi.', tone: 'warn' });
      } else {
        lines.push({ text: ` ${steps + 1}  ${id}   4.8 ms`, tone: ticket ? 'warn' : 'ok' });
      }
      return { lines };
    }

    case 'dispatch': {
      const id = normalizeId(arg ?? '');
      if (!id) return { lines: [{ text: 'Pakai: dispatch ODP-03', tone: 'dim' }] };
      const result = ctx.dispatch(id);
      if (!result.ok) return { lines: [{ text: result.reason, tone: 'bad' }] };
      return {
        lines: [
          { text: `Teknisi berangkat dari POP menuju ${id}.`, tone: 'ok' },
          {
            text: Number.isFinite(result.eta)
              ? `ETA ${Math.round(result.eta)} detik, rute ${result.hops} simpul jalan.`
              : 'Rute sedang dihitung.',
            tone: 'dim',
          },
        ],
      };
    }

    case 'kabel':
    case 'backbone': {
      const id = normalizeId(arg ?? '');
      const mode = (rest[1] ?? 'udara').toLowerCase();
      if (!id) return { lines: [{ text: 'Pakai: kabel ODC-1 udara|galian  atau  kabel ODP-03 galian', tone: 'dim' }] };
      if (mode !== 'udara' && mode !== 'galian') {
        return { lines: [{ text: 'Mode jalur: udara atau galian.', tone: 'dim' }] };
      }
      const result = ctx.buildCable(id, mode, {
        from: rest.includes('dari') ? normalizeId(rest[rest.indexOf('dari') + 1] ?? '') : null,
        tap: rest.includes('tiang') && rest.includes('dari')
          ? { poleId: (rest[rest.indexOf('tiang') + 1] ?? '').toUpperCase() }
          : null,
      });
      if (!result.ok) return { lines: [{ text: result.reason, tone: 'bad' }] };
      const w = result.work;
      return {
        lines: [
          {
            text: `${w.kind === 'feeder' ? `Feeder ${w.cores ?? 96} core` : 'Distribusi 12 core'} ${mode} ${w.meters} m dari ${w.from} → ${id} dimulai${w.trunk ? ` (sadap tiang, trunk ${w.trunk} m)` : ''}.`,
            tone: 'ok',
          },
          { text: `Biaya ${rupiahShort(w.cost)} · ${w.poleSpots.length} tiang · selesai ${Math.round(w.seconds)} detik.`, tone: 'dim' },
        ],
      };
    }

    case 'upgrade': {
      const id = normalizeId(arg ?? '');
      const what = (rest[1] ?? '').toLowerCase();
      const options = what === 'galian' ? { mode: 'galian' } : { cores: Number(what) || undefined };
      const result = ctx.upgradeFeeder?.(id, options);
      if (!result) return { lines: [{ text: 'Upgrade belum tersedia di sesi ini.', tone: 'warn' }] };
      if (!result.ok) return { lines: [{ text: result.reason, tone: 'bad' }] };
      return {
        lines: [
          { text: `Upgrade ${id}: ${result.work.cores} core, ${result.work.mode}, ${rupiahShort(result.cost)}, selesai ${Math.round(result.work.seconds)} detik.`, tone: 'ok' },
          { text: 'Rute dan tiang lama dipakai ulang; pelanggan tidak kehilangan layanan.', tone: 'dim' },
        ],
      };
    }

    case 'sadap': {      const id = normalizeId(arg ?? '');
      if (!id) return { lines: [{ text: 'Pakai: sadap ODC-1', tone: 'dim' }] };
      const options = tapOptions(game, id);
      if (!options.length) {
        return { lines: [{ text: `${id} belum punya feeder bertiang yang bisa disadap.`, tone: 'warn' }] };
      }
      return {
        lines: [
          { text: `Titik sadap feeder ${id} — tarik feeder ODC baru dari salah satunya:`, tone: 'dim' },
          ...options.map((o) => ({
            text: `  tiang ${o.poleId ?? '-'} · trunk ${o.trunk} m dari data center · x ${Math.round(o.x)} z ${Math.round(o.z)}`,
          })),
          { text: `Pakai: kabel <ODC-baru> udara dari ${id} di tiang <id tiang>`, tone: 'dim' },
        ],
      };
    }

    case 'core': {
      const s = networkStats(game);
      const lines = [
        { text: `OLT port PON ${s.pon.used}/${s.pon.total} · 1 PON = 1 core feeder = splitter 1:4 → 4 ODP × 8 = 32 rumah`, tone: 'dim' },
      ];
      for (const odc of game.topology.odcs.filter((o) => o.status === 'built')) {
        const cap = odcCapacity(odc);
        const carried = coresCarried(game, odc.id);
        const cores = odc.feeder?.cores ?? 96;
        const from = odc.feeder ? `${odc.feeder.from}${odc.feeder.tap ? ` (sadap tiang ${odc.feeder.tap.poleId})` : ''}` : '—';
        lines.push({
          text: `  ${odc.id.padEnd(6)} feeder ${odc.fed ? 'aktif' : 'BELUM'} · ${odc.feeder?.mode ?? '—'} ${odc.feeder?.meters ?? 0} m dari ${from} · core ${carried}/${cores} · splitter ${cap.modules}/${cap.maxModules}`,
          tone: odc.fed ? '' : 'warn',
        });
      }
      if (lines.length === 1) lines.push({ text: '  belum ada ODC. Buka Shop (2) › ODC lalu klik di dekat jalan.', tone: 'warn' });
      lines.push({ text: 'Naikkan core/ubah ke galian: upgrade <odc> <8|16|48|96>|galian', tone: 'dim' });
      return { lines };
    }

    case 'status': {
      const s = networkStats(game);
      const open = game.tickets.filter((t) => t.state === 'open');
      return {
        lines: [
          { text: `DC · ${s.odcsFed}/${s.odcs} ODC aktif · ${s.odpsFed}/${s.odps} tiang ODP aktif · ${s.poles} tiang · port ${s.ports.used}/${s.ports.total}`, tone: 'dim' },
          { text: `pelanggan ${game.subscribers} · kas ${rupiahShort(game.money)} · SLA ${Math.round(game.sla)}%`, tone: 'dim' },
          { text: `tiket terbuka ${open.length}`, tone: open.length ? 'warn' : 'ok' },
        ],
      };
    }

    default: {
      const play = Object.values(SOC_PLAYBOOK).find((p) => p.label.toLowerCase() === input.toLowerCase());
      if (play) return { lines: [{ text: play.intel, tone: 'dim' }] };
      return { lines: [{ text: `Perintah "${command}" tidak dikenal. Ketik help.`, tone: 'bad' }] };
    }
  }
}
