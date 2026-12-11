/**
 * Menu path ala RouterOS di terminal game.
 * Backend mengeksekusi satu perintah per koneksi, jadi konteks menu (/ip address)
 * dilacak di sini dan ditambahkan ke perintah berikutnya.
 */

const VERBS = new Set([
  'print', 'add', 'set', 'remove', 'disable', 'enable', 'move', 'edit', 'unset',
  'export', 'find', 'get', 'monitor', 'ping', 'traceroute', 'comment',
  // Perintah aksi: harus dikirim (lalu ditolak guard bila perlu), bukan dianggap menu.
  'reset-configuration', 'reboot', 'shutdown', 'reset', 'import', 'upload', 'flush',
  'release', 'renew', 'run', 'check-for-updates', 'install', 'downgrade', 'send',
]);

/**
 * @param {string[]} path menu aktif, mis. ['ip', 'address']
 * @param {string} raw masukan pemain
 * @returns {{kind:'nav', path:string[]} | {kind:'exec', command:string} | {kind:'empty'}}
 */
export function resolveInput(path, raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { kind: 'empty' };
  if (text === '/') return { kind: 'nav', path: [] };
  if (text === '..') return { kind: 'nav', path: path.slice(0, -1) };

  const absolute = text.startsWith('/');
  const hasValue = text.includes('=');
  const words = text.split(/[\s/]+/).filter(Boolean).map((w) => w.toLowerCase());
  const isVerbLine = words.some((w) => VERBS.has(w));

  if (!hasValue && !isVerbLine && words.length && !text.includes('?')) {
    return { kind: 'nav', path: absolute ? words : [...path, ...words] };
  }

  if (absolute) return { kind: 'exec', command: text };
  const prefix = path.length ? `/${path.join(' ')} ` : '/';
  return { kind: 'exec', command: `${prefix}${text}` };
}

/** Prompt seperti RouterOS: [lab@CHR] /ip address> */
export function labPrompt(path) {
  return `[lab@CHR] ${path.length ? `/${path.join(' ')}` : '/'}>`;
}
