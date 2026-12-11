/**
 * Perintah skenario di terminal: lab list | start <id> | submit | hint.
 * `hooks` memberi game kesempatan bereaksi (tiket selesai, penalti petunjuk, dll).
 */
export function formatSubmit(res) {
  const lines = [{ text: res.passed ? 'LULUS. Semua pemeriksaan terpenuhi.' : `Belum lengkap (${Math.round(res.fraction * 100)}%).`, tone: res.passed ? 'ok' : 'warn' }];
  for (const r of res.results) {
    lines.push({ text: `  ${r.ok ? '✓' : '✗'} ${r.label}`, tone: r.ok ? 'ok' : 'bad' });
    if (!r.ok && r.hint) lines.push({ text: `      ${r.hint}`, tone: 'dim' });
  }
  return lines;
}

export function installScenarioCommands(shell, client, hooks = {}) {
  const fail = (err) => [{ text: err.message, tone: 'bad' }];
  const gate = () => (shell.active ? null : [{ text: 'Mode lab belum aktif. Ketik: lab connect', tone: 'warn' }]);

  shell.commands.set('list', async () => {
    const blocked = gate();
    if (blocked) return blocked;
    try {
      const res = await client.request('scenario.list');
      return res.ok
        ? res.scenarios.map((s) => ({ text: `  ${s.id.padEnd(18)} ${'★'.repeat(s.difficulty)}  ${s.title}`, tone: '' }))
        : [{ text: res.message, tone: 'bad' }];
    } catch (err) {
      return fail(err);
    }
  });

  shell.commands.set('start', async (args) => {
    const blocked = gate();
    if (blocked) return blocked;
    const id = args[0];
    if (!id) return [{ text: 'Pakai: lab start <id>   (lihat: lab list)', tone: 'dim' }];
    try {
      const res = await client.request('scenario.start', { scenarioId: id });
      if (!res.ok) return [{ text: res.message, tone: 'bad' }];
      shell.path = [];
      hooks.onStart?.(res.scenario);
      return [
        { text: `Lab direset. Skenario: ${res.scenario.title}`, tone: 'ok' },
        { text: res.scenario.story, tone: '' },
        { text: 'Target:', tone: 'dim' },
        ...res.scenario.objectives.map((o) => ({ text: `  • ${o}`, tone: 'dim' })),
        { text: 'Selesai? Ketik: lab submit   Buntu? Ketik: lab hint', tone: 'dim' },
      ];
    } catch (err) {
      return fail(err);
    }
  });

  shell.commands.set('submit', async () => {
    const blocked = gate();
    if (blocked) return blocked;
    try {
      const res = await client.request('scenario.submit');
      if (!res.ok) return [{ text: res.message, tone: 'warn' }];
      hooks.onSubmit?.(res);
      return formatSubmit(res);
    } catch (err) {
      return fail(err);
    }
  });

  shell.commands.set('hint', async () => {
    const blocked = gate();
    if (blocked) return blocked;
    try {
      const res = await client.request('scenario.hint');
      if (!res.ok) return [{ text: res.message, tone: 'warn' }];
      if (!res.hint) return [{ text: 'Petunjuk habis.', tone: 'dim' }];
      hooks.onHint?.(res);
      return [{ text: `Petunjuk ${res.hintsUsed}/${res.hintCount}: ${res.hint}`, tone: 'warn' }];
    } catch (err) {
      return fail(err);
    }
  });

  return shell;
}
