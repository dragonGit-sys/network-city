/**
 * Sesi Lab Splice: state machine murni (tanpa DOM/Three) untuk 8 tahap fusion splicing dan
 * kasus gangguan. Dunia 3D, HUD, dan input hanya memanggil `interact` / `tick` dan membaca
 * `state`; semua aturannya ada di sini sehingga bisa dites.
 *
 * Aturan (mengikuti lab di fo-website):
 * - Tahap 1 selesai seketika saat kabel diambil di rak.
 * - Tahap 2-5: E di stasiunnya pertama kali MENGAMBIL alat, E berikutnya mulai BEKERJA.
 * - Tahap 6-8 tidak punya alat; E langsung bekerja.
 * - E di stasiun yang salah menambah satu kesalahan dan tidak memajukan tahap.
 * - Kasus lapangan berurutan: ukur dengan OPM (diagnosa) → splice ulang → ukur lagi.
 * - Latihan tidak memberi uang.
 *
 * Skor kualitas adalah rancangan game ini (bukan angka dari alat nyata): nol kesalahan =
 * sempurna, 1-2 = baik, lebih = cukup; redaman sambungan naik tipis per kesalahan.
 */
import { SPLICE_STEPS, STEP_COUNT, STEP_STATIONS, STATION_NAMES, TOOL_NAMES, caseById } from './fiberlab.js';

export const OPM_STATION = 'opm';
export const BOARD_STATION = 'board';
/** Waktu satu langkah simulasi dibatasi supaya tab yang tertidur tidak melompati kerja. */
export const MAX_STEP_DT = 0.25;

export const QUALITY_LABEL = { sempurna: 'Sempurna', baik: 'Baik', cukup: 'Cukup' };

const round = (n, digits) => {
  const k = 10 ** digits;
  return Math.round(n * k) / k;
};

/** Nilai satu kali splicing dari jumlah kesalahan dan durasinya. */
export function scoreRun(errors, seconds) {
  const e = Math.max(0, Math.trunc(errors) || 0);
  const quality = e === 0 ? 'sempurna' : e <= 2 ? 'baik' : 'cukup';
  return {
    errors: e,
    seconds: round(Math.max(0, seconds || 0), 1),
    quality,
    lossDb: round(Math.min(0.15, 0.02 + e * 0.015), 3),
  };
}

/** Tambahkan hasil sesi ke `game.stats` (bidang biasa; aman untuk simpanan lama). */
export function recordLabResult(stats, result) {
  if (!stats || !result) return stats;
  stats.labSessions = (stats.labSessions ?? 0) + 1;
  if (result.quality === 'sempurna') stats.labPerfect = (stats.labPerfect ?? 0) + 1;
  const best = stats.labBestSeconds;
  if (!best || result.seconds < best) stats.labBestSeconds = round(result.seconds, 1);
  return stats;
}

function fresh(caseId = null) {
  return {
    stepIdx: 0,
    done: Array(STEP_COUNT).fill(false),
    hasCable: false,
    held: null,
    working: null, // { stepIdx, elapsed, dur }
    errors: 0,
    elapsed: 0,
    started: false,
    complete: false,
    caseId,
    // bebas | diagnose | repair | verify | selesai
    phase: caseId ? 'diagnose' : 'bebas',
    reading: null,
    result: null,
  };
}

