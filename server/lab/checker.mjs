/**
 * Pemeriksa skenario: membaca keadaan CHR lewat `print terse` lalu mencocokkan aturan.
 * Penilaian berbasis keadaan konfigurasi, bukan cara pemain mengetiknya.
 */

const PAIR = /([\w.-]+)=("([^"]*)"|\S*)/g;

/**
 * Urai keluaran `print terse` menjadi baris objek.
 * Contoh: `0 X name=vlan20 vlan-id=20` → { _index:'0', _flags:'X', name:'vlan20', 'vlan-id':'20' }
 */
export function parseTerse(output) {
  const rows = [];
  let pending = null; // komentar `;;;` pada baris sendiri, berlaku untuk baris berikutnya

  const headOf = (text) => {
    const head = text.trim().split(/\s+/).filter(Boolean);
    const index = /^\d+$/.test(head[0] ?? '') ? head.shift() : '';
    return { index, flags: head.join('') };
  };

  for (const raw of String(output ?? '').split('\n')) {
    let line = raw.trim();
    if (!line || line.startsWith('Flags:') || line.startsWith('Columns:')) continue;

    let comment = null;
    let head = null;
    const marker = line.indexOf(';;;');
    if (marker >= 0) {
      head = headOf(line.slice(0, marker));
      const rest = line.slice(marker + 3).trim();
      const firstPair = rest.search(/(^|\s)[\w.-]+=/);
      if (firstPair < 0) {
        // Komentar berdiri sendiri; properti ada di baris berikutnya.
        pending = { ...head, comment: rest };
        continue;
      }
      comment = rest.slice(0, firstPair).trim();
      line = rest.slice(firstPair).trim();
    }

    const first = line.search(PAIR);
    if (first < 0) continue;
    const lead = headOf(line.slice(0, first));
    const row = { _index: lead.index, _flags: lead.flags };
    if (pending && !lead.index) {
      row._index = pending.index;
      row._flags = pending.flags;
      comment = comment ?? pending.comment;
    } else if (head && !lead.index) {
      row._index = head.index;
      row._flags = head.flags;
    }
    pending = null;
    for (const m of line.slice(first).matchAll(PAIR)) row[m[1]] = m[3] ?? m[2];
    if (comment && !('comment' in row)) row.comment = comment;
    rows.push(row);
  }
  return rows;
}

/**
 * Urai keluaran `print` menu pengaturan tunggal (mis. /ip dns, /ip ssh) yang berbentuk
 * `kunci: nilai` per baris. Menu seperti ini tidak menerima `terse` di RouterOS 7.
 * Hasilnya satu baris objek supaya aturan `where` tetap sama.
 */
export function parseSettings(output) {
  const row = { _index: '', _flags: '' };
  let last = null;
  // RouterOS memakai \r\n; `.` di regex tidak cocok dengan \r.
  for (const raw of String(output ?? '').split(/\r?\n/)) {
    const m = /^\s*([\w.-]+):\s?(.*)$/.exec(raw);
    if (m) {
      last = m[1];
      row[last] = m[2].trim();
    } else if (last && raw.trim()) {
      row[last] += raw.trim(); // nilai panjang yang terpotong ke baris berikutnya
    }
  }
  return Object.keys(row).length > 2 ? [row] : [];
}

/** Pilih pembaca sesuai bentuk perintah: `print terse` (daftar) atau `print` (pengaturan). */
export function parseOutput(command, output) {
  return /\bprint terse$/.test(command) ? parseTerse(output) : parseSettings(output);
}

const norm = (v) => String(v ?? '').trim().toLowerCase();

/** Satu nilai cocok dengan penentu: string/angka, daftar (salah satu), atau {has,re,gte,lte}. */
export function matchValue(actual, expected) {
  if (Array.isArray(expected)) return expected.some((e) => matchValue(actual, e));
  if (expected && typeof expected === 'object') {
    if ('has' in expected) return norm(actual).split(',').map((s) => s.trim()).includes(norm(expected.has));
    if ('re' in expected) return new RegExp(expected.re, 'i').test(String(actual ?? ''));
    const n = Number.parseFloat(actual);
    if (!Number.isFinite(n)) return false;
    if ('gte' in expected && n < expected.gte) return false;
    if ('lte' in expected && n > expected.lte) return false;
    return 'gte' in expected || 'lte' in expected;
  }
  return norm(actual) === norm(expected);
}

/** Baris cocok bila semua kunci `where` cocok. `$enabled:true` berarti tidak disabled. */
export function matchRow(row, where = {}) {
  for (const [key, expected] of Object.entries(where)) {
    if (key === '$enabled') {
      if (Boolean(expected) === row._flags.includes('X')) return false;
      continue;
    }
    if (!(key in row) || !matchValue(row[key], expected)) return false;
  }
  return true;
}

function evaluate(check, rows) {
  switch (check.type) {
    case 'exists':
      return rows.some((r) => matchRow(r, check.where));
    case 'absent':
      return !rows.some((r) => matchRow(r, check.where));
    case 'count': {
      const n = rows.filter((r) => matchRow(r, check.where)).length;
      return n >= (check.min ?? 0) && n <= (check.max ?? Infinity);
    }
    case 'before': {
      // Urutan aturan penting (mis. firewall): `first` harus muncul sebelum `second`.
      const a = rows.findIndex((r) => matchRow(r, check.first));
      const b = rows.findIndex((r) => matchRow(r, check.second));
      return a >= 0 && b >= 0 && a < b;
    }
    default:
      return false;
  }
}

/**
 * Jalankan semua pemeriksaan. Perintah yang sama hanya dijalankan sekali.
 * @param {{exec:(cmd:string)=>Promise<{stdout:string}>}} driver
 * @param {Array<object>} checks
 * @returns {Promise<{passed:boolean, fraction:number, results:Array<{id:string,label:string,ok:boolean,hint?:string}>}>}
 */
export async function runChecks(driver, checks) {
  const cache = new Map();
  const results = [];
  for (const check of checks) {
    if (!cache.has(check.command)) {
      const { stdout } = await driver.exec(check.command);
      cache.set(check.command, parseOutput(check.command, stdout));
    }
    const ok = evaluate(check, cache.get(check.command));
    results.push({ id: check.id, label: check.label, ok, ...(ok ? {} : { hint: check.hint }) });
  }
  const okCount = results.filter((r) => r.ok).length;
  return {
    passed: results.length > 0 && okCount === results.length,
    fraction: results.length ? okCount / results.length : 0,
    results,
  };
}
