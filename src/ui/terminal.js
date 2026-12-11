/** Terminal pseudo-CLI: log bergulir sendiri, riwayat perintah, fokus aman. */
export function createTerminal({ onSubmit, prompt = 'noc@jw:~$' } = {}) {
  const el = document.createElement('div');
  el.className = 'term';
  el.innerHTML = `
    <div class="term-log" role="log" aria-live="polite" aria-label="Keluaran terminal"></div>
    <form class="term-form" autocomplete="off">
      <span class="term-prompt">${prompt}</span>
      <input class="term-input" type="text" spellcheck="false" autocomplete="off"
             aria-label="Perintah terminal" placeholder="help" />
    </form>
  `;

  const log = el.querySelector('.term-log');
  const form = el.querySelector('.term-form');
  const input = el.querySelector('.term-input');
  const promptEl = el.querySelector('.term-prompt');
  const history = [];
  let historyIndex = -1;
  let busy = false;

  function print(text, tone = '') {
    const line = document.createElement('span');
    line.className = 'term-line';
    if (tone) line.dataset.tone = tone;
    line.textContent = text;
    log.appendChild(line);
    log.scrollTop = log.scrollHeight;
  }

  function printLines(lines) {
    for (const line of lines ?? []) {
      if (typeof line === 'string') print(line);
      else print(line.text, line.tone);
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const value = input.value.trim();
    if (!value) return;
    print(`${promptEl.textContent} ${value}`, 'cmd');
    history.push(value);
    historyIndex = history.length;
    input.value = '';
    // onSubmit boleh sinkron (array baris) atau async (Promise), mis. perintah lab.
    try {
      const pending = onSubmit?.(value);
      if (pending && typeof pending.then === 'function') {
        busy = true;
        input.disabled = true;
        el.dataset.busy = 'true';
      }
      printLines(await pending);
    } catch (err) {
      print(String(err?.message ?? err), 'bad');
    } finally {
      if (busy) {
        busy = false;
        input.disabled = false;
        delete el.dataset.busy;
        input.focus({ preventScroll: true });
      }
    }
  });

  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!history.length) return;
      historyIndex = Math.max(0, historyIndex - 1);
      input.value = history[historyIndex];
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (historyIndex >= history.length - 1) {
        historyIndex = history.length;
        input.value = '';
        return;
      }
      historyIndex += 1;
      input.value = history[historyIndex];
    }
  });

  return {
    el,
    input,
    print,
    printLines,
    clear() {
      log.textContent = '';
    },
    focus() {
      input.focus({ preventScroll: true });
    },
    setPrompt(next) {
      promptEl.textContent = next;
    },
  };
}
