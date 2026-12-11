// Skrip uji tampilan sementara: Chrome headless via CDP. node .shots/cdp.mjs <scenario>
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const BASE = 'http://localhost:3000/';
const OUT = path.resolve('.shots');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-cdp-'));

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  for (let i = 0; i < 150; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(2000) })).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('chrome tidak bisa dihubungi');
}

const ws = new WebSocket(await connect());
await new Promise((r) => ws.once('open', r));
console.log('cdp connected');
let id = 0;
const pending = new Map();
const logs = [];
ws.on('message', (raw) => {
  const msg = JSON.parse(raw);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    logs.push(`EXC ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    logs.push(`${msg.params.type} ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    id += 1;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

async function evaluate(expr) {
  const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description ?? 'eval error');
  return res.result?.result?.value;
}

// Mengatur ukuran sebelum halaman dimuat membuat fetch data kota gagal di Chrome ini,
// jadi ukuran disimpan dan diterapkan sesudah halaman selesai dimuat (di open).
let wanted = null;
async function applySize() {
  if (wanted) await send('Emulation.setDeviceMetricsOverride', { width: wanted.w, height: wanted.h, deviceScaleFactor: 1, mobile: wanted.mobile });
}
async function size(w, h, mobile = false) {
  wanted = { w, h, mobile };
}

async function shot(name) {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(res.result.data, 'base64'));
  console.log('shot', name);
}

async function waitFor(expr, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evaluate(expr).catch(() => false)) return true;
    await sleep(2000); // polling rapat saat halaman memuat membuat muat data kota gagal di mesin ini
  }
  throw new Error(`timeout: ${expr}`);
}

async function open(url) {
  console.log('open', url);
  await send('Page.navigate', { url });
  // Layar muat dilepas dari DOM setelah selesai, jadi "tidak ada" sama baiknya dengan "is-done".
  await waitFor('Boolean(window.__jw?.game) && (!document.getElementById("loading") || document.getElementById("loading").classList.contains("is-done"))', 120000);
  await applySize();
  await sleep(1200);
}

const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);

await send('Page.enable');
await send('Runtime.enable');

const scenario = process.argv[2] ?? 'basic';
const mod = await import(`./scenario-${scenario}.mjs`);
try {
  await mod.default({ send, evaluate, size, shot, waitFor, open, click, sleep, BASE });
} catch (e) {
  console.error('FAIL', e.message);
} finally {
  console.log(logs.length ? logs.join('\n') : 'no console errors');
  ws.close();
  chrome.kill();
}
