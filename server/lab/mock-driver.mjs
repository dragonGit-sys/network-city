/**
 * Driver palsu untuk tes dan pengembangan tanpa VM.
 * `handler(command)` boleh mengembalikan string atau {stdout, stderr, code}.
 */
export class MockDriver {
  constructor({ handler = () => '', ready = true } = {}) {
    this.handler = handler;
    this.isReady = ready;
    this.calls = [];
    this.resets = 0;
  }

  async ready() {
    return this.isReady;
  }

  async exec(command) {
    this.calls.push(command);
    if (!this.isReady) throw Object.assign(new Error('CHR tidak siap.'), { code: 'unreachable' });
    const out = await this.handler(command);
    if (typeof out === 'string') return { stdout: out, stderr: '', code: 0 };
    return { stdout: '', stderr: '', code: 0, ...out };
  }

  async reset() {
    this.resets += 1;
    this.calls = [];
  }
}
