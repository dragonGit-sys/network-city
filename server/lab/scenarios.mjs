import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCENARIO_DIR = join(dirname(fileURLToPath(import.meta.url)), 'scenarios');
const CHECK_TYPES = new Set(['exists', 'absent', 'count', 'before']);

/** Lempar Error berpesan jelas bila skenario tidak sesuai skema. */
export function validateScenario(s, file = 'skenario') {
  const fail = (msg) => {
    throw new Error(`${file}: ${msg}`);
  };
  if (!s || typeof s !== 'object') fail('bukan objek');
  if (!/^[a-z0-9-]+$/.test(s.id ?? '')) fail('id harus huruf kecil/angka/strip');
  for (const key of ['title', 'story']) if (typeof s[key] !== 'string' || !s[key]) fail(`"${key}" wajib`);
  if (![1, 2, 3].includes(s.difficulty)) fail('difficulty harus 1, 2, atau 3');
  if (!(s.deadline > 0)) fail('deadline (detik) wajib');
  for (const key of ['reward', 'penalty']) {
    if (!s[key] || !(s[key].money >= 0) || typeof s[key].sla !== 'number') fail(`"${key}" butuh money dan sla`);
  }
  if (!Array.isArray(s.baseline) || s.baseline.some((c) => typeof c !== 'string' || !c.startsWith('/'))) {
    fail('baseline harus daftar perintah yang diawali /');
  }
  if (!Array.isArray(s.hints) || !s.hints.length) fail('minimal satu petunjuk');
  if (!Array.isArray(s.checks) || !s.checks.length) fail('minimal satu pemeriksaan');
  const ids = new Set();
  for (const c of s.checks) {
    if (!c.id || ids.has(c.id)) fail(`id pemeriksaan kosong atau ganda: ${c.id}`);
    ids.add(c.id);
    if (!CHECK_TYPES.has(c.type)) fail(`tipe pemeriksaan tidak dikenal: ${c.type}`);
    if (typeof c.label !== 'string' || !c.label) fail(`${c.id}: label wajib`);
    // Daftar: "/menu print terse". Menu pengaturan tunggal (/ip dns, /ip ssh): "/menu print".
    if (!/^\/[\w /-]+ print( terse)?$/.test(c.command ?? '')) fail(`${c.id}: command harus berbentuk "/menu print terse" atau "/menu print"`);
    if (c.type === 'before' ? !(c.first && c.second) : false) fail(`${c.id}: before butuh first dan second`);
    if (c.type !== 'before' && c.type !== 'count' && (!c.where || typeof c.where !== 'object')) fail(`${c.id}: where wajib`);
  }
  return s;
}

export function loadScenarios(dir = SCENARIO_DIR) {
  const map = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const scenario = validateScenario(JSON.parse(readFileSync(join(dir, file), 'utf8')), file);
    if (map.has(scenario.id)) throw new Error(`${file}: id ganda ${scenario.id}`);
    map.set(scenario.id, scenario);
  }
  return map;
}

/** Ringkasan untuk game (tanpa pemeriksaan/petunjuk). */
export function publicScenario(s) {
  return {
    id: s.id,
    title: s.title,
    story: s.story,
    difficulty: s.difficulty,
    deadline: s.deadline,
    reward: s.reward,
    penalty: s.penalty,
    objectives: s.checks.map((c) => c.label),
    hintCount: s.hints.length,
  };
}
