/**
 * Pengaman perintah RouterOS sebelum dikirim ke CHR.
 *
 * Pendekatan: daftar izin untuk menu utama, lalu daftar blokir untuk hal yang bisa
 * mengunci lab, merusak CHR, atau keluar dari sandbox (skrip, file, fetch, dll).
 * Perintah selalu berupa path lengkap (terminal game menambahkan path menu).
 */

export const MAX_COMMAND_LENGTH = 400;

/** Pengguna yang tidak boleh disentuh pemain. */
export const PROTECTED_USERS = ['lab', 'admin'];

/** Awal perintah (setelah dinormalisasi) yang boleh dijalankan. */
const ALLOWED_PREFIXES = [
  ['interface'],
  ['ip'],
  ['ipv6'],
  ['ppp'],
  ['queue'],
  ['radius'],
  ['snmp'],
  ['log'],
  ['export'],
  ['ping'],
  ['traceroute'],
  ['system', 'identity'],
  ['system', 'resource'],
  ['system', 'clock'],
  ['system', 'logging'],
  ['tool', 'ping'],
  ['tool', 'traceroute'],
  ['tool', 'mac-server'],
  ['tool', 'bandwidth-server'],
  ['user'],
];

const MUTATING = new Set(['add', 'set', 'remove', 'disable', 'enable', 'move', 'edit', 'unset']);

const deny = (reason) => ({ ok: false, reason });

/** "/ip/address  Print" → ["ip", "address", "print"] */
export function tokenize(command) {
  return command
    .toLowerCase()
    .replace(/\//g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function startsWith(tokens, prefix) {
  return prefix.every((word, i) => tokens[i] === word);
}

/**
 * @param {string} raw
 * @returns {{ok:true, command:string} | {ok:false, reason:string}}
 */
export function checkCommand(raw) {
  if (typeof raw !== 'string') return deny('Perintah tidak valid.');
  const command = raw.trim();
  if (!command) return deny('Perintah kosong.');
  if (command.length > MAX_COMMAND_LENGTH) return deny(`Perintah terlalu panjang (maks ${MAX_COMMAND_LENGTH} karakter).`);
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(command) || /[\r\n]/.test(command)) {
    return deny('Perintah tidak boleh berisi baris baru atau karakter kontrol.');
  }
  if (!command.startsWith('/') && !/^(ping|traceroute)\b/i.test(command)) {
    return deny('Pakai path lengkap, misalnya /ip address print.');
  }
  if (/[;{}`]/.test(command)) return deny('Karakter ; { } ` tidak diizinkan di lab.');
  if (/\[\s*(?!find\b)/i.test(command)) return deny('Hanya [find ...] yang boleh dipakai di dalam tanda [ ].');
  if (/\bfile=|\bfile-name=|\bsrc-path=|\bdst-path=/i.test(command)) return deny('Akses file tidak diizinkan di lab.');

  const tokens = tokenize(command);
  if (!tokens.length || tokens[0].startsWith(':')) return deny('Perintah skrip (:) tidak diizinkan di lab.');

  const allowed = ALLOWED_PREFIXES.some((prefix) => startsWith(tokens, prefix));
  if (!allowed) return deny(`Menu "/${tokens.slice(0, 2).join(' ')}" tidak tersedia di lab.`);

  const mutating = tokens.some((t) => MUTATING.has(t));

  if (tokens[0] === 'user') {
    const verb = tokens[1];
    if (verb === 'print') return { ok: true, command };
    if (verb !== 'set') return deny('Di /user hanya print dan set <nama> yang diizinkan.');
    const target = tokens[2] ?? '';
    if (!/^[a-z][\w.-]*$/.test(target) || PROTECTED_USERS.includes(target) || target === 'find') {
      return deny('Sebut nama pengguna target (bukan lab/admin), misalnya /user set teknisi password=...');
    }
    if (/\b(lab|admin)\b/.test(tokens.slice(3).join(' '))) return deny('Pengguna lab dan admin dilindungi.');
    return { ok: true, command };
  }

  if (mutating && /\bether1\b/.test(command.toLowerCase())) {
    return deny('ether1 dipakai untuk manajemen lab. Pakai ether2 ke atas.');
  }
  if (mutating && /192\.168\.56\./.test(command)) {
    return deny('Jaringan 192.168.56.0/24 dipakai untuk manajemen lab.');
  }

  if (startsWith(tokens, ['ip', 'service']) && mutating) {
    if (/\bssh\b/.test(command.toLowerCase())) return deny('Service ssh dipakai lab dan tidak boleh diubah.');
    const rest = tokens.slice(2);
    if (/\[|\*|\ball\b/.test(command) || rest.some((t) => /^\d+$/.test(t))) {
      return deny('Sebut nama service-nya, misalnya /ip service disable telnet,ftp,www.');
    }
  }

  if (startsWith(tokens, ['ip', 'firewall', 'filter']) && (tokens.includes('add') || tokens.includes('set'))) {
    const lower = command.toLowerCase();
    const dropsInput = /chain=input/.test(lower) && /action=(drop|reject)/.test(lower);
    const qualified = /(src-address|dst-port|protocol|in-interface|connection-state|src-address-list)=/.test(lower);
    if (dropsInput && !qualified) {
      return deny('Aturan drop di chain=input harus menyebut src-address, protocol, dst-port, atau in-interface agar lab tidak terkunci.');
    }
  }

  const isPing = tokens[0] === 'ping' || startsWith(tokens, ['tool', 'ping']);
  if (isPing && !/\bcount=/.test(command)) return { ok: true, command: `${command} count=4` };

  return { ok: true, command };
}
