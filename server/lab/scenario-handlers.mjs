import { loadScenarios, publicScenario } from './scenarios.mjs';
import { runChecks } from './checker.mjs';

const none = (message) => ({ ok: false, code: 'no-scenario', message });

/**
 * Pasang pesan skenario ke sesi lab:
 *   scenario.list    daftar ringkas (untuk membuat tiket)
 *   scenario.start   reset lab, jalankan baseline, mulai skenario
 *   scenario.submit  jalankan pemeriksaan
 *   scenario.hint    petunjuk berikutnya
 *   scenario.status  skenario aktif
 */
export function installScenarios(session, scenarios = loadScenarios()) {
  session.on('scenario.list', async () => ({
    ok: true,
    scenarios: [...scenarios.values()].map(publicScenario),
  }));

  session.on('scenario.start', async (msg, s) => {
    // `id` adalah id amplop permintaan; skenario dikirim sebagai `scenarioId`.
    const scenario = scenarios.get(msg.scenarioId);
    if (!scenario) return { ok: false, code: 'unknown-scenario', message: `Skenario "${msg.scenarioId}" tidak ada.` };
    await s.driver.reset();
    s.driver.log?.(`start ${scenario.id}: reset selesai, ${scenario.baseline.length} perintah baseline`);
    for (const command of scenario.baseline) await s.driver.exec(command); // dipercaya, tidak lewat guard
    s.state.scenario = { id: scenario.id, hintsUsed: 0, attempts: 0, passed: false };
    return { ok: true, scenario: publicScenario(scenario) };
  });

  session.on('scenario.submit', async (msg, s) => {
    const active = s.state.scenario;
    if (!active) return none('Belum ada skenario aktif. Mulai dengan: lab start <id>');
    const scenario = scenarios.get(active.id);
    const outcome = await runChecks(s.driver, scenario.checks);
    active.attempts += 1;
    if (outcome.passed) active.passed = true;
    return {
      ok: true,
      scenarioId: active.id,
      passed: outcome.passed,
      fraction: outcome.fraction,
      results: outcome.results,
      attempts: active.attempts,
      hintsUsed: active.hintsUsed,
    };
  });

  session.on('scenario.hint', async (msg, s) => {
    const active = s.state.scenario;
    if (!active) return none('Belum ada skenario aktif.');
    const scenario = scenarios.get(active.id);
    if (active.hintsUsed >= scenario.hints.length) {
      return { ok: true, scenarioId: active.id, hint: null, hintsUsed: active.hintsUsed, hintCount: scenario.hints.length };
    }
    const hint = scenario.hints[active.hintsUsed];
    active.hintsUsed += 1;
    return { ok: true, scenarioId: active.id, hint, hintsUsed: active.hintsUsed, hintCount: scenario.hints.length };
  });

  session.on('scenario.status', async (msg, s) => {
    const active = s.state.scenario;
    return active ? { ok: true, active: { ...active } } : { ok: true, active: null };
  });

  return session;
}