export function createLabSession() {
  let st = fresh();

  const has = (tool) => (tool === 'kabel' ? st.hasCable : st.held === tool);

  function finishStep(events) {
    const idx = st.working.stepIdx;
    st.done[idx] = true;
    st.stepIdx = idx + 1;
    st.working = null;
    events.push({ type: 'step', no: idx + 1, title: SPLICE_STEPS[idx].title });
    if (st.stepIdx >= STEP_COUNT) {
      st.complete = true;
      st.held = null;
      st.hasCable = false;
      st.result = scoreRun(st.errors, st.elapsed);
      st.phase = st.caseId ? 'verify' : 'selesai';
      events.push({ type: 'complete', result: { ...st.result } });
    }
  }

  return {
    /** Salinan keadaan yang aman dibaca UI. */
    get state() {
      const step = st.stepIdx < STEP_COUNT ? SPLICE_STEPS[st.stepIdx] : null;
      return {
        ...st,
        done: [...st.done],
        working: st.working ? { ...st.working } : null,
        result: st.result ? { ...st.result } : null,
        step,
        progress: st.working ? Math.min(1, st.working.elapsed / st.working.dur) : 0,
        target: this.target(),
        case: st.caseId ? caseById(st.caseId) : null,
      };
    },

    /** Mulai ulang (kasus yang sama). */
    reset() {
      st = fresh(st.caseId);
    },

    /** Pilih kasus latihan; null bila sedang bekerja atau id tidak dikenal. */
    selectCase(id) {
      if (st.working) return null;
      const c = caseById(id);
      if (!c) return null;
      st = fresh(c.id);
      return c;
    },

    /** Kembali ke latihan bebas (tanpa kasus). */
    clearCase() {
      if (st.working) return false;
      st = fresh(null);
      return true;
    },

    /** Stasiun tujuan berikutnya (penanda di lantai), atau null bila selesai. */
    target() {
      if (st.phase === 'diagnose' || st.phase === 'verify') return OPM_STATION;
      if (st.phase === 'selesai' || st.complete) return null;
      return STEP_STATIONS[st.stepIdx] ?? null;
    },

    /** Teks tombol E di stasiun ini. null bila tidak ada yang bisa dilakukan. */
    prompt(station) {
      if (st.working) return null;
      if (station === BOARD_STATION) return { label: 'Pilih kasus latihan', enabled: true };
      if (station === OPM_STATION) {
        if (st.phase === 'diagnose') return { label: 'Ukur dengan OPM (diagnosa)', enabled: true };
        if (st.phase === 'verify') return { label: 'Ukur lagi untuk verifikasi', enabled: true };
        return { label: `${STATION_NAMES.opm}: ${st.phase === 'repair' ? 'perbaiki dulu' : 'pilih kasus dulu'}`, enabled: false };
      }
      if (!STEP_STATIONS.includes(station)) return null;
      if (st.phase === 'diagnose') return { label: 'Diagnosa dulu di meja OPM', enabled: false };
      if (st.complete) return { label: 'Tahap selesai', enabled: false };
      const step = SPLICE_STEPS[st.stepIdx];
      if (station !== step.station) return { label: `${STATION_NAMES[station]}: bukan langkah ini`, enabled: true };
      if (step.takeTool && !has(step.takeTool)) {
        return { label: step.takeTool === 'kabel' ? step.action : `Ambil ${TOOL_NAMES[step.takeTool].toLowerCase()}`, enabled: true };
      }
      return { label: step.action, enabled: true };
    },

    /**
     * Tekan E di sebuah stasiun.
     * @returns {{ok:boolean, type?:string, reason?:string, [k:string]:any}}
     */
    interact(station) {
      if (st.working) return { ok: false, reason: 'busy' };
      if (station === BOARD_STATION) return { ok: true, type: 'board' };

      if (station === OPM_STATION) {
        const c = st.caseId ? caseById(st.caseId) : null;
        if (!c) return { ok: false, reason: 'no-case' };
        if (st.phase === 'diagnose') {
          st.phase = 'repair';
          st.reading = c.badReading;
          return { ok: true, type: 'measure', reading: c.badReading, hint: c.diagnoseHint };
        }
        if (st.phase === 'verify') {
          st.phase = 'selesai';
          st.reading = c.goodReading;
          if (st.result) st.result.verified = true;
          return { ok: true, type: 'verify', reading: c.goodReading, result: st.result ? { ...st.result } : null };
        }
        return { ok: false, reason: st.phase === 'repair' ? 'repair-first' : 'nothing-to-measure' };
      }

      if (!STEP_STATIONS.includes(station)) return { ok: false, reason: 'unknown-station' };
      if (st.phase === 'diagnose') return { ok: false, reason: 'diagnose-first' };
      if (st.complete) return { ok: false, reason: 'finished' };

      const step = SPLICE_STEPS[st.stepIdx];
      st.started = true;
      if (station !== step.station) {
        st.errors += 1;
        return { ok: false, reason: 'wrong-station', expected: step.station, errors: st.errors };
      }

      if (step.takeTool && !has(step.takeTool)) {
        if (step.takeTool === 'kabel') {
          st.hasCable = true;
          st.done[st.stepIdx] = true;
          st.stepIdx += 1;
          return { ok: true, type: 'take-finish', tool: 'kabel', step: step.no };
        }
        st.held = step.takeTool;
        return { ok: true, type: 'take', tool: step.takeTool };
      }

      if (step.needTool && !has(step.needTool)) return { ok: false, reason: 'missing-tool', need: step.needTool };
      st.working = { stepIdx: st.stepIdx, elapsed: 0, dur: step.seconds };
      return { ok: true, type: 'work', step: step.no, seconds: step.seconds };
    },

    /** Majukan waktu (detik). Mengembalikan kejadian: {type:'step'|'complete'}. */
    tick(dt) {
      const events = [];
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, MAX_STEP_DT) : 0;
      if (!step) return events;
      if (st.started && !st.complete) st.elapsed += step;
      if (!st.working) return events;
      st.working.elapsed += step;
      if (st.working.elapsed >= st.working.dur) finishStep(events);
      return events;
    },
  };
}
