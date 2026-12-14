import { dcSnapshot } from '../state/datacenter.js';
import { countdown } from '../util/format.js';

/**
 * Isi layar monitor di ruang server, diambil dari `dcSnapshot` (angka yang sama dengan
 * dashboard), jadi alarm di dinding NOC selalu cocok dengan state game.
 * Murni: hanya membaca `game`.
 */
const LEVEL_TONE = { normal: 'ok', waspada: 'warn', insiden: 'bad' };
const LEVEL_TEXT = { normal: 'NORMAL', waspada: 'WASPADA', insiden: 'INSIDEN' };

export function interiorScreenData(game) {
  if (!game?.topology) return {};
  const snap = dcSnapshot(game);
  const m = snap.monitor;
  const lines = [];
  lines.push({ text: `Status ${LEVEL_TEXT[m.level] ?? m.level} · ${snap.clock} · hari ${snap.day}`, tone: LEVEL_TONE[m.level] ?? 'text' });
  lines.push({ text: `Uplink ${m.uplink.mbps}/${m.uplink.capacity} Mbps (${Math.round(m.uplink.pct)}%) · PON ${m.pon.used}/${m.pon.total}`, tone: m.uplink.pct > 80 ? 'warn' : 'text' });
  lines.push({ text: `Pelanggan ${snap.customers.total} · putus ${snap.customers.offline} · lambat ${snap.customers.slow}`, tone: snap.customers.offline ? 'bad' : 'text' });
  if (!m.alarms.length && !m.threats.length) {
    lines.push({ text: 'Tidak ada alarm terbuka.', tone: 'ok' });
  }
  for (const t of m.threats.slice(0, 2)) lines.push({ text: `SOC ${t.id} ${t.label} · ${countdown(t.left)}`, tone: 'bad' });
  for (const a of m.alarms.slice(0, 4)) {
    const where = a.feeder ? `Feeder ${a.odcId}` : a.odpId;
    lines.push({ text: `${a.id} ${where} ${a.symptom === 'los' ? 'PUTUS' : 'LAMBAT'} · ${countdown(a.left)}`, tone: a.symptom === 'los' ? 'bad' : 'warn' });
  }
  const extra = m.alarms.length - 4;
  if (extra > 0) lines.push({ text: `+${extra} alarm lain`, tone: 'dim' });
  return {
    wall: { title: 'NOC · Data center', lines, tone: LEVEL_TONE[m.level] === 'ok' ? 'accent' : LEVEL_TONE[m.level] },
    pcNoc: {
      title: 'PC NOC',
      lines: [
        { text: `Alarm ${m.alarms.length} · SOC ${m.threats.length}`, tone: m.alarms.length ? 'warn' : 'ok' },
        { text: 'E: buka dashboard', tone: 'dim' },
      ],
    },
    pcLab: { title: 'PC Lab CHR', lines: [{ text: 'E: buka terminal lab', tone: 'dim' }] },
  };
}
