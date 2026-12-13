/**
 * Penyetelan kualitas sinyal: cetak sebaran Rx dan tingkat untuk ODC berantai
 * 1–4 (feeder 120 m per ODC) di tiga cuaca, plus drop 60 m.
 * Jalankan: node scripts/tune-signal.mjs
 */
import { signalBreakdown, TIER_LABEL, SERVICE_REBATE } from '../src/state/signal.js';

const WEATHERS = ['cerah', 'hujan', 'badai'];
const MODES = ['udara', 'galian'];
const FEEDER_M = 120;
const DIST_M = 220;
const DROP_M = 60;

const rows = [];
for (const chain of [1, 2, 3, 4, 5]) {
  for (const mode of MODES) {
    for (const weather of WEATHERS) {
      const t = signalBreakdown({
        feederKm: (chain * FEEDER_M) / 1000,
        distKm: DIST_M / 1000,
        dropKm: DROP_M / 1000,
        atticKm: 0,
        taps: Math.max(0, chain - 1),
        mode,
        weather,
      });
      rows.push({ chain, mode, weather, design: t.design, effective: t.effective, tier: t.tier });
    }
  }
}

const head = ['rantai', 'mode', 'cuaca', 'Rx rencana', 'Rx aktual', 'tingkat', 'potongan'];
const width = [6, 8, 7, 11, 10, 9, 9];
const pad = (v, i) => String(v).padEnd(width[i]);
console.log(head.map(pad).join(' '));
for (const r of rows) {
  console.log(
    [
      `${r.chain} ODC`,
      r.mode,
      r.weather,
      `${r.design.toFixed(1)} dBm`,
      `${r.effective.toFixed(1)} dBm`,
      TIER_LABEL[r.tier] ?? r.tier,
      `${Math.round((SERVICE_REBATE[r.tier] ?? 0) * 100)}%`,
    ]
      .map(pad)
      .join(' '),
  );
}

const byTier = {};
for (const r of rows) byTier[r.tier] = (byTier[r.tier] ?? 0) + 1;
console.log('\nRingkasan tingkat:', byTier);
const worst = rows.reduce((a, b) => (b.effective < a.effective ? b : a));
console.log(`Terburuk: ${worst.chain} ODC ${worst.mode} ${worst.weather} → ${worst.effective.toFixed(1)} dBm (${TIER_LABEL[worst.tier]})`);
