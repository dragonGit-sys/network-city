/** Klien Overpass bersama: endpoint cadangan, retry, dan fallback curl. */

export const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Sebagian mesin kerja di balik proxy hanya meloloskan curl, bukan fetch Node. */
async function postForm(endpoint, body) {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(240_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);
    const { stdout } = await run('curl', [
      '-sS', '--max-time', '240',
      '-A', 'jaringan-warga/1.0 (game build script; sekali jalan)',
      '-H', 'content-type: application/x-www-form-urlencoded',
      '--data-binary', body,
      endpoint,
    ], { maxBuffer: 512 * 1024 * 1024 });
    if (!stdout.trim().startsWith('{')) {
      throw new Error(`respons bukan JSON (${err.message}): ${stdout.slice(0, 120)}`);
    }
    return stdout;
  }
}

export async function overpass(query) {
  const body = `data=${encodeURIComponent(query)}`;
  let lastError;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const endpoint = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      process.stdout.write(`Mengambil OSM dari ${new URL(endpoint).host} ... `);
      const text = await postForm(endpoint, body);
      const json = JSON.parse(text);
      if (!json.elements) throw new Error('tidak ada elemen');
      console.log(`${json.elements.length} elemen`);
      return json;
    } catch (err) {
      console.log(`gagal (${String(err.message).slice(0, 80)})`);
      lastError = err;
      await sleep(5000 * (attempt + 1));
    }
  }
  throw lastError;
}
