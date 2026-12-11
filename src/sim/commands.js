import { findPath } from './pathfind.js';
import { rupiahShort } from '../util/format.js';
import { SOC_PLAYBOOK, networkStats, odcCapacity } from '../state/game.js';

const HELP = [
  { text: 'Perintah tersedia:', tone: 'dim' },
  { text: '  alarms              daftar alarm NOC aktif', tone: 'dim' },
  { text: '  ping <titik>        cek jangkauan, contoh: ping ODP-03', tone: 'dim' },
  { text: '  traceroute <titik>  lacak hop dari POP', tone: 'dim' },
  { text: '  dispatch <titik>    kirim teknisi ke lokasi alarm', tone: 'dim' },
  { text: '  kabel <odc|odp> <udara|galian>  tarik feeder/distribusi', tone: 'dim' },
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
      const alarms = game.tickets.filter((t) => t.state === 'open' && t.type === 'noc');
      if (!alarms.length) return { lines: [{ text: 'Tidak ada alarm aktif. Jaringan tenang.', tone: 'ok' }] };
      const lines = [{ text: `${alarms.length} alarm aktif:`, tone: 'warn' }];
      for (const ticket of alarms) {
        ticket.payload.diagnosed = true;
        const left = Math.max(0, Math.round(ticket.deadline - game.elapsed));
        lines.push({
          text: `  ${ticket.payload.odpId.padEnd(7)} ${ticket.payload.symptom === 'los' ? 'LINK DOWN' : 'HIGH LATENCY'}  ${left}s  ${ticket.id}`,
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
        (t) => t.state === 'open' && t.type === 'noc' && t.payload.odpId === id,
      );
      if (ticket) ticket.payload.diagnosed = true;

      if (ticket?.payload.symptom === 'los') {
        return {
          lines: [
            { text: `PING ${id} (10.20.${node.id.length}.1) 56(84) bytes of data.`, tone: 'dim' },
            { text: 'Request timeout for icmp_seq 0', tone: 'bad' },
            { text: 'Request timeout for icmp_seq 1', tone: 'bad' },
            { text: 'Request timeout for icmp_seq 2', tone: 'bad' },
            { text: '3 packets transmitted, 0 received, 100% packet loss', tone: 'bad' },
            { text: '→ Link down. Serat putus atau SFP mati. Kirim teknisi.', tone: 'warn' },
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
          ? `4 packets transmitted, 4 received, avg ${avg} ms — di atas ambang 50 ms.`
          : `4 packets transmitted, 4 received, 0% packet loss`,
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
        const ticket0 = game.tickets.find((t) => t.state === 'open' && t.type === 'noc' && t.payload.odpId === id);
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
      const path = findPath(game.topology.graph, game.topology.pop.nodeId, node.nodeId);
      if (!path) return { lines: [{ text: 'POP tidak menemukan rute ke titik itu.', tone: 'bad' }] };
      const ticket = game.tickets.find(
        (t) => t.state === 'open' && t.type === 'noc' && t.payload.odpId === id,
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
      const result = ctx.buildCable(id, mode);
      if (!result.ok) return { lines: [{ text: result.reason, tone: 'bad' }] };
      const w = result.work;
      return {
        lines: [
          { text: `${w.kind === 'feeder' ? 'Feeder 96 core' : 'Distribusi 12 core'} ${mode} ${w.meters} m dari ${w.from} → ${id} dimulai.`, tone: 'ok' },
          { text: `Biaya ${rupiahShort(w.cost)} · ${w.poleSpots.length} tiang · selesai ${Math.round(w.seconds)} detik.`, tone: 'dim' },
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
        lines.push({
          text: `  ${odc.id.padEnd(6)} feeder ${odc.fed ? 'aktif' : 'BELUM'} · core ${cap.feederUsed}/${cap.feederCores} · splitter ${cap.modules}/${cap.maxModules} · output ${cap.outputsUsed}/${cap.outputs}`,
          tone: odc.fed ? '' : 'warn',
        });
      }
      if (lines.length === 1) lines.push({ text: '  belum ada ODC. Tekan 2 lalu klik di dekat jalan.', tone: 'warn' });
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
